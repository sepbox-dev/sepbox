import json
import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from stellar_sdk import Keypair, TransactionEnvelope

from app import idempotency
from app.config import get_anchor_keypair, get_settings
from app.db import SessionLocal
from app.main import app
from app.models import Quote

client = TestClient(app)


@pytest.fixture(autouse=True)
def reset_engine_state():
    client.post("/admin/chaos/reset")
    client.delete("/admin/traffic")
    idempotency.clear_idempotency_store()
    yield
    client.post("/admin/chaos/reset")
    client.delete("/admin/traffic")
    idempotency.clear_idempotency_store()


def _get_sep10_auth() -> tuple[Keypair, dict[str, str]]:
    kp = Keypair.random()
    settings = get_settings()
    challenge_xdr = client.get("/auth", params={"account": kp.public_key}).json()["transaction"]
    tx = TransactionEnvelope.from_xdr(challenge_xdr, settings.stellar_network_passphrase)
    tx.sign(kp)
    token = client.post("/auth", json={"transaction": tx.to_xdr()}).json()["token"]
    return kp, {"Authorization": f"Bearer {token}"}


def test_sep24_deposit_idempotent_retry_returns_same_tx_without_duplication():
    _, auth_headers = _get_sep10_auth()
    key = "sep24-deposit-retry-001"

    first = client.post(
        "/sep24/transactions/deposit/interactive",
        json={"asset_code": "USDC", "amount": "150"},
        headers={**auth_headers, "Idempotency-Key": key},
    )
    assert first.status_code == 200
    assert "x-idempotency-replayed" not in first.headers
    first_body = first.json()
    assert first_body["type"] == "interactive_customer_info_needed"
    assert first_body["id"]

    # Retry with semantically identical JSON (reordered keys, compact formatting)
    second = client.post(
        "/sep24/transactions/deposit/interactive",
        content='{"amount":"150","asset_code":"USDC"}',
        headers={
            **auth_headers,
            "Content-Type": "application/json",
            "Idempotency-Key": key,
        },
    )
    assert second.status_code == 200
    assert second.headers.get("x-idempotency-replayed") == "true"
    assert second.json() == first_body

    # Confirm only a single transaction record was created for this user
    listed = client.get(
        "/sep24/transactions",
        params={"asset_code": "USDC"},
        headers=auth_headers,
    )
    assert listed.status_code == 200
    transactions = listed.json()["transactions"]
    assert len(transactions) == 1
    assert transactions[0]["id"] == first_body["id"]


def test_sep24_withdraw_idempotent_retry_and_endpoint_path_scoping():
    _, auth_headers = _get_sep10_auth()
    shared_key = "sep24-shared-key-001"

    deposit_res = client.post(
        "/sep24/transactions/deposit/interactive",
        json={"asset_code": "XLM", "amount": "75"},
        headers={**auth_headers, "Idempotency-Key": shared_key},
    )
    assert deposit_res.status_code == 200
    assert "x-idempotency-replayed" not in deposit_res.headers

    # Same key on withdraw endpoint is scoped separately by path
    withdraw_first = client.post(
        "/sep24/transactions/withdraw/interactive",
        json={"asset_code": "XLM", "amount": "75"},
        headers={**auth_headers, "Idempotency-Key": shared_key},
    )
    assert withdraw_first.status_code == 200
    assert "x-idempotency-replayed" not in withdraw_first.headers
    assert withdraw_first.json()["id"] != deposit_res.json()["id"]

    # Retrying withdraw replays the cached withdrawal response without duplicating
    withdraw_second = client.post(
        "/sep24/transactions/withdraw/interactive",
        json={"asset_code": "XLM", "amount": "75"},
        headers={**auth_headers, "Idempotency-Key": shared_key},
    )
    assert withdraw_second.status_code == 200
    assert withdraw_second.headers.get("x-idempotency-replayed") == "true"
    assert withdraw_second.json() == withdraw_first.json()

    listed = client.get(
        "/sep24/transactions",
        params={"asset_code": "XLM", "kind": "withdrawal"},
        headers=auth_headers,
    )
    assert listed.status_code == 200
    assert len(listed.json()["transactions"]) == 1
    assert listed.json()["transactions"][0]["id"] == withdraw_first.json()["id"]


