# TSPTW Studio — Local & Docker Developer Runbook

This runbook covers building, testing, and running the **TSPTW Solver Platform** (C++20 ALNS-VND-TWPX engine, Fastify REST/SSE API, and Next.js Studio UI) locally and in Docker.

---

## 1. Prerequisites

| Tool | Minimum Version | Purpose |
| --- | --- | --- |
| CMake + C++20 compiler (`g++` / `clang++`) | CMake 3.16+, C++20 | Builds `build/tsptw` solver & unit tests |
| Node.js | 22+ | Runs Fastify API (with built-in SQLite) & Next.js web app |
| Python | 3.10+ (`ortools>=9.10,<10`) | Runs `OR-Tools GLS` & `OR-Tools CP-SAT` via `.venv` (`requirements-ortools.txt`) |
| pnpm | 10.x (`corepack enable`) | Workspace package manager |
| Docker & Docker Compose | Compose v2 | Multi-stage containerized deployment |

---

## 2. Local Development Workflow

### 2.1 Build & Verify the C++20 Solver

```bash
cmake -B build && cmake --build build && ctest --test-dir build --output-on-failure
```

This compiles `build/tsptw` with `-O3 -Wall -Wextra` (C++20) and runs the full `ctest` suite (`EvaluatorTest`, `HeuristicTest`, `ALNSTest`, `TelemetryTest`).

### 2.2 Set Up Python Virtual Environment (OR-Tools Solvers)

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements-ortools.txt
```

This installs Google OR-Tools into `.venv` so `JobManager` can run `OR-Tools GLS` and `OR-Tools CP-SAT` alongside the C++20 engines.

### 2.3 Install Workspace Dependencies

```bash
pnpm install
```

### 2.4 Run API & Studio in Development Mode

```bash
pnpm dev
```

- **Studio UI:** `http://localhost:3000` (Run History & Compare page: `http://localhost:3000/history`)
- **API Server:** `http://localhost:4000`
- **Swagger / OpenAPI Docs:** `http://localhost:4000/api/docs`
- **Health Check:** `http://localhost:4000/api/v1/health`

In Studio you can switch between **4 solver engines** (`ALNS v2`, `Heuristic`, `OR-Tools GLS`, `OR-Tools CP-SAT`), toggle **No Time Windows (Pure TSP)** (`s = 0, e = 0, l = ∞`), and solve benchmark suites as well as OSRM real-road Vietnam presets (Hà Nội, TP.HCM, and the 64 Vietnam provinces tour).

To run only the API server:

```bash
pnpm dev:api
```

### 2.5 Test, Typecheck & Production Build

```bash
pnpm --filter @tsptw/web check:contrast  # Audit Light & Dark WCAG contrast budget tokens
pnpm test       # Run Vitest unit & integration tests across all packages
pnpm typecheck  # Strict TypeScript check across @tsptw/shared, @tsptw/api, @tsptw/web
pnpm build      # Build shared library, Fastify API, and Next.js web bundle
```

---

