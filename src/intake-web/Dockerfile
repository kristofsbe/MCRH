# Build context: repository root.
#   docker build -f src/intake-web/Dockerfile -t mcrh-intake-web .
# Runtime configuration: MCRH_FUNCTIONS_BASE_URL (e.g. http://functions:80) and
# MCRH_FUNCTIONS_KEY (function key for submitComplaint).

FROM node:22-slim AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true
RUN npm install --global --no-fund --no-audit pnpm@12.26.0
WORKDIR /repo
# Every workspace manifest is copied so the shared lockfile stays valid;
# only intake-web's dependencies are installed.
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc ./
COPY src/pcf-closure-readiness/package.json src/pcf-closure-readiness/
COPY src/pcf-batch-impact/package.json src/pcf-batch-impact/
COPY src/traceability-app/package.json src/traceability-app/
COPY src/traceability-app/power-app/package.json src/traceability-app/power-app/
COPY src/intake-web/package.json src/intake-web/

FROM base AS prod-deps
RUN pnpm install --frozen-lockfile --prod --filter @mcrh/intake-web

FROM base AS build
RUN pnpm install --frozen-lockfile --filter @mcrh/intake-web
COPY src/intake-web/ src/intake-web/
RUN pnpm --filter @mcrh/intake-web build

FROM node:22-slim AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4321
WORKDIR /repo
COPY --from=prod-deps /repo/node_modules ./node_modules
COPY --from=prod-deps /repo/src/intake-web/node_modules ./src/intake-web/node_modules
COPY --from=build /repo/src/intake-web/dist ./src/intake-web/dist
WORKDIR /repo/src/intake-web
USER node
EXPOSE 4321
CMD ["node", "dist/server/entry.mjs"]