def test_sep38_quote_idempotent_retry_returns_same_quote_without_duplication():
    kp, auth_headers = _get_sep10_auth()
    usdc = f"stellar:USDC:{get_anchor_keypair().public_key}"
    key = "sep38-quote-retry-001"

    first = client.post(
        "/sep38/quote",
        json={
            "context": "sep24",
            "sell_asset": "iso4217:NGN",
            "buy_asset": usdc,
            "sell_amount": "160000",
        },
        headers={**auth_headers, "Idempotency-Key": key},
    )
    assert first.status_code == 201
    assert "x-idempotency-replayed" not in first.headers
    first_body = first.json()
    assert first_body["id"]

    second = client.post(
        "/sep38/quote",
        json={
            "sell_amount": "160000",
            "buy_asset": usdc,
            "sell_asset": "iso4217:NGN",
            "context": "sep24",
        },
        headers={**auth_headers, "Idempotency-Key": key},
    )
    assert second.status_code == 201
    assert second.headers.get("x-idempotency-replayed") == "true"
    assert second.json() == first_body

    with SessionLocal() as db:
        quote_count = db.execute(
            select(func.count(Quote.id)).where(Quote.account == kp.public_key)
        ).scalar_one()
    assert quote_count == 1


def test_reusing_idempotency_key_with_modified_payload_returns_409_conflict():
    _, auth_headers = _get_sep10_auth()
    usdc = f"stellar:USDC:{get_anchor_keypair().public_key}"
    expected_error = {"error": "Idempotency-Key already used with a different request payload"}

    # 1. SEP-24 Deposit conflict
    dep_ok = client.post(
        "/sep24/transactions/deposit/interactive",
        json={"asset_code": "USDC", "amount": "100"},
        headers={**auth_headers, "Idempotency-Key": "conflict-dep-key"},
    )
    assert dep_ok.status_code == 200

    dep_conflict = client.post(
        "/sep24/transactions/deposit/interactive",
        json={"asset_code": "USDC", "amount": "200"},
        headers={**auth_headers, "Idempotency-Key": "conflict-dep-key"},
    )
    assert dep_conflict.status_code == 409
    assert dep_conflict.json() == expected_error
    assert "x-idempotency-replayed" not in dep_conflict.headers

    # 2. SEP-24 Withdraw conflict
    wd_ok = client.post(
        "/sep24/transactions/withdraw/interactive",
        json={"asset_code": "XLM", "amount": "50"},
        headers={**auth_headers, "Idempotency-Key": "conflict-wd-key"},
    )
    assert wd_ok.status_code == 200

    wd_conflict = client.post(
        "/sep24/transactions/withdraw/interactive",
        json={"asset_code": "USDC", "amount": "50"},
        headers={**auth_headers, "Idempotency-Key": "conflict-wd-key"},
    )
    assert wd_conflict.status_code == 409
    assert wd_conflict.json() == expected_error

    # 3. SEP-38 Quote conflict
    quote_ok = client.post(
        "/sep38/quote",
        json={
            "context": "sep24",
            "sell_asset": "iso4217:USD",
            "buy_asset": usdc,
            "sell_amount": "100",
        },
        headers={**auth_headers, "Idempotency-Key": "conflict-quote-key"},
    )
    assert quote_ok.status_code == 201

    quote_conflict = client.post(
        "/sep38/quote",
        json={
            "context": "sep24",
            "sell_asset": "iso4217:USD",
            "buy_asset": usdc,
            "sell_amount": "250",
        },
        headers={**auth_headers, "Idempotency-Key": "conflict-quote-key"},
    )
    assert quote_conflict.status_code == 409
    assert quote_conflict.json() == expected_error


def test_idempotency_keys_are_isolated_per_authenticated_account():
    _, headers_a = _get_sep10_auth()
    _, headers_b = _get_sep10_auth()
    shared_key = "cross-account-key-001"
    payload = {"asset_code": "USDC", "amount": "40"}

    res_a = client.post(
        "/sep24/transactions/deposit/interactive",
        json=payload,
        headers={**headers_a, "Idempotency-Key": shared_key},
    )
    res_b = client.post(
        "/sep24/transactions/deposit/interactive",
        json=payload,
        headers={**headers_b, "Idempotency-Key": shared_key},
    )
    assert res_a.status_code == 200
    assert res_b.status_code == 200
    assert "x-idempotency-replayed" not in res_b.headers
    assert res_a.json()["id"] != res_b.json()["id"]

    # Retrying as User A replays User A's response
    replay_a = client.post(
        "/sep24/transactions/deposit/interactive",
        json=payload,
        headers={**headers_a, "Idempotency-Key": shared_key},
    )
    assert replay_a.status_code == 200
    assert replay_a.headers.get("x-idempotency-replayed") == "true"
    assert replay_a.json()["id"] == res_a.json()["id"]


