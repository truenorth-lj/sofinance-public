#!/usr/bin/env bash
# Hermeticity check: the whole suite must pass with every config/secret env var UNSET and again with
# all of them SET to dummy values (a developer shell or CI runner may have either). Dummy values only;
# nothing here is a real credential and no test may reach the network.
#
# Usage:
#   bash scripts/test-env-matrix.sh              # both passes (local default; same as before)
#   bash scripts/test-env-matrix.sh --mode unset # unset pass only (CI)
#   bash scripts/test-env-matrix.sh --mode set   # dummy-value pass only (CI)
#   bash scripts/test-env-matrix.sh --mode both
set -euo pipefail
cd "$(dirname "$0")/.."

MODE=both
while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode)
      [[ $# -ge 2 ]] || { echo "missing value for --mode" >&2; exit 2; }
      MODE="$2"
      shift 2
      ;;
    --mode=*)
      MODE="${1#--mode=}"
      shift
      ;;
    -h|--help)
      echo "usage: bash scripts/test-env-matrix.sh [--mode unset|set|both]"
      exit 0
      ;;
    *)
      echo "unknown argument: $1" >&2
      echo "usage: bash scripts/test-env-matrix.sh [--mode unset|set|both]" >&2
      exit 2
      ;;
  esac
done

case "$MODE" in
  unset|set|both) ;;
  *)
    echo "invalid --mode: $MODE (expected unset, set, or both)" >&2
    exit 2
    ;;
esac

NAMES=(JUPITER_API_KEY SOFINANCE_SIGNING_SECRET SOFINANCE_SIGNING_SECRET_PREVIOUS SOLANA_RPC_URL NEXT_PUBLIC_SOLANA_RPC_URL SOFINANCE_FEE_WALLET
  SOFINANCE_FEE_BPS SOFINANCE_MCP_TOKEN SOFINANCE_MCP_URL NEXT_PUBLIC_APP_URL VERCEL_URL NEXT_PUBLIC_REOWN_PROJECT_ID
  SOFINANCE_RPC_LOG SOFINANCE_JUPITER_LOG E2E_KEYLESS_JUPITER SOFINANCE_POSITION_HISTORY_DB_ENABLED
  DATABASE_URL CRON_SECRET SOFINANCE_RWA_MIGRATION_DATABASE_URL SOFINANCE_RWA_GATEWAY_URL
  SOFINANCE_RWA_STORE_MODE SOFINANCE_RWA_NATIVE_CRON_ENABLED SOFINANCE_RWA_DB_EXPECTED_ROLE
  SOFINANCE_RWA_DB_ENABLED SOFINANCE_RWA_REFRESH_ENABLED VERCEL VERCEL_ENV
  SOFINANCE_RWA_DB_POOL_MAX SOFINANCE_RWA_DB_CONNECT_TIMEOUT_MS SOFINANCE_RWA_DB_QUERY_TIMEOUT_MS
  SOFINANCE_RWA_JOB_TIMEOUT_MS SOFINANCE_RWA_JOB_LEASE_MS RWA_DB_TEST_URL RHC_UNIV4_FEE_WALLET
  SOFINANCE_STOCK_MARKET_LIVE SOFINANCE_TRUST_CLOUDFLARE_HEADERS RAILWAY_PROJECT_ID)

run_unset() {
  echo "== all config/secret env vars unset"
  env $(printf -- '-u %s ' "${NAMES[@]}") pnpm test
}

run_set() {
  echo "== all config/secret env vars set to dummy values"
  env -u RWA_DB_TEST_URL -u RAILWAY_PROJECT_ID \
    SOFINANCE_TRUST_CLOUDFLARE_HEADERS=false \
    DATABASE_URL=postgres://sofinance:dummy@ep-dummy.ap-southeast-1.aws.neon.tech/sofinance \
    CRON_SECRET=dummy-cron-secret-never-real-at-least-32-characters \
    SOFINANCE_RWA_MIGRATION_DATABASE_URL=postgres://sofinance:dummy@ep-dummy.ap-southeast-1.aws.neon.tech/sofinance \
    SOFINANCE_RWA_GATEWAY_URL=https://gateway.invalid.example SOFINANCE_RWA_STORE_MODE=neon \
    SOFINANCE_RWA_NATIVE_CRON_ENABLED=true SOFINANCE_RWA_DB_EXPECTED_ROLE=sofinance \
    SOFINANCE_RWA_DB_ENABLED=true SOFINANCE_RWA_REFRESH_ENABLED=true VERCEL=1 VERCEL_ENV=production \
    SOFINANCE_RWA_DB_POOL_MAX=3 SOFINANCE_RWA_DB_CONNECT_TIMEOUT_MS=5000 SOFINANCE_RWA_DB_QUERY_TIMEOUT_MS=5000 \
    SOFINANCE_RWA_JOB_TIMEOUT_MS=90000 SOFINANCE_RWA_JOB_LEASE_MS=120000 \
    JUPITER_API_KEY=dummy-jupiter-key \
    SOFINANCE_SIGNING_SECRET=dummy-signing-secret SOFINANCE_SIGNING_SECRET_PREVIOUS=dummy-previous-signing-secret \
    SOLANA_RPC_URL=https://rpc.invalid.example/dummy NEXT_PUBLIC_SOLANA_RPC_URL=https://rpc.invalid.example/public \
    SOFINANCE_FEE_WALLET=SynthTestWa11et1111111111111111111111111111 SOFINANCE_FEE_BPS=50 \
    RHC_UNIV4_FEE_WALLET=0x000000000000000000000000000000000000dEaD \
    SOFINANCE_MCP_TOKEN=dummy-mcp-token SOFINANCE_MCP_URL=https://mcp.invalid.example NEXT_PUBLIC_APP_URL=https://app.invalid.example \
    VERCEL_URL=app.invalid.example NEXT_PUBLIC_REOWN_PROJECT_ID=dummy-project SOFINANCE_RPC_LOG=1 SOFINANCE_JUPITER_LOG=1 \
    E2E_KEYLESS_JUPITER=1 SOFINANCE_POSITION_HISTORY_DB_ENABLED=true \
    SOFINANCE_STOCK_MARKET_LIVE=1 \
    pnpm test
}

if [[ "$MODE" == "unset" || "$MODE" == "both" ]]; then
  run_unset
fi
if [[ "$MODE" == "set" || "$MODE" == "both" ]]; then
  run_set
fi
