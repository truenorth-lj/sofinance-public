import { ComputeBudgetProgram, Keypair, TransactionInstruction } from "@solana/web3.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BuildRoute } from "../jupiter";
import { resetBitgetRateGate } from "./bitget/client";
import { BITGET_ROUTER_PROGRAM_ID, BitgetRouteError } from "./bitget/route";
import { createBitgetSwapProvider } from "./bitget/provider";
import { createJupiterSwapProvider } from "./jupiter";
import type { SwapBuild, SwapProvider, SwapQuote } from "./types";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const key = () => Keypair.generate().publicKey.toBase58();
const wallet = key();
const inputAccount = key();
const outputAccount = key();
const feeWallet = key();
const feeAccount = key();
const COMPUTE_BUDGET = ComputeBudgetProgram.programId.toBase58();

function satisfiesProvider(provider: SwapProvider, id: SwapQuote["provider"]) {
  expect(provider.id).toBe(id);
  expect(provider.quote).toEqual(expect.any(Function));
  expect(provider.build).toEqual(expect.any(Function));
}

const jupiterRoute = {
  inAmount: "1000", outAmount: "900", otherAmountThreshold: "890", priceImpactPct: "0.01",
  inputMint: USDC, outputMint: NVDAX, swapMode: "ExactIn", slippageBps: 50, platformFee: { amount: "1", feeBps: 10 },
  routePlan: [], computeBudgetInstructions: [], setupInstructions: [], swapInstruction: { programId: "JUP", accounts: [], data: "" },
  cleanupInstruction: null, otherInstructions: [], tipInstruction: null, addressesByLookupTableAddress: null,
} as unknown as BuildRoute;

describe("Jupiter adapter", () => {
  it("quotes and builds through the provider interface and charges platformFeeBps", async () => {
    const quote = vi.fn(async () => jupiterRoute);
    const build = vi.fn(async () => jupiterRoute);
    const provider = createJupiterSwapProvider({}, quote, build);
    satisfiesProvider(provider, "jupiter");
    const request = { inputMint: USDC, outputMint: NVDAX, amount: 1000n, feeBps: 10 };
    const quoted = await provider.quote(request);
    const built = await provider.build({ ...request, wallet, jupiter: { wrapAndUnwrapSol: false, feeMint: USDC } });
    expect(quote).toHaveBeenCalledWith(USDC, NVDAX, 1000n, expect.objectContaining({ platformFeeBps: 10 }));
    expect(build).toHaveBeenCalledWith(wallet, USDC, NVDAX, 1000n, expect.objectContaining({ platformFeeBps: 10, feeMint: USDC, wrapAndUnwrapSol: false }));
    expect(quoted).toMatchObject({ provider: "jupiter", inAmount: 1000n, outAmount: 900n, executable: true, route: jupiterRoute });
    expect(built).toMatchObject({ provider: "jupiter", minOut: 890n, feeCollection: "ata", route: jupiterRoute });
    const instruction = new TransactionInstruction({ keys: [], programId: ComputeBudgetProgram.programId, data: Buffer.from([1]) });
    expect(built.capComputeUnitPrice(instruction, 100)).toBe(instruction);
    expect(() => built.assertSignable()).not.toThrow();
  });
});

