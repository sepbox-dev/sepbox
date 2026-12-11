import json
import posixpath
import re
import threading
import time
import uuid
from collections import deque
from datetime import datetime, timezone
from typing import Any
from urllib.parse import unquote, urlsplit

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.chaos import get_chaos_config
from app.config import get_anchor_keypair, get_settings
from app.db import get_db
from app.idempotency import get_idempotency_store_size
from app.models import KycCustomer, Quote, Sep24Transaction, WebhookDelivery, WebhookSubscription
from app.tracing import get_request_id

router = APIRouter(prefix="/admin", tags=["Inspector"])

BUFFER_CAPACITY = 200
MAX_CAPTURED_BODY_BYTES = 64 * 1024
_HOP_BY_HOP_HEADERS = frozenset(
    {
        "host",
        "content-length",
        "connection",
        "keep-alive",
        "proxy-authenticate",
        "proxy-authorization",
        "proxy-connection",
        "te",
        "trailer",
        "transfer-encoding",
        "upgrade",
        "accept-encoding",
        "x-request-id",
        "x-sepbox-chaos-injected",
        "x-sepbox-internal",
    }
)
_ALLOWED_REPLAY_METHODS = frozenset({"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"})
_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]")
_RECURSIVE_REPLAY_RE = re.compile(r"^/admin/traffic(?:/[^/]+)*/replay/?$")

_lock = threading.Lock()
_buffer: deque[dict[str, object]] = deque(maxlen=BUFFER_CAPACITY)
_replay_store: dict[str, dict[str, object]] = {}
_replayed_entry_ids: set[str] = set()


class LatencySummary(BaseModel):
    avg: float
    p50: float
    p95: float
    max: float


class IdempotencySummary(BaseModel):
    cached_keys: int
    replayed_responses: int


class ChaosSummary(BaseModel):
    enabled: bool
    target_prefix: str
    injected_in_buffer: int
    injected_errors: int
    injected_delays: int


class AdminSummaryResponse(BaseModel):
    total_requests: int
    buffer_capacity: int
    by_protocol: dict[str, int]
    status_buckets: dict[str, int]
    error_rate_pct: float
    latency_ms: LatencySummary
    idempotency: IdempotencySummary
    chaos: ChaosSummary
    replayed_requests: int


class TrafficReplayResponse(BaseModel):
    original_request_id: str
    original_entry_id: str
    replayed_request_id: str
    replayed_entry_id: str | None = None
    method: str
    path: str
    query: str
    status_code: int
    duration_ms: float
    chaos_injected: bool
    is_json: bool
    headers: dict[str, str]
    body: Any


def _extract_safe_headers(headers: Any) -> list[tuple[str, str]]:
    safe: list[tuple[str, str]] = []
    for key, value in headers.items():
        if key.lower() in _HOP_BY_HOP_HEADERS:
            continue
        safe.append((key, value))
    return safe


def validate_replay_path(raw_path: str) -> str:
    """Validate that a captured path is a safe relative internal route."""
    if not raw_path or not isinstance(raw_path, str):
        raise ValueError("Replay path must be a non-empty relative path")
    if _CONTROL_CHARS_RE.search(raw_path):
        raise ValueError("Replay path contains invalid control characters")
    if raw_path.startswith("//") or "\\" in raw_path:
        raise ValueError("Replay path must be a single-slash internal path")

    parsed = urlsplit(raw_path)
    if parsed.scheme or parsed.netloc:
        raise ValueError("External URLs are not allowed for traffic replay")
    if not raw_path.startswith("/"):
        raise ValueError("Replay path must start with '/'")

    collapsed = re.sub(r"/+", "/", raw_path)
    normalized = posixpath.normpath(collapsed)
    normalized = re.sub(r"/+", "/", normalized)
    if not normalized.startswith("/"):
        normalized = f"/{normalized}"
    if collapsed.endswith("/") and normalized != "/" and not normalized.endswith("/"):
        normalized = f"{normalized}/"

    decoded_check = re.sub(r"/+", "/", posixpath.normpath(unquote(normalized)))
    if _RECURSIVE_REPLAY_RE.match(normalized) or _RECURSIVE_REPLAY_RE.match(decoded_check):
        raise ValueError("Recursive replay of /admin/traffic/*/replay is forbidden")

    return normalized


