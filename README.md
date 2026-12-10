# SEPBox

[![CI](https://github.com/sepbox-dev/sepbox/actions/workflows/ci.yml/badge.svg)](https://github.com/sepbox-dev/sepbox/actions/workflows/ci.yml) [![Live Demo](https://img.shields.io/badge/Live_Demo-sepbox.vercel.app-10B981.svg)](https://sepbox.vercel.app) [![Stellar Testnet](https://img.shields.io/badge/Stellar_Testnet-anchor__vault-C85228.svg)](https://stellar.expert/explorer/testnet/contract/CDZ6RWOXAOBBUWHH2PPRJ3USN7TD4S2JEY7LUOZIZEV34MMAAOTRZWSK) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

![SEPBox Inspector Workbench](docs/assets/inspector-workbench.png)

**Local Stellar Anchor & Soroban Settlement Sandbox — deterministic SEP-1/10/12/24/38 engine, chaos fault injector, HMAC webhook replay console, and Soroban settlement vault.**

- **Live Inspector Demo:** [`https://sepbox.vercel.app`](https://sepbox.vercel.app) *(opens with the offline quickstart banner and one-click Preview Mode for sample SEP traffic — zero local setup)*
- **Soroban Testnet Vault (`anchor_vault`):** [`CDZ6RWOXAOBBUWHH2PPRJ3USN7TD4S2JEY7LUOZIZEV34MMAAOTRZWSK`](https://stellar.expert/explorer/testnet/contract/CDZ6RWOXAOBBUWHH2PPRJ3USN7TD4S2JEY7LUOZIZEV34MMAAOTRZWSK) · [Contract Spec](contracts/README.md)
- **Contributing:** See [`CONTRIBUTING.md`](CONTRIBUTING.md) and [open issues](https://github.com/sepbox-dev/sepbox/issues?q=is%3Aissue+is%3Aopen)

### Architecture

| Component | Stack | Role |
| :--- | :--- | :--- |
| [`engine/`](engine) | Python 3.12, FastAPI, SQLAlchemy 2, Alembic, `stellar-sdk`, PyJWT | Deterministic SEP-1/10/12/24/38 endpoints, PostgreSQL `SELECT ... FOR UPDATE` state machines, route-scoped chaos middleware, traffic request replay, and HMAC-SHA256 webhook replay. |
| [`contracts/`](contracts) | Rust, `soroban-sdk 29.0.1`, `stellar-cli` | `anchor_vault` Soroban smart contract enforcing `tx_id` idempotency, SAC token custody, role separation, fee sweeps, and emergency pause. |
| [`inspector/`](inspector) | Next.js 16, React 19, TypeScript, Tailwind CSS v4 | 3-pane debugging workbench for live/preview traffic inspection, one-click request replay, SEP-10 JWT & Stellar entity extraction, cURL export, chaos controls, and webhook replay. |

### 60-Second Local Quickstart

```bash
git clone https://github.com/sepbox-dev/sepbox.git && cd sepbox
cp .env.example .env
docker compose up --build
```

Run the test suites:

```bash
docker compose exec engine pytest -v              # FastAPI SEP engine + PostgreSQL tests
cd contracts && cargo test --verbose             # Soroban anchor_vault unit tests
cd inspector && npm run typecheck && npm run build # Next.js workbench typecheck & build
```

Ready to contribute? Read [`CONTRIBUTING.md`](CONTRIBUTING.md) for branch conventions, local setup, and open issue guidelines.

---

## Why SEPBox Exists

- **Deterministic SEP Protocol Stack:** Test `SEP-1` discovery, `SEP-10` Ed25519 challenge auth, `SEP-12` KYC, `SEP-24` interactive deposits/withdrawals, and `SEP-38` fixed-precision `Decimal` quotes locally against PostgreSQL `SELECT ... FOR UPDATE` state machines instead of flaky public test anchors.
- **Reproducible Chaos Fault Injection:** Inject route-scoped latency spikes (`0–5000ms`), HTTP outages (`429`, `500`, `502`, `503`, `504`), or truncated JSON payloads on any `/sep*` or `/auth` prefix while keeping `/health`, `/ready`, and `/admin/*` isolated.
- **HMAC-SHA256 Webhook Replay:** Capture signed `sep24.transaction.updated` deliveries (`X-SEPBox-Signature: t=...,v1=<hmac_sha256>`), inspect receiver responses, and replay deliveries in one click.
- **Verified Soroban Vault Settlement:** Pair off-chain anchor state transitions with `anchor_vault`, an on-chain Soroban smart contract enforcing `tx_id` idempotency, SAC token custody, operator rotation, and an emergency pause circuit breaker.

---

## Live Stellar Testnet Deployment

The Soroban `anchor_vault` settlement contract is deployed, initialized, funded, and settlement-verified on **Stellar Testnet**:

| Resource | Value |
| :--- | :--- |
| **Contract ID** | [`CDZ6RWOXAOBBUWHH2PPRJ3USN7TD4S2JEY7LUOZIZEV34MMAAOTRZWSK`](https://stellar.expert/explorer/testnet/contract/CDZ6RWOXAOBBUWHH2PPRJ3USN7TD4S2JEY7LUOZIZEV34MMAAOTRZWSK) |
| **Stellar Lab Inspector** | [Inspect Contract on Stellar Lab](https://lab.stellar.org/r/testnet/contract/CDZ6RWOXAOBBUWHH2PPRJ3USN7TD4S2JEY7LUOZIZEV34MMAAOTRZWSK) |
| **WASM Hash** | `49332ee2d3a1b08b88c70b0217be80f0fd2a53b467cdb340e0dd0bc7632971d2` |
| **SAC Liquidity Asset** | Native XLM SAC (`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`) |
| **Verified On-Chain Calls** | [`deploy`](https://stellar.expert/explorer/testnet/tx/8e470eb6170b500409d628370122034f100ab948bc7656f32d82da1c2e0e4eff) · [`initialize`](https://stellar.expert/explorer/testnet/tx/d9e98887a3d723cdb5f182cf486268127a37789a7dc0ecee286e7d879b191c98) · [`fund_vault` (50 XLM)](https://stellar.expert/explorer/testnet/tx/5579ff9e122f45115fa2d260946252aa7d3a0012803b0664e78788455b0cbbd9) · `settle_deposit` (10 XLM + `tx_id` idempotency verified) |

---

## Quickstart

### Option A — Hosted Preview Mode vs. Local Engine (No Docker)

Open [`https://sepbox.vercel.app`](https://sepbox.vercel.app) directly, or run the Inspector UI locally (Node.js `24+`):

```bash
cd inspector
npm install
npm run dev
```

On load, the workbench probes `GET /admin/info` on `NEXT_PUBLIC_ENGINE_URL` (default `http://localhost:8000`). When no local engine is reachable:

- The header displays **`ENGINE OFFLINE`** and shows the dismissible offline quickstart banner with the target engine URL, a copyable `docker compose up --build` command, **`Retry`**, and **`Load Sample SEP Traffic (Preview Mode)`**.
- Entering **Preview Mode** (**`Preview Data (Engine Offline)`**) loads seeded `SEP-10`, `SEP-24`, and `SEP-38` traffic (plus sample webhook records) and computes live **Telemetry Strip** metrics client-side so visitors can inspect headers, payloads, decoded SEP-10 JWTs, Stellar entities, and one-click **Copy cURL** exports without running Docker.
- Live-only actions — **Probe**, traffic **Replay**, clearing traffic, **Chaos** rule mutations, and **Webhook** mutations/replay — remain safely disabled with tooltips until a local engine is connected.
- While offline, the workbench polls engine reachability in the background and automatically exits Preview Mode into **`LIVE ENGINE`** once a local engine starts.

### Option B — Full Stack (Docker Compose)

Boot PostgreSQL 16, the FastAPI anchor engine, and the Next.js Inspector Workbench together:

```bash
git clone https://github.com/sepbox-dev/sepbox.git
cd sepbox
cp .env.example .env
docker compose up --build
```

- PostgreSQL 16 starts with readiness checks, Alembic applies migrations (`0001`–`0003`) on startup, and the engine exposes `GET /ready` (database readiness check) and `GET /admin/info` (service metadata, supported SEPs, and Soroban `anchor_vault` contract ID).
- **Anchor Engine API:** `http://localhost:8000` (OpenAPI docs at `http://localhost:8000/docs`)
- **Inspector Workbench:** `http://localhost:3000` (switches automatically from `ENGINE OFFLINE` / Preview Mode to `LIVE ENGINE` when the engine responds)

Run the end-to-end cryptographic demo flow (`SEP-1` -> `SEP-10` -> `SEP-12` -> `SEP-38` -> `SEP-24`) inside the running engine container:

```bash
docker compose cp scripts/demo_flow.py engine:/tmp/demo_flow.py

# Standard human-readable run:
docker compose exec engine python /tmp/demo_flow.py

# Structured JSON output for CI smoke tests:
docker compose exec engine python /tmp/demo_flow.py --json

# Deposit-only lifecycle (skips withdrawal):
docker compose exec engine python /tmp/demo_flow.py --skip-withdraw
```

#### Testing with Stellar Demo Wallet

Point a local [Stellar Demo Wallet](https://github.com/stellar/stellar-demo-wallet) instance (e.g. `http://localhost:3001`) at `http://localhost:8000/.well-known/stellar.toml`. SEPBox's `CORSMiddleware` allows `http://localhost:3000`, `http://127.0.0.1:3000`, `http://localhost:3001`, and `https://demo-wallet.stellar.org` by default (configurable via `SEPBOX_CORS_ORIGINS`), permits `Idempotency-Key` and `X-Request-ID`, and exposes `X-Request-ID`, `X-SEPBox-Chaos-Injected`, and `X-Idempotency-Replayed`.

---

## Architecture

```mermaid
flowchart LR
    Client[Wallet / Demo Client] -->|SEP-1 / 10 / 12 / 24 / 38| Middleware[FastAPI Traffic & Chaos Middleware]
    Middleware --> Engine[SEPBox Anchor Engine :8000]
    Engine --> Postgres[(PostgreSQL 16 + Alembic)]
    Engine -->|HMAC-SHA256 Signed Events| WebhookTarget[Wallet Webhook Receiver]
    Inspector[Next.js Inspector Workbench :3000] -->|Control & Telemetry API| Engine
    Engine -.->|On-Chain Settlement Spec| Vault[Soroban anchor_vault Contract]
```

### Monorepo Layout

| Directory | Stack | Responsibility |
| :--- | :--- | :--- |
| `engine/` | Python 3.12, FastAPI, SQLAlchemy 2, Alembic, `stellar-sdk`, PyJWT | Real SEP-1/10/12/24/38 endpoints, row-locked state machines, chaos middleware, HMAC-SHA256 webhook dispatcher, traffic ring buffer, and in-process request replay. |
| `contracts/` | Rust, `soroban-sdk 29.0.1`, `stellar-cli` | `anchor_vault` smart contract handling SAC token liquidity, `tx_id` idempotent deposit/withdrawal settlement, operator rotation, and pause circuit breaker. |
| `inspector/` | Next.js 16, React 19, TypeScript, Tailwind CSS v4 | 3-pane master-detail developer workbench for live/preview traffic inspection, request replay, cURL export, chaos fault control, and webhook delivery replay. |
| `scripts/` | Python (`httpx`, `stellar-sdk`) | End-to-end cryptographic protocol runner (`demo_flow.py`) exercising the full anchor lifecycle against a running engine. |

### Inspector Workbench Highlights

Built on a high-density dark workbench system ([`inspector/DESIGN.md`](inspector/DESIGN.md)) using Radix UI primitives, `Geist`, and `JetBrains Mono` (`tabular-nums`):

- **44px Telemetry Header & Sandbox Telemetry Strip:** `LIVE ENGINE` / `ENGINE OFFLINE` / `Preview Data (Engine Offline)` status badge, clickable Soroban Testnet Vault pill (sourced from `GET /admin/info` with Stellar Expert link), `Probe` modal, `?` shortcuts dialog, and a compact single-row **Telemetry Strip** (`GET /admin/summary`) surfacing **Requests** (total + SEP protocol breakdown), **Errors** (`error_rate_pct` + `2xx`/`4xx`/`5xx` buckets), **Latency** (`p50 / p95 ms` + `avg`/`max`), **Idempotency** cache hits, and **Replays** — computed client-side in Preview Mode when offline on Vercel.
- **3-Pane Master-Detail Layout & Power Tools:** Flush `40px` sub-headers across the left `Chaos | Webhooks` control bay, center `32px` Vercel-Logs-style traffic stream, and right `Overview | Headers | Body | cURL` inspector featuring:
  - **Replay Diff & Latency Delta:** One-click **Replay** displays an inline **Replay Result** panel comparing original vs. replayed status codes, millisecond latency deltas (`+/- ms`), `CHAOS` / `Idempotent Cache Hit` badges, and a **Replayed Body / Diff Lines** toggle with line-level `+` / `-` response diffs.
  - **One-Click Copy as cURL:** Adjacent **Copy cURL** button (and `c` shortcut) generates a POSIX-safe single-quoted `curl -X <METHOD>` command with resolved URL, sanitized request headers (skipping hop-by-hop/auto headers such as `host`, `content-length`, and `connection`), and `--data-raw '...'` payloads—available in both Live Mode and Preview Mode with a 1.5s `Copied` confirmation.
- **Keyboard-First Navigation:** `j` / `k` to step through requests, `/` to focus search, `c` to copy cURL, `r` to refresh, `P` to pause/resume polling, `Esc` to clear selection, and `?` for shortcuts.

### Protocol & Control Plane Matrix

| Surface | Endpoints | Highlights |
| :--- | :--- | :--- |
| **SEP-1 Discovery** | `GET /.well-known/stellar.toml` | Dynamically serves network passphrase, anchor Ed25519 signing key, CORS header, and `USDC` / `XLM` asset metadata. |
| **SEP-10 Web Auth** | `GET /auth`, `POST /auth` | Real `stellar-sdk` challenge XDR generation, client Ed25519 signature verification, memo support, JSON & form-encoded submission, and HS256 JWT issuance. |
| **SEP-12 KYC** | `GET / PUT /sep12/customer`, `DELETE /sep12/customer/{account}` | JWT-scoped customer profiles persisted in PostgreSQL (`NEEDS_INFO` -> `ACCEPTED`) with cross-account isolation. |
| **SEP-38 FX Quotes** | `GET /sep38/info`, `/prices`, `/price`, `POST / GET /sep38/quote` | Fixed-precision `Decimal` math (7 Stellar decimal places, zero float drift) across `USD`, `NGN`, `USDC`, and `XLM` with expiring firm quotes and `Idempotency-Key` retry protection. |
| **SEP-24 Interactive** | `GET /sep24/info`, `POST /sep24/transactions/{deposit,withdraw}/interactive`, `GET /transaction(s)`, `POST /transactions/{id}/advance` | Deterministic deposit and withdrawal state machines protected by PostgreSQL `SELECT ... FOR UPDATE` row locking, linked `SEP-38` quotes, and `Idempotency-Key` deduplication. |
| **Chaos Engine** | `GET / PUT /admin/chaos`, `POST /admin/chaos/reset` | Inject configurable latency, HTTP status failures (`429`/`500`/`502`/`503`/`504`), or truncated JSON on any route prefix while keeping `/health`, `/ready`, and `/admin/*` protected. |
| **Signed Webhooks** | `GET / POST / DELETE /admin/webhooks`, `GET /deliveries`, `POST /deliveries/{id}/replay` | Dispatches `sep24.transaction.updated` events signed with timestamped `X-SEPBox-Signature: t=...,v1=<hmac_sha256>`, persisted to PostgreSQL with one-click replay. |
| **Telemetry & Replay** | `GET /health`, `GET /ready`, `GET /admin/info`, `GET /admin/summary`, `GET / DELETE /admin/traffic`, `POST /admin/traffic/{request_id}/replay`, `GET /admin/overview` | Readiness probe, Soroban vault/SEP metadata, read-only traffic/latency/idempotency summary telemetry, 200-request ring buffer, safe in-process request replay, and aggregate anchor counters. |

### Idempotency-Key Safety

Write endpoints (`POST /sep24/transactions/deposit/interactive`, `POST /sep24/transactions/withdraw/interactive`, and `POST /sep38/quote`) accept an optional `Idempotency-Key` header (up to 255 characters; blank values and control characters return `400`):

- **Scoped Deduplication & Cache Hits:** Keys are scoped by `(method, path, authenticated account, Idempotency-Key)` and paired with a canonical SHA-256 fingerprint of the JSON request body. Retrying the same key and payload returns the cached status code and JSON body with `X-Idempotency-Replayed: true` without creating duplicate transactions or quotes.
- **Payload Mismatch Protection:** Reusing the same `Idempotency-Key` with a modified payload returns `409 Conflict` (`{"error": "Idempotency-Key already used with a different request payload"}`).
- **Chaos 5xx Recovery:** Responses with status `>= 500` (such as Chaos-injected `503` outages) are intentionally never cached, allowing clients retrying with the same `Idempotency-Key` to succeed cleanly once the fault clears.

### Traffic Request Replay & Live Summary Telemetry

The anchor engine exposes `POST /admin/traffic/{request_id}/replay` and read-only `GET /admin/summary` alongside the 200-entry traffic ring buffer:

- **In-Process Execution & Chaos Integration:** Replays any captured request (matched by `X-Request-ID` or traffic entry `id`; returns `404` if missing or evicted) internally via `httpx.ASGITransport` with `follow_redirects=False` and a fresh UUID `X-Request-ID`. Replayed requests flow through the full middleware stack—including active **Chaos** rules (latency, HTTP status faults, or `corrupt_json`)—and appear as new entries in the traffic stream.
- **Safety Guardrails:** Rejects external/absolute URLs (any scheme/host, protocol-relative `//`, backslashes, or control characters), blocks recursive replay of `/admin/traffic/*/replay` (including normalized and URL-decoded path traversal attempts), limits methods to `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, and `HEAD`, and strips hop-by-hop and prior correlation headers (`Host`, `Content-Length`, `Connection`, `Transfer-Encoding`, `X-Request-ID`, `X-SEPBox-Chaos-Injected`).
- **Replay Diff & Latency Delta:** Returns `original_request_id`, `original_entry_id`, `replayed_request_id`, `replayed_entry_id`, `method`, `path`, `query`, `status_code`, `duration_ms`, `chaos_injected`, `is_json`, `headers`, and `body`. In the Inspector pane, clicking **Replay** surfaces status transitions, millisecond latency deltas, `CHAOS` / `Idempotent Cache Hit` badges, and a **Replayed Body / Diff Lines** toggle (disabled when offline/in Preview Mode or on recursive replay paths).
- **Live Sandbox Summary (`GET /admin/summary`):** Computes zero-side-effect telemetry directly from the captured buffer, idempotency store, and chaos state—returning `total_requests`, `buffer_capacity`, `by_protocol` (`sep1`, `sep10`, `sep12`, `sep24`, `sep38`, `admin`, `other`), `status_buckets` (`2xx`, `4xx`, `5xx`), `error_rate_pct`, `latency_ms` (`avg`, `p50`, `p95`, `max`), `idempotency` (`cached_keys`, `replayed_responses`), `chaos`, and `replayed_requests`. Powers the Inspector's **Telemetry Strip** (with client-side fallback computation in Preview Mode).

### Soroban `anchor_vault` Smart Contract

Located in `contracts/anchor_vault/src/lib.rs`:

- **`initialize(admin, operator, token)`** — One-time vault setup binding admin, hot settlement operator, and a Stellar Asset Contract (SAC) token.
- **`fund_vault(from, amount)`** — Transfers SAC liquidity into the vault via `soroban_sdk::token::Client`.
- **`settle_deposit(tx_id, recipient, amount, fee)`** — Operator-authorized payout enforcing strict `BytesN<32>` `tx_id` idempotency in persistent storage (with explicit TTL extensions) to prevent double disbursement on retries.
- **`record_withdrawal(tx_id, sender, amount, fee)`** — User-authorized on-chain token intake recorded against the SEP-24 correlation ID.
- **`set_paused(paused)` / `set_operator(new_operator)`** — Admin circuit breaker and operator key rotation without redeploying the vault.

---

## Testing & Contributing

Every push and pull request runs three parallel CI jobs defined in [`.github/workflows/ci.yml`](.github/workflows/ci.yml):

```bash
# 1. Python Anchor Engine (inside Docker or local Postgres with alembic upgrade head)
docker compose exec engine pytest -v

# 2. Soroban Smart Contract (Rust stable + wasm32v1-none + stellar-cli)
cd contracts
cargo test --verbose
stellar contract build

# 3. Next.js Inspector Workbench
cd inspector
npm run typecheck && npm run build
```

**Test Coverage Highlights:**

- **Anchor Engine (`engine/tests/`):**
  - End-to-end SEP lifecycle & chaos recovery (`test_sep_lifecycle.py`): full `SEP-1` -> `SEP-10` -> `SEP-12` -> `SEP-38` -> `SEP-24` deposit and withdrawal flows, cross-account isolation, route-scoped `503` and `corrupt_json` chaos injection/reset recovery, and SEP-10 JWT auth guardrails across protected SEP-12/SEP-24 endpoints.
  - Idempotency-Key safety (`test_idempotency.py`): SEP-24 deposit/withdrawal and SEP-38 quote deduplication with `X-Idempotency-Replayed: true`, `409 Conflict` payload-mismatch detection, per-account and per-path isolation, non-caching of `5xx` Chaos faults with post-reset recovery, key validation/TTL expiry, and CORS exposure.
  - Traffic capture, replay & summary telemetry (`test_inspector.py`, `test_traffic_replay.py`, `test_admin_summary.py`): ring-buffer telemetry, `GET`/`POST` replay with JSON bodies and auth headers, active chaos fault injection and recovery during replay, SSRF/recursive-replay path rejection, hop-by-hop header stripping, and `GET /admin/summary` empty-state zeroing, protocol counts, status buckets, error rate, latency percentiles (`avg`/`p50`/`p95`/`max`), idempotency cache/hit metrics, and replay accounting.
  - Protocol unit/integration suites and HMAC-SHA256 webhook signing/replay tests executed against PostgreSQL 16 after `alembic upgrade head`.
- **Soroban `anchor_vault` (`contracts/anchor_vault/src/test.rs`):**
  - Accounting, safety, event-emission, and authorization unit tests covering initialization/reinitialization guards, uninitialized-vault rejection, `tx_id` idempotency (including cross-kind deposit/withdrawal collisions), invalid amount/fee rejection without state mutation, insufficient-liquidity preservation of totals and `tx_id`, lifecycle `vault/*` contract events (and zero events on rejected calls), zero-fee & single-stroop rounding boundaries, high-value `i128` stroop precision, three-user interleaved isolation with midstream fee sweeps, zero-accrued / post-sweep `withdraw_fees` boundaries, emergency pause/unpause semantics, and strict role-based auth enforcement.
- **Inspector Workbench (`inspector/`):**
  - Strict TypeScript typechecking (`npm run typecheck`) and Next.js production build verification (`npm run build`).

- Read [`CONTRIBUTING.md`](CONTRIBUTING.md) for local setup, commit conventions, and PR guidelines.
- Review [`inspector/DESIGN.md`](inspector/DESIGN.md) before modifying the Next.js workbench UI.
- Report security issues following [`SECURITY.md`](SECURITY.md).
