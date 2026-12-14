# Railway cron service for the RWA refresh: runs once per schedule (RWA_REFRESH_CRON, "15 */4 * * *" UTC), calls
# /api/internal/rwa-refresh with the CRON_SECRET bearer, and exits. Selected with
# RAILWAY_DOCKERFILE_PATH=railway/rwa-refresh-cron.Dockerfile. No dependencies: Node runs the TypeScript directly.
# Setup and the "never both platforms" switch: docs/deploy/railway.md.
FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
RUN echo '{"type":"module","private":true}' > package.json
COPY src/lib/rwa-refresh-trigger.ts ./src/lib/rwa-refresh-trigger.ts
COPY scripts/rwa-refresh-cron.ts ./scripts/rwa-refresh-cron.ts
# Same pre-deploy command as web (root railway.json). This image has no migrator, so the script exits 0.
# Do not copy scripts/rwa-migrate.ts or drizzle/ here: that would make the cron a second migration runner.
COPY scripts/railway-predeploy.mjs ./scripts/railway-predeploy.mjs
USER node
CMD ["node", "scripts/rwa-refresh-cron.ts"]
