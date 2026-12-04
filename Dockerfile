# ==============================================================================
# Stage 1: C++20 Solver Builder & CTest Verification Gate
# ==============================================================================
FROM debian:bookworm-slim AS cpp-builder

RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential cmake \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /src

COPY CMakeLists.txt ./
COPY include ./include
COPY src ./src
COPY tests ./tests

RUN cmake -B build -DCMAKE_BUILD_TYPE=Release \
    && cmake --build build --parallel \
    && ctest --test-dir build --output-on-failure

# ==============================================================================
# Stage 2A: Backend-Only Builder (@tsptw/shared + @tsptw/api) for Azure Docker
# ==============================================================================
FROM node:22-bookworm-slim AS api-builder

RUN corepack enable && corepack prepare pnpm@10.0.0 --activate

WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN pnpm install --frozen-lockfile --filter @tsptw/shared --filter @tsptw/api

COPY packages/shared ./packages/shared
COPY apps/api ./apps/api

RUN pnpm --filter @tsptw/shared build \
    && pnpm --filter @tsptw/api build

# ==============================================================================
# Stage 2B: Backend-Only Runtime Target (`target: api-runtime` in deploy/docker-compose.azure.yml)
# ==============================================================================
FROM node:22-bookworm-slim AS api-runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv \
    && rm -rf /var/lib/apt/lists/*

COPY requirements-ortools.txt /tmp/requirements-ortools.txt
RUN python3 -m venv /opt/ortools-venv \
    && /opt/ortools-venv/bin/pip install --no-cache-dir -r /tmp/requirements-ortools.txt \
    && rm /tmp/requirements-ortools.txt

RUN groupadd --system tsptw \
    && useradd --system --gid tsptw --create-home tsptw \
    && mkdir -p /app/bin /app/data /app/scripts /var/lib/tsptw \
    && chown -R tsptw:tsptw /app /var/lib/tsptw

WORKDIR /app

COPY --from=cpp-builder --chmod=755 /src/build/tsptw /app/bin/tsptw
COPY --chmod=555 data /app/data
COPY --chmod=555 scripts/ortools_stream_solver.py /app/scripts/ortools_stream_solver.py

COPY --from=api-builder --chown=tsptw:tsptw /app/package.json ./package.json
COPY --from=api-builder --chown=tsptw:tsptw /app/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=api-builder --chown=tsptw:tsptw /app/pnpm-lock.yaml ./pnpm-lock.yaml
COPY --from=api-builder --chown=tsptw:tsptw /app/node_modules ./node_modules

COPY --from=api-builder --chown=tsptw:tsptw /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=api-builder --chown=tsptw:tsptw /app/packages/shared/dist ./packages/shared/dist
COPY --from=api-builder --chown=tsptw:tsptw /app/packages/shared/node_modules ./packages/shared/node_modules

COPY --from=api-builder --chown=tsptw:tsptw /app/apps/api/package.json ./apps/api/package.json
COPY --from=api-builder --chown=tsptw:tsptw /app/apps/api/dist ./apps/api/dist
COPY --from=api-builder --chown=tsptw:tsptw /app/apps/api/node_modules ./apps/api/node_modules

ENV NODE_ENV=production
ENV SOLVER_BIN=/app/bin/tsptw
ENV PYTHON_BIN=/opt/ortools-venv/bin/python
ENV ORTOOLS_SOLVER_SCRIPT=/app/scripts/ortools_stream_solver.py
ENV DATA_ROOT=/app/data
ENV SQLITE_PATH=/var/lib/tsptw/tsptw.sqlite

USER tsptw

EXPOSE 4000

CMD ["node", "apps/api/dist/index.js"]

# ==============================================================================
# Stage 2: Node.js / pnpm Workspace Builder (@tsptw/shared, @tsptw/api, @tsptw/web)
# ==============================================================================
FROM node:22-bookworm-slim AS node-builder

RUN corepack enable && corepack prepare pnpm@10.0.0 --activate

WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN pnpm install --frozen-lockfile

COPY packages/shared ./packages/shared
COPY apps/api ./apps/api
COPY apps/web ./apps/web

ARG NEXT_PUBLIC_API_URL=http://localhost:4000
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
ARG NEXT_PUBLIC_MAP_STYLE_URL=
ENV NEXT_PUBLIC_MAP_STYLE_URL=${NEXT_PUBLIC_MAP_STYLE_URL}
ENV NEXT_TELEMETRY_DISABLED=1

RUN pnpm --filter @tsptw/shared build \
    && pnpm --filter @tsptw/api build \
    && pnpm --filter @tsptw/web build

# ==============================================================================
# Stage 2C: Frontend-Only Runtime Target (`target: web-runtime`)
# ==============================================================================
FROM node:22-bookworm-slim AS web-runtime

RUN corepack enable && corepack prepare pnpm@10.0.0 --activate \
    && groupadd --system tsptw \
    && useradd --system --gid tsptw --create-home tsptw \
    && mkdir -p /app \
    && chown -R tsptw:tsptw /app

WORKDIR /app

COPY --from=node-builder --chown=tsptw:tsptw /app/package.json ./package.json
COPY --from=node-builder --chown=tsptw:tsptw /app/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=node-builder --chown=tsptw:tsptw /app/pnpm-lock.yaml ./pnpm-lock.yaml
COPY --from=node-builder --chown=tsptw:tsptw /app/node_modules ./node_modules

COPY --from=node-builder --chown=tsptw:tsptw /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=node-builder --chown=tsptw:tsptw /app/packages/shared/dist ./packages/shared/dist
COPY --from=node-builder --chown=tsptw:tsptw /app/packages/shared/node_modules ./packages/shared/node_modules

COPY --from=node-builder --chown=tsptw:tsptw /app/apps/web/package.json ./apps/web/package.json
COPY --from=node-builder --chown=tsptw:tsptw /app/apps/web/next.config.ts ./apps/web/next.config.ts
COPY --from=node-builder --chown=tsptw:tsptw /app/apps/web/.next ./apps/web/.next
COPY --from=node-builder --chown=tsptw:tsptw /app/apps/web/public ./apps/web/public
COPY --from=node-builder --chown=tsptw:tsptw /app/apps/web/node_modules ./apps/web/node_modules

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

USER tsptw

EXPOSE 3000

CMD ["pnpm", "--filter", "@tsptw/web", "start"]

# ==============================================================================
# Stage 3: Minimal Non-Root Production Runtime
# ==============================================================================
FROM node:22-bookworm-slim AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv \
    && rm -rf /var/lib/apt/lists/*

COPY requirements-ortools.txt /tmp/requirements-ortools.txt
RUN python3 -m venv /opt/ortools-venv \
    && /opt/ortools-venv/bin/pip install --no-cache-dir -r /tmp/requirements-ortools.txt \
    && rm /tmp/requirements-ortools.txt

RUN corepack enable && corepack prepare pnpm@10.0.0 --activate \
    && groupadd --system tsptw \
    && useradd --system --gid tsptw --create-home tsptw \
    && mkdir -p /app/bin /app/data /app/scripts /var/lib/tsptw \
    && chown -R tsptw:tsptw /app /var/lib/tsptw

WORKDIR /app

COPY --from=cpp-builder --chmod=755 /src/build/tsptw /app/bin/tsptw
COPY --chmod=555 data /app/data
COPY --chmod=555 scripts/ortools_stream_solver.py /app/scripts/ortools_stream_solver.py

COPY --from=node-builder --chown=tsptw:tsptw /app/package.json ./package.json
COPY --from=node-builder --chown=tsptw:tsptw /app/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=node-builder --chown=tsptw:tsptw /app/pnpm-lock.yaml ./pnpm-lock.yaml
COPY --from=node-builder --chown=tsptw:tsptw /app/node_modules ./node_modules

COPY --from=node-builder --chown=tsptw:tsptw /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=node-builder --chown=tsptw:tsptw /app/packages/shared/dist ./packages/shared/dist
COPY --from=node-builder --chown=tsptw:tsptw /app/packages/shared/node_modules ./packages/shared/node_modules

COPY --from=node-builder --chown=tsptw:tsptw /app/apps/api/package.json ./apps/api/package.json
COPY --from=node-builder --chown=tsptw:tsptw /app/apps/api/dist ./apps/api/dist
COPY --from=node-builder --chown=tsptw:tsptw /app/apps/api/node_modules ./apps/api/node_modules

COPY --from=node-builder --chown=tsptw:tsptw /app/apps/web/package.json ./apps/web/package.json
COPY --from=node-builder --chown=tsptw:tsptw /app/apps/web/next.config.ts ./apps/web/next.config.ts
COPY --from=node-builder --chown=tsptw:tsptw /app/apps/web/.next ./apps/web/.next
COPY --from=node-builder --chown=tsptw:tsptw /app/apps/web/public ./apps/web/public
COPY --from=node-builder --chown=tsptw:tsptw /app/apps/web/node_modules ./apps/web/node_modules

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV SOLVER_BIN=/app/bin/tsptw
ENV PYTHON_BIN=/opt/ortools-venv/bin/python
ENV ORTOOLS_SOLVER_SCRIPT=/app/scripts/ortools_stream_solver.py
ENV DATA_ROOT=/app/data
ENV SQLITE_PATH=/var/lib/tsptw/tsptw.sqlite

USER tsptw

EXPOSE 4000 3000

CMD ["node", "apps/api/dist/index.js"]
