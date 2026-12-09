import { PublicKey } from "@solana/web3.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VENUE_PROGRAM_IDS } from "@/lib/dex/venue-programs";

const enabled = vi.hoisted(() => ({ value: true }));
const db = vi.hoisted(() => {
  const onConflictDoUpdate = vi.fn<(update: { setWhere?: unknown }) => Promise<void>>(async () => undefined);
  const values = vi.fn<(row: Record<string, unknown>) => { onConflictDoUpdate: typeof onConflictDoUpdate }>(
    () => ({ onConflictDoUpdate }),
  );
  const insert = vi.fn(() => ({ values }));
  return { insert, values, onConflictDoUpdate };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/config/rwa-env", () => ({ getRwaConfig: () => ({ positionHistoryEnabled: enabled.value }) }));
vi.mock("@/lib/rwa-database", () => ({ getRwaDatabase: () => ({}) }));
vi.mock("drizzle-orm/postgres-js", () => ({ drizzle: () => ({ insert: db.insert }) }));

import { trackVenuePosition } from "./update-position-tracking";

const mint = PublicKey.unique().toBase58();
const wallet = PublicKey.unique().toBase58();
const context = {
  positionMint: mint, positionAccount: mint, poolId: mint,
  mintA: mint, mintB: mint, vaultA: mint, vaultB: mint,
};

beforeEach(() => {
  enabled.value = true;
  db.insert.mockClear();
  db.values.mockClear();
  db.onConflictDoUpdate.mockClear();
});

describe("trackVenuePosition", () => {
  it.each(Object.entries(VENUE_PROGRAM_IDS))("writes an open %s row and does not set closed_at", async (venue, programId) => {
    await trackVenuePosition({
      venue, wallet, context, openedAt: new Date("2024-01-02T00:00:00.000Z"),
    });
    expect(db.values).toHaveBeenCalledWith(expect.objectContaining({
      positionMint: mint, programId, venue, wallet, openedAt: "2024-01-02T00:00:00.000Z",
    }));
    expect(db.values.mock.calls[0]?.[0]).not.toHaveProperty("closedAt");
    const update = db.onConflictDoUpdate.mock.calls.at(0)?.at(0);
    expect(update?.setWhere).toBeTruthy();
  });

  it("does not write when history storage is off", async () => {
    enabled.value = false;
    await trackVenuePosition({ venue: "orca-whirlpool", wallet, context, openedAt: null });
    expect(db.insert).not.toHaveBeenCalled();
  });
});
