// Loopback stand-ins for the two upstreams the hermetic Next server otherwise reaches on the public internet:
// Solana JSON-RPC account reads and GeckoTerminal's Byreal SPCX/SPCXx pool + OHLCV. Production never loads this.
// serve-app.mjs starts both servers and points the egress guard at them. Unknown accounts read as missing;
// unknown Gecko paths 404. Nothing here opens a non-local socket.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const POOL = "7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN";
const MINT_A = "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb";
const MINT_B = "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8";
const VAULT_A = "CmhP2H3bACRCXzYC41cNpQQpxG9tQLGcrqtogajnJmQm";
const VAULT_B = "Ec6eXRXKZjZzknqeBdb4GEPSAGArkNVBzutN9SEN3pAe";

const liquidity = JSON.parse(readFileSync(fileURLToPath(new URL("../../packages/engine/src/protocols/byreal/fixtures/spcx-liquidity-accounts.json", import.meta.url)), "utf8"));
const chain = JSON.parse(readFileSync(fileURLToPath(new URL("../support/fixtures/byreal-chain-accounts.json", import.meta.url)), "utf8"));

/** @type {Map<string, { owner: string, lamports: number, data: string } | null>} */
const accounts = new Map();
for (const [key, value] of Object.entries(liquidity.accounts)) accounts.set(key, value);
for (const [key, value] of Object.entries(chain.accounts)) accounts.set(key, value);

const slot = Number(chain.slot ?? liquidity.slot ?? 1);

const json = (res, status, body) => {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(payload) });
  res.end(payload);
};

const readBody = (req) => new Promise((resolve, reject) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  req.on("error", reject);
});

const accountValue = (key) => {
  const entry = accounts.get(key);
  if (!entry) return null;
  const data = Buffer.from(entry.data, "base64");
  return {
    data: [entry.data, "base64"],
    executable: false,
    lamports: entry.lamports ?? 1,
    owner: entry.owner,
    rentEpoch: 0,
    space: data.length,
  };
};

const tokenAmount = (key) => {
  const entry = accounts.get(key);
  if (!entry) return null;
  const data = Buffer.from(entry.data, "base64");
  if (data.length < 72) return null;
  const amount = data.readBigUInt64LE(64);
  const mint = key === VAULT_A ? MINT_A : key === VAULT_B ? MINT_B : null;
  const decimals = mint === MINT_A ? 6 : mint === MINT_B ? 8 : 0;
  const ui = Number(amount) / 10 ** decimals;
  return { amount: amount.toString(), decimals, uiAmount: ui, uiAmountString: ui.toFixed(decimals) };
};

const rpcResult = (id, result) => ({ jsonrpc: "2.0", id, result });
const rpcError = (id, message) => ({ jsonrpc: "2.0", id, error: { code: -32601, message } });

function handleRpc(call) {
  const id = call?.id ?? null;
  const method = call?.method;
  const params = Array.isArray(call?.params) ? call.params : [];
  if (method === "getAccountInfo") {
    return rpcResult(id, { context: { slot }, value: accountValue(String(params[0] ?? "")) });
  }
  if (method === "getMultipleAccounts") {
    const keys = Array.isArray(params[0]) ? params[0] : [];
    return rpcResult(id, { context: { slot }, value: keys.map((key) => accountValue(String(key))) });
  }
  if (method === "getTokenAccountBalance") {
    const value = tokenAmount(String(params[0] ?? ""));
    if (!value) return { jsonrpc: "2.0", id, error: { code: -32602, message: "Invalid param: could not find account" } };
    return rpcResult(id, { context: { slot }, value });
  }
  if (method === "getSlot") return rpcResult(id, slot);
  if (method === "getHealth") return rpcResult(id, "ok");
  if (method === "getVersion") return rpcResult(id, { "solana-core": "hermetic", "feature-set": 0 });
  if (method === "getLatestBlockhash") {
    return rpcResult(id, { context: { slot }, value: { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: slot + 150 } });
  }
  if (method === "getBlockHeight") return rpcResult(id, slot);
  if (method === "getBalance") return rpcResult(id, { context: { slot }, value: 0 });
  return rpcError(id, `hermetic RPC does not implement ${method ?? "unknown"}`);
}

function startRpc() {
  const server = createServer(async (req, res) => {
    if (req.method !== "POST") {
      json(res, 405, { error: "POST only" });
      return;
    }
    try {
      const parsed = JSON.parse(await readBody(req) || "null");
      const body = Array.isArray(parsed) ? parsed.map(handleRpc) : handleRpc(parsed);
      json(res, 200, body);
    } catch (error) {
      json(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: error instanceof Error ? error.message : "parse error" } });
    }
  });
  return listen(server);
}

const DAY = 86_400;
const HOUR = 3_600;

function geckoPoolBody() {
  return {
    data: {
      id: `solana_${POOL}`,
      type: "pool",
      attributes: {
        address: POOL,
        name: "SPCX / SPCXx",
        pool_created_at: "2026-06-17T05:58:00Z",
        base_token_price_usd: "149.39",
        quote_token_price_usd: "149.32",
        reserve_in_usd: "20711.55",
        volume_usd: { h24: "220366.84" },
      },
      relationships: {
        base_token: { data: { id: `solana_${MINT_A}`, type: "token" } },
        quote_token: { data: { id: `solana_${MINT_B}`, type: "token" } },
      },
    },
  };
}

function dailyCandles(nowSeconds) {
  const today = Math.floor(nowSeconds / DAY) * DAY;
  const list = [];
  for (let offset = 30; offset >= 1; offset--) {
    const time = today - offset * DAY;
    const close = 149 + (offset % 5) * 0.2;
    list.push([time, close, close + 0.4, close - 0.4, close, 180_000 + offset * 1_000]);
  }
  return { data: { attributes: { ohlcv_list: list } } };
}

function hourlyCandles(nowSeconds) {
  const hour = Math.floor(nowSeconds / HOUR) * HOUR;
  const list = [];
  for (let offset = 200; offset >= 1; offset--) {
    const time = hour - offset * HOUR;
    const close = 1.0004 + ((offset % 7) - 3) * 0.00002;
    list.push([time, close, close + 0.00005, close - 0.00005, close, 12]);
  }
  return {
    data: { attributes: { ohlcv_list: list } },
    meta: {
      base: { address: MINT_A, symbol: "SPCX" },
      quote: { address: MINT_B, symbol: "SPCXx" },
    },
  };
}

function startGecko() {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const poolPath = `/api/v2/networks/solana/pools/${POOL}`;
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (req.method === "GET" && url.pathname === poolPath) return json(res, 200, geckoPoolBody());
    if (req.method === "GET" && url.pathname === `${poolPath}/ohlcv/day`) return json(res, 200, dailyCandles(nowSeconds));
    if (req.method === "GET" && url.pathname === `${poolPath}/ohlcv/hour`) return json(res, 200, hourlyCandles(nowSeconds));
    json(res, 404, { error: "hermetic GeckoTerminal fixture has no answer for this path" });
  });
  return listen(server);
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("hermetic upstream did not bind a TCP port"));
        return;
      }
      resolve({ server, origin: `http://127.0.0.1:${address.port}` });
    });
  });
}

/** Start both loopback upstreams. Caller closes the servers when the hermetic Next process exits. */
export async function startHermeticUpstreams() {
  const [rpc, gecko] = await Promise.all([startRpc(), startGecko()]);
  return {
    rpcUrl: rpc.origin,
    geckoOrigin: gecko.origin,
    close() {
      rpc.server.close();
      gecko.server.close();
    },
  };
}