## 3. Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `4000` | Port for the Fastify API server (`3000` for Next.js web) |
| `SOLVER_BIN` | `<repo>/build/tsptw` | Path to the compiled C++20 `tsptw` executable |
| `PYTHON_BIN` | `<repo>/.venv/bin/python` (fallback `python3`) | Python interpreter used for `ortools_gls` and `ortools_cpsat` |
| `ORTOOLS_SOLVER_SCRIPT` | `<repo>/scripts/ortools_stream_solver.py` | Path to the streaming Google OR-Tools JSONL runner |
| `DATA_ROOT` | `<repo>/data` | Root directory containing read-only benchmark preset suites |
| `SQLITE_PATH` | `<repo>/data/tsptw_platform.sqlite` | Path to the SQLite database storing job history & telemetry |
| `MAX_CONCURRENT_JOBS` | `1` in prod; `clamp(1, cpus - 1, 2)` in dev | Maximum solver processes running concurrently (`1` or `2` to protect CPU) |
| `MAX_QUEUE_DEPTH` | `8` | Maximum queued solve jobs before rejecting with HTTP `429 QUEUE_FULL` |
| `MAX_N` | `1000` | Maximum allowed customer count `N` per solve request |
| `MAX_TIME_LIMIT_SEC` | `10` | Hard time limit cap (seconds) for anonymous / guest solve requests |
| `SOLVE_RATE_LIMIT_MAX` | `6` | Maximum `POST /api/v1/solve` requests per IP per window (`SOLVE_RATE_LIMIT_WINDOW_MS`) |
| `SOLVE_RATE_LIMIT_WINDOW_MS` | `60000` | Window (ms) for per-IP solve rate limiting |
| `GEO_RATE_LIMIT_MAX` | `30` | Maximum `POST /api/v1/geo/route` requests per IP per minute |
| `RATE_LIMIT_MAX` | `120` | Global read/status rate limit per IP per minute |
| `TRUST_PROXY` | `true` | Honors `X-Forwarded-For` behind Caddy / Azure ingress for accurate per-IP limits |
| `CORS_ORIGIN` | `*` | Allowed frontend origins (supports comma-separated list & `https://*.vercel.app`) |
| `ADMIN_API_KEY` | unset | Optional secret (`x-tsptw-admin-key` header) allowing up to `ADMIN_MAX_TIME_LIMIT_SEC` (default `60s`) |
| `OSRM_BASE_URL` | `https://router.project-osrm.org` | OSRM routing server used for real-road travel matrices & polylines |
| `OSRM_TIMEOUT_MS` | `12000` | Timeout (ms) for OSRM routing HTTP requests |
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000` | Base URL used by the Next.js browser client to reach the API |
| `NEXT_PUBLIC_MAP_STYLE_URL` | `https://basemaps.cartocdn.com/gl/positron-gl-style/style.json` | Optional MapLibre style JSON URL for the muted real-road basemap |

---

## 4. Docker Deployment

The root `Dockerfile` performs a 3-stage build:
1. **`cpp-builder`** (`debian:bookworm-slim`): builds `build/tsptw` and runs `ctest --test-dir build --output-on-failure` as a mandatory build gate.
2. **`node-builder`** (`node:22-bookworm-slim`): installs dependencies via `pnpm` and builds `@tsptw/shared`, `@tsptw/api`, and `@tsptw/web`.
3. **`runtime`** (`node:22-bookworm-slim`): installs Python 3 and `/opt/ortools-venv` from `requirements-ortools.txt`, copies `/app/bin/tsptw`, `/app/scripts/ortools_stream_solver.py`, read-only `/app/data`, and compiled JS artifacts, running as non-root user `tsptw`.

### Start the Full Stack

```bash
docker compose up --build
```

- **API (`:4000`)**: mounts persistent volume `tsptw_data:/var/lib/tsptw` for SQLite (`SQLITE_PATH=/var/lib/tsptw/tsptw.sqlite`), read-only `./data:/app/data:ro`, and includes a healthcheck polling `http://localhost:4000/api/v1/health`.
- **Web (`:3000`)**: waits for `api` to become healthy before serving the Next.js Studio UI.
- **Swagger UI**: `http://localhost:4000/api/docs`

### Stop & Clean Up

```bash
docker compose down        # Stop containers (preserves tsptw_data SQLite volume)
docker compose down -v     # Stop containers and remove persisted SQLite volume
```

---

## 5. Split Production Deployment (Vercel Hobby + Azure for Students Docker)

Running the Next.js UI on **Vercel Hobby (Free)** and the heavy C++20 + Google OR-Tools solver backend on an **Azure for Students** Ubuntu VM (or Container Apps) keeps UI loads instant at the edge while dedicating VM CPU/RAM to `build/tsptw` and `ortools_stream_solver.py`.

### 5.1 Backend on Azure VM (`deploy/docker-compose.azure.yml`)

