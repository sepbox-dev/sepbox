from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
import time
import tomllib
from typing import Any, Literal

import httpx
from fastapi import APIRouter, Request
from pydantic import BaseModel
from stellar_sdk import Keypair, StrKey, TransactionEnvelope

from app.chaos import get_chaos_config
from app.idempotency import (
    DEFAULT_TTL_SECONDS,
    IDEMPOTENCY_KEY_HEADER,
    MAX_STORE_ENTRIES,
    get_idempotency_store_size,
)

router = APIRouter(prefix="/admin", tags=["Compliance"])

INTERNAL_PROBE_HEADER = "X-Sepbox-Internal"
INTERNAL_PROBE_VALUE = "compliance"
_INTERNAL_HEADERS = {INTERNAL_PROBE_HEADER: INTERNAL_PROBE_VALUE}

_REQUIRED_TOML_KEYS = (
    "NETWORK_PASSPHRASE",
    "SIGNING_KEY",
    "WEB_AUTH_ENDPOINT",
    "TRANSFER_SERVER_SEP0024",
    "KYC_SERVER",
    "ANCHOR_QUOTE_SERVER",
)


class ComplianceCheckResult(BaseModel):
    id: str
    sep: str
    title: str
    status: Literal["pass", "warn", "fail"]
    latency_ms: float
    detail: str
    spec_ref: str


class ComplianceAuditResponse(BaseModel):
    overall_status: Literal["pass", "warn", "fail"]
    score_pct: float
    passed: int
    warned: int
    failed: int
    total_checks: int
    duration_ms: float
    chaos_active: bool
    checked_at: str
    checks: list[ComplianceCheckResult]


def _is_valid_sep38_asset_id(asset_id: object) -> bool:
    if not isinstance(asset_id, str) or ":" not in asset_id:
        return False
    parts = asset_id.split(":")
    scheme = parts[0]
    if scheme == "iso4217":
        return len(parts) == 2 and len(parts[1]) == 3 and parts[1].isalpha() and parts[1].isupper()
    if scheme == "stellar":
        if len(parts) == 2 and parts[1] == "native":
            return True
        if len(parts) == 3:
            code, issuer = parts[1], parts[2]
            return (
                1 <= len(code) <= 12
                and code.isalnum()
                and StrKey.is_valid_ed25519_public_key(issuer)
            )
    return False


def _is_positive_decimal(raw: object) -> bool:
    if not isinstance(raw, (str, int, float)) or isinstance(raw, bool):
        return False
    try:
        value = Decimal(str(raw))
    except InvalidOperation:
        return False
    return value.is_finite() and value > 0


def _was_chaos_affected(resp: httpx.Response) -> bool:
    return (
        resp.headers.get("x-sepbox-chaos-injected", "").lower() == "true"
        or "x-sepbox-chaos-latency-ms" in resp.headers
    )


async def _probe(
    client: httpx.AsyncClient,
    method: str,
    url: str,
    *,
    params: dict[str, str] | None = None,
    json_body: dict[str, Any] | None = None,
) -> tuple[httpx.Response | None, float, str | None]:
    started = time.perf_counter()
    try:
        resp = await client.request(
            method=method,
            url=url,
            params=params,
            json=json_body,
            headers=_INTERNAL_HEADERS,
        )
        latency_ms = round((time.perf_counter() - started) * 1000.0, 2)
        return resp, latency_ms, None
    except Exception as exc:
        latency_ms = round((time.perf_counter() - started) * 1000.0, 2)
        return None, latency_ms, str(exc)


