// Characterization tests for the remote MCP endpoint (POST /api/mcp): JSON-RPC envelope, bearer
// auth, the tools/list wire contract (golden snapshot) and per-tool wallet binding.
// Real: route, mcp-auth token verification, zod schemas. Mocked: the 15 tool implementations.
import { inspect } from "node:util";
import { SendTransactionError } from "@solana/web3.js";
import { CROSS_TICK_USER_MESSAGE } from "@/lib/public-error";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetMcpRateLimit } from "@/lib/mcp-rate-limit";

vi.mock("server-only", () => ({}));
vi.mock("@/mcp/tools", () => Object.fromEntries([
  "listPositions", "quoteAddLiquidity", "prepareTransaction", "quoteCompound", "prepareCompoundTransaction",
  "submitSignedTransaction", "submitCompoundTransaction", "listRwaPairs", "getPositionPerformance",
  "getPositionRangeStatus", "quoteOpenPosition", "prepareOpenPosition", "submitOpenPosition", "prepareWithdraw", "submitWithdrawTransaction", "getPoolRangeApr", "txStatus",
  "listBaseStockPools", "suggestRange", "buildAddLiquidityTx",
].map((name) => [name, vi.fn()])));

import { NextRequest } from "next/server";
import { generateMcpToken } from "@/lib/mcp-auth";
import * as schemas from "@/mcp/schemas";
import * as tools from "@/mcp/tools";
import { SIGNING_SECRET, testKeypair } from "@/lib/test-support/send-fixtures";
import { GET, OPTIONS, POST } from "./route";

const wallet = testKeypair(1).publicKey.toBase58();
const otherWallet = testKeypair(2).publicKey.toBase58();
const mint = testKeypair(3).publicKey.toBase58();
const pool = testKeypair(4).publicKey.toBase58();
const toolFns = tools as unknown as Record<string, ReturnType<typeof vi.fn>>;

