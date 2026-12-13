# Development

How to run OpenAvisio from source, how the code is laid out and where the API lives.
To run it for real use, see [self-hosting.md](self-hosting.md).

## Stack

| Layer | Technology |
|---|---|
| Backend | FastAPI + uv (Python 3.12) |
| ORM | SQLAlchemy 2.0 async + asyncpg + Alembic |
| Auth | passlib/bcrypt + python-jose JWT + py_webauthn (passkeys) + next-auth v5 |
| Background jobs | Celery + Redis |
| Frontend | Next.js 16 App Router + Tailwind CSS + shadcn/ui + @simplewebauthn/browser |
| i18n | next-intl (en, de, fr, es, it) |
| DB | PostgreSQL 17 + pgvector (768-dim HNSW embeddings) |
| AI | Separate FastAPI microservice (Ollama / vLLM / hosted OpenAI-compatible endpoint / mock) |
| Reverse proxy | Caddy (HTTP routing, production) |

## Quick Start (dev)

### Prerequisites
- Docker + Docker Compose
- Node.js 22+ (for frontend dev outside Docker)
- Python 3.12 + [uv](https://docs.astral.sh/uv/) (for backend dev outside Docker)

### 1. Configure environment

```bash
cp .env.example .env
# Edit .env — set APP_SECRET, POSTGRES_PASSWORD, etc.
# AI is optional: leave OLLAMA_URL empty to disable, or set AI_BACKEND=mock for canned responses
```

**Passkey (WebAuthn) settings** — required for passkey sign-in to work:

| Variable | Default | Description |
|---|---|---|
| `WEBAUTHN_RP_ID` | `localhost` | Registerable domain suffix (no port) — must match the browser origin |
| `WEBAUTHN_RP_NAME` | `OpenAvisio` | Human-readable site name shown in the OS passkey dialog |
| `WEBAUTHN_ORIGIN` | `http://localhost:3000` | Full origin of the frontend, e.g. `https://health.example.com` |

**Licensing** — required for Commercial tier enforcement:

| Variable | Default | Description |
|---|---|---|
| `LICENSE_PUBLIC_KEY` | _(embedded production key)_ | Ed25519 public key (raw 32 bytes, base64) used to verify Commercial License files. Leave unset in production. Set to the dev public key for local license testing — see `docs/license-format.md`. |

See [docs/license-format.md](license-format.md) for the license file format and how to generate test licenses.

`setup.sh` sets these automatically from your domain. In dev you only need them if you change the default ports.

### 2. Start all services

```bash
docker compose -f deploy/docker-compose.dev.yml up
```

Services:
- **Backend API**: http://localhost:8000 (FastAPI docs at `/docs`)
- **Frontend**: http://localhost:3000
- **Flower** (Celery monitor): http://localhost:5555
- **PostgreSQL**: localhost:5432
- **Redis**: localhost:6379

### 3. Seed dev data

```bash
curl -X POST http://localhost:8000/api/dev/seed
# Admin: admin@openavisio.dev / Admin123!Admin
```

### 4. First-time setup (fresh DB)

Visit http://localhost:3000 → you'll be redirected to `/setup` to create the organization + admin account.

## Development (devcontainer — recommended)

Requires: VS Code + Docker Desktop. No local Python/Node install needed.

### 1. Open in container

Open the repo in VS Code, then either:
- Click the **Reopen in Container** popup in the bottom-right, or
- `Ctrl+Shift+P` → **Dev Containers: Reopen in Container**

VS Code will build the image and start Postgres + Redis automatically. This takes a few minutes the first time.

### 2. Wait for setup to finish

Watch the **Terminal** panel at the bottom — `postCreateCommand` runs automatically:
- `uv sync` — installs Python dependencies into `.venv`
- `pnpm install` — installs frontend dependencies

The terminal prompt returns when it's done.

### 3. Open split terminals

Use `` Ctrl+Shift+` `` to open a new terminal. You'll need two (or three for Celery).  
All commands run from inside the container — no local Python or Node needed.

**Terminal 1 — backend:**
```bash
cd backend
uv run alembic upgrade head   # first time only — applies DB migrations
uv run uvicorn app.main:app --reload
```

**Terminal 2 — frontend:**
```bash
cd frontend
pnpm dev
```

**Terminal 3 — Celery (optional, only needed for document processing):**
```bash
cd backend
uv run celery -A app.workers.celery_app worker --loglevel=info
```

### 4. Open in browser

Ports are forwarded to your host automatically — open these in your normal browser:

| Service | URL |
|---|---|
| Frontend | http://localhost:3000 |
| Backend API + docs | http://localhost:8000/docs |
| Flower (Celery monitor) | http://localhost:5555 |

### 5. Seed dev data (first time)

In any terminal:
```bash
curl -X POST http://localhost:8000/api/dev/seed
# Login: admin@openavisio.dev / Admin123!Admin
```

See [docs/adr/002-devcontainer.md](adr/002-devcontainer.md) for rationale.

## Development (hybrid — recommended)

Run infra in Docker, app code locally. Best DX: native hot reload + debugger, no rebuilds.

### 1. Start infra

```bash
docker compose -f deploy/docker-compose.infra.yml up -d
```

### 2. Configure `.env`

Uncomment and set the direct `DATABASE_URL`:

```env
DATABASE_URL=postgresql+asyncpg://openavisio:devpassword123@localhost:5432/vaultdb
```

### 3. Run backend

```bash
cd backend
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload
# → http://localhost:8000/docs
```

### 4. Run frontend

```bash
cd frontend
pnpm install
pnpm dev
# → http://localhost:3000
```

### 5. Celery (optional — only for background job testing)

```bash
cd backend
uv run celery -A app.workers.celery_app worker --loglevel=info
```

See [docs/adr/001-hybrid-local-dev.md](adr/001-hybrid-local-dev.md) for rationale.

## Development (without Docker)

### Backend

```bash
cd backend
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload
# → http://localhost:8000/docs
```

### Frontend

```bash
cd frontend
pnpm install
pnpm dev
# → http://localhost:3000
```

### Celery workers

```bash
cd backend
uv run celery -A app.workers.celery_app worker --loglevel=info
uv run celery -A app.workers.celery_app beat --loglevel=info
```

### Tests

Tests use a separate `vaultdb_test` database. Create it once:

```bash
# From the repo root (infra must be running)
docker compose -f deploy/docker-compose.infra.yml exec postgres \
  psql -U openavisio -d vaultdb -c "CREATE DATABASE vaultdb_test;"
docker compose -f deploy/docker-compose.infra.yml exec postgres \
  psql -U openavisio -d vaultdb_test -c "CREATE EXTENSION IF NOT EXISTS vector;"
```

Run tests locally (with infra running):

```bash
cd backend
TEST_DATABASE_URL=postgresql+asyncpg://openavisio:devpassword123@localhost:5432/vaultdb_test \
  uv run pytest -v
```

Run tests in the production Docker stack (no separate infra needed):

```bash
docker compose exec backend bash -c "cd /app && uv run pytest -v"
# The default TEST_DATABASE_URL points to postgres:5432/vaultdb_test inside Docker
```

## Architecture

```
openavisio-py/
├── backend/          # FastAPI + SQLAlchemy + Celery
│   └── app/
│       ├── core/     # config, database, security, audit
│       ├── models/   # SQLAlchemy ORM (25 models)
│       ├── schemas/  # Pydantic DTOs
│       ├── routers/  # 15 router files (58 endpoints)
│       ├── auth/     # RBAC — PatientAccessService
│       ├── workers/  # Celery pipeline + scheduler
│       └── deps.py   # DI: get_db, get_current_user, patient access
├── frontend/         # Next.js 16 App Router
│   └── src/
│       ├── app/      # 20 pages (patients, family, admin, auth)
│       ├── components/
│       ├── lib/      # api.ts (58 typed wrappers), utils.ts
│       └── messages/ # i18n JSON (en, de, fr, es, it)
├── aiservice/        # Python FastAPI — OCR, classify, extract, embed, chat
└── deploy/
    ├── docker-compose.dev.yml
    ├── docker-compose.prod.yml
    └── Caddyfile
```

### Document processing pipeline

Upload → encrypt (AES-256-GCM) → Celery chain:
1. **OCR** — Tesseract/OCRmyPDF + vision LLM fallback
2. **Classification** — document type + provider
3. **Extraction** — entities via LLM → stored as JSONB
4. **Embedding** — pgvector chunks for RAG

Caregiver reviews extracted data → confirms → real FHIR entities created.

### RBAC

Three system roles: **Admin**, **Coordinator** (onboard Patients, manage access), **User** (view assigned Patients only).  
Row-level patient access: ownership → Group membership → Caregiver grant (legal relationships recorded as attributes on the grant, not a separate path).

### AI

Set `AI_BACKEND` in `.env`:
- `ollama` — local Ollama instance (`OLLAMA_URL` required)
- `vllm` — vLLM server, or **any OpenAI-compatible endpoint** (`VLLM_URL` required, `VLLM_API_KEY` if the endpoint asks for one). Patient data goes wherever `VLLM_URL` points; a hosted provider needs a data-processing agreement.
- `mock` — canned responses, full pipeline without GPU (dev/CI)
- _(empty)_ — AI disabled, uploads saved with `status=skipped`

## API

Full REST API documented at http://localhost:8000/docs (58 endpoints).

Key endpoint groups:
- `POST /api/auth/login` + `/api/auth/refresh`
- `GET/POST /api/auth/passkey/*` — WebAuthn registration + authentication ceremonies; passkey CRUD
- `GET/POST /api/patients` + sub-resources (documents, diagnoses, medications, measurements, lab-results, incidents, events, health-log, chat, export)
- `GET/POST /api/groups` + members + invite flow
- `GET/POST /api/patients/{id}/caregivers` + invite/revoke
- `GET /api/admin/*` — users, groups, invitations, audit, AI settings, license
- `POST /api/dev/seed` (development only)