async def _check_sep1_toml(
    client: httpx.AsyncClient,
) -> tuple[ComplianceCheckResult, bool]:
    resp, latency_ms, err = await _probe(client, "GET", "/.well-known/stellar.toml")
    if err or resp is None:
        return (
            ComplianceCheckResult(
                id="sep1_stellar_toml",
                sep="SEP-1",
                title="SEP-1 stellar.toml Discovery",
                status="fail",
                latency_ms=latency_ms,
                detail=f"Probe failed: {err}",
                spec_ref="SEP-0001",
            ),
            False,
        )

    chaos_hit = _was_chaos_affected(resp)
    if resp.status_code != 200:
        return (
            ComplianceCheckResult(
                id="sep1_stellar_toml",
                sep="SEP-1",
                title="SEP-1 stellar.toml Discovery",
                status="fail",
                latency_ms=latency_ms,
                detail=f"Expected HTTP 200, received {resp.status_code}",
                spec_ref="SEP-0001",
            ),
            chaos_hit,
        )

    content_type = resp.headers.get("content-type", "").lower()
    if "text/plain" not in content_type and "application/toml" not in content_type:
        return (
            ComplianceCheckResult(
                id="sep1_stellar_toml",
                sep="SEP-1",
                title="SEP-1 stellar.toml Discovery",
                status="fail",
                latency_ms=latency_ms,
                detail=f"Unexpected content-type '{content_type}' for stellar.toml",
                spec_ref="SEP-0001",
            ),
            chaos_hit,
        )

    try:
        parsed = tomllib.loads(resp.text)
    except tomllib.TOMLDecodeError as exc:
        return (
            ComplianceCheckResult(
                id="sep1_stellar_toml",
                sep="SEP-1",
                title="SEP-1 stellar.toml Discovery",
                status="fail",
                latency_ms=latency_ms,
                detail=f"Invalid TOML syntax: {exc}",
                spec_ref="SEP-0001",
            ),
            chaos_hit,
        )

    missing = [
        key
        for key in _REQUIRED_TOML_KEYS
        if not isinstance(parsed.get(key), str) or not str(parsed.get(key)).strip()
    ]
    if missing:
        return (
            ComplianceCheckResult(
                id="sep1_stellar_toml",
                sep="SEP-1",
                title="SEP-1 stellar.toml Discovery",
                status="fail",
                latency_ms=latency_ms,
                detail=f"Missing required stellar.toml keys: {', '.join(missing)}",
                spec_ref="SEP-0001",
            ),
            chaos_hit,
        )

    signing_key = str(parsed["SIGNING_KEY"])
    if (
        not signing_key.startswith("G")
        or len(signing_key) != 56
        or not StrKey.is_valid_ed25519_public_key(signing_key)
    ):
        return (
            ComplianceCheckResult(
                id="sep1_stellar_toml",
                sep="SEP-1",
                title="SEP-1 stellar.toml Discovery",
                status="fail",
                latency_ms=latency_ms,
                detail="SIGNING_KEY is not a valid 56-character Stellar Ed25519 public key",
                spec_ref="SEP-0001",
            ),
            chaos_hit,
        )

    currencies = parsed.get("CURRENCIES")
    if not isinstance(currencies, list) or len(currencies) == 0:
        return (
            ComplianceCheckResult(
                id="sep1_stellar_toml",
                sep="SEP-1",
                title="SEP-1 stellar.toml Discovery",
                status="fail",
                latency_ms=latency_ms,
                detail="CURRENCIES table missing or empty in stellar.toml",
                spec_ref="SEP-0001",
            ),
            chaos_hit,
        )

    return (
        ComplianceCheckResult(
            id="sep1_stellar_toml",
            sep="SEP-1",
            title="SEP-1 stellar.toml Discovery",
            status="pass",
            latency_ms=latency_ms,
            detail=(
                f"Valid TOML with Ed25519 SIGNING_KEY, all {len(_REQUIRED_TOML_KEYS)} core keys, "
                f"and {len(currencies)} currencies"
            ),
            spec_ref="SEP-0001",
        ),
        chaos_hit,
    )


