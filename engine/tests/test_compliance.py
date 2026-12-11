import pytest
from fastapi.testclient import TestClient

from app import idempotency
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


def test_compliance_baseline_clean_sandbox_passes_all_checks():
    res = client.get("/admin/compliance")
    assert res.status_code == 200

    data = res.json()
    assert data["overall_status"] == "pass"
    assert data["score_pct"] == 100.0
    assert data["failed"] == 0
    assert data["warned"] == 0
    assert data["passed"] == data["total_checks"]
    assert data["total_checks"] >= 8
    assert data["chaos_active"] is False
    assert data["duration_ms"] >= 0.0
    assert data["checked_at"].endswith("Z")

    checks_by_id = {check["id"]: check for check in data["checks"]}
    expected_ids = {
        "sep1_stellar_toml",
        "sep10_challenge_issuance",
        "sep10_invalid_account_rejection",
        "sep10_protected_writes",
        "sep24_info_capabilities",
        "sep38_info_assets",
        "sep38_prices_quotes",
        "ops_idempotency_readiness",
        "ops_chaos_state",
    }
    assert expected_ids.issubset(checks_by_id.keys())

    for check in data["checks"]:
        assert check["status"] == "pass"
        assert check["latency_ms"] >= 0.0
        assert check["title"]
        assert check["detail"]
        assert check["spec_ref"]

    assert {check["sep"] for check in data["checks"]} == {
        "SEP-1",
        "SEP-10",
        "SEP-24",
        "SEP-38",
        "OPS",
    }


def test_compliance_audit_does_not_pollute_traffic_or_summary_metrics():
    # Baseline empty state
    audit_res = client.get("/admin/compliance")
    assert audit_res.status_code == 200
    assert audit_res.json()["overall_status"] == "pass"

    assert client.get("/admin/traffic").json()["count"] == 0
    assert client.get("/admin/summary").json()["total_requests"] == 0

    # Generate 2 real requests, then run compliance again and confirm counts remain unchanged
    assert client.get("/sep24/info").status_code == 200
    assert client.get("/sep38/info").status_code == 200
    before_summary = client.get("/admin/summary").json()
    assert before_summary["total_requests"] == 2

    second_audit = client.get("/admin/compliance")
    assert second_audit.status_code == 200
    assert second_audit.json()["overall_status"] == "pass"

    after_traffic = client.get("/admin/traffic").json()
    after_summary = client.get("/admin/summary").json()
    assert after_traffic["count"] == 2
    assert after_summary["total_requests"] == 2
    assert after_summary["by_protocol"]["sep24"] == 1
    assert after_summary["by_protocol"]["sep38"] == 1


def test_compliance_detects_chaos_503_fault_and_recovers_after_reset():
    client.put(
        "/admin/chaos",
        json={
            "enabled": True,
            "target_prefix": "/sep24",
            "error_rate": 1.0,
            "error_status": 503,
            "error_message": "Simulated SEP-24 compliance outage",
        },
    )

    faulted = client.get("/admin/compliance")
    assert faulted.status_code == 200
    data = faulted.json()
    assert data["chaos_active"] is True
    assert data["overall_status"] == "fail"
    assert data["failed"] >= 1
    assert data["warned"] == 1
    assert data["score_pct"] < 100.0

    checks_by_id = {check["id"]: check for check in data["checks"]}
    assert checks_by_id["sep24_info_capabilities"]["status"] == "fail"
    assert "503" in checks_by_id["sep24_info_capabilities"]["detail"]
    assert checks_by_id["ops_chaos_state"]["status"] == "warn"
    assert "/sep24" in checks_by_id["ops_chaos_state"]["detail"]

    # Internal chaos-affected compliance probes still must not pollute /admin/traffic
    assert client.get("/admin/traffic").json()["count"] == 0
    assert client.get("/admin/summary").json()["total_requests"] == 0

    # Reset chaos and confirm compliance returns to clean 100% pass
    client.post("/admin/chaos/reset")
    recovered = client.get("/admin/compliance")
    assert recovered.status_code == 200
    rec_data = recovered.json()
    assert rec_data["chaos_active"] is False
    assert rec_data["overall_status"] == "pass"
    assert rec_data["failed"] == 0
    assert rec_data["warned"] == 0
    assert rec_data["score_pct"] == 100.0


def test_compliance_detects_corrupt_json_chaos_on_sep38_and_warns_on_latency_only_chaos():
    # 1. Corrupt JSON on /sep38 fails SEP-38 JSON checks
    client.put(
        "/admin/chaos",
        json={
            "enabled": True,
            "target_prefix": "/sep38",
            "corrupt_json": True,
        },
    )
    corrupt_data = client.get("/admin/compliance").json()
    assert corrupt_data["chaos_active"] is True
    assert corrupt_data["overall_status"] == "fail"
    checks_by_id = {check["id"]: check for check in corrupt_data["checks"]}
    assert checks_by_id["sep38_info_assets"]["status"] == "fail"
    assert checks_by_id["sep38_prices_quotes"]["status"] == "fail"
    assert checks_by_id["ops_chaos_state"]["status"] == "warn"

    # 2. Latency-only chaos keeps protocol checks passing but flags overall status as warn
    client.put(
        "/admin/chaos",
        json={
            "enabled": True,
            "target_prefix": "/sep24",
            "latency_ms": 10,
            "error_rate": 0.0,
            "corrupt_json": False,
        },
    )
    warn_data = client.get("/admin/compliance").json()
    assert warn_data["chaos_active"] is True
    assert warn_data["failed"] == 0
    assert warn_data["warned"] == 1
    assert warn_data["overall_status"] == "warn"
    assert 0.0 < warn_data["score_pct"] < 100.0
    warn_checks = {check["id"]: check for check in warn_data["checks"]}
    assert warn_checks["sep24_info_capabilities"]["status"] == "pass"
    assert warn_checks["ops_chaos_state"]["status"] == "warn"