def test_chaos_503_fault_is_not_cached_and_retry_succeeds_after_reset():
    _, auth_headers = _get_sep10_auth()
    usdc = f"stellar:USDC:{get_anchor_keypair().public_key}"

    # 1. SEP-24 Deposit under Chaos 503
    client.put(
        "/admin/chaos",
        json={
            "enabled": True,
            "target_prefix": "/sep24",
            "error_rate": 1.0,
            "error_status": 503,
            "error_message": "Simulated SEP-24 outage",
        },
    )

    dep_key = "chaos-recovery-dep-001"
    dep_payload = {"asset_code": "USDC", "amount": "120"}

    faulted = client.post(
        "/sep24/transactions/deposit/interactive",
        json=dep_payload,
        headers={**auth_headers, "Idempotency-Key": dep_key},
    )
    assert faulted.status_code == 503
    assert faulted.headers.get("x-sepbox-chaos-injected") == "true"
    assert "x-idempotency-replayed" not in faulted.headers

    client.post("/admin/chaos/reset")

    recovered = client.post(
        "/sep24/transactions/deposit/interactive",
        json=dep_payload,
        headers={**auth_headers, "Idempotency-Key": dep_key},
    )
    assert recovered.status_code == 200
    assert "x-idempotency-replayed" not in recovered.headers
    assert recovered.json()["id"]

    replayed = client.post(
        "/sep24/transactions/deposit/interactive",
        json=dep_payload,
        headers={**auth_headers, "Idempotency-Key": dep_key},
    )
    assert replayed.status_code == 200
    assert replayed.headers.get("x-idempotency-replayed") == "true"
    assert replayed.json() == recovered.json()

    # 2. SEP-38 Quote under Chaos 503
    client.put(
        "/admin/chaos",
        json={
            "enabled": True,
            "target_prefix": "/sep38",
            "error_rate": 1.0,
            "error_status": 503,
            "error_message": "Simulated SEP-38 outage",
        },
    )

    quote_key = "chaos-recovery-quote-001"
    quote_payload = {
        "context": "sep24",
        "sell_asset": "iso4217:USD",
        "buy_asset": usdc,
        "sell_amount": "80",
    }

    faulted_quote = client.post(
        "/sep38/quote",
        json=quote_payload,
        headers={**auth_headers, "Idempotency-Key": quote_key},
    )
    assert faulted_quote.status_code == 503
    assert faulted_quote.headers.get("x-sepbox-chaos-injected") == "true"

    client.post("/admin/chaos/reset")

    recovered_quote = client.post(
        "/sep38/quote",
        json=quote_payload,
        headers={**auth_headers, "Idempotency-Key": quote_key},
    )
    assert recovered_quote.status_code == 201
    assert "x-idempotency-replayed" not in recovered_quote.headers

    replayed_quote = client.post(
        "/sep38/quote",
        json=quote_payload,
        headers={**auth_headers, "Idempotency-Key": quote_key},
    )
    assert replayed_quote.status_code == 201
    assert replayed_quote.headers.get("x-idempotency-replayed") == "true"
    assert replayed_quote.json() == recovered_quote.json()


@pytest.mark.parametrize("bad_key", ["", "   ", "k" * 256])
def test_invalid_idempotency_key_returns_400_on_write_endpoints(bad_key: str):
    _, auth_headers = _get_sep10_auth()
    usdc = f"stellar:USDC:{get_anchor_keypair().public_key}"

    dep_res = client.post(
        "/sep24/transactions/deposit/interactive",
        json={"asset_code": "USDC", "amount": "50"},
        headers={**auth_headers, "Idempotency-Key": bad_key},
    )
    assert dep_res.status_code == 400
    assert "error" in dep_res.json()

    wd_res = client.post(
        "/sep24/transactions/withdraw/interactive",
        json={"asset_code": "XLM", "amount": "50"},
        headers={**auth_headers, "Idempotency-Key": bad_key},
    )
    assert wd_res.status_code == 400
    assert "error" in wd_res.json()

    quote_res = client.post(
        "/sep38/quote",
        json={
            "context": "sep24",
            "sell_asset": "iso4217:USD",
            "buy_asset": usdc,
            "sell_amount": "50",
        },
        headers={**auth_headers, "Idempotency-Key": bad_key},
    )
    assert quote_res.status_code == 400
    assert "error" in quote_res.json()


def test_max_length_255_idempotency_key_is_accepted_and_replayed():
    _, auth_headers = _get_sep10_auth()
    max_key = "k" * 255

    first = client.post(
        "/sep24/transactions/deposit/interactive",
        json={"asset_code": "USDC", "amount": "25"},
        headers={**auth_headers, "Idempotency-Key": max_key},
    )
    assert first.status_code == 200
    assert "x-idempotency-replayed" not in first.headers

    second = client.post(
        "/sep24/transactions/deposit/interactive",
        json={"asset_code": "USDC", "amount": "25"},
        headers={**auth_headers, "Idempotency-Key": max_key},
    )
    assert second.status_code == 200
    assert second.headers.get("x-idempotency-replayed") == "true"
    assert second.json() == first.json()


