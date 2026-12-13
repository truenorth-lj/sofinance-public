import { ComputeBudgetProgram, Keypair } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SWAP_FEE_BPS } from "../../fee";
import { ALLOWED_SWAP_PROGRAM_IDS } from "../../jupiter";
import { BITGET_SWAP_PATH, resetBitgetRateGate } from "./client";
import { bitgetExecutionBlockers, bitgetRouteBlockers } from "./execution";
import { bitgetPartnerFeeRate, bitgetSwapBody, fetchBitgetOrder, readBitgetOrder, type BitgetOrder } from "./order";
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
const fee = { recipient: feeAccount, feeBps: 10, feeAmount: 1_000_000n };
const partnerFee = { feeRate: "0.001", recipient: feeAccount, bps: 10, amount: fee.feeAmount };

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
  it("posts a signed order with partner feeRate 0.001 to the main fee wallet, and starts the deadline on receipt", async () => {
    resetBitgetRateGate();
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(payload()), { status: 200 }));
    const request = { wallet, inputMint: USDC, outputMint: NVDAX, inAmount: 999_000_000n, market: "bgwaggregator", minOut: 769_000_000n, feeBps: 10, feeWallet: feeAccount };
    const parsed = await fetchBitgetOrder(request, { credentials: { apiKey: "k", apiSecret: "s" }, timeoutMs: 1_000, fetcher, now: () => NOW });
    const [url, init] = fetcher.mock.calls[0]!;
    expect(String(url)).toBe(`https://bopenapi.bgwapi.io${BITGET_SWAP_PATH}`);
    expect(JSON.parse(init.body)).toEqual(bitgetSwapBody(request));
    expect(JSON.parse(init.body)).toMatchObject({
      feeRate: "0.001", feeRecipientEnabled: true, feeRecipientAddress: feeAccount,
      slippage: 0.5, toMinAmount: "769000000", fromAddress: wallet, toAddress: wallet, solTxVersion: "v0",
    });
    expect(bitgetPartnerFeeRate(DEFAULT_SWAP_FEE_BPS)).toBe("0.001");
    expect(bitgetPartnerFeeRate(1)).toBe("0.0001");
    expect(bitgetPartnerFeeRate(100)).toBe("0.01");
    expect(parsed.expiresAt).toBe(NOW + 120_000);
  });

  it("refuses an order when the partner fee wallet is missing", () => {
    expect(() => bitgetSwapBody({ wallet, inputMint: USDC, outputMint: NVDAX, inAmount: 1n, market: "bgwaggregator", minOut: 1n, feeBps: 10, feeWallet: "" }))
      .toThrow(expect.objectContaining({ reason: "invalid_response" }));
  });
});

describe("bitgetOrderRoute", () => {
  it("maps the order onto BuildRoute: budget instructions apart, one router swap, no setup or cleanup", () => {
    const route = bitgetOrderRoute(order(), request);
    expect(route).toMatchObject({
      provider: "bitget", inputMint: USDC, outputMint: NVDAX, inAmount: "999000000", outAmount: "773118550",
      otherAmountThreshold: "769252957", swapMode: "ExactIn", slippageBps: 50, platformFee: null, partnerFee: null,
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
  const feeWallet = { toBase58: () => feeAccount };

  it("fails closed when the fee wallet is missing, and the router is allowlisted", () => {
    expect(bitgetExecutionBlockers()).toEqual(["partner_fee_not_applied"]);
    expect(bitgetExecutionBlockers(ALLOWED_SWAP_PROGRAM_IDS, { wallet: null, bps: 0 })).toEqual(["partner_fee_not_applied"]);
    expect(ALLOWED_SWAP_PROGRAM_IDS.has(BITGET_ROUTER_PROGRAM_ID)).toBe(true);
  });

  it("is clear when the partner fee wallet is configured", () => {
    expect(bitgetExecutionBlockers(ALLOWED_SWAP_PROGRAM_IDS, { wallet: feeWallet, bps: 10 })).toEqual([]);
  });

  it("still blocks when the router is removed from the allowlist", () => {
    const allowlist = new Set([...ALLOWED_SWAP_PROGRAM_IDS].filter(id => id !== BITGET_ROUTER_PROGRAM_ID));
    expect(bitgetExecutionBlockers(allowlist, { wallet: feeWallet, bps: 10 })).toEqual(["router_not_allowlisted"]);
  });

  it("fails closed when the order was not given the partner fee", () => {
    expect(bitgetRouteBlockers(bitgetOrderRoute(order(), request), fee, NOW)).toEqual(["partner_fee_not_applied"]);
  });

  it("accepts a route that records the partner fee to the main wallet, and refuses a mismatch or a stale deadline", () => {
    const route = bitgetOrderRoute(order(), { ...request, partnerFee });
    expect(route.partnerFee).toEqual({ feeRate: "0.001", recipient: feeAccount, bps: 10, amount: "1000000" });
    expect(bitgetRouteBlockers(route, fee, NOW)).toEqual([]);
    expect(bitgetRouteBlockers(route, { ...fee, recipient: key() }, NOW)).toContain("partner_fee_not_applied");
    expect(bitgetRouteBlockers(route, { ...fee, feeAmount: 999_999n }, NOW)).toContain("partner_fee_not_applied");
    expect(bitgetRouteBlockers({ ...route, partnerFee: { ...route.partnerFee!, feeRate: "0" } }, fee, NOW)).toContain("partner_fee_not_applied");
    expect(bitgetRouteBlockers(route, fee, route.expiresAt)).toContain("expired");
  });

  it("refuses a token delegate or authority change, and an unknown program", () => {
    const approve = { programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", accounts: routerIx().accounts, data: Buffer.from([4]).toString("base64") };
    expect(() => bitgetOrderRoute({ ...order(), instructions: [approve] }, request)).toThrow(expect.objectContaining({ reason: "delegate" }));
    const unknown = bitgetOrderRoute({ ...order(), instructions: [{ ...routerIx(), programId: key() }] }, { ...request, partnerFee });
    expect(bitgetRouteBlockers(unknown, fee, NOW)).toContain("router_not_allowlisted");
  });
});
