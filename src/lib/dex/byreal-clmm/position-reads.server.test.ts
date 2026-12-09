import { beforeEach, describe, expect, it, vi } from "vitest";
import { PublicKey } from "@solana/web3.js";
import { createByrealFakeChain, HELD_MINT, HELD_RANGE, OWNER, POOL, POOL_SQRT_X64, STRANGER, type ByrealFakeChain } from "./byreal-clmm.money.fixtures";
import { isByrealPositionsEnabled } from "@/lib/protocol-flags";
import { byrealClmmModule } from "./module";

const track = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/portfolio/schedule-venue-tracking", () => ({ scheduleVenueTracking: track }));
vi.mock("@/lib/position-performance-history", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/position-performance-history")>()),
  fetchPositionHistoryTransactions: vi.fn(async () => ({ items: [], truncated: false, signatureCount: 0, metric: {} })),
}));

import { getByrealPositionPerformance, listByrealWalletPositions, positionMintLooksLikeByreal, readByrealRangeFacts } from "./position-reads.server";

let chain: ByrealFakeChain;
const connection = () => chain.connection as never;
beforeEach(() => { chain = createByrealFakeChain({ autoLand: false }); });

describe("Byreal position reads (MCP list / range / matches)", () => {
  it("lists the wallet's allowlisted positions in the shared native shape", async () => {
    const rows = await listByrealWalletPositions(OWNER, { connection: connection() });
    expect(rows).toEqual([expect.objectContaining({
      protocol: "byreal-clmm", positionMint: HELD_MINT, poolId: POOL, tickLower: HELD_RANGE.tickLower, tickUpper: HELD_RANGE.tickUpper,
      rangeSide: "below", liquidity: "50000000000",
    })]);
    expect(await listByrealWalletPositions(STRANGER, { connection: connection() })).toEqual([]);
  });

  it("recognises a Byreal position mint and nothing else", async () => {
    expect(await positionMintLooksLikeByreal(HELD_MINT, { connection: connection() })).toBe(true);
    expect(await positionMintLooksLikeByreal(PublicKey.unique().toBase58(), { connection: connection() })).toBe(false);
  });

  it("reads range facts at the on-chain pool price (token B per token A)", async () => {
    const facts = await readByrealRangeFacts(HELD_MINT, { connection: connection() });
    expect(facts).toMatchObject({ positionMint: HELD_MINT, poolId: POOL, tickLower: HELD_RANGE.tickLower, tickUpper: HELD_RANGE.tickUpper });
    const ratio = Number(POOL_SQRT_X64) / 2 ** 64;
    expect(facts!.onChainPriceBPerA).toBeCloseTo(ratio * ratio * 10 ** (facts!.decimalsA - facts!.decimalsB), 12);
    expect(await readByrealRangeFacts(PublicKey.unique().toBase58(), { connection: connection() })).toBeNull();
  });

  it("performance is null for a mint that is not a Byreal position", async () => {
    expect(await getByrealPositionPerformance(PublicKey.unique().toBase58(), { connection: connection() })).toBeNull();
    expect(track).not.toHaveBeenCalled();
  });

  it("records an open Byreal position on the shared history row", async () => {
    const result = await getByrealPositionPerformance(HELD_MINT, { connection: connection(), wallet: OWNER, skipPricing: true });
    expect(result?.positionMint).toBe(HELD_MINT);
    expect(track).toHaveBeenCalledWith(expect.objectContaining({
      venue: "byreal-clmm", wallet: OWNER, context: expect.objectContaining({ positionMint: HELD_MINT }),
    }));
  });

  it("is registered as a native position reader behind the module, after Orca and Meteora", () => {
    expect(byrealClmmModule.positionReads).toMatchObject({ source: "byreal", order: 2, protocol: "byreal-clmm" });
    // Off in production like Orca's MCP reads; on in preview and development.
    expect(isByrealPositionsEnabled("production")).toBe(false);
    expect(isByrealPositionsEnabled("preview")).toBe(true);
    expect(isByrealPositionsEnabled("development")).toBe(true);
  });
});
