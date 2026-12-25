# Production container for SPOTZA Express API (Google Cloud Run compatible)
# Builds the frontend assets and runs the Express backend with non-root privileges.
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json bun.lock* package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev=false; else npm install --no-audit --no-fund; fi

COPY . .
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080

RUN addgroup -S spotza && adduser -S spotza -G spotza

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/server ./server
COPY --from=builder /app/src/services/payments/webhookProcessor.ts ./src/services/payments/webhookProcessor.ts
COPY --from=builder /app/src/services/payments/paymentLifecycle.ts ./src/services/payments/paymentLifecycle.ts
COPY --from=builder /app/src/constants/permissions.ts ./src/constants/permissions.ts
COPY --from=builder /app/src/types ./src/types

USER spotza
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-8080}/api/health" || exit 1

CMD ["npx", "tsx", "server.ts"]