def _as_int(value: object, default: int = 0) -> int:
    if isinstance(value, bool):
        return default
    if isinstance(value, int):
        return value
    return default


def _classify_protocol(path: str) -> str:
    normalized = path.strip().lower()
    if normalized == "/.well-known/stellar.toml" or normalized.startswith("/.well-known/"):
        return "sep1"
    if normalized == "/auth" or normalized.startswith("/auth/"):
        return "sep10"
    if normalized == "/sep12" or normalized.startswith("/sep12/"):
        return "sep12"
    if normalized == "/sep24" or normalized.startswith("/sep24/"):
        return "sep24"
    if normalized == "/sep38" or normalized.startswith("/sep38/"):
        return "sep38"
    if normalized == "/admin" or normalized.startswith("/admin/"):
        return "admin"
    return "other"


def _compute_percentile(sorted_values: list[float], percentile: float) -> float:
    if not sorted_values:
        return 0.0
    if len(sorted_values) == 1:
        return round(sorted_values[0], 2)
    rank = (percentile / 100.0) * (len(sorted_values) - 1)
    lower_index = int(rank)
    upper_index = min(lower_index + 1, len(sorted_values) - 1)
    fraction = rank - lower_index
    interpolated = sorted_values[lower_index] + fraction * (
        sorted_values[upper_index] - sorted_values[lower_index]
    )
    return round(interpolated, 2)


def _compute_latency_summary(latencies: list[float]) -> LatencySummary:
    if not latencies:
        return LatencySummary(avg=0.0, p50=0.0, p95=0.0, max=0.0)
    sorted_values = sorted(latencies)
    return LatencySummary(
        avg=round(sum(sorted_values) / len(sorted_values), 2),
        p50=_compute_percentile(sorted_values, 50.0),
        p95=_compute_percentile(sorted_values, 95.0),
        max=round(sorted_values[-1], 2),
    )


def _store_traffic_entry(
    entry: dict[str, object],
    replay_payload: dict[str, object],
) -> None:
    with _lock:
        if len(_buffer) == _buffer.maxlen:
            evicted = _buffer[-1]
            evicted_id = evicted.get("id")
            if isinstance(evicted_id, str):
                _replay_store.pop(evicted_id, None)
                _replayed_entry_ids.discard(evicted_id)
        _buffer.appendleft(entry)
        _replay_store[str(entry["id"])] = replay_payload


async def traffic_inspector_middleware(request: Request, call_next):
    path = request.url.path
    if (
        path.startswith("/admin/")
        or request.method == "OPTIONS"
        or request.headers.get("x-sepbox-internal", "").lower() == "compliance"
    ):
        return await call_next(request)

    request_id = getattr(request.state, "request_id", "") or get_request_id()
    body_bytes = await request.body()
    if len(body_bytes) > MAX_CAPTURED_BODY_BYTES:
        body_bytes = body_bytes[:MAX_CAPTURED_BODY_BYTES]
    safe_headers = _extract_safe_headers(request.headers)
    query_str = str(request.url.query)

    start = time.perf_counter()
    response = await call_next(request)
    duration_ms = round((time.perf_counter() - start) * 1000.0, 2)

    entry_id = str(uuid.uuid4())
    entry: dict[str, object] = {
        "id": entry_id,
        "request_id": request_id,
        "timestamp": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ"),
        "method": request.method,
        "path": path,
        "query": query_str,
        "status_code": response.status_code,
        "duration_ms": duration_ms,
        "content_type": response.headers.get("content-type", ""),
        "chaos_injected": response.headers.get("x-sepbox-chaos-injected") == "true",
        "idempotency_key": request.headers.get("idempotency-key") or None,
        "idempotency_replayed": (
            response.headers.get("x-idempotency-replayed", "").lower() == "true"
        ),
    }
    replay_payload: dict[str, object] = {
        "method": request.method,
        "path": path,
        "query": query_str,
        "headers": safe_headers,
        "body": body_bytes,
    }
    _store_traffic_entry(entry, replay_payload)

    return response


