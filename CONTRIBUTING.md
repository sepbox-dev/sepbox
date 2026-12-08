# Contributing to SEPBox

SEPBox is a three-package monorepo (`engine/`, `contracts/`, and `inspector/`, plus `scripts/`) validated by GitHub Actions CI on every push and pull request.

## Prerequisites

- **Full Stack:** Docker Desktop with Docker Compose v2
- **Inspector UI (zero-Docker option):** Node.js `24+`
- **Soroban Contracts (optional):** Rust stable (`wasm32v1-none` target) and `stellar-cli` (`v30.0.1` in CI)

## Local Setup

### Full Stack (Docker Compose)

```bash
git clone https://github.com/sepbox-dev/sepbox.git
cd sepbox
cp .env.example .env
docker compose up -d --build
```

- **Anchor Engine:** `http://localhost:8000` (`/ready`, `/admin/info`, `/docs`)
- **Inspector Workbench:** `http://localhost:3000`

### Inspector Preview Mode (No Docker)

```bash
cd inspector
npm install
npm run dev
```

When `http://localhost:8000` is unreachable, the Inspector shows the **`ENGINE OFFLINE`** quickstart banner with a **`Load Sample SEP Traffic (Preview Mode)`** toggle to inspect seeded SEP-10/SEP-24/SEP-38 traffic and webhook data. Live-only actions (**Probe**, traffic **Replay**, **Chaos** mutations, and **Webhook** mutations/replay) stay disabled until connected to a local engine.

## Running Tests

Verify all relevant packages before opening a pull request:

```bash
# 1. Python Anchor Engine (inside Docker Compose — covers SEP E2E lifecycle, chaos recovery, traffic replay, and webhooks)
docker compose exec engine pytest -v

# 2. Soroban Smart Contract (anchor_vault accounting, idempotency, pause, and role-auth unit tests + WASM build)
cd contracts
cargo test --verbose
stellar contract build

# 3. Next.js Inspector Workbench
cd inspector
npm install --no-audit --no-fund
npm run typecheck && npm run build
```

## Coding Standards

- **`engine/`:** Keep schema changes in versioned Alembic migrations (`engine/alembic/versions/`), use `decimal.Decimal` (7 Stellar decimal places) for all amounts/rates, and add `pytest` coverage for happy and failure paths.
- **`contracts/`:** Preserve `no_std` Soroban compatibility, extend persistent storage TTLs explicitly, and add unit tests in `contracts/anchor_vault/src/test.rs`.
- **`inspector/`:** Follow [`inspector/DESIGN.md`](inspector/DESIGN.md), use Radix primitives + `lucide-react`, keep strict TypeScript error-free, and preserve `inspector/src/lib/keyboard.ts`.

## Branch & Pull Request Guidelines

- Use focused branches (`feat/sep6-info`, `fix/chaos-prefix`, `docs/readme-quickstart`) and Conventional Commits (`feat(engine): ...`, `fix(inspector): ...`, `test(contracts): ...`).
- Keep PRs scoped to a single issue or logical change and link it with `Closes #<issue-number>`.
- Ensure all CI checks (`engine-tests`, `contract-tests`, `inspector-build`) pass and never commit `.env` files, Stellar secret seeds (`S...`), or webhook secrets.
- Attach before/after screenshots of `http://localhost:3000` for `inspector/` UI changes.
