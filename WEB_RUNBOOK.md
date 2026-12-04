# TSPTW Studio — Local & Docker Developer Runbook

This runbook covers building, testing, and running the **TSPTW Solver Platform** (C++20 ALNS-VND-TWPX engine, Fastify REST/SSE API, and Next.js Studio UI) locally and in Docker.

---

## 1. Prerequisites

| Tool | Minimum Version | Purpose |
| --- | --- | --- |
| CMake + C++20 compiler (`g++` / `clang++`) | CMake 3.16+, C++20 | Builds `build/tsptw` solver & unit tests |
| Node.js | 22+ | Runs Fastify API (with built-in SQLite) & Next.js web app |
| pnpm | 10.x (`corepack enable`) | Workspace package manager |
| Docker & Docker Compose | Compose v2 | Multi-stage containerized deployment |

---

## 2. Local Development Workflow

### 2.1 Build & Verify the C++20 Solver

```bash
cmake -B build && cmake --build build && ctest --test-dir build --output-on-failure
```

This compiles `build/tsptw` with `-O3 -Wall -Wextra` (C++20) and runs the full `ctest` suite (`EvaluatorTest`, `HeuristicTest`, `ALNSTest`, `TelemetryTest`).

### 2.2 Install Workspace Dependencies

```bash
pnpm install
```

### 2.3 Run API & Studio in Development Mode

```bash
pnpm dev
```

- **Studio UI:** `http://localhost:3000` (Run History & Compare page: `http://localhost:3000/history`)
- **API Server:** `http://localhost:4000`
- **Swagger / OpenAPI Docs:** `http://localhost:4000/api/docs`
- **Health Check:** `http://localhost:4000/api/v1/health`

To run only the API server:

```bash
pnpm dev:api
```

### 2.4 Test, Typecheck & Production Build

```bash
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
| `DATA_ROOT` | `<repo>/data` | Root directory containing read-only benchmark preset suites |
| `SQLITE_PATH` | `<repo>/data/tsptw_platform.sqlite` | Path to the SQLite database storing job history & telemetry |
| `MAX_CONCURRENT_JOBS` | `clamp(1, cpus - 1, 2)` | Maximum number of solver processes executing simultaneously |
| `MAX_N` | `1000` | Maximum allowed customer count `N` per solve request |
| `MAX_TIME_LIMIT_SEC` | `60` | Maximum allowed solver time limit (seconds) per solve request |
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000` | Base URL used by the Next.js browser client to reach the API |

---

## 4. Docker Deployment

The root `Dockerfile` performs a 3-stage build:
1. **`cpp-builder`** (`debian:bookworm-slim`): builds `build/tsptw` and runs `ctest --test-dir build --output-on-failure` as a mandatory build gate.
2. **`node-builder`** (`node:22-bookworm-slim`): installs dependencies via `pnpm` and builds `@tsptw/shared`, `@tsptw/api`, and `@tsptw/web`.
3. **`runtime`** (`node:22-bookworm-slim`): runs as non-root user `tsptw` with `/app/bin/tsptw`, read-only `/app/data`, and compiled JS artifacts.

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
