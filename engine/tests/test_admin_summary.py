import pytest
from fastapi.testclient import TestClient
from stellar_sdk import Keypair, TransactionEnvelope

from app import idempotency, inspector
from app.config import get_anchor_keypair, get_settings
from app.main import app

client = TestClient(app)


@pytest.fixture(autouse=True)
def reset_state():
    client.post("/admin/chaos/reset")
    client.delete("/admin/traffic")
    idempotency.clear_idempotency_store()
    yield
    client.post("/admin/chaos/reset")
    client.delete("/admin/traffic")
    idempotency.clear_idempotency_store()


def _get_sep10_auth_headers() -> dict[str, str]:
    kp = Keypair.random()
    settings = get_settings()
    challenge_xdr = client.get("/auth", params={"account": kp.public_key}).json()["transaction"]
    tx = TransactionEnvelope.from_xdr(challenge_xdr, settings.stellar_network_passphrase)
    tx.sign(kp)
    token = client.post("/auth", json={"transaction": tx.to_xdr()}).json()["token"]
    return {"Authorization": f"Bearer {token}"}


def test_admin_summary_empty_state_returns_zeroed_metrics_without_side_effects():
    res = client.get("/admin/summary")
    assert res.status_code == 200

    data = res.json()
    assert data["total_requests"] == 0
    assert data["buffer_capacity"] == inspector.BUFFER_CAPACITY
    assert data["by_protocol"] == {
        "sep1": 0,
        "sep10": 0,
        "sep12": 0,
        "sep24": 0,
        "sep38": 0,
        "admin": 0,
        "other": 0,
    }
    assert data["status_buckets"] == {"2xx": 0, "4xx": 0, "5xx": 0}
    assert data["error_rate_pct"] == 0.0
    assert data["latency_ms"] == {"avg": 0.0, "p50": 0.0, "p95": 0.0, "max": 0.0}
    assert data["idempotency"] == {"cached_keys": 0, "replayed_responses": 0}
    assert data["chaos"] == {
        "enabled": False,
        "target_prefix": "/sep",
        "injected_in_buffer": 0,
        "injected_errors": 0,
        "injected_delays": 0,
    }
    assert data["replayed_requests"] == 0

    # Calling /admin/summary must not pollute the traffic buffer
    second = client.get("/admin/summary")
    assert second.status_code == 200
    assert second.json()["total_requests"] == 0
    assert client.get("/admin/traffic").json()["count"] == 0


def test_admin_summary_mixed_sep_traffic_errors_and_latency_stats():
    kp = Keypair.random()

    # SEP-1 (2xx)
    sep1_res = client.get("/.well-known/stellar.toml")
    assert sep1_res.status_code == 200

    # SEP-10 valid (2xx) and invalid (4xx)
    sep10_ok = client.get("/auth", params={"account": kp.public_key})
    assert sep10_ok.status_code == 200
    sep10_bad = client.get("/auth", params={"account": "INVALID_ACCOUNT"})
    assert sep10_bad.status_code == 400

    # SEP-24 (2xx), SEP-38 (2xx), other (2xx)
    assert client.get("/sep24/info").status_code == 200
    assert client.get("/sep38/info").status_code == 200
    assert client.get("/health").status_code == 200

    # Inject a 503 chaos fault on /sep24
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
    sep24_err = client.get("/sep24/info")
    assert sep24_err.status_code == 503

    summary_res = client.get("/admin/summary")
    assert summary_res.status_code == 200
    data = summary_res.json()

    assert data["total_requests"] == 7
    assert data["by_protocol"] == {
        "sep1": 1,
        "sep10": 2,
        "sep12": 0,
        "sep24": 2,
        "sep38": 1,
        "admin": 0,
        "other": 1,
    }
    assert data["status_buckets"] == {"2xx": 5, "4xx": 1, "5xx": 1}
    assert data["error_rate_pct"] == 28.57
    assert data["chaos"] == {
        "enabled": True,
        "target_prefix": "/sep24",
        "injected_in_buffer": 1,
        "injected_errors": 1,
        "injected_delays": 0,
    }
    assert data["idempotency"] == {"cached_keys": 0, "replayed_responses": 0}
    assert data["replayed_requests"] == 0

    events = client.get("/admin/traffic", params={"limit": 50}).json()["events"]
    assert len(events) == 7
    durations = sorted(float(evt["duration_ms"]) for evt in events)
    latency = data["latency_ms"]
    assert latency["avg"] == round(sum(durations) / len(durations), 2)
    assert latency["p50"] == inspector._compute_percentile(durations, 50.0)
    assert latency["p95"] == inspector._compute_percentile(durations, 95.0)
    assert latency["max"] == round(durations[-1], 2)
    assert 0.0 <= latency["p50"] <= latency["p95"] <= latency["max"]