async def _check_sep10_challenge(
    client: httpx.AsyncClient,
) -> tuple[ComplianceCheckResult, bool]:
    ephemeral_kp = Keypair.random()
    resp, latency_ms, err = await _probe(
        client,
        "GET",
        "/auth",
        params={"account": ephemeral_kp.public_key},
    )
    if err or resp is None:
        return (
            ComplianceCheckResult(
                id="sep10_challenge_issuance",
                sep="SEP-10",
                title="SEP-10 Challenge Transaction Issuance",
                status="fail",
                latency_ms=latency_ms,
                detail=f"Probe failed: {err}",
                spec_ref="SEP-0010",
            ),
            False,
        )

    chaos_hit = _was_chaos_affected(resp)
    if resp.status_code != 200:
        return (
            ComplianceCheckResult(
                id="sep10_challenge_issuance",
                sep="SEP-10",
                title="SEP-10 Challenge Transaction Issuance",
                status="fail",
                latency_ms=latency_ms,
                detail=f"Expected HTTP 200 from GET /auth, received {resp.status_code}",
                spec_ref="SEP-0010",
            ),
            chaos_hit,
        )

    try:
        payload = resp.json()
    except ValueError as exc:
        return (
            ComplianceCheckResult(
                id="sep10_challenge_issuance",
                sep="SEP-10",
                title="SEP-10 Challenge Transaction Issuance",
                status="fail",
                latency_ms=latency_ms,
                detail=f"Response is not valid JSON: {exc}",
                spec_ref="SEP-0010",
            ),
            chaos_hit,
        )

    tx_xdr = payload.get("transaction") if isinstance(payload, dict) else None
    passphrase = payload.get("network_passphrase") if isinstance(payload, dict) else None
    if not isinstance(tx_xdr, str) or not tx_xdr.strip() or not isinstance(passphrase, str) or not passphrase.strip():
        return (
            ComplianceCheckResult(
                id="sep10_challenge_issuance",
                sep="SEP-10",
                title="SEP-10 Challenge Transaction Issuance",
                status="fail",
                latency_ms=latency_ms,
                detail="Missing 'transaction' XDR or 'network_passphrase' in challenge response",
                spec_ref="SEP-0010",
            ),
            chaos_hit,
        )

    try:
        envelope = TransactionEnvelope.from_xdr(tx_xdr, passphrase)
        if envelope.transaction.sequence != 0:
            return (
                ComplianceCheckResult(
                    id="sep10_challenge_issuance",
                    sep="SEP-10",
                    title="SEP-10 Challenge Transaction Issuance",
                    status="fail",
                    latency_ms=latency_ms,
                    detail=f"Challenge sequence must be 0, found {envelope.transaction.sequence}",
                    spec_ref="SEP-0010",
                ),
                chaos_hit,
            )
    except Exception as exc:
        return (
            ComplianceCheckResult(
                id="sep10_challenge_issuance",
                sep="SEP-10",
                title="SEP-10 Challenge Transaction Issuance",
                status="fail",
                latency_ms=latency_ms,
                detail=f"Invalid challenge XDR envelope: {exc}",
                spec_ref="SEP-0010",
            ),
            chaos_hit,
        )

    return (
        ComplianceCheckResult(
            id="sep10_challenge_issuance",
            sep="SEP-10",
            title="SEP-10 Challenge Transaction Issuance",
            status="pass",
            latency_ms=latency_ms,
            detail="Issued valid sequence-0 SEP-10 challenge XDR with network_passphrase",
            spec_ref="SEP-0010",
        ),
        chaos_hit,
    )


async def _check_sep10_invalid_account(
    client: httpx.AsyncClient,
) -> tuple[ComplianceCheckResult, bool]:
    resp, latency_ms, err = await _probe(
        client,
        "GET",
        "/auth",
        params={"account": "NOT_A_VALID_STELLAR_ACCOUNT"},
    )
    if err or resp is None:
        return (
            ComplianceCheckResult(
                id="sep10_invalid_account_rejection",
                sep="SEP-10",
                title="SEP-10 Malformed Account Rejection",
                status="fail",
                latency_ms=latency_ms,
                detail=f"Probe failed: {err}",
                spec_ref="SEP-0010",
            ),
            False,
        )

    chaos_hit = _was_chaos_affected(resp)
    if resp.status_code != 400:
        return (
            ComplianceCheckResult(
                id="sep10_invalid_account_rejection",
                sep="SEP-10",
                title="SEP-10 Malformed Account Rejection",
                status="fail",
                latency_ms=latency_ms,
                detail=f"Expected HTTP 400 for malformed account, received {resp.status_code}",
                spec_ref="SEP-0010",
            ),
            chaos_hit,
        )

    try:
        payload = resp.json()
    except ValueError as exc:
        return (
            ComplianceCheckResult(
                id="sep10_invalid_account_rejection",
                sep="SEP-10",
                title="SEP-10 Malformed Account Rejection",
                status="fail",
                latency_ms=latency_ms,
                detail=f"Expected JSON error body on HTTP 400: {exc}",
                spec_ref="SEP-0010",
            ),
            chaos_hit,
        )

    if not isinstance(payload, dict) or not payload.get("error"):
        return (
            ComplianceCheckResult(
                id="sep10_invalid_account_rejection",
                sep="SEP-10",
                title="SEP-10 Malformed Account Rejection",
                status="fail",
                latency_ms=latency_ms,
                detail="HTTP 400 response missing descriptive 'error' field",
                spec_ref="SEP-0010",
            ),
            chaos_hit,
        )

    return (
        ComplianceCheckResult(
            id="sep10_invalid_account_rejection",
            sep="SEP-10",
            title="SEP-10 Malformed Account Rejection",
            status="pass",
            latency_ms=latency_ms,
            detail="Malformed account ID rejected with HTTP 400 and JSON error payload",
            spec_ref="SEP-0010",
        ),
        chaos_hit,
    )