@router.get("/traffic")
def get_traffic_log(
    prefix: str | None = Query(default=None),
    request_id: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=BUFFER_CAPACITY),
):
    with _lock:
        items = list(_buffer)

    if prefix:
        items = [item for item in items if str(item["path"]).startswith(prefix)]
    if request_id:
        items = [item for item in items if item.get("request_id") == request_id]

    sliced = items[:limit]
    return {
        "events": sliced,
        "count": len(sliced),
        "total_buffered": len(items),
        "capacity": BUFFER_CAPACITY,
    }


@router.delete("/traffic")
def clear_traffic_log():
    with _lock:
        _buffer.clear()
        _replay_store.clear()
        _replayed_entry_ids.clear()
    return {"status": "cleared", "count": 0}


@router.post("/traffic/{request_id}/replay", response_model=TrafficReplayResponse)
async def replay_traffic_request(request_id: str, request: Request):
    with _lock:
        matched_entry = next(
            (
                item
                for item in _buffer
                if item.get("request_id") == request_id or item.get("id") == request_id
            ),
            None,
        )
        if matched_entry is None:
            raise HTTPException(status_code=404, detail="Traffic event not found")

        entry_id = str(matched_entry["id"])
        stored = _replay_store.get(entry_id)
        method = str((stored or matched_entry).get("method", "GET")).upper()
        raw_path = str((stored or matched_entry).get("path", ""))
        raw_query = str((stored or matched_entry).get("query", "")).lstrip("?")
        raw_headers = list((stored or {}).get("headers", []))
        raw_body = (stored or {}).get("body", b"")

    if method not in _ALLOWED_REPLAY_METHODS:
        return JSONResponse(
            status_code=400,
            content={"error": f"Unsupported HTTP method for replay: {method}"},
        )

    try:
        safe_path = validate_replay_path(raw_path)
    except ValueError as exc:
        return JSONResponse(status_code=400, content={"error": str(exc)})

    target_url = f"{safe_path}?{raw_query}" if raw_query else safe_path
    replayed_request_id = str(uuid.uuid4())
    replay_headers: list[tuple[str, str]] = [
        (k, v)
        for k, v in raw_headers
        if isinstance(k, str) and isinstance(v, str) and k.lower() not in _HOP_BY_HOP_HEADERS
    ]
    replay_headers.append(("X-Request-ID", replayed_request_id))
    body_bytes = raw_body if isinstance(raw_body, bytes) else b""

    started = time.perf_counter()
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=request.app),
        base_url="http://sepbox.internal",
        follow_redirects=False,
    ) as internal_client:
        replayed_resp = await internal_client.request(
            method=method,
            url=target_url,
            headers=replay_headers,
            content=body_bytes if method not in {"GET", "HEAD"} else None,
        )
    duration_ms = round((time.perf_counter() - started) * 1000.0, 2)

    resp_headers = {k: v for k, v in replayed_resp.headers.items()}
    is_json = False
    parsed_body: Any = replayed_resp.text
    try:
        parsed_body = replayed_resp.json()
        is_json = True
    except ValueError:
        is_json = False

    with _lock:
        captured_replay = next(
            (item for item in _buffer if item.get("request_id") == replayed_request_id),
            None,
        )
        replayed_entry_id = str(captured_replay["id"]) if captured_replay else None
        if replayed_entry_id is not None:
            _replayed_entry_ids.add(replayed_entry_id)

    return TrafficReplayResponse(
        original_request_id=str(matched_entry.get("request_id") or entry_id),
        original_entry_id=entry_id,
        replayed_request_id=replayed_resp.headers.get("x-request-id", replayed_request_id),
        replayed_entry_id=replayed_entry_id,
        method=method,
        path=safe_path,
        query=raw_query,
        status_code=replayed_resp.status_code,
        duration_ms=duration_ms,
        chaos_injected=replayed_resp.headers.get("x-sepbox-chaos-injected") == "true",
        is_json=is_json,
        headers=resp_headers,
        body=parsed_body,
    )