def test_admin_summary_exact_latency_percentiles_and_protocol_classification():
    samples = [
        ("/auth", 200, 10.0),
        ("/sep12/customer", 200, 20.0),
        ("/sep24/info", 404, 30.0),
        ("/sep38/price", 503, 40.0),
        ("/admin/overview", 200, 100.0),
    ]
    with inspector._lock:
        for idx, (path, status_code, duration_ms) in enumerate(samples):
            inspector._buffer.appendleft(
                {
                    "id": f"synthetic-{idx}",
                    "request_id": f"req-{idx}",
                    "timestamp": "2026-12-10T00:00:00.000000Z",
                    "method": "GET",
                    "path": path,
                    "query": "",
                    "status_code": status_code,
                    "duration_ms": duration_ms,
                    "content_type": "application/json",
                    "chaos_injected": status_code == 503,
                    "idempotency_key": None,
                    "idempotency_replayed": False,
                }
            )

    res = client.get("/admin/summary")
    assert res.status_code == 200
    data = res.json()

    assert data["total_requests"] == 5
    assert data["by_protocol"] == {
        "sep1": 0,
        "sep10": 1,
        "sep12": 1,
        "sep24": 1,
        "sep38": 1,
        "admin": 1,
        "other": 0,
    }
    assert data["status_buckets"] == {"2xx": 3, "4xx": 1, "5xx": 1}
    assert data["error_rate_pct"] == 40.0
    assert data["latency_ms"] == {
        "avg": 40.0,
        "p50": 30.0,
        "p95": 88.0,
        "max": 100.0,
    }
    assert data["chaos"]["injected_in_buffer"] == 1

    # Boundary checks against false prefix collisions
    assert inspector._classify_protocol("/.well-known/stellar.toml") == "sep1"
    assert inspector._classify_protocol("/authorize") == "other"
    assert inspector._classify_protocol("/sep240/info") == "other"
    assert inspector._classify_protocol("/health") == "other"


