# Multi-stage Dockerfile for Jself-files (Node.js 22 + built-in node:sqlite)
FROM node:22-alpine AS builder
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@10.28.0 --activate

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm run build:all

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8787
ENV DATA_DIR=/data
ENV CLIENT_DIR=/app/dist/client
ENV MIGRATIONS_DIR=/app/migrations

COPY --from=builder /app/package.json /app/pnpm-lock.yaml ./
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate && \
    pnpm install --prod --frozen-lockfile && \
    mkdir -p /data && chown -R node:node /data /app

COPY --from=builder /app/dist/client ./dist/client
COPY --from=builder /app/dist/node ./dist/node
COPY --from=builder /app/migrations ./migrations

USER node
EXPOSE 8787
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/node/server.mjs"]
