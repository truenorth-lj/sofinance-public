import { ComputeBudgetProgram, Keypair } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { ALLOWED_SWAP_PROGRAM_IDS } from "../../jupiter";
import { BITGET_SWAP_PATH, resetBitgetRateGate } from "./client";
import { bitgetExecutionBlockers, bitgetRouteBlockers } from "./execution";
import { bitgetSwapBody, fetchBitgetOrder, readBitgetOrder, type BitgetOrder } from "./order";
import { assertBitgetOrderFresh, BITGET_ORDER_MIN_REMAINING_MS, BITGET_ROUTER_PROGRAM_ID, bitgetOrderRoute, type BitgetRouteRequest } from "./route";

const key = () => Keypair.generate().publicKey.toBase58();
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const wallet = key();
const inputAccount = key();
const outputAccount = key();
const feeAccount = key();
const vault = key();
const NOW = 1_000_000;
const COMPUTE_BUDGET = ComputeBudgetProgram.programId.toBase58();

const routerIx = (accounts = [
  { pubkey: wallet, isSigner: true, isWritable: true },
  { pubkey: inputAccount, isSigner: false, isWritable: true },
  { pubkey: outputAccount, isSigner: false, isWritable: true },
  { pubkey: vault, isSigner: false, isWritable: true },
]) => ({ programId: BITGET_ROUTER_PROGRAM_ID, accounts, data: "AQID" });

/** Shape of a real 2026-12-10 USDC -> NVDAx order (v0, rich, wei), accounts trimmed. */
const payload = (data: Record<string, unknown> = {}) => ({
  status: 0, error_code: 0, data: {
    id: "6604f5a0a77b4672a0034a051b92b452", market: "bgwaggregator", deadline: 120, amountUnit: "wei",
    outAmount: "773118550", minAmount: "769252957", priceImpact: "0.0011", version: "v0", encoding: "base58", calldata: "unused",
    swapFee: { feeRate: "0.0003", feeContract: USDC },
    addressLookupTableAccount: [key()],
    instructionLists: [
      { programId: COMPUTE_BUDGET, accounts: [{ pubkey: key(), isSigner: false, isWritable: false }], data: "AsAnCQA=" },
      routerIx(),
      { programId: COMPUTE_BUDGET, accounts: [], data: "AQAABAA=" },
    ],
    ...data,
  },
});
const order = (data?: Record<string, unknown>) => readBitgetOrder(payload(data), NOW);
const request: BitgetRouteRequest = {
  wallet, inputMint: USDC, outputMint: NVDAX, inAmount: 999_000_000n, inputAccount, outputAccount, minOutAtLeast: 769_000_000n, now: NOW,
};
const fee = { feeAccount, feeBps: 10, feeAmount: 1_000_000n };

describe("readBitgetOrder", () => {
  it("parses a v0 order: amounts, 120 s deadline, Bitget's own fee", () => {
    const parsed = order();
    expect(parsed).toMatchObject({ id: "6604f5a0a77b4672a0034a051b92b452", market: "bgwaggregator", outAmount: 773_118_550n, minAmount: 769_252_957n,
      expiresAt: NOW + 120_000, providerFee: { bps: 3, mint: USDC }, priceImpact: "0.0011" });
    expect(parsed.instructions).toHaveLength(3);
  });

  it.each([
    ["token-unit amounts", { amountUnit: undefined }],
    ["no deadline", { deadline: undefined }],
    ["a v1 transaction", { version: "v1" }],
    ["no instructions", { instructionLists: [] }],
    ["a malformed account", { instructionLists: [{ programId: BITGET_ROUTER_PROGRAM_ID, accounts: [{ pubkey: wallet }], data: "" }] }],
    ["a zero minimum", { minAmount: "0" }],
  ])("refuses %s", (_label, data) => {
    expect(() => order(data)).toThrow(expect.objectContaining({ reason: "invalid_response" }));
  });
});

describe("fetchBitgetOrder", () => {
  it("posts a signed order with feeRate 0, our slippage and minimum, and starts the deadline on receipt", async () => {
    resetBitgetRateGate();
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(payload()), { status: 200 }));
    const parsed = await fetchBitgetOrder({ wallet, inputMint: USDC, outputMint: NVDAX, inAmount: 999_000_000n, market: "bgwaggregator", minOut: 769_000_000n },
      { credentials: { apiKey: "k", apiSecret: "s" }, timeoutMs: 1_000, fetcher, now: () => NOW });
    const [url, init] = fetcher.mock.calls[0]!;
    expect(String(url)).toBe(`https://bopenapi.bgwapi.io${BITGET_SWAP_PATH}`);
    expect(JSON.parse(init.body)).toEqual(bitgetSwapBody({ wallet, inputMint: USDC, outputMint: NVDAX, inAmount: 999_000_000n, market: "bgwaggregator", minOut: 769_000_000n }));
    expect(JSON.parse(init.body)).toMatchObject({ feeRate: 0, slippage: 0.5, toMinAmount: "769000000", fromAddress: wallet, toAddress: wallet, solTxVersion: "v0" });
    expect(parsed.expiresAt).toBe(NOW + 120_000);
  });
});