describe("Bitget adapter", () => {
  const orderAccounts = (includeFee: boolean) => [
    { pubkey: wallet, isSigner: true, isWritable: true },
    { pubkey: inputAccount, isSigner: false, isWritable: true },
    { pubkey: outputAccount, isSigner: false, isWritable: true },
    ...(includeFee ? [{ pubkey: feeWallet, isSigner: false, isWritable: true }] : []),
  ];
  const orderPayload = (includeFee: boolean) => ({
    status: 0, error_code: 0, data: {
      id: "order-1", market: "bgwaggregator", deadline: 120, amountUnit: "wei",
      outAmount: "2000", minAmount: "1000", priceImpact: "0.001", version: "v0",
      swapFee: { feeRate: "0.0003", feeContract: USDC },
      addressLookupTableAccount: [],
      instructionLists: [
        { programId: COMPUTE_BUDGET, accounts: [], data: "AsAnCQA=" },
        { programId: BITGET_ROUTER_PROGRAM_ID, accounts: orderAccounts(includeFee), data: "AQID" },
      ],
    },
  });
  const quotePayload = { status: 0, error_code: 0, data: { toAmount: "2000", amountUnit: "wei", market: "bgwaggregator", estimateRevert: false } };
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  const fetcherFor = (respond: (url: string) => unknown) => {
    const fetcher = vi.fn<typeof fetch>();
    fetcher.mockImplementation(async (input) => json(respond(String(input))));
    return fetcher;
  };

  beforeEach(() => {
    resetBitgetRateGate();
    vi.stubEnv("SOFINANCE_FEE_WALLET", feeWallet);
    vi.stubEnv("SOFINANCE_FEE_BPS", "10");
  });

  const buildRequest = (quote?: SwapQuote) => ({
    wallet, inputMint: USDC, outputMint: NVDAX, amount: 1_000_000n, feeBps: 10,
    bitget: {
      market: "bgwaggregator", inputAccount, outputAccount, feeAccount, feeWallet, feeAmount: 1_000n, minOutAtLeast: 100n,
      ...(quote ? { quote } : {}),
    },
  });

  it("quotes and builds through the provider interface and charges partner feeRate 0.001", async () => {
    const fetcher = fetcherFor(url => url.endsWith("/quote") ? quotePayload : orderPayload(true));
    const provider = createBitgetSwapProvider({ apiKey: "k", apiSecret: "s" }, { timeoutMs: 1_000, fetcher, now: () => Date.now() });
    satisfiesProvider(provider, "bitget");
    const built: SwapBuild = await provider.build(buildRequest());
    expect(fetcher).toHaveBeenCalledTimes(2);
    const bodies = fetcher.mock.calls.map(call => JSON.parse(String(call[1]?.body)) as { feeRate: number; feeRecipientAddress: string });
    expect(bodies).toEqual([
      expect.objectContaining({ feeRate: 0.001, feeRecipientAddress: feeWallet }),
      expect.objectContaining({ feeRate: 0.001, feeRecipientAddress: feeWallet, toMinAmount: "100" }),
    ]);
    expect(built.provider).toBe("bitget");
    expect(built.feeCollection).toBe("partner");
    expect(built.minOut).toBe(1000n);
    expect(built.route.swapInstruction.programId).toBe(BITGET_ROUTER_PROGRAM_ID);
    expect(built.quote).toMatchObject({ provider: "bitget", outAmount: 2000n, executable: true, market: "bgwaggregator" });
    expect(built.quote.route).toBeUndefined();
    expect(() => built.assertSignable()).not.toThrow();
  });

  it("reuses a quote it was given instead of quoting again", async () => {
    const fetcher = fetcherFor(() => orderPayload(true));
    const provider = createBitgetSwapProvider({ apiKey: "k", apiSecret: "s" }, { timeoutMs: 1_000, fetcher, now: () => Date.now() });
    const quote: SwapQuote = { provider: "bitget", inAmount: 1_000_000n, outAmount: 2000n, executable: true, market: "bgwaggregator" };
    await provider.build(buildRequest(quote));
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String(fetcher.mock.calls[0]?.[0])).toContain("/swap");
  });

  it("refuses a route that does not write the fee wallet", async () => {
    const fetcher = fetcherFor(url => url.endsWith("/quote") ? quotePayload : orderPayload(false));
    const provider = createBitgetSwapProvider({ apiKey: "k", apiSecret: "s" }, { timeoutMs: 1_000, fetcher, now: () => Date.now() });
    const error = await provider.build(buildRequest()).then(() => null, (reason: unknown) => reason);
    expect(error).toBeInstanceOf(BitgetRouteError);
    expect(error).toMatchObject({ reason: "partner_fee_not_applied" });
  });
});
