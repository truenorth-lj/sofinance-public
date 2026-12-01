import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { DexError, DexUnsupportedError } from "../errors";
import { createOrcaWhirlpoolAdapter } from "./adapter.server";
import { orcaWhirlpoolDescriptorFor } from "./descriptor";
import { orcaFakeConnection, orcaWhirlpoolFixtures } from "./orca-whirlpool.fixtures";

const POOL = "4v8ufj8Hj7UvFgtofQJAtzUud5xomwZfEqfCTHZ4wM72";
const CBBTC = "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij";
const WBTC = "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh";
const adapter = () => createOrcaWhirlpoolAdapter({ connection: () => orcaFakeConnection() as never });

describe("Orca Whirlpool adapter (read-only)", () => {
  it("lists the owner's position NFT in a curated pool as a unified row, ranged in token B per token A", async () => {
    const [row, ...rest] = await adapter().listPositions(orcaWhirlpoolFixtures.owner);
    expect(rest).toEqual([]);
    expect(row).toMatchObject({
      key: orcaWhirlpoolFixtures.positionKey, source: "orca-whirlpool", chain: "solana", poolId: POOL,
      tokenA: { id: CBBTC, decimals: 8 }, tokenB: { id: WBTC, decimals: 8 }, rangeStatus: "below",
      native: { poolId: POOL, tickLower: 18, tickUpper: 38 },
    });
    // 1.0001^tick at equal decimals.
    expect(row!.range).toMatchObject({ mode: "price" });
    expect((row!.range as { lower: number }).lower).toBeCloseTo(1.0001 ** 18, 10);
    expect((row!.range as { upper: number }).upper).toBeCloseTo(1.0001 ** 38, 10);
    // Below the range the position is all token A.
    expect(row!.holdings!.liquidityRaw!.b).toBe("0");
    expect(BigInt(row!.holdings!.liquidityRaw!.a)).toBeGreaterThan(0n);
    expect(row!.holdings!.unclaimedFeesRaw).toEqual({ a: expect.stringMatching(/^\d+$/), b: expect.stringMatching(/^\d+$/) });
    expect(await adapter().readPosition(orcaWhirlpoolFixtures.positionKey)).toEqual(row);
  });

  it("lists nothing for another wallet and refuses keys of another DEX or malformed ids", async () => {
    expect(await adapter().listPositions("11111111111111111111111111111111")).toEqual([]);
    await expect(adapter().readPosition("meteora-dlmm:abc")).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    await expect(adapter().readPosition("orca-whirlpool:not-base58!")).rejects.toBeInstanceOf(DexError);
    expect(await adapter().readPosition(`orca-whirlpool:${"1".repeat(32)}`)).toBeNull();
  });

  it("maps a performance report to the summary plus the UI report, and 404s a mint with no Orca position", async () => {
    const report = { positionMint: "m", poolId: POOL, truncated: false, openedAtIso: "2026-11-01T00:00:00.000Z", cashflows: { openCount: 1, increaseCount: 0, decreaseCount: 0 },
      metrics: { depositedUsd: 100, withdrawnPrincipalUsd: 0, feesCollectedUsd: 1, uncollectedFeesUsd: 2, currentEquityUsd: 101, pnlUsd: 3 } };
    const readPerformance = vi.fn(async () => report as never);
    const result = await createOrcaWhirlpoolAdapter({ connection: () => orcaFakeConnection() as never, readPerformance }).performance(orcaWhirlpoolFixtures.positionKey);
    expect(result).toMatchObject({ key: orcaWhirlpoolFixtures.positionKey, depositedUsd: 100, withdrawnUsd: 0, feesClaimedUsd: 1, feesUnclaimedUsd: 2,
      currentValueUsd: 101, pnlUsd: 3, partial: false, report: { poolId: POOL, cashflows: { openCount: 1 } } });
    expect(readPerformance).toHaveBeenCalledWith(orcaWhirlpoolFixtures.positionKey.split(":")[1], expect.objectContaining({ connection: expect.anything() }));
    const missing = createOrcaWhirlpoolAdapter({ connection: () => orcaFakeConnection() as never, readPerformance: vi.fn(async () => null) });
    await expect(missing.performance(orcaWhirlpoolFixtures.positionKey)).rejects.toMatchObject({ code: "POSITION_NOT_FOUND" });
  });

  it("read-only where the money-ops flag is off (preview): quotes, builds and signs nothing, every money op is unsupported", async () => {
    const orca = createOrcaWhirlpoolAdapter({ connection: () => orcaFakeConnection() as never, descriptor: orcaWhirlpoolDescriptorFor(false) });
    const key = orcaWhirlpoolFixtures.positionKey, owner = orcaWhirlpoolFixtures.owner;
    for (const run of [
      () => orca.quoteOpen({} as never), () => orca.previewWithdraw(key, {} as never), () => orca.prepareOpen({} as never, { step: 1, priorSignatures: [] }),
      () => orca.prepareAdd(key, owner, {} as never, { step: 1, priorSignatures: [] }), () => orca.prepareWithdraw(key, owner, {} as never, { step: 1, priorSignatures: [] }),
      () => orca.prepareClaim(key, owner, { step: 1, priorSignatures: [] }), () => orca.prepareCompound(key, owner, { step: 1, priorSignatures: [] }),
    ]) await expect(run()).rejects.toBeInstanceOf(DexUnsupportedError);
    // The policy is declared (Raydium's, LJ 11/30) but read-only has no op that could charge it.
    expect(orca.descriptor.meta.feePolicy.open).toEqual({ kind: "swap-input-bps", bps: 10 });
  });

  it("the default adapter (production flag on) supports the money ops at the same 10 bps policy", () => {
    const orca = adapter();
    expect(orca.descriptor.capabilities.open.supported).toBe(true);
    expect(orca.descriptor.capabilities.withdraw.supported).toBe(true);
    expect(orca.descriptor.meta.feePolicy.open).toEqual({ kind: "swap-input-bps", bps: 10 });
  });
});
