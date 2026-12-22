# syntax=docker/dockerfile:1

# ---- build -----------------------------------------------------------------
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/engine/package.json packages/engine/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# ---- runtime ---------------------------------------------------------------
# The server bundle is self-contained (engine, Hono and zod inlined) and SQLite
# is built into Node, so the runtime image needs no node_modules at all.
FROM node:22-alpine
ENV NODE_ENV=production \
    PORT=8787 \
    DATABASE_PATH=/data/crease.db \
    WEB_DIST=/app/web
WORKDIR /app
COPY --from=build /app/apps/server/dist ./server
COPY --from=build /app/apps/web/dist ./web
COPY --from=build /app/LICENSE /app/NOTICE ./
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8787/api/health || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