The backend stack uses Docker target `api-runtime` (skips Next.js bundling to save RAM) behind a bundled **Caddy** reverse proxy for automatic Let's Encrypt HTTPS and unbuffered SSE (`flush_interval -1`).

1. Open ports **80** and **443** (TCP) in the Azure Network Security Group (NSG) and close port 4000 externally.
2. Point a hostname (`A` record or `<public-ip>.sslip.io`) to your Azure VM IP.
3. Configure environment and launch:

```bash
cp deploy/.env.azure.example deploy/.env
# Edit API_DOMAIN and CORS_ORIGIN (e.g. https://your-app.vercel.app,https://*.vercel.app)
docker compose -f deploy/docker-compose.azure.yml --env-file deploy/.env up -d --build
```

Default CPU protections enforced in `deploy/docker-compose.azure.yml`:
- `MAX_CONCURRENT_JOBS=1` (`cpus: "1.5"`, `mem_limit: "1536m"`).
- `MAX_QUEUE_DEPTH=8` (`429 QUEUE_FULL` beyond 8 waiting jobs).
- `MAX_TIME_LIMIT_SEC=10` (guest requests with `timeLimitSec > 10` receive `400 TIME_LIMIT_EXCEEDED`).
- `SOLVE_RATE_LIMIT_MAX=6` per IP per minute on `POST /api/v1/solve` (`TRUST_PROXY=true`).

### 5.2 Frontend on Vercel Hobby (Free)

1. Import the repository in Vercel and set **Root Directory** to `apps/web` (`apps/web/vercel.json` is preconfigured for the `pnpm` monorepo build).
2. Add Environment Variables in Vercel Project Settings:
   - `NEXT_PUBLIC_API_URL=https://<API_DOMAIN>` (HTTPS required so SSE & fetch work without Mixed Content blocks)
   - `NEXT_PUBLIC_MAP_STYLE_URL` *(optional)* — defaults to CARTO Positron GL muted vector basemap.
3. Deploy — `apps/web` reads `/api/v1/health` on boot and automatically synchronizes the Studio quick-pick chips and Config slider ceiling to the server's `limits.maxTimeLimitSec` (`10s`).

---

## 6. Local Machine Public Hosting (Docker + Cloudflare Tunnel)

To run the entire stack on your Mac / PC in Docker and share a free public HTTPS URL (`https://*.trycloudflare.com`) without router port forwarding or paid cloud VMs:

1. Start **Docker Desktop** on your machine.
2. Run the turnkey launcher from the repository root:

```bash
./deploy/start-public-tunnel.sh
```

How it works (`deploy/docker-compose.tunnel.yml` + `deploy/Caddyfile.local`):
- **`api`** (`target: api-runtime`): C++20 `tsptw` + OR-Tools + SQLite (`tsptw_tunnel_data` volume), capped at `MAX_CONCURRENT_JOBS=1`, `MAX_TIME_LIMIT_SEC=10`, `SOLVE_RATE_LIMIT_MAX=6` (`cpus: 2.0`, `mem_limit: 2g`).
- **`web`** (`target: web-runtime`): built with `NEXT_PUBLIC_API_URL=same-origin` so every REST call and live SSE stream routes cleanly via relative `/api/v1/*` on whatever public `trycloudflare.com` URL is assigned—zero rebuilds or CORS mismatches.
- **`caddy`** (`caddy:2.9-alpine`): single-origin reverse proxy routing `/api/*` to `api:4000` (`flush_interval -1` for unbuffered SSE) and `/*` to `web:3000`, trusting forwarded IPs (`TRUST_PROXY=true`).
- **`tunnel`** (`cloudflare/cloudflared:latest`): opens a zero-config Cloudflare Quick Tunnel to `http://caddy:8080`.

To stop the stack when finished:

```bash
docker compose -f deploy/docker-compose.tunnel.yml down
```

On macOS, run `caffeinate -dims` in another terminal tab to prevent sleep while others access your public link.