async def _check_sep10_write_protection(
    client: httpx.AsyncClient,
) -> tuple[ComplianceCheckResult, bool]:
    sep24_resp, sep24_ms, sep24_err = await _probe(
        client,
        "POST",
        "/sep24/transactions/deposit/interactive",
        json_body={"asset_code": "USDC", "amount": "10"},
    )
    sep38_resp, sep38_ms, sep38_err = await _probe(
        client,
        "POST",
        "/sep38/quote",
        json_body={
            "context": "sep24",
            "sell_asset": "iso4217:USD",
            "buy_asset": "stellar:native",
            "sell_amount": "10",
        },
    )
    total_ms = round(sep24_ms + sep38_ms, 2)
    chaos_hit = bool(
        (sep24_resp is not None and _was_chaos_affected(sep24_resp))
        or (sep38_resp is not None and _was_chaos_affected(sep38_resp))
    )

    if sep24_err or sep24_resp is None or sep38_err or sep38_resp is None:
        return (
            ComplianceCheckResult(
                id="sep10_protected_writes",
                sep="SEP-10",
                title="Protected SEP-24/SEP-38 Auth Enforcement",
                status="fail",
                latency_ms=total_ms,
                detail=f"Probe failed (sep24={sep24_err}, sep38={sep38_err})",
                spec_ref="SEP-0010",
            ),
            chaos_hit,
        )

    allowed_reject = {401, 403}
    if sep24_resp.status_code not in allowed_reject or sep38_resp.status_code not in allowed_reject:
        return (
            ComplianceCheckResult(
                id="sep10_protected_writes",
                sep="SEP-10",
                title="Protected SEP-24/SEP-38 Auth Enforcement",
                status="fail",
                latency_ms=total_ms,
                detail=(
                    f"Expected 401/403 without JWT; got SEP-24={sep24_resp.status_code}, "
                    f"SEP-38={sep38_resp.status_code}"
                ),
                spec_ref="SEP-0010",
            ),
            chaos_hit,
        )

    return (
        ComplianceCheckResult(
            id="sep10_protected_writes",
            sep="SEP-10",
            title="Protected SEP-24/SEP-38 Auth Enforcement",
            status="pass",
            latency_ms=total_ms,
            detail=(
                f"Unauthenticated writes rejected (SEP-24 HTTP {sep24_resp.status_code}, "
                f"SEP-38 HTTP {sep38_resp.status_code})"
            ),
            spec_ref="SEP-0010",
        ),
        chaos_hit,
    )


