import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const backend = vi.hoisted(() => ({ build: vi.fn(), secret: vi.fn() }));
vi.mock("@/lib/dex/raydium-clmm/selected-zap.server", () => ({ buildAndSimulateSelectedZap: backend.build }));
vi.mock("@sofinance/engine/protocols/raydium/flows/compound-atomic", () => ({ buildAndSimulateCompound: backend.build }));
vi.mock("@sofinance/engine/protocols/raydium/flows/open-atomic", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sofinance/engine/protocols/raydium/flows/open-atomic")>()),
  buildAndSimulateOpenPosition: backend.build,
}));
vi.mock("@sofinance/engine/config/server-env", async original => ({
  ...await original<typeof import("@sofinance/engine/config/server-env")>(), getSigningSecret: backend.secret,
}));
import { buildTransaction, SIGNING_SECRET, testKeypair } from "@/lib/test-support/send-fixtures";
import { verifySignToken } from "@/lib/pending-sign-token";
import { prepareTransaction, prepareCompoundTransaction, prepareOpenPosition } from "./tools";
import { prepareTransactionSchema, quoteCompoundSchema, prepareOpenPositionSchema } from "./schemas";
import { VALID_ARGS } from "./test-support/dispatch-fixtures";
const operations = [
  () => prepareTransaction(prepareTransactionSchema.parse(VALID_ARGS.lp_add_prepare)),
  () => prepareCompoundTransaction(quoteCompoundSchema.parse(VALID_ARGS.lp_compound_prepare)),
  () => prepareOpenPosition(prepareOpenPositionSchema.parse(VALID_ARGS.lp_open_prepare)),
];
beforeEach(() => {
  vi.resetAllMocks(); backend.secret.mockReturnValueOnce(SIGNING_SECRET).mockReturnValue("rotated-after-prepare");
  backend.build.mockResolvedValue({
    transaction: buildTransaction({ payer: testKeypair(1), signWith: [] }),
    summary: { quote: { requested: "1", floorBps: 9900, liquidity: "1", rangeSide: "inside" },
      startingLiquidity: "1", startingBalances: { input: "1", a: "0", b: "0" }, expiresAt: Date.now() + 60000, lastValidBlockHeight: 150 },
  });
});
afterEach(() => vi.restoreAllMocks());
for (const [index, prepare] of operations.entries()) {
  it(`prepare ${index} captures one signing key after building for both permit and token`, async () => {
    const result = await prepare();
    expect(backend.secret).toHaveBeenCalledOnce();
    expect(backend.build.mock.invocationCallOrder[0]!).toBeLessThan(backend.secret.mock.invocationCallOrder[0]!);
    expect(await verifySignToken(result.signToken, SIGNING_SECRET)).toMatchObject({ permit: result.permit });
    expect(await verifySignToken(result.signToken, "rotated-after-prepare")).toBeNull();
  });
  it(`prepare ${index} does not read a signing key when the builder rejects`, async () => {
    backend.build.mockRejectedValue(new Error("builder rejected"));
    await expect(prepare()).rejects.toThrow("builder rejected"); expect(backend.secret).not.toHaveBeenCalled();
  });
}

it("keeps compound sign-token identity and source receipts bound before the build await", async () => {
  let release!: () => void;
  const built = await backend.build(); backend.build.mockClear();
  backend.build.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve(built); }));
  const input = quoteCompoundSchema.parse(VALID_ARGS.lp_compound_prepare);
  input.sourceSignatures = ["original-source"];
  const originalWallet = input.wallet;
  const pending = prepareCompoundTransaction(input);
  input.wallet = testKeypair(9).publicKey.toBase58(); input.sourceSignatures[0] = "replacement";
  // The module binding is lazy, so the registry must already have captured the original command.
  await vi.waitFor(() => expect(backend.build).toHaveBeenCalledOnce());
  release();
  const prepared = await pending;
  expect(backend.build).toHaveBeenCalledWith(originalWallet, input.positionMint, ["original-source"]);
  expect(await verifySignToken(prepared.signToken, SIGNING_SECRET)).toMatchObject({ wallet: originalWallet,
    submitArgs: { wallet: originalWallet } });
});

it("keeps browser-mint openRequest and sign-token wallet bound before the build await", async () => {
  let release!: () => void;
  const built = await backend.build(); backend.build.mockClear();
  backend.build.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve(built); }));
  const input = prepareOpenPositionSchema.parse(VALID_ARGS.lp_open_prepare);
  delete input.nftMint;
  const original = structuredClone(input);
  const pending = prepareOpenPosition(input);
  input.wallet = testKeypair(9).publicKey.toBase58(); input.poolId = testKeypair(10).publicKey.toBase58();
  input.amount = "999"; input.rangePreset = "wide"; input.resaleFloorBps = 0;
  await vi.waitFor(() => expect(backend.build).toHaveBeenCalledOnce()); release();
  const prepared = await pending;
  expect(await verifySignToken(prepared.signToken, SIGNING_SECRET)).toMatchObject({ wallet: original.wallet,
    submitArgs: { wallet: original.wallet }, openRequest: { selection: { poolId: original.poolId }, amount: original.amount,
      range: { preset: original.rangePreset }, floorBps: original.resaleFloorBps } });
});
