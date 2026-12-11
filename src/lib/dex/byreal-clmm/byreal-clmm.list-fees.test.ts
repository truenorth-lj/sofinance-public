import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PublicKey } from "@solana/web3.js";
import { createByrealFakeChain, HELD_FEES, HELD_MINT, OWNER, type ByrealFakeChain } from "./byreal-clmm.money.fixtures";
import { byrealClmmModule } from "./module";

const chain = vi.hoisted(() => ({ current: undefined as ByrealFakeChain | undefined }));

vi.mock("server-only", () => ({}));
vi.mock("@sofinance/engine/rpc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sofinance/engine/rpc")>()),
  rpcConnection: () => chain.current!.connection,
}));

/** A range whose boundary tick arrays the fake chain does not hold, so its fee read fails. */
const UNREADABLE_RANGE = { tickLower: 20_000, tickUpper: 20_100 } as const;
const HELD_FEES_RAW = { a: HELD_FEES.a.toString(), b: HELD_FEES.b.toString() };

describe("Byreal My positions list: one unreadable fee read", () => {
  const create = byrealClmmModule.adapter;
  if (!create) throw new Error("Byreal adapter is not registered");
  let logged: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    chain.current = createByrealFakeChain({ autoLand: false });
    logged = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => logged.mockRestore());

  it("lists every position with its fees when all reads work", async () => {
    const positions = await (await create()).listPositions(OWNER);
    expect(positions.map((position) => position.nativeId)).toEqual([HELD_MINT]);
    expect(positions[0]!.holdings!.unclaimedFeesRaw).toEqual(HELD_FEES_RAW);
    expect(logged).not.toHaveBeenCalled();
  });

  it("keeps the list when one position's tick read fails: only that row's fees are null", async () => {
    const broken = PublicKey.unique().toBase58();
    chain.current!.installOwnedPosition(broken, UNREADABLE_RANGE, 50_000_000_000n, { a: 5n, b: 7n });
    const positions = await (await create()).listPositions(OWNER);
    const byMint = new Map(positions.map((position) => [position.nativeId, position]));
    expect([...byMint.keys()].sort()).toEqual([HELD_MINT, broken].sort());
    expect(byMint.get(HELD_MINT)!.holdings!.unclaimedFeesRaw).toEqual(HELD_FEES_RAW);
    expect(byMint.get(broken)!.holdings!.unclaimedFeesRaw).toBeNull();
    // The rest of the broken row is still real: its liquidity is shown, only the fee figure is unreadable.
    expect(byMint.get(broken)!.holdings!.liquidityRaw).not.toBeNull();
    expect(logged).toHaveBeenCalledTimes(1);
    expect(String(logged.mock.calls[0]![0])).toMatch(/unclaimed fees unreadable for one position/);
  });

  it("still lists a wallet whose every fee read fails, each row with null fees", async () => {
    const [first, second] = [PublicKey.unique().toBase58(), PublicKey.unique().toBase58()];
    chain.current!.installOwnedPosition(first, UNREADABLE_RANGE, 50_000_000_000n);
    chain.current!.installOwnedPosition(second, { tickLower: 20_200, tickUpper: 20_300 }, 50_000_000_000n);
    const positions = await (await create()).listPositions(OWNER);
    const broken = positions.filter((position) => position.nativeId !== HELD_MINT);
    expect(broken).toHaveLength(2);
    expect(broken.every((position) => position.holdings!.unclaimedFeesRaw === null)).toBe(true);
    expect(positions.find((position) => position.nativeId === HELD_MINT)!.holdings!.unclaimedFeesRaw).toEqual(HELD_FEES_RAW);
  });

  it("does not hide a position that cannot be read on its own: a single read still throws", async () => {
    const broken = PublicKey.unique().toBase58();
    chain.current!.installOwnedPosition(broken, UNREADABLE_RANGE, 50_000_000_000n);
    await expect((await create()).readPosition(`byreal-clmm:${broken}` as const)).rejects.toThrow();
  });
});