def test_omitted_idempotency_key_preserves_default_non_cached_behavior():
    _, auth_headers = _get_sep10_auth()
    usdc = f"stellar:USDC:{get_anchor_keypair().public_key}"

    d1 = client.post(
        "/sep24/transactions/deposit/interactive",
        json={"asset_code": "USDC", "amount": "10"},
        headers=auth_headers,
    )
    d2 = client.post(
        "/sep24/transactions/deposit/interactive",
        json={"asset_code": "USDC", "amount": "10"},
        headers=auth_headers,
    )
    assert d1.status_code == 200
    assert d2.status_code == 200
    assert d1.json()["id"] != d2.json()["id"]
    assert "x-idempotency-replayed" not in d1.headers
    assert "x-idempotency-replayed" not in d2.headers

    q1 = client.post(
        "/sep38/quote",
        json={
            "context": "sep24",
            "sell_asset": "iso4217:USD",
            "buy_asset": usdc,
            "sell_amount": "10",
        },
        headers=auth_headers,
    )
    q2 = client.post(
        "/sep38/quote",
        json={
            "context": "sep24",
            "sell_asset": "iso4217:USD",
            "buy_asset": usdc,
            "sell_amount": "10",
        },
        headers=auth_headers,
    )
    assert q1.status_code == 201
    assert q2.status_code == 201
    assert q1.json()["id"] != q2.json()["id"]


def test_idempotency_store_unit_helpers_validation_5xx_guard_and_ttl():
    # Key validation rejects control chars, blanks, and >255 length
    assert idempotency.validate_idempotency_key(None) is None
    assert idempotency.validate_idempotency_key("  valid-key-123  ") == "valid-key-123"
    for invalid in ("", "   ", "a" * 256, "bad\nkey", "bad\r\nkey", "bad\x00key", "bad\tkey"):
        with pytest.raises(ValueError):
            idempotency.validate_idempotency_key(invalid)

    # Canonical fingerprint ignores key ordering and detects payload changes
    fp1 = idempotency.compute_request_fingerprint({"b": "2", "a": "1"})
    fp2 = idempotency.compute_request_fingerprint({"a": "1", "b": "2"})
    fp3 = idempotency.compute_request_fingerprint({"a": "1", "b": "3"})
    assert fp1 == fp2
    assert len(fp1) == 64
    assert fp1 != fp3

    # 5xx responses are never stored
    for status_5xx in (500, 502, 503, 504):
        idempotency.store_idempotent_response(
            method="POST",
            path="/sep38/quote",
            subject="GTEST",
            idempotency_key=f"err-{status_5xx}",
            fingerprint=fp1,
            status_code=status_5xx,
            body={"error": "transient failure"},
        )
    assert idempotency.get_idempotency_store_size() == 0

    # Non-5xx response is stored and expires cleanly past TTL
    idempotency.store_idempotent_response(
        method="POST",
        path="/sep38/quote",
        subject="GTEST",
        idempotency_key="ttl-key",
        fingerprint=fp1,
        status_code=201,
        body={"id": "q-1"},
    )
    assert idempotency.get_idempotency_store_size() == 1

    hit = idempotency.lookup_idempotent_response(
        method="POST",
        path="/sep38/quote",
        subject="GTEST",
        idempotency_key="ttl-key",
        fingerprint=fp1,
    )
    assert hit is not None
    assert hit.status_code == 201
    assert hit.headers.get("x-idempotency-replayed") == "true"
    assert json.loads(hit.body.decode("utf-8")) == {"id": "q-1"}

    # Force expiry with a tiny TTL
    time.sleep(0.02)
    expired = idempotency.lookup_idempotent_response(
        method="POST",
        path="/sep38/quote",
        subject="GTEST",
        idempotency_key="ttl-key",
        fingerprint=fp1,
        ttl_seconds=0.005,
    )
    assert expired is None
    assert idempotency.get_idempotency_store_size() == 0


def test_cors_allows_idempotency_key_and_exposes_replayed_header():
    origin = "https://demo-wallet.stellar.org"
    preflight = client.options(
        "/sep24/transactions/deposit/interactive",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Authorization, Content-Type, Idempotency-Key",
        },
    )
    assert preflight.status_code == 200
    assert "idempotency-key" in preflight.headers.get("access-control-allow-headers", "").lower()

    _, auth_headers = _get_sep10_auth()
    key = "cors-replay-check-001"
    headers = {**auth_headers, "Origin": origin, "Idempotency-Key": key}

    first = client.post(
        "/sep24/transactions/deposit/interactive",
        json={"asset_code": "USDC", "amount": "20"},
        headers=headers,
    )
    assert first.status_code == 200

    second = client.post(
        "/sep24/transactions/deposit/interactive",
        json={"asset_code": "USDC", "amount": "20"},
        headers=headers,
    )
    assert second.status_code == 200
    assert second.headers.get("x-idempotency-replayed") == "true"
    assert (
        "x-idempotency-replayed"
        in second.headers.get("access-control-expose-headers", "").lower()
    )