function rpc(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost/api/mcp", {
    method: "POST", headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const goodToken = () => generateMcpToken(wallet, SIGNING_SECRET);

async function send(body: unknown, headers: Record<string, string> = {}) {
  const response = await POST(rpc(body, headers));
  return { response, json: await response.json() as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
}
async function callTool(name: string, args: unknown, token = goodToken()) {
  return send({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name, arguments: args } }, bearer(token));
}

beforeEach(() => {
  vi.stubEnv("JUPITER_API_KEY", SIGNING_SECRET);
  vi.stubEnv("SOFINANCE_SIGNING_SECRET", undefined);
  vi.stubEnv("SOFINANCE_SIGNING_SECRET_PREVIOUS", undefined);
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const fn of Object.values(toolFns)) fn.mockResolvedValue({ ok: true });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

// -------------------------------------------------------------------- tools/list contract
const EXPECTED_TOOL_NAMES = [
  "lp_withdraw_prepare", "lp_withdraw_submit",
  "position_get_performance", "position_get_range_status", "pools_list", "pool_get_range_apr", "positions_list",
  "lp_add_quote", "lp_add_prepare", "lp_compound_quote", "lp_compound_prepare",
  "lp_add_submit", "lp_compound_submit", "lp_open_quote", "lp_open_prepare", "lp_open_submit", "tx_status",
  "list_base_stock_pools", "suggest_range", "build_add_liquidity_tx",
];
const PUBLIC_TOOLS = ["pools_list", "pool_get_range_apr", "positions_list", "position_get_range_status", "position_get_performance", "tx_status", "list_base_stock_pools", "suggest_range", "build_add_liquidity_tx"];
const POSITION_READS = ["positions_list", "position_get_range_status", "position_get_performance"];

describe("removed tools", () => {
  it("get_pool_activity is gone from tools/list and a direct call is an unknown tool", async () => {
    const { json } = await send({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const names = json.result.tools.map((tool: { name: string }) => tool.name);
    expect(names).not.toContain("get_pool_activity");
    expect(names).toHaveLength(20);
    const call = await callTool("get_pool_activity", { poolId: pool });
    expect(call.json.result.isError).toBe(true);
    expect(call.json.result.content[0].text).toContain("Unknown tool: get_pool_activity");
  });
});

describe("tools/list wire contract", () => {
  it("lists exactly the 20 tools in the current order, without authentication", async () => {
    const { response, json } = await send({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(response.status).toBe(200);
    expect(json).toMatchObject({ jsonrpc: "2.0", id: 1 });
    expect(json.result.tools.map((tool: { name: string }) => tool.name)).toEqual(EXPECTED_TOOL_NAMES);
  });

  it("matches the golden snapshot (names, descriptions, input schemas). Update only on a deliberate contract change", async () => {
    const { json } = await send({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(json.result).toMatchSnapshot();
  });

  it("every tool has a non-empty description and an object inputSchema", async () => {
    const { json } = await send({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    for (const tool of json.result.tools) {
      expect(tool.description.length).toBeGreaterThan(40);
      expect(tool.inputSchema.type).toBe("object");
    }
  });

  const zodFor: Record<string, keyof typeof schemas> = {
    lp_withdraw_prepare:"prepareWithdrawSchema",lp_withdraw_submit:"submitWithdrawSchema",
    position_get_performance: "getPositionPerformanceSchema",
    position_get_range_status: "getPositionRangeStatusSchema", pools_list: "listRwaPairsSchema",
    pool_get_range_apr: "getPoolRangeAprSchema",
    positions_list: "listPositionsSchema", lp_add_quote: "quoteAddLiquiditySchema",
    lp_add_prepare: "prepareTransactionSchema", lp_compound_quote: "quoteCompoundSchema",
    lp_compound_prepare: "quoteCompoundSchema", lp_add_submit: "submitSignedTransactionSchema",
    lp_compound_submit: "submitCompoundTransactionSchema", lp_open_quote: "quoteOpenPositionSchema",
    lp_open_prepare: "prepareOpenPositionSchema", lp_open_submit: "submitOpenPositionSchema",
    tx_status: "txStatusSchema",
    list_base_stock_pools: "listBaseStockPoolsSchema",
    suggest_range: "suggestRangeSchema",
    build_add_liquidity_tx: "buildAddLiquidityTxSchema",
  };
  it("the hand-written JSON schemas list the same properties and required fields as the zod schemas that actually validate calls", async () => {
    const { json } = await send({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    for (const tool of json.result.tools) {
      const schema = schemas[zodFor[tool.name]!] as unknown as {
        shape: Record<string, unknown>; safeParse(value: unknown): { success: boolean };
      };
      expect(Object.keys(tool.inputSchema.properties ?? {}).sort(), tool.name).toEqual(Object.keys(schema.shape).sort());
      // A key is "required" when the schema rejects an otherwise valid call that omits it.
      const valid = VALID_ARGS[tool.name] as Record<string, unknown>;
      expect(schema.safeParse(valid).success, tool.name).toBe(true);
      const required = Object.keys(valid).filter((key) => {
        // Percent/target are conditionally required through oneOf, not top-level required.
        if (tool.name === "lp_withdraw_prepare" && ["percent","targetUSDC"].includes(key)) return false;
        const { [key]: _omitted, ...rest } = valid;
        void _omitted;
        return !schema.safeParse(rest).success;
      }).sort();
      expect([...(tool.inputSchema.required ?? [])].sort(), tool.name).toEqual(required);
    }
  });
});

// -------------------------------------------------------------------- JSON-RPC envelope + auth
describe("JSON-RPC envelope", () => {
  it.each([false, true])("accepts the initialized notification with an empty 202 response (authenticated: %s)", async (authenticated) => {
    const response = await POST(rpc(
      { jsonrpc: "2.0", method: "notifications/initialized" },
      authenticated ? bearer(goodToken()) : {},
    ));
    expect(response.status).toBe(202);
    expect(await response.text()).toBe("");
    expect(toolFns.listPositions).not.toHaveBeenCalled();
  });

  it("initialize and ping are public", async () => {
    const init = await send({ jsonrpc: "2.0", id: 1, method: "initialize" });
    expect(init.json.result).toMatchObject({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "sofinance-mcp-server", version: "0.3.1" } });
    expect(init.json.result.instructions).toContain("pools_list and pool_get_range_apr");
    expect((await send({ jsonrpc: "2.0", id: 2, method: "ping" })).json).toEqual({ jsonrpc: "2.0", id: 2, result: {} });
  });

  it.each([
    ["2025-06-18", "2025-06-18"], ["2025-03-26", "2025-03-26"], ["2024-11-05", "2024-11-05"],
    // Not implemented here: answer with the server's latest, never echo the client's.
    ["2025-11-25", "2025-06-18"], ["2099-01-01", "2025-06-18"], [42, "2025-06-18"], [undefined, "2025-06-18"],
  ])("initialize negotiates the protocol version: client %j => %s", async (requested, expected) => {
    const params = { protocolVersion: requested, capabilities: {}, clientInfo: { name: "t", version: "1" } };
    const { json } = await send({ jsonrpc: "2.0", id: 1, method: "initialize", params });
    expect(json.result.protocolVersion).toBe(expected);
  });

  it("rejects an unsupported MCP-Protocol-Version header after initialize with 400; accepts supported or absent", async () => {
    const list = { jsonrpc: "2.0", id: 1, method: "tools/list" };
    const bad = await send(list, { "MCP-Protocol-Version": "1999-01-01" });
    expect(bad.response.status).toBe(400);
    expect(bad.json.error.data.supported).toEqual(["2025-06-18", "2025-03-26", "2024-11-05"]);
    expect((await send(list, { "MCP-Protocol-Version": "2025-06-18" })).response.status).toBe(200);
    expect((await send(list)).response.status).toBe(200);
  });

  it("GET is 405 (no SSE stream) with Allow: POST, OPTIONS", async () => {
    const response = GET();
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST, OPTIONS");
  });

  it("a missing id is echoed as null", async () => {
    expect((await send({ jsonrpc: "2.0", method: "ping" })).json.id).toBeNull();
  });

  it("invalid JSON => 400 / -32700", async () => {
    const { response, json } = await send("{nope");
    expect(response.status).toBe(400);
    expect(json.error).toMatchObject({ code: -32700, message: "Parse error: Invalid JSON" });
  });

  it("wrong jsonrpc version => 400 / -32600", async () => {
    const { response, json } = await send({ jsonrpc: "1.0", id: 3, method: "ping" });
    expect(response.status).toBe(400);
    expect(json.error).toMatchObject({ code: -32600 });
    expect(json.id).toBe(3);
  });

  it("QUIRK: a JSON null body falls into the outer catch: 500 / -32603 with the raw TypeError text", async () => {
    const { response, json } = await send("null");
    expect(response.status).toBe(500);
    expect(json.error.code).toBe(-32603);
    expect(json.error.message).toMatch(/^Internal error: Cannot read properties of null/);
  });

  it("OPTIONS answers CORS preflight, and handshake plus desk read tools are readable cross-origin", async () => {
    const options = await OPTIONS();
    expect(options.status).toBe(204);
    expect(options.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(options.headers.get("Access-Control-Allow-Methods")).toBe("GET, POST, OPTIONS");
    expect(options.headers.get("Access-Control-Allow-Headers")).toBe("Content-Type, Accept, Authorization, MCP-Protocol-Version, Mcp-Session-Id");
    const ping = await send({ jsonrpc: "2.0", id: 1, method: "ping" }, { Origin: "https://visitor.example" });
    expect(ping.response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const listed = await send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "pools_list", arguments: {} } }, { Origin: "https://visitor.example" });
    expect(listed.response.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it("does not add CORS to a write or prepare tool response", async () => {
    const prepared = await send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "lp_open_prepare", arguments: {} } }, { Origin: "https://visitor.example" });
    expect(prepared.response.status).toBe(401);
    expect(prepared.response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("keeps CORS on desk-tool and handshake error responses so a browser can read them", async () => {
    const origin = { Origin: "https://visitor.example" };
    const badVersion = await send(
      { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "pools_list", arguments: {} } },
      { ...origin, "MCP-Protocol-Version": "1999-01-01" },
    );
    expect(badVersion.response.status).toBe(400);
    expect(badVersion.response.headers.get("Access-Control-Allow-Origin")).toBe("*");

    const writeVersion = await send(
      { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "lp_open_prepare", arguments: {} } },
      { ...origin, "MCP-Protocol-Version": "1999-01-01" },
    );
    expect(writeVersion.response.status).toBe(400);
    expect(writeVersion.response.headers.get("Access-Control-Allow-Origin")).toBeNull();

    for (let i = 0; i < 60; i += 1) {
      await send({ jsonrpc: "2.0", id: i, method: "tools/call", params: { name: "pools_list", arguments: {} } }, origin);
    }
    const limited = await send({ jsonrpc: "2.0", id: 99, method: "tools/call", params: { name: "pools_list", arguments: {} } }, origin);
    expect(limited.response.status).toBe(429);
    expect(limited.response.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });
});

describe("authentication", () => {
  const call = { jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "lp_compound_quote", arguments: { wallet, positionMint: mint } } };

  it("tools/call without a bearer header => 401 / -32001 with plain next steps and a WWW-Authenticate challenge", async () => {
    const { response, json } = await send(call);
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe('Bearer realm="sofinance-mcp"');
    expect(json.error.code).toBe(-32001);
    expect(json.error.message).toMatch(/^Unauthorized: Bearer token required\. /);
    expect(json.error.message).toContain("/app/ai");
    expect(json.error.message).toContain("Sign to get MCP config");
    expect(json.error.data).toMatchObject({ publicTools: PUBLIC_TOOLS });
    expect(json.error.data.setupUrl).toMatch(/\/app\/ai$/);
    expect(json.error.data.steps.length).toBeGreaterThanOrEqual(3);
  });

  it.each(EXPECTED_TOOL_NAMES.filter((name) => !PUBLIC_TOOLS.includes(name)))("protected tool %s still answers 401 without a token", async (name) => {
    const { response } = await send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: VALID_ARGS[name] } });
    expect(response.status).toBe(401);
    for (const fn of Object.values(toolFns)) expect(fn).not.toHaveBeenCalled();
  });

  it.each(PUBLIC_TOOLS)("public tool %s runs without a token, and ignores a bad one", async (name) => {
    for (const headers of [{}, bearer("garbage")]) {
      const { response, json } = await send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: VALID_ARGS[name] } }, headers);
      expect(response.status).toBe(200);
      expect(json.result.isError).toBeUndefined();
    }
    expect(toolFns[IMPLEMENTATION[name]!]).toHaveBeenCalledTimes(2);
  });

  it("a non-Bearer scheme or lower-case 'bearer' is rejected (case-sensitive)", async () => {
    expect((await send(call, { Authorization: `Basic ${goodToken()}` })).response.status).toBe(401);
    expect((await send(call, { Authorization: `bearer ${goodToken()}` })).response.status).toBe(401);
  });

  it("garbage, wrong-secret and expired tokens => 401 / invalid-or-expired", async () => {
    for (const token of ["garbage", generateMcpToken(wallet, "another-secret"), generateMcpToken(wallet, SIGNING_SECRET, -1)]) {
      const { response, json } = await send(call, bearer(token));
      expect(response.status).toBe(401);
      expect(json.error.message).toMatch(/^Unauthorized: Invalid or expired token\. /);
      expect(response.headers.get("www-authenticate")).toContain('error="invalid_token"');
    }
    expect(toolFns.quoteCompound).not.toHaveBeenCalled();
  });

  it("authenticated methods return a configuration error when the current secret is unavailable", async () => {
    const token = goodToken();
    vi.stubEnv("JUPITER_API_KEY", undefined);
    const { response, json } = await send(call, bearer(token));
    expect(response.status).toBe(500);
    expect(json.error).toMatchObject({ code: -32002, message: "Server configuration error" });
  });

  it("accepts both MCP token generations across a rolling rotation, then drops the old key", async () => {
    const oldToken = goodToken();
    const newSecret = "new-signing-secret";
    const newToken = generateMcpToken(wallet, newSecret);

    vi.stubEnv("SOFINANCE_SIGNING_SECRET_PREVIOUS", newSecret);
    expect((await send(call, bearer(newToken))).response.status).toBe(200);

    vi.stubEnv("SOFINANCE_SIGNING_SECRET", newSecret);
    vi.stubEnv("SOFINANCE_SIGNING_SECRET_PREVIOUS", SIGNING_SECRET);
    expect((await send(call, bearer(oldToken))).response.status).toBe(200);
    expect((await send(call, bearer(newToken))).response.status).toBe(200);
    const expired = generateMcpToken(wallet, SIGNING_SECRET, -1);
    expect((await send(call, bearer(expired))).response.status).toBe(401);

    vi.stubEnv("SOFINANCE_SIGNING_SECRET_PREVIOUS", undefined);
    expect((await send(call, bearer(oldToken))).response.status).toBe(401);
    vi.stubEnv("JUPITER_API_KEY", "rotated-jupiter-key");
    expect((await send(call, bearer(newToken))).response.status).toBe(200);
  });

  it("QUIRK: an unknown method is 401 when unauthenticated, and 404 / -32601 only after auth", async () => {
    expect((await send({ jsonrpc: "2.0", id: 1, method: "resources/list" })).response.status).toBe(401);
    const { response, json } = await send({ jsonrpc: "2.0", id: 1, method: "resources/list" }, bearer(goodToken()));
    expect(response.status).toBe(404);
    expect(json.error).toMatchObject({ code: -32601, message: "Method not found: resources/list" });
  });

  it("tools/call param validation: name required and must be a string => 400 / -32602", async () => {
    for (const params of [undefined, null, "x", {}, { name: 5 }]) {
      const { response, json } = await send({ jsonrpc: "2.0", id: 1, method: "tools/call", params }, bearer(goodToken()));
      expect(response.status).toBe(400);
      expect(json.error.code).toBe(-32602);
    }
  });
});

// -------------------------------------------------------------------- wallet binding
const VALID_ARGS: Record<string, unknown> = {
  lp_withdraw_prepare:{wallet,positionMint:mint,percent:100},
  lp_withdraw_submit:{wallet,signedTransaction:"AA",permit:"p",summary:{}},
  positions_list: { wallet },
  lp_add_quote: { wallet, positionMint: mint, inputMint: mint, inputKind: "token", amount: "1" },
  lp_add_prepare: { wallet, positionMint: mint, inputMint: mint, inputKind: "token", amount: "1" },
  lp_compound_quote: { wallet, positionMint: mint },
  lp_compound_prepare: { wallet, positionMint: mint },
  lp_add_submit: {
    signedTransaction: "AA", permit: "p", wallet, selection: { positionMint: mint, inputMint: mint, inputKind: "token" },
    requested: "1", expectedLiquidity: "1", startingLiquidity: "1", floorBps: 9900, expiresAt: 1, lastValidBlockHeight: 1,
    rangeSide: "inside", startingBalances: { input: "1", a: "1", b: "1" },
  },
  lp_compound_submit: { signedTransaction: "AA", permit: "p", wallet, summary: {} },
  lp_open_quote: { wallet, poolId: pool, inputMint: mint, inputKind: "token", amount: "1" },
  lp_open_prepare: { wallet, poolId: pool, inputMint: mint, inputKind: "token", amount: "1" },
  lp_open_submit: { signedTransaction: "AA", permit: "p", wallet, summary: {} },
  position_get_performance: { positionMint: mint, wallet },
  position_get_range_status: { positionMint: mint, wallet },
  pools_list: {},
  pool_get_range_apr: { poolId: pool },
  tx_status: { signature: "1".repeat(64) },
  list_base_stock_pools: {},
  suggest_range: { poolId: `0x${"ab".repeat(20)}` },
  build_add_liquidity_tx: {
    chainId: 84532,
    poolId: `0x${"ab".repeat(32)}`,
    recipient: "0x0000000000000000000000000000000000000001",
    amount0: "1",
    amount1: "1",
    tickLower: -60,
    tickUpper: 60,
    priceLower: 0.9,
    priceUpper: 1.1,
  },
};
const IMPLEMENTATION: Record<string, string> = {
  lp_withdraw_prepare:"prepareWithdraw",lp_withdraw_submit:"submitWithdrawTransaction",
  positions_list: "listPositions", lp_add_quote: "quoteAddLiquidity", lp_add_prepare: "prepareTransaction",
  lp_compound_quote: "quoteCompound", lp_compound_prepare: "prepareCompoundTransaction",
  lp_add_submit: "submitSignedTransaction", lp_compound_submit: "submitCompoundTransaction",
  lp_open_quote: "quoteOpenPosition", lp_open_prepare: "prepareOpenPosition", lp_open_submit: "submitOpenPosition",
  position_get_performance: "getPositionPerformance", position_get_range_status: "getPositionRangeStatus",
  pools_list: "listRwaPairs", pool_get_range_apr: "getPoolRangeApr", tx_status: "txStatus",
  list_base_stock_pools: "listBaseStockPools", suggest_range: "suggestRange",
  build_add_liquidity_tx: "buildAddLiquidityTx",
};
const WALLET_REQUIRED = EXPECTED_TOOL_NAMES.filter((name) => !PUBLIC_TOOLS.includes(name));

describe("tools/call dispatch and wallet binding", () => {
  it("covers all 20 tools", () => {
    expect(Object.keys(VALID_ARGS).sort()).toEqual([...EXPECTED_TOOL_NAMES].sort());
    expect(Object.keys(IMPLEMENTATION).sort()).toEqual([...EXPECTED_TOOL_NAMES].sort());
  });

  it.each(EXPECTED_TOOL_NAMES)("%s: a valid call runs the implementation and wraps the result as pretty-printed JSON text", async (name) => {
    const { response, json } = await callTool(name, VALID_ARGS[name]);
    expect(response.status).toBe(200);
    expect(json.result.isError).toBeUndefined();
    expect(json.result.content).toEqual([{ type: "text", text: JSON.stringify({ ok: true }, null, 2) }]);
    expect(toolFns[IMPLEMENTATION[name]!]).toHaveBeenCalledOnce();
  });

  it.each(WALLET_REQUIRED)("%s: a wallet different from the token's wallet is refused before the implementation runs", async (name) => {
    const args = { ...(VALID_ARGS[name] as object), wallet: otherWallet };
    const { response, json } = await callTool(name, args);
    expect(response.status).toBe(200);
    expect(json.result.isError).toBe(true);
    expect(JSON.parse(json.result.content[0].text)).toEqual({ error: `Token wallet mismatch: token is for ${wallet}, requested ${otherWallet}` });
    expect(toolFns[IMPLEMENTATION[name]!]).not.toHaveBeenCalled();
  });

  it.each(POSITION_READS)("%s: public position read for any wallet, with or without a token (the token's wallet is not bound)", async (name) => {
    const other = { ...(VALID_ARGS[name] as object), wallet: otherWallet };
    expect((await callTool(name, other)).json.result.isError).toBeUndefined();
    const { response, json } = await send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: other } });
    expect(response.status).toBe(200);
    expect(json.result.isError).toBeUndefined();
    expect(toolFns[IMPLEMENTATION[name]!]).toHaveBeenCalledTimes(2);
    expect(toolFns[IMPLEMENTATION[name]!]).toHaveBeenLastCalledWith(expect.objectContaining({ wallet: otherWallet }));
  });

  it.each(["position_get_performance", "position_get_range_status"])("%s: wallet may be omitted", async (name) => {
    const omitted = await send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { positionMint: mint } } });
    expect(omitted.json.result.isError).toBeUndefined();
    expect(toolFns[IMPLEMENTATION[name]!]).toHaveBeenCalledOnce();
  });

  it("QUIRK: the passed wallet is whatever the token holds; pools_list takes no wallet and is unbound", async () => {
    const other = generateMcpToken(otherWallet, SIGNING_SECRET);
    expect((await callTool("pools_list", undefined, other)).json.result.isError).toBeUndefined();
  });

  it("QUIRK: a token for wallet B cannot use wallet A's tools (symmetry check of the binding)", async () => {
    const other = generateMcpToken(otherWallet, SIGNING_SECRET);
    const { json } = await callTool("lp_compound_quote", { wallet, positionMint: mint }, other);
    expect(json.result.isError).toBe(true);
    expect(toolFns.quoteCompound).not.toHaveBeenCalled();
  });

  it("QUIRK: binding is a plain string comparison; schemas accept any 32-44 char base58-looking string as a wallet", async () => {
    const { json } = await callTool("lp_compound_quote", { wallet: "1".repeat(32), positionMint: mint });
    expect(JSON.parse(json.result.content[0].text).error).toContain("Token wallet mismatch");
  });

  it("zod validation errors come back as isError text (HTTP 200) containing the raw zod message", async () => {
    const { response, json } = await callTool("lp_add_quote", { wallet, positionMint: mint });
    expect(response.status).toBe(200);
    expect(json.result.isError).toBe(true);
    expect(JSON.parse(json.result.content[0].text).error).toContain("inputMint");
    expect(toolFns.quoteAddLiquidity).not.toHaveBeenCalled();
  });

  it("QUIRK: positions_list with no arguments object fails zod (args are not defaulted) while the optional tools default to {}", async () => {
    expect((await callTool("positions_list", undefined)).json.result.isError).toBe(true);
    expect((await callTool("pools_list", undefined)).json.result.isError).toBeUndefined();
    expect(toolFns.listRwaPairs).toHaveBeenCalledWith({ minTvl: 0, maxPages: 3, sortBy: "apr7d" });
  });

  it("an unknown tool name is an isError result (HTTP 200), not a JSON-RPC error", async () => {
    const { response, json } = await callTool("does_not_exist", {});
    expect(response.status).toBe(200);
    expect(json.result.isError).toBe(true);
    expect(JSON.parse(json.result.content[0].text)).toEqual({ error: "Unknown tool: does_not_exist" });
  });

  it("STEP 2a: tool errors are sanitized like the web routes: URLs and api keys never reach the agent", async () => {
    toolFns.quoteCompound!.mockRejectedValue(new Error("upstream failed https://api.example/quote?api_key=SECRET123"));
    const { json } = await callTool("lp_compound_quote", VALID_ARGS.lp_compound_quote);
    expect(json.result.isError).toBe(true);
    const text = json.result.content[0].text as string;
    expect(text).not.toContain("SECRET123");
    expect(text).not.toContain("api.example");
    expect(JSON.parse(text)).toEqual({ error: "upstream failed [redacted]" });
  });

  it.each([
    ["key=value pair", "bad request api_key=SECRET123 end", "bad request [redacted] end"],
    ["api-key header style", "rejected api-key: SECRET123", "rejected [redacted]"],
    ["authorization", "authorization=Bearer SECRET123", "[redacted]"],
    ["token", "token: SECRET123", "[redacted]"],
    ["bare Bearer", "Bearer R2_KEY_7", "[redacted]"],
    ["bare Basic", "Basic R2_KEY_7+TAIL==", "[redacted]"],
    ["access token", "access_token=R2_KEY_7", "[redacted]"],
    ["refresh token", "refresh_token=R2_KEY_7", "[redacted]"],
    ["client secret", "client_secret=R2_KEY_7", "[redacted]"],
    ["provider key", "JUPITER_API_KEY=R2_KEY_7", "[redacted]"],
    ["X-Auth-Token", "X-Auth-Token: R2_KEY_7", "[redacted]"],
  ])("STEP 2a: redacts a %s", async (_label, raw, expected) => {
    toolFns.listRwaPairs!.mockRejectedValue(new Error(raw));
    const { json } = await callTool("pools_list", {});
    const error = JSON.parse(json.result.content[0].text).error as string;
    expect(error).toBe(expected);
  });

  it.each(["api-key", "authorization"])("scrubs nested JSON %s in real tool transaction diagnostics", async (key) => {
    const error = Object.assign(new Error("provider failed"), {
      transactionError: { message: JSON.stringify({ [key]: "R2_KEY_7" }), code: "E_UPSTREAM" },
    });
    toolFns.listRwaPairs!.mockRejectedValue(error);
    const result = await callTool("pools_list", {});
    expect(result.response.status).toBe(200);
    expect(result.json.result.isError).toBe(true);
    const text = result.json.result.content[0].text as string;
    expect(text).not.toContain("R2_KEY_7");
    expect(text).toContain("[redacted]");
    expect(text).toContain("provider failed");
    expect(text).toContain("E_UPSTREAM");
  });

  it("STEP 2a: known chain errors get the same public wording as the web routes; rate limits hide the upstream", async () => {
    toolFns.listRwaPairs!.mockRejectedValue(new Error("Transaction simulation failed: Blockhash not found"));
    expect(JSON.parse((await callTool("pools_list", {})).json.result.content[0].text).error).toContain("expired before Solana included it");
    toolFns.listRwaPairs!.mockRejectedValue(new Error("429 Too Many Requests from https://rpc.example/?api-key=SECRET123"));
    const text = (await callTool("pools_list", {})).json.result.content[0].text as string;
    expect(text).not.toContain("SECRET123");
    expect(text).not.toContain("rpc.example");
  });

  it("STEP 2a: a long error is truncated to 220 characters", async () => {
    toolFns.listRwaPairs!.mockRejectedValue(new Error("x".repeat(500)));
    const error = JSON.parse((await callTool("pools_list", {})).json.result.content[0].text).error as string;
    expect(error).toHaveLength(220);
    expect(error.endsWith("...")).toBe(true);
  });

  it("STEP 2a: an error with no message falls back to a generic text", async () => {
    toolFns.listRwaPairs!.mockRejectedValue(new Error(""));
    expect(JSON.parse((await callTool("pools_list", {})).json.result.content[0].text)).toEqual({ error: "Tool call failed" });
  });

  it("STEP 2a: zod errors stay readable (field paths + messages), not cut to the first 220 chars of JSON", async () => {
    const { json } = await callTool("lp_add_prepare", {});
    const error = JSON.parse(json.result.content[0].text).error as string;
    expect(error.startsWith("Invalid arguments: ")).toBe(true);
    for (const field of ["wallet", "positionMint", "inputMint", "amount"]) expect(error).toContain(field);
    expect(error).not.toContain("\n");
  });

  it("STEP 2a: wallet-binding and unknown-tool messages are unchanged by sanitizing", async () => {
    const mismatch = await callTool("lp_compound_quote", { wallet: otherWallet, positionMint: mint });
    expect(JSON.parse(mismatch.json.result.content[0].text).error).toBe(
      `Token wallet mismatch: token is for ${wallet}, requested ${otherWallet}`,
    );
  });

  it("STEP 2a: the outer 'Internal error' catch is sanitized too", async () => {
    const hostile = {
      headers: new Headers(),
      json: async () => ({ jsonrpc: "2.0", id: 1, get method(): string { throw new Error("boom https://rpc.example/?api_key=SECRET123"); } }),
    };
    const response = await POST(hostile as unknown as NextRequest);
    const text = await response.text();
    expect(response.status).toBe(500);
    expect(text).not.toContain("SECRET123");
    expect(JSON.parse(text).error).toEqual({ code: -32603, message: "Internal error: boom [redacted]" });
  });

  it("QUIRK: a non-Error throw is stringified", async () => {
    toolFns.listRwaPairs!.mockRejectedValue("plain string failure");
    const { json } = await callTool("pools_list", {});
    expect(JSON.parse(json.result.content[0].text)).toEqual({ error: "plain string failure" });
  });
});


