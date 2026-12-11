import inspect
import logging
import time
from typing import Any

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.chaos import chaos_middleware, router as chaos_router
from app.compliance import router as compliance_router
from app.config import get_anchor_keypair, get_settings
from app.db import check_database_connection, get_db
from app.inspector import router as inspector_router, traffic_inspector_middleware
from app.sep1 import router as sep1_router
from app.sep10 import router as sep10_router
from app.sep12 import router as sep12_router
from app.sep24 import router as sep24_router
from app.sep38 import router as sep38_router
from app.tracing import RequestTracingMiddleware
from app.webhooks import router as webhooks_router

def _infer_stellar_network(passphrase: str) -> str:
    lowered = passphrase.lower()
    if "public global" in lowered:
        return "mainnet"
    if "future network" in lowered:
        return "futurenet"
    return "testnet"


def create_app() -> FastAPI:
    settings = get_settings()
    fastapi_kwargs: dict[str, Any] = {
        "title": "SEPBox Anchor Engine",
        "version": "0.5.0",
        "description": "Local-first Stellar SEP Anchor & Chaos Testing Engine",
    }
    if "telemetry" in inspect.signature(FastAPI.__init__).parameters:
        fastapi_kwargs["telemetry"] = {"tracing": False, "logs": False}

    application = FastAPI(**fastapi_kwargs)

    # Middleware executes outermost-first (last registered wraps outermost):
    # RequestTracing -> CORS -> Traffic Inspector -> Chaos -> Route
    application.middleware("http")(chaos_middleware)
    application.middleware("http")(traffic_inspector_middleware)

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["*"],
        allow_headers=["Authorization", "Content-Type", "X-Request-ID", "Idempotency-Key"],
        allow_private_network=True,
        expose_headers=["X-Request-ID", "X-SEPBox-Chaos-Injected", "X-Idempotency-Replayed"],
    )
    application.add_middleware(RequestTracingMiddleware)

    application.include_router(sep1_router)
    application.include_router(sep10_router)
    application.include_router(sep12_router)
    application.include_router(sep24_router)
    application.include_router(sep38_router)
    application.include_router(chaos_router)
    application.include_router(compliance_router)
    application.include_router(webhooks_router)
    application.include_router(inspector_router)

    @application.get("/health")
    def health_check() -> dict[str, str]:
        current_settings = get_settings()
        keypair = get_anchor_keypair()

        try:
            db_ok = check_database_connection()
        except Exception as exc:
            raise HTTPException(
                status_code=503,
                detail=f"Database unreachable: {exc}",
            ) from exc

        if not db_ok:
            raise HTTPException(status_code=503, detail="Database health query failed")

        return {
            "status": "ok",
            "database": "connected",
            "home_domain": current_settings.anchor_home_domain,
            "stellar_network": current_settings.stellar_network_passphrase,
            "anchor_signing_public_key": keypair.public_key,
        }

    @application.get("/ready")
    def readiness_check(db: Session = Depends(get_db)) -> JSONResponse:
        started = time.perf_counter()
        try:
            result = db.execute(text("SELECT 1")).scalar()
            if result != 1:
                raise RuntimeError(f"Unexpected SELECT 1 result: {result!r}")
        except Exception as exc:
            logging.getLogger("sepbox.main").error(
                "Readiness check failed: database unreachable: %s", exc
            )
            return JSONResponse(
                status_code=503,
                content={
                    "status": "not_ready",
                    "checks": {
                        "database": {
                            "status": "error",
                            "detail": "database_unreachable",
                        }
                    },
                    "service": "sepbox-engine",
                },
            )

        latency_ms = round((time.perf_counter() - started) * 1000.0, 2)
        return JSONResponse(
            status_code=200,
            content={
                "status": "ready",
                "checks": {
                    "database": {
                        "status": "ok",
                        "latency_ms": latency_ms,
                    }
                },
                "service": "sepbox-engine",
            },
        )

    @application.get("/admin/info", tags=["Admin"])
    def admin_info() -> dict[str, object]:
        current_settings = get_settings()
        return {
            "service": "sepbox-engine",
            "version": "0.1.0",
            "network_passphrase": current_settings.stellar_network_passphrase,
            "supported_seps": ["SEP-1", "SEP-10", "SEP-12", "SEP-24", "SEP-38"],
            "soroban_vault": {
                "network": _infer_stellar_network(current_settings.stellar_network_passphrase),
                "contract_id": current_settings.soroban_contract_id,
            },
            "cors_origins": current_settings.cors_origins,
        }

    return application


app = create_app()