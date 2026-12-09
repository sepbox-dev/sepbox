from collections import OrderedDict
from dataclasses import dataclass
import hashlib
import hmac
import json
import posixpath
import re
import threading
import time
from typing import Any

from fastapi.responses import JSONResponse

IDEMPOTENCY_KEY_HEADER = "Idempotency-Key"
IDEMPOTENCY_REPLAYED_HEADER = "X-Idempotency-Replayed"
MAX_IDEMPOTENCY_KEY_LENGTH = 255
MAX_STORE_ENTRIES = 2000
DEFAULT_TTL_SECONDS = 86400.0
CONFLICT_ERROR_MESSAGE = "Idempotency-Key already used with a different request payload"

_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]")
_MULTI_SLASH_RE = re.compile(r"/+")


@dataclass(frozen=True)
class IdempotencyRecord:
    fingerprint: str
    status_code: int
    response_body_json: str
    created_at: float


_lock = threading.Lock()
_store: OrderedDict[tuple[str, str, str, str], IdempotencyRecord] = OrderedDict()


def validate_idempotency_key(raw_key: str | None) -> str | None:
    """Validate an optional Idempotency-Key header value.

    Returns ``None`` when the header was omitted. Raises ``ValueError`` if the
    header is present but empty, whitespace-only, contains control characters,
    or exceeds ``MAX_IDEMPOTENCY_KEY_LENGTH`` characters.
    """
    if raw_key is None:
        return None
    if _CONTROL_CHARS_RE.search(raw_key):
        raise ValueError("Idempotency-Key contains invalid control characters")
    cleaned = raw_key.strip()
    if not cleaned:
        raise ValueError("Idempotency-Key must not be empty or whitespace-only")
    if len(raw_key) > MAX_IDEMPOTENCY_KEY_LENGTH:
        raise ValueError(
            f"Idempotency-Key must be at most {MAX_IDEMPOTENCY_KEY_LENGTH} characters"
        )
    return cleaned


def compute_request_fingerprint(payload: Any) -> str:
    """Compute a deterministic SHA-256 hex digest of a canonical request payload."""
    canonical = json.dumps(
        payload,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        default=str,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _normalize_scope_path(path: str) -> str:
    if not path:
        return "/"
    collapsed = _MULTI_SLASH_RE.sub("/", path)
    normalized = posixpath.normpath(collapsed)
    normalized = _MULTI_SLASH_RE.sub("/", normalized)
    if not normalized.startswith("/"):
        normalized = f"/{normalized}"
    return normalized


def _make_scope_key(
    method: str,
    path: str,
    subject: str | None,
    idempotency_key: str,
) -> tuple[str, str, str, str]:
    return (
        method.upper(),
        _normalize_scope_path(path),
        subject or "",
        idempotency_key,
    )


def lookup_idempotent_response(
    *,
    method: str,
    path: str,
    subject: str | None,
    idempotency_key: str,
    fingerprint: str,
    ttl_seconds: float = DEFAULT_TTL_SECONDS,
) -> JSONResponse | None:
    """Check whether an idempotency key has a cached response.

    - Returns ``None`` on a cache miss (or if the cached entry expired).
    - Returns a ``409 Conflict`` JSONResponse when the key was previously used
      with a different request payload fingerprint.
    - Returns the cached status code and JSON body with
      ``X-Idempotency-Replayed: true`` when the fingerprint matches.
    """
    scope_key = _make_scope_key(method, path, subject, idempotency_key)
    now = time.monotonic()

    with _lock:
        record = _store.get(scope_key)
        if record is None:
            return None
        if ttl_seconds > 0 and (now - record.created_at) > ttl_seconds:
            _store.pop(scope_key, None)
            return None
        _store.move_to_end(scope_key)

    if not hmac.compare_digest(record.fingerprint, fingerprint):
        return JSONResponse(
            status_code=409,
            content={"error": CONFLICT_ERROR_MESSAGE},
        )

    return JSONResponse(
        status_code=record.status_code,
        content=json.loads(record.response_body_json),
        headers={IDEMPOTENCY_REPLAYED_HEADER: "true"},
    )


def store_idempotent_response(
    *,
    method: str,
    path: str,
    subject: str | None,
    idempotency_key: str,
    fingerprint: str,
    status_code: int,
    body: Any,
) -> None:
    """Persist a non-5xx response in the bounded in-memory idempotency store."""
    if status_code >= 500:
        return

    scope_key = _make_scope_key(method, path, subject, idempotency_key)
    body_json = json.dumps(body, separators=(",", ":"), ensure_ascii=False)
    record = IdempotencyRecord(
        fingerprint=fingerprint,
        status_code=status_code,
        response_body_json=body_json,
        created_at=time.monotonic(),
    )

    with _lock:
        _store[scope_key] = record
        _store.move_to_end(scope_key)
        while len(_store) > MAX_STORE_ENTRIES:
            _store.popitem(last=False)


def clear_idempotency_store() -> int:
    """Remove all cached idempotency records (used for test isolation)."""
    with _lock:
        count = len(_store)
        _store.clear()
        return count


def get_idempotency_store_size() -> int:
    """Return the current number of cached idempotency records."""
    with _lock:
        return len(_store)