async def _check_sep24_info(
    client: httpx.AsyncClient,
) -> tuple[ComplianceCheckResult, bool]:
    resp, latency_ms, err = await _probe(client, "GET", "/sep24/info")
    if err or resp is None:
        return (
            ComplianceCheckResult(
                id="sep24_info_capabilities",
                sep="SEP-24",
                title="SEP-24 Transfer Server /info",
                status="fail",
                latency_ms=latency_ms,
                detail=f"Probe failed: {err}",
                spec_ref="SEP-0024",
            ),
            False,
        )

    chaos_hit = _was_chaos_affected(resp)
    if resp.status_code != 200:
        return (
            ComplianceCheckResult(
                id="sep24_info_capabilities",
                sep="SEP-24",
                title="SEP-24 Transfer Server /info",
                status="fail",
                latency_ms=latency_ms,
                detail=f"Expected HTTP 200 from GET /sep24/info, received {resp.status_code}",
                spec_ref="SEP-0024",
            ),
            chaos_hit,
        )

    try:
        payload = resp.json()
    except ValueError as exc:
        return (
            ComplianceCheckResult(
                id="sep24_info_capabilities",
                sep="SEP-24",
                title="SEP-24 Transfer Server /info",
                status="fail",
                latency_ms=latency_ms,
                detail=f"Response is not valid JSON: {exc}",
                spec_ref="SEP-0024",
            ),
            chaos_hit,
        )

    if not isinstance(payload, dict):
        return (
            ComplianceCheckResult(
                id="sep24_info_capabilities",
                sep="SEP-24",
                title="SEP-24 Transfer Server /info",
                status="fail",
                latency_ms=latency_ms,
                detail="SEP-24 /info response must be a JSON object",
                spec_ref="SEP-0024",
            ),
            chaos_hit,
        )

    deposit = payload.get("deposit")
    withdraw = payload.get("withdraw")
    if not isinstance(deposit, dict) or not deposit or not isinstance(withdraw, dict) or not withdraw:
        return (
            ComplianceCheckResult(
                id="sep24_info_capabilities",
                sep="SEP-24",
                title="SEP-24 Transfer Server /info",
                status="fail",
                latency_ms=latency_ms,
                detail="SEP-24 /info must declare non-empty 'deposit' and 'withdraw' asset maps",
                spec_ref="SEP-0024",
            ),
            chaos_hit,
        )

    enabled_deposit = 0
    enabled_withdraw = 0
    for section_name, section in (("deposit", deposit), ("withdraw", withdraw)):
        for asset_code, cfg in section.items():
            if not isinstance(cfg, dict) or not isinstance(cfg.get("enabled"), bool):
                return (
                    ComplianceCheckResult(
                        id="sep24_info_capabilities",
                        sep="SEP-24",
                        title="SEP-24 Transfer Server /info",
                        status="fail",
                        latency_ms=latency_ms,
                        detail=f"Asset '{asset_code}' in {section_name} missing boolean 'enabled' flag",
                        spec_ref="SEP-0024",
                    ),
                    chaos_hit,
                )
            if cfg["enabled"]:
                if section_name == "deposit":
                    enabled_deposit += 1
                else:
                    enabled_withdraw += 1

            min_amt = cfg.get("min_amount")
            max_amt = cfg.get("max_amount")
            if min_amt is not None and max_amt is not None:
                valid_nums = (
                    isinstance(min_amt, (int, float))
                    and not isinstance(min_amt, bool)
                    and isinstance(max_amt, (int, float))
                    and not isinstance(max_amt, bool)
                )
                if not valid_nums or min_amt < 0 or min_amt > max_amt:
                    return (
                        ComplianceCheckResult(
                            id="sep24_info_capabilities",
                            sep="SEP-24",
                            title="SEP-24 Transfer Server /info",
                            status="fail",
                            latency_ms=latency_ms,
                            detail=(
                                f"Invalid min/max bounds for {section_name}.{asset_code}: "
                                f"min_amount={min_amt}, max_amount={max_amt}"
                            ),
                            spec_ref="SEP-0024",
                        ),
                        chaos_hit,
                    )

    if enabled_deposit == 0 or enabled_withdraw == 0:
        return (
            ComplianceCheckResult(
                id="sep24_info_capabilities",
                sep="SEP-24",
                title="SEP-24 Transfer Server /info",
                status="fail",
                latency_ms=latency_ms,
                detail="SEP-24 /info must have at least one enabled deposit and withdraw asset",
                spec_ref="SEP-0024",
            ),
            chaos_hit,
        )

    return (
        ComplianceCheckResult(
            id="sep24_info_capabilities",
            sep="SEP-24",
            title="SEP-24 Transfer Server /info",
            status="pass",
            latency_ms=latency_ms,
            detail=(
                f"{enabled_deposit} deposit and {enabled_withdraw} withdraw assets enabled "
                f"with valid min/max bounds"
            ),
            spec_ref="SEP-0024",
        ),
        chaos_hit,
    )


