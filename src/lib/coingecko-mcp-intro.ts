/**
 * Public facts for the /mcp intro. Install commands are the Quickstart in the CoinGecko RWA MCP README
 * (https://github.com/sofinancelab/sofinance-coingecko-mcp). Change them only when that README changes.
 * Tool names are the sixteen agent-path tools in that README's Tools table.
 */

export const COINGECKO_MCP_REPO_URL = "https://github.com/sofinancelab/sofinance-coingecko-mcp";

/** Hosted registry server (`xyz.sofinancelab/sofinance`, `/api/mcp`). The implementation is `src/mcp` in this repo. */
export const HOSTED_MCP_CODE_URL = "https://github.com/truenorth-lj/sofinance-public/tree/main/src/mcp";

export const COINGECKO_MCP_DEMO_URL = "https://x.com/SoFinancelab/status/2129122200431317179";

/** README Quickstart: clone, install, copy `.env.example`, test, then `npm run mcp`. */
export const COINGECKO_MCP_QUICKSTART = [
  "git clone https://github.com/sofinancelab/sofinance-coingecko-mcp.git",
  "cd sofinance-coingecko-mcp",
  "npm install",
  "cp .env.example .env",
  "npm test",
  "npm run mcp",
].join("\n");

/** Claude Code attach command from the same Quickstart, line continuations included. */
export const COINGECKO_MCP_CLAUDE = [
  "claude mcp add --transport stdio --scope project sofinance-coingecko \\",
  "  --env COINGECKO_API_TIER=public \\",
  "  --env SOFINANCE_OUTPUT=concise \\",
  "  -- npx tsx \"${PWD}/src/mcp/server.ts\"",
].join("\n");

export const COINGECKO_MCP_TOOL_GROUPS = [
  {
    id: "market",
    tools: [
      "get_us_market_session",
      "list_rwa_stock_pools",
      "compare_dex_orderflow",
      "optimize_lp_range",
      "prepare_sofinance_handoff",
    ],
  },
  {
    id: "wallet",
    tools: ["list_wallet_positions", "inspect_position_health"],
  },
  {
    id: "open",
    tools: ["quote_open_position", "prepare_open_position", "submit_open_position"],
  },
  {
    id: "add",
    tools: ["quote_add_liquidity", "prepare_add_liquidity", "submit_add_liquidity"],
  },
  {
    id: "reduce",
    tools: ["prepare_withdraw_or_close", "submit_withdraw_or_close"],
  },
  {
    id: "verify",
    tools: ["check_tx_status"],
  },
] as const;

export type CoingeckoMcpToolGroupId = (typeof COINGECKO_MCP_TOOL_GROUPS)[number]["id"];

export const COINGECKO_MCP_TOOL_NAMES = COINGECKO_MCP_TOOL_GROUPS.flatMap((group) => [...group.tools]);