describe("complete structured credentials at the HTTP tool boundary", () => {
  const secret = "R4_KEY_7";
  const other = "R4_OTHER_8";
  const structured = { headers: { "x-api-key": [[secret], { value: other }] }, code: "E_UPSTREAM" };
  const raw = JSON.stringify(structured);
  it.each([
    new Error(`provider failed ${raw}`),
    new Error(JSON.stringify({ detail: raw })),
    new Error(encodeURIComponent(raw)),
    Object.assign(new Error("provider failed"), { transactionError: structured }),
    new SendTransactionError({ action: "send", signature: "", transactionMessage: "provider failed", logs: [raw] }),
    new Error(`Bearer\n${secret}+${other}==`),
    new Error(`%FF%61%70%69%2D%6B%65%79%3D${secret}`),
    new Error(Array.from({ length: 4 }).reduce<string>((s) => encodeURIComponent(s), raw)),
    new Error(`cross-tick depth; ${raw}`),
  ])("scrubs real tool catches: %s", async (error) => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    toolFns.listRwaPairs!.mockRejectedValue(error);
    const result = await callTool("pools_list", {});
    expect(result.response.status).toBe(200);
    expect(result.json.result.isError).toBe(true);
    const text = result.json.result.content[0].text as string;
    for (const output of [text, inspect(info.mock.calls, { depth: null, customInspect: false })]) {
      expect(output).not.toContain(secret);
      expect(output).not.toContain(other);
    }
    if (error.message.startsWith("cross-tick")) {
      expect(JSON.parse(text).error).toBe(CROSS_TICK_USER_MESSAGE);
      expect(info).toHaveBeenCalledOnce();
    }
    if ("transactionError" in error && !(error instanceof SendTransactionError)) expect(text).toContain("E_UPSTREAM");
  });
});