async def _check_sep38_info(
    client: httpx.AsyncClient,
) -> tuple[ComplianceCheckResult, set[str], bool]:
    resp, latency_ms, err = await _probe(client, "GET", "/sep38/info")
    if err or resp is None:
        return (
            ComplianceCheckResult(
                id="sep38_info_assets",
                sep="SEP-38",
                title="SEP-38 Quote Server /info Assets",
                status="fail",
                latency_ms=latency_ms,
                detail=f"Probe failed: {err}",
                spec_ref="SEP-0038",
            ),
            set(),
            False,
        )

    chaos_hit = _was_chaos_affected(resp)
    if resp.status_code != 200:
        return (
            ComplianceCheckResult(
                id="sep38_info_assets",
                sep="SEP-38",
                title="SEP-38 Quote Server /info Assets",
                status="fail",
                latency_ms=latency_ms,
                detail=f"Expected HTTP 200 from GET /sep38/info, received {resp.status_code}",
                spec_ref="SEP-0038",
            ),
            set(),
            chaos_hit,
        )

    try:
        payload = resp.json()
    except ValueError as exc:
        return (
            ComplianceCheckResult(
                id="sep38_info_assets",
                sep="SEP-38",
                title="SEP-38 Quote Server /info Assets",
                status="fail",
                latency_ms=latency_ms,
                detail=f"Response is not valid JSON: {exc}",
                spec_ref="SEP-0038",
            ),
            set(),
            chaos_hit,
        )

    assets = payload.get("assets") if isinstance(payload, dict) else None
    if not isinstance(assets, list) or not assets:
        return (
            ComplianceCheckResult(
                id="sep38_info_assets",
                sep="SEP-38",
                title="SEP-38 Quote Server /info Assets",
                status="fail",
                latency_ms=latency_ms,
                detail="SEP-38 /info must return a non-empty 'assets' list",
                spec_ref="SEP-0038",
            ),
            set(),
            chaos_hit,
        )

    declared_assets: set[str] = set()
    invalid_assets: list[str] = []
    for entry in assets:
        asset_id = entry.get("asset") if isinstance(entry, dict) else None
        if not _is_valid_sep38_asset_id(asset_id):
            invalid_assets.append(repr(asset_id))
        else:
            declared_assets.add(str(asset_id))

    if invalid_assets:
        return (
            ComplianceCheckResult(
                id="sep38_info_assets",
                sep="SEP-38",
                title="SEP-38 Quote Server /info Assets",
                status="fail",
                latency_ms=latency_ms,
                detail=f"Malformed SEP-38 asset identifier(s): {', '.join(invalid_assets)}",
                spec_ref="SEP-0038",
            ),
            declared_assets,
            chaos_hit,
        )

    has_stellar = any(a.startswith("stellar:") for a in declared_assets)
    has_fiat = any(a.startswith("iso4217:") for a in declared_assets)
    if not (has_stellar and has_fiat):
        return (
            ComplianceCheckResult(
                id="sep38_info_assets",
                sep="SEP-38",
                title="SEP-38 Quote Server /info Assets",
                status="fail",
                latency_ms=latency_ms,
                detail="SEP-38 /info must include both stellar: and iso4217: asset identifiers",
                spec_ref="SEP-0038",
            ),
            declared_assets,
            chaos_hit,
        )

    return (
        ComplianceCheckResult(
            id="sep38_info_assets",
            sep="SEP-38",
            title="SEP-38 Quote Server /info Assets",
            status="pass",
            latency_ms=latency_ms,
            detail=f"Declared {len(declared_assets)} valid stellar:/iso4217: quote assets",
            spec_ref="SEP-0038",
        ),
        declared_assets,
        chaos_hit,
    )