@router.get("/summary", response_model=AdminSummaryResponse)
def get_admin_summary() -> AdminSummaryResponse:
    with _lock:
        items = list(_buffer)
        replayed_ids = set(_replayed_entry_ids)

    by_protocol: dict[str, int] = {
        "sep1": 0,
        "sep10": 0,
        "sep12": 0,
        "sep24": 0,
        "sep38": 0,
        "admin": 0,
        "other": 0,
    }
    status_buckets: dict[str, int] = {
        "2xx": 0,
        "4xx": 0,
        "5xx": 0,
    }
    latencies: list[float] = []
    idempotency_replayed = 0
    chaos_injected_in_buffer = 0
    replayed_requests = 0

    for item in items:
        protocol = _classify_protocol(str(item.get("path", "")))
        by_protocol[protocol] += 1

        status_code = item.get("status_code")
        if isinstance(status_code, int) and not isinstance(status_code, bool):
            if 200 <= status_code < 300:
                status_buckets["2xx"] += 1
            elif 400 <= status_code < 500:
                status_buckets["4xx"] += 1
            elif 500 <= status_code < 600:
                status_buckets["5xx"] += 1

        duration = item.get("duration_ms")
        if isinstance(duration, (int, float)) and not isinstance(duration, bool):
            latencies.append(float(duration))

        if item.get("idempotency_replayed") is True:
            idempotency_replayed += 1

        if item.get("chaos_injected") is True:
            chaos_injected_in_buffer += 1

        entry_id = item.get("id")
        if isinstance(entry_id, str) and entry_id in replayed_ids:
            replayed_requests += 1

    total_requests = len(items)
    error_count = status_buckets["4xx"] + status_buckets["5xx"]
    error_rate_pct = (
        round((error_count / total_requests) * 100.0, 2) if total_requests > 0 else 0.0
    )

    chaos_snapshot = get_chaos_config()
    raw_chaos_stats = chaos_snapshot.get("stats")
    chaos_stats = raw_chaos_stats if isinstance(raw_chaos_stats, dict) else {}

    return AdminSummaryResponse(
        total_requests=total_requests,
        buffer_capacity=BUFFER_CAPACITY,
        by_protocol=by_protocol,
        status_buckets=status_buckets,
        error_rate_pct=error_rate_pct,
        latency_ms=_compute_latency_summary(latencies),
        idempotency=IdempotencySummary(
            cached_keys=get_idempotency_store_size(),
            replayed_responses=idempotency_replayed,
        ),
        chaos=ChaosSummary(
            enabled=bool(chaos_snapshot.get("enabled", False)),
            target_prefix=str(chaos_snapshot.get("target_prefix", "/sep")),
            injected_in_buffer=chaos_injected_in_buffer,
            injected_errors=_as_int(chaos_stats.get("injected_errors", 0)),
            injected_delays=_as_int(chaos_stats.get("injected_delays", 0)),
        ),
        replayed_requests=replayed_requests,
    )


@router.get("/overview")
def get_admin_overview(db: Session = Depends(get_db)):
    settings = get_settings()
    keypair = get_anchor_keypair()

    with _lock:
        buffered_requests = len(_buffer)

    return {
        "anchor": {
            "home_domain": settings.anchor_home_domain,
            "network_passphrase": settings.stellar_network_passphrase,
            "signing_public_key": keypair.public_key,
        },
        "counts": {
            "sep12_customers": db.execute(select(func.count(KycCustomer.id))).scalar_one(),
            "sep38_quotes": db.execute(select(func.count(Quote.id))).scalar_one(),
            "sep24_transactions": db.execute(select(func.count(Sep24Transaction.id))).scalar_one(),
            "webhook_subscriptions": db.execute(select(func.count(WebhookSubscription.id))).scalar_one(),
            "webhook_deliveries": db.execute(select(func.count(WebhookDelivery.id))).scalar_one(),
            "buffered_requests": buffered_requests,
        },
        "chaos": get_chaos_config(),
    }