it.each(["api-key", "%61pi-key", "%2561pi-key", "%252561pi-key", "%FF%61pi-key",
  "%2525252561pi-key", "%GGpi-key", "%6", String.raw`api\u002dkey`].flatMap((key) =>
  ["KEY5_MARK_9", ["prefix", "KEY5_MARK_9"], { nested: ["KEY5_MARK_9"] }].map((value, shape) => ({ key, value, shape }))))(
  "HTTP key policy $key / $shape: paired raw and serialized diagnostics", async ({ key, value }) => {
    const data = { headers: { [key]: value }, code: "E_UPSTREAM" };
    const before = JSON.stringify(data);
    for (const error of [Object.assign(new Error("provider failed"), { transactionError: data }), new Error(before)]) {
      toolFns.listRwaPairs!.mockRejectedValue(error);
      const { response, json } = await callTool("pools_list", {});
      expect(response.status).toBe(200);
      expect(json.result.isError).toBe(true);
      const text = json.result.content[0].text as string;
      expect(text).not.toContain("KEY5_MARK_9");
      const body = JSON.parse(text);
      expect(body.error.length).toBeLessThanOrEqual(220);
      expect(body.sent).toBeUndefined();
    }
    expect(JSON.stringify(data)).toBe(before);
  },
);

// /api/mcp keeps per-IP rate-limit counts in module memory; every test starts with fresh budgets.
beforeEach(() => resetMcpRateLimit());