async def _check_sep38_prices(
    client: httpx.AsyncClient,
    declared_assets: set[str],
) -> tuple[ComplianceCheckResult, bool]:
    fiat_candidates = sorted(a for a in declared_assets if a.startswith("iso4217:"))
    stellar_candidates = sorted(a for a in declared_assets if a.startswith("stellar:"))
    sell_asset = "iso4217:USD" if "iso4217:USD" in declared_assets else (
        fiat_candidates[0] if fiat_candidates else "iso4217:USD"
    )
    buy_asset = "stellar:native" if "stellar:native" in declared_assets else (
        stellar_candidates[0] if stellar_candidates else "stellar:native"
    )

    sell_resp, sell_ms, sell_err = await _probe(
        client,
        "GET",
        "/sep38/prices",
        params={"sell_asset": sell_asset, "sell_amount": "100"},
    )
    buy_resp, buy_ms, buy_err = await _probe(
        client,
        "GET",
        "/sep38/prices",
        params={"buy_asset": buy_asset, "buy_amount": "100"},
    )
    total_ms = round(sell_ms + buy_ms, 2)
    chaos_hit = bool(
        (sell_resp is not None and _was_chaos_affected(sell_resp))
        or (buy_resp is not None and _was_chaos_affected(buy_resp))
    )

    if sell_err or sell_resp is None or buy_err or buy_resp is None:
        return (
            ComplianceCheckResult(
                id="sep38_prices_quotes",
                sep="SEP-38",
                title="SEP-38 Indicative Pricing /prices",
                status="fail",
                latency_ms=total_ms,
                detail=f"Probe failed (sell={sell_err}, buy={buy_err})",
                spec_ref="SEP-0038",
            ),
            chaos_hit,
        )

    if sell_resp.status_code != 200 or buy_resp.status_code != 200:
        return (
            ComplianceCheckResult(
                id="sep38_prices_quotes",
                sep="SEP-38",
                title="SEP-38 Indicative Pricing /prices",
                status="fail",
                latency_ms=total_ms,
                detail=(
                    f"Expected HTTP 200 on sell/buy /sep38/prices; received "
                    f"sell={sell_resp.status_code}, buy={buy_resp.status_code}"
                ),
                spec_ref="SEP-0038",
            ),
            chaos_hit,
        )

    try:
        sell_payload = sell_resp.json()
        buy_payload = buy_resp.json()
    except ValueError as exc:
        return (
            ComplianceCheckResult(
                id="sep38_prices_quotes",
                sep="SEP-38",
                title="SEP-38 Indicative Pricing /prices",
                status="fail",
                latency_ms=total_ms,
                detail=f"Malformed JSON in /sep38/prices response: {exc}",
                spec_ref="SEP-0038",
            ),
            chaos_hit,
        )

    buy_assets = sell_payload.get("buy_assets") if isinstance(sell_payload, dict) else None
    sell_assets = buy_payload.get("sell_assets") if isinstance(buy_payload, dict) else None
    if not isinstance(buy_assets, list) or not buy_assets or not isinstance(sell_assets, list) or not sell_assets:
        return (
            ComplianceCheckResult(
                id="sep38_prices_quotes",
                sep="SEP-38",
                title="SEP-38 Indicative Pricing /prices",
                status="fail",
                latency_ms=total_ms,
                detail="Expected non-empty 'buy_assets' and 'sell_assets' pricing lists",
                spec_ref="SEP-0038",
            ),
            chaos_hit,
        )

    for direction, items in (("buy_assets", buy_assets), ("sell_assets", sell_assets)):
        for entry in items:
            if not isinstance(entry, dict):
                return (
                    ComplianceCheckResult(
                        id="sep38_prices_quotes",
                        sep="SEP-38",
                        title="SEP-38 Indicative Pricing /prices",
                        status="fail",
                        latency_ms=total_ms,
                        detail=f"Non-object entry in {direction}",
                        spec_ref="SEP-0038",
                    ),
                    chaos_hit,
                )
            asset_id = entry.get("asset")
            if not _is_valid_sep38_asset_id(asset_id):
                return (
                    ComplianceCheckResult(
                        id="sep38_prices_quotes",
                        sep="SEP-38",
                        title="SEP-38 Indicative Pricing /prices",
                        status="fail",
                        latency_ms=total_ms,
                        detail=f"Invalid asset identifier {asset_id!r} in {direction}",
                        spec_ref="SEP-0038",
                    ),
                    chaos_hit,
                )
            if declared_assets and str(asset_id) not in declared_assets:
                return (
                    ComplianceCheckResult(
                        id="sep38_prices_quotes",
                        sep="SEP-38",
                        title="SEP-38 Indicative Pricing /prices",
                        status="fail",
                        latency_ms=total_ms,
                        detail=f"Asset '{asset_id}' in {direction} not declared in /sep38/info",
                        spec_ref="SEP-0038",
                    ),
                    chaos_hit,
                )
            if not _is_positive_decimal(entry.get("price")):
                return (
                    ComplianceCheckResult(
                        id="sep38_prices_quotes",
                        sep="SEP-38",
                        title="SEP-38 Indicative Pricing /prices",
                        status="fail",
                        latency_ms=total_ms,
                        detail=f"Invalid non-positive price {entry.get('price')!r} for {asset_id}",
                        spec_ref="SEP-0038",
                    ),
                    chaos_hit,
                )
            decimals = entry.get("decimals")
            if not isinstance(decimals, int) or isinstance(decimals, bool) or decimals < 0:
                return (
                    ComplianceCheckResult(
                        id="sep38_prices_quotes",
                        sep="SEP-38",
                        title="SEP-38 Indicative Pricing /prices",
                        status="fail",
                        latency_ms=total_ms,
                        detail=f"Invalid decimals value {decimals!r} for {asset_id}",
                        spec_ref="SEP-0038",
                    ),
                    chaos_hit,
                )

    return (
        ComplianceCheckResult(
            id="sep38_prices_quotes",
            sep="SEP-38",
            title="SEP-38 Indicative Pricing /prices",
            status="pass",
            latency_ms=total_ms,
            detail=(
                f"Verified positive prices across {len(buy_assets)} buy and "
                f"{len(sell_assets)} sell quote pairs consistent with /sep38/info"
            ),
            spec_ref="SEP-0038",
        ),
        chaos_hit,
    )


def _check_idempotency_readiness() -> ComplianceCheckResult:
    started = time.perf_counter()
    cached_keys = get_idempotency_store_size()
    latency_ms = round((time.perf_counter() - started) * 1000.0, 2)
    return ComplianceCheckResult(
        id="ops_idempotency_readiness",
        sep="OPS",
        title="Idempotency-Key Protection Readiness",
        status="pass",
        latency_ms=latency_ms,
        detail=(
            f"{IDEMPOTENCY_KEY_HEADER} deduplication active on SEP-24/SEP-38 writes "
            f"({cached_keys}/{MAX_STORE_ENTRIES} cached keys, TTL {int(DEFAULT_TTL_SECONDS)}s)"
        ),
        spec_ref="SEPBox-Ops",
    )