describe("bitgetOrderRoute", () => {
  it("maps the order onto BuildRoute: budget instructions apart, one router swap, no setup or cleanup", () => {
    const route = bitgetOrderRoute(order(), request);
    expect(route).toMatchObject({
      provider: "bitget", inputMint: USDC, outputMint: NVDAX, inAmount: "999000000", outAmount: "773118550",
      otherAmountThreshold: "769252957", swapMode: "ExactIn", slippageBps: 50, platformFee: null,
      setupInstructions: [], cleanupInstruction: null, otherInstructions: [], tipInstruction: null, expiresAt: NOW + 120_000,
    });
    expect(route.swapInstruction.programId).toBe(BITGET_ROUTER_PROGRAM_ID);
    expect(route.computeBudgetInstructions.map(ix => ix.programId)).toEqual([COMPUTE_BUDGET, COMPUTE_BUDGET]);
    expect(Object.keys(route.addressesByLookupTableAddress ?? {})).toHaveLength(1);
  });

  it.each([
    ["route_shape", (o: BitgetOrder) => ({ ...o, instructions: [...o.instructions, routerIx()] }), request],
    ["non_wallet_signer", (o: BitgetOrder) => ({ ...o, instructions: [routerIx([...routerIx().accounts, { pubkey: key(), isSigner: true, isWritable: false }])] }), request],
    ["min_out", (o: BitgetOrder) => o, { ...request, minOutAtLeast: 770_000_000n }],
    ["route_mismatch", (o: BitgetOrder) => ({ ...o, minAmount: o.outAmount + 1n }), { ...request, minOutAtLeast: 0n }],
    ["recipient", (o: BitgetOrder) => o, { ...request, outputAccount: key() }],
    ["expired", (o: BitgetOrder) => o, { ...request, now: NOW + 120_000 - BITGET_ORDER_MIN_REMAINING_MS + 1 }],
  ] as const)("refuses %s", (reason, change, routeRequest) => {
    expect(() => bitgetOrderRoute(change(order()), routeRequest)).toThrow(expect.objectContaining({ reason }));
  });
});

describe("assertBitgetOrderFresh", () => {
  it("accepts an order with at least the minimum time left and refuses one closer to its deadline", () => {
    expect(() => assertBitgetOrderFresh({ expiresAt: NOW + BITGET_ORDER_MIN_REMAINING_MS }, NOW)).not.toThrow();
    expect(() => assertBitgetOrderFresh({ expiresAt: NOW + BITGET_ORDER_MIN_REMAINING_MS - 1 }, NOW)).toThrow(expect.objectContaining({ reason: "expired" }));
  });
});

describe("bitget execution blockers", () => {
  it("today: fee collection and the router allowlist both block, so no order is requested", () => {
    expect(bitgetExecutionBlockers()).toEqual(["fee_collection_unsupported", "router_not_allowlisted"]);
    expect(ALLOWED_SWAP_PROGRAM_IDS.has(BITGET_ROUTER_PROGRAM_ID)).toBe(false);
  });

  it("fee collection blocks even if the router were allowlisted", () => {
    expect(bitgetExecutionBlockers(new Set([...ALLOWED_SWAP_PROGRAM_IDS, BITGET_ROUTER_PROGRAM_ID]))).toEqual(["fee_collection_unsupported"]);
  });

  it("a real Bitget route (feeRate 0) fails the fee and allowlist checks Jupiter routes pass", () => {
    expect(bitgetRouteBlockers(bitgetOrderRoute(order(), request), fee, NOW)).toEqual(["fee_collection_unsupported", "router_not_allowlisted"]);
  });

  it("the fee check is the Jupiter one: exact platform fee and the fee account written by the swap itself", () => {
    const route = bitgetOrderRoute(order(), request);
    const paying = { ...route, platformFee: { feeBps: 10, amount: "1000000" },
      swapInstruction: { ...route.swapInstruction, accounts: [...route.swapInstruction.accounts, { pubkey: feeAccount, isSigner: false, isWritable: true }] } };
    expect(bitgetRouteBlockers(paying, fee, NOW)).toEqual(["router_not_allowlisted"]);
    expect(bitgetRouteBlockers({ ...paying, platformFee: { feeBps: 10, amount: "999999" } }, fee, NOW)).toContain("fee_collection_unsupported");
    expect(bitgetRouteBlockers(paying, fee, route.expiresAt)).toContain("expired");
  });
});
