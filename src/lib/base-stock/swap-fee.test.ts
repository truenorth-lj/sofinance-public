import { decodeFunctionData, encodeFunctionResult, type Hex } from "viem";
import { describe, expect, it } from "vitest";
import { labelAerodromeFee, labelV4Fee, poolFeeAbi, readSwapFees, stateViewAbi } from "./swap-fee";
import type { ListedPool } from "./types";

/**
 * Review snapshot. The Aerodrome name percent is not the swap fee.
 * NVDAc's live fee moves inside about 0.034%–0.052%; the fixture uses 0.04% (400 pips) against a 0.05% base.
 * AMZNc and METAc were 0.016% (160 pips) against that same base. TSLAc slipstream-3 fee() is 500 pips, equal to the base.
 */
const DYNAMIC_FACTORY = "0x9cb220581b91b0c83223012fe69688b92ad07a76";
const SLIPSTREAM3_FACTORY = "0xf8f2eb4940cfe7d13603dddd87f123820fc061ef";
const NVDA = "0xf668e21993f0acd7ab00bb1cfbaed0df28a3c8ec";
const AMZN = "0x532e0f46d1e528507fc9454d5847c231f23bddf6";
const META = "0xd072410fa13d242e1d53721bcf7af02e3455dc96";
const TSLA = "0x469337fdcc5e8f38e2e4b670b04f57865d13a7bb";
const NVDA_V4 = "0xc8c52ec416fe9d3b6e70a2e4ccde7cece3b8318d109a1aa1bbc7e0980c4fe985";

const AERO = [
  { poolId: NVDA, namePct: "0.352%", fee: 400, spacing: 10, factory: DYNAMIC_FACTORY, base: 500, label: "0.04% current fee" },
  { poolId: AMZN, namePct: "0.194%", fee: 160, spacing: 10, factory: DYNAMIC_FACTORY, base: 500, label: "0.016% current fee" },
  { poolId: META, namePct: "0.451%", fee: 160, spacing: 10, factory: DYNAMIC_FACTORY, base: 500, label: "0.016% current fee" },
  { poolId: TSLA, namePct: "0.195%", fee: 500, spacing: 10, factory: SLIPSTREAM3_FACTORY, base: 500, label: "0.05%" },
] as const;

function pool(poolId: string): ListedPool {
  return {
    token: "NVDAc", tokenName: "NVDAc", tokenAddress: "0xb20000000000000000000078ee7ce2fe4908108c",
    quote: "USDC", quoteAddress: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
    venue: poolId.length === 66 ? "uniswap-v4" : "aerodrome-slipstream",
    dexId: poolId.length === 66 ? "uniswap-v4-base" : "aero-slipstream-base",
    poolId, feeTier: null, feeTierPct: null, tvlUsd: 1_000, volume24hUsd: 1,
    volumeWindow: "24h", note: "Fees not guaranteed",
    verification: { indexer: "geckoterminal", coingeckoCoinId: "nvidia-coinbase-tokenized-stock", onchainSymbol: "NVDAc" },
  };
}

describe("on-chain swap fees", () => {
  it("labels a dynamic Aerodrome fee as the current fee and a matching base fee as static", () => {
    expect(labelAerodromeFee(400, 500)).toEqual({ feeTier: "0.04% current fee", feeTierPct: 0.04 });
    expect(labelAerodromeFee(160, 500)).toEqual({ feeTier: "0.016% current fee", feeTierPct: 0.016 });
    expect(labelAerodromeFee(500, 500)).toEqual({ feeTier: "0.05%", feeTierPct: 0.05 });
    expect(labelAerodromeFee(459, null)?.feeTier).toBe("0.0459% current fee");
    expect(labelV4Fee(2025)).toEqual({ feeTier: "0.2025% current", feeTierPct: 0.2025 });
    expect(labelV4Fee(0)).toBeNull();
  });

  it("reads the review pools from fee(), tickSpacingToFee, and StateView lpFee", async () => {
    const byPool = new Map<string, (typeof AERO)[number]>(AERO.map((row) => [row.poolId, row]));
    const fetcher = (async (_url: string, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as { params: [{ data: Hex }] };
      const outer = decodeFunctionData({ abi: [{
        type: "function", name: "aggregate3", stateMutability: "payable",
        inputs: [{ name: "calls", type: "tuple[]", components: [
          { name: "target", type: "address" }, { name: "allowFailure", type: "bool" }, { name: "callData", type: "bytes" },
        ] }],
        outputs: [{ name: "returnData", type: "tuple[]", components: [
          { name: "success", type: "bool" }, { name: "returnData", type: "bytes" },
        ] }],
      }] as const, data: request.params[0].data });
      const calls = outer.args[0];
      const returnData = calls.map((call) => {
        const target = call.target.toLowerCase();
        if (target === "0xa3c0c9b65bad0b08107aa264b0f3db444b867a71") {
          return encodeFunctionResult({
            abi: stateViewAbi, functionName: "getSlot0",
            result: [1n << 96n, -2548, 0, 2025],
          });
        }
        const row = byPool.get(target);
        const decoded = decodeFunctionData({ abi: poolFeeAbi, data: call.callData });
        if (decoded.functionName === "fee") {
          return encodeFunctionResult({ abi: poolFeeAbi, functionName: "fee", result: row?.fee ?? 0 });
        }
        if (decoded.functionName === "tickSpacing") {
          return encodeFunctionResult({ abi: poolFeeAbi, functionName: "tickSpacing", result: row?.spacing ?? 0 });
        }
        if (decoded.functionName === "factory") {
          return encodeFunctionResult({ abi: poolFeeAbi, functionName: "factory", result: (row?.factory ?? DYNAMIC_FACTORY) as Hex });
        }
        const base = AERO.find((item) => item.factory === target)?.base ?? 500;
        return encodeFunctionResult({ abi: poolFeeAbi, functionName: "tickSpacingToFee", result: base });
      });
      const data = encodeFunctionResult({
        abi: poolFeeAbi.length ? [{
          type: "function", name: "aggregate3", stateMutability: "payable",
          inputs: [{ name: "calls", type: "tuple[]", components: [
            { name: "target", type: "address" }, { name: "allowFailure", type: "bool" }, { name: "callData", type: "bytes" },
          ] }],
          outputs: [{ name: "returnData", type: "tuple[]", components: [
            { name: "success", type: "bool" }, { name: "returnData", type: "bytes" },
          ] }],
        }] as const : [],
        functionName: "aggregate3",
        result: returnData.map((item) => ({ success: true, returnData: item })),
      });
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: data }));
    }) as typeof fetch;

    const labels = await readSwapFees([...AERO.map((row) => pool(row.poolId)), pool(NVDA_V4)], fetcher, ["https://rpc.test/base"]);
    for (const row of AERO) {
      expect(labels.get(row.poolId)?.feeTier, row.poolId).toBe(row.label);
      expect(row.label).not.toBe(row.namePct);
    }
    expect(labels.get(NVDA_V4)?.feeTier).toBe("0.2025% current");
  });
});