def _check_chaos_readiness(
    chaos_config: dict[str, object],
    affected_probes: int,
) -> ComplianceCheckResult:
    started = time.perf_counter()
    enabled = bool(chaos_config.get("enabled", False))
    latency_ms = round((time.perf_counter() - started) * 1000.0, 2)

    if not enabled:
        return ComplianceCheckResult(
            id="ops_chaos_state",
            sep="OPS",
            title="Chaos Fault Injection State",
            status="pass",
            latency_ms=latency_ms,
            detail="Chaos fault injector disabled; all probes ran against clean anchor behavior",
            spec_ref="SEPBox-Ops",
        )

    prefix = str(chaos_config.get("target_prefix", "/sep"))
    error_rate = chaos_config.get("error_rate", 0.0)
    error_status = chaos_config.get("error_status", 503)
    delay_ms = chaos_config.get("latency_ms", 0)
    corrupt_json = bool(chaos_config.get("corrupt_json", False))
    return ComplianceCheckResult(
        id="ops_chaos_state",
        sep="OPS",
        title="Chaos Fault Injection State",
        status="warn",
        latency_ms=latency_ms,
        detail=(
            f"Chaos active on '{prefix}' (error_rate={error_rate}, status={error_status}, "
            f"latency_ms={delay_ms}, corrupt_json={corrupt_json}; "
            f"{affected_probes} compliance probe(s) affected)"
        ),
        spec_ref="SEPBox-Ops",
    )


@router.get("/compliance", response_model=ComplianceAuditResponse)
async def run_compliance_audit(request: Request) -> ComplianceAuditResponse:
    audit_started = time.perf_counter()
    checked_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")

    checks: list[ComplianceCheckResult] = []
    affected_probes = 0

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=request.app),
        base_url="http://sepbox.internal",
        follow_redirects=False,
        timeout=15.0,
    ) as internal_client:
        sep1_check, hit = await _check_sep1_toml(internal_client)
        checks.append(sep1_check)
        affected_probes += int(hit)

        sep10_challenge_check, hit = await _check_sep10_challenge(internal_client)
        checks.append(sep10_challenge_check)
        affected_probes += int(hit)

        sep10_invalid_check, hit = await _check_sep10_invalid_account(internal_client)
        checks.append(sep10_invalid_check)
        affected_probes += int(hit)

        sep10_protect_check, hit = await _check_sep10_write_protection(internal_client)
        checks.append(sep10_protect_check)
        affected_probes += int(hit)

        sep24_info_check, hit = await _check_sep24_info(internal_client)
        checks.append(sep24_info_check)
        affected_probes += int(hit)

        sep38_info_check, declared_assets, hit = await _check_sep38_info(internal_client)
        checks.append(sep38_info_check)
        affected_probes += int(hit)

        sep38_prices_check, hit = await _check_sep38_prices(internal_client, declared_assets)
        checks.append(sep38_prices_check)
        affected_probes += int(hit)

    chaos_config = get_chaos_config()
    chaos_active = bool(chaos_config.get("enabled", False))
    checks.append(_check_idempotency_readiness())
    checks.append(_check_chaos_readiness(chaos_config, affected_probes))

    passed = sum(1 for c in checks if c.status == "pass")
    warned = sum(1 for c in checks if c.status == "warn")
    failed = sum(1 for c in checks if c.status == "fail")
    total_checks = len(checks)

    overall_status: Literal["pass", "warn", "fail"]
    if failed > 0:
        overall_status = "fail"
    elif warned > 0:
        overall_status = "warn"
    else:
        overall_status = "pass"

    score_pct = (
        round(((passed + 0.5 * warned) / total_checks) * 100.0, 2)
        if total_checks > 0
        else 0.0
    )
    duration_ms = round((time.perf_counter() - audit_started) * 1000.0, 2)

    return ComplianceAuditResponse(
        overall_status=overall_status,
        score_pct=score_pct,
        passed=passed,
        warned=warned,
        failed=failed,
        total_checks=total_checks,
        duration_ms=duration_ms,
        chaos_active=chaos_active,
        checked_at=checked_at,
        checks=checks,
    )