def test_admin_summary_tracks_idempotency_cache_and_replayed_hits():
    auth_headers = _get_sep10_auth_headers()
    client.delete("/admin/traffic")

    usdc = f"stellar:USDC:{get_anchor_keypair().public_key}"
    dep_key = "summary-idem-dep-001"
    dep_payload = {"asset_code": "USDC", "amount": "100"}

    # 1. Initial SEP-24 deposit stores key (cache miss)
    first = client.post(
        "/sep24/transactions/deposit/interactive",
        json=dep_payload,
        headers={**auth_headers, "Idempotency-Key": dep_key},
    )
    assert first.status_code == 200
    assert "x-idempotency-replayed" not in first.headers

    after_first = client.get("/admin/summary").json()
    assert after_first["total_requests"] == 1
    assert after_first["by_protocol"]["sep24"] == 1
    assert after_first["idempotency"] == {"cached_keys": 1, "replayed_responses": 0}

    # 2. Retry with same key and payload hits idempotency cache
    retry = client.post(
        "/sep24/transactions/deposit/interactive",
        json=dep_payload,
        headers={**auth_headers, "Idempotency-Key": dep_key},
    )
    assert retry.status_code == 200
    assert retry.headers.get("x-idempotency-replayed") == "true"

    after_retry = client.get("/admin/summary").json()
    assert after_retry["total_requests"] == 2
    assert after_retry["status_buckets"] == {"2xx": 2, "4xx": 0, "5xx": 0}
    assert after_retry["error_rate_pct"] == 0.0
    assert after_retry["idempotency"] == {"cached_keys": 1, "replayed_responses": 1}

    # 3. Conflict (409) counts as 4xx error and does not increment replayed_responses
    conflict = client.post(
        "/sep24/transactions/deposit/interactive",
        json={"asset_code": "USDC", "amount": "250"},
        headers={**auth_headers, "Idempotency-Key": dep_key},
    )
    assert conflict.status_code == 409

    # 4. Separate SEP-38 quote key + retry
    quote_key = "summary-idem-quote-001"
    quote_payload = {
        "context": "sep24",
        "sell_asset": "iso4217:USD",
        "buy_asset": usdc,
        "sell_amount": "100",
    }
    q_first = client.post(
        "/sep38/quote",
        json=quote_payload,
        headers={**auth_headers, "Idempotency-Key": quote_key},
    )
    assert q_first.status_code == 201
    q_retry = client.post(
        "/sep38/quote",
        json=quote_payload,
        headers={**auth_headers, "Idempotency-Key": quote_key},
    )
    assert q_retry.status_code == 201
    assert q_retry.headers.get("x-idempotency-replayed") == "true"

    final = client.get("/admin/summary").json()
    assert final["total_requests"] == 5
    assert final["by_protocol"]["sep24"] == 3
    assert final["by_protocol"]["sep38"] == 2
    assert final["status_buckets"] == {"2xx": 4, "4xx": 1, "5xx": 0}
    assert final["error_rate_pct"] == 20.0
    assert final["idempotency"] == {"cached_keys": 2, "replayed_responses": 2}


def test_admin_summary_reflects_traffic_replay_executions():
    res1 = client.get("/sep24/info", headers={"X-Request-ID": "summary-replay-1"})
    res2 = client.get("/sep38/info", headers={"X-Request-ID": "summary-replay-2"})
    assert res1.status_code == 200
    assert res2.status_code == 200

    before = client.get("/admin/summary").json()
    assert before["total_requests"] == 2
    assert before["replayed_requests"] == 0

    # Replay first captured request cleanly
    replay1 = client.post("/admin/traffic/summary-replay-1/replay")
    assert replay1.status_code == 200
    assert replay1.json()["status_code"] == 200

    after_first_replay = client.get("/admin/summary").json()
    assert after_first_replay["total_requests"] == 3
    assert after_first_replay["by_protocol"]["sep24"] == 2
    assert after_first_replay["by_protocol"]["sep38"] == 1
    assert after_first_replay["status_buckets"] == {"2xx": 3, "4xx": 0, "5xx": 0}
    assert after_first_replay["error_rate_pct"] == 0.0
    assert after_first_replay["replayed_requests"] == 1

    # Replay second captured request under active chaos 503
    client.put(
        "/admin/chaos",
        json={
            "enabled": True,
            "target_prefix": "/sep38",
            "error_rate": 1.0,
            "error_status": 503,
            "error_message": "Replay summary chaos 503",
        },
    )
    replay2 = client.post("/admin/traffic/summary-replay-2/replay")
    assert replay2.status_code == 200
    assert replay2.json()["status_code"] == 503

    after_second_replay = client.get("/admin/summary").json()
    assert after_second_replay["total_requests"] == 4
    assert after_second_replay["by_protocol"]["sep24"] == 2
    assert after_second_replay["by_protocol"]["sep38"] == 2
    assert after_second_replay["status_buckets"] == {"2xx": 3, "4xx": 0, "5xx": 1}
    assert after_second_replay["error_rate_pct"] == 25.0
    assert after_second_replay["replayed_requests"] == 2
    assert after_second_replay["chaos"]["enabled"] is True
    assert after_second_replay["chaos"]["injected_in_buffer"] == 1
    assert after_second_replay["chaos"]["injected_errors"] == 1

    # Clearing traffic resets captured counts and replayed_requests cleanly
    client.delete("/admin/traffic")
    cleared = client.get("/admin/summary").json()
    assert cleared["total_requests"] == 0
    assert cleared["replayed_requests"] == 0
    assert cleared["chaos"]["injected_in_buffer"] == 0
