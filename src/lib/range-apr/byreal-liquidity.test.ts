import { PublicKey, type AccountInfo, type Connection } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import fixture from "../../../packages/engine/src/protocols/byreal/fixtures/spcx-liquidity-accounts.json";
import { decodeByrealPool } from "@sofinance/engine/protocols/byreal/layout";
import { byrealTickArrayPda } from "@sofinance/engine/protocols/byreal/pda";
import { readByrealPoolLiquidity } from "./byreal-liquidity";

const POOL = fixture.pool;
type Raw = Record<string, { owner: string; data: string } | null>;
const FIXTURE = fixture.accounts as Raw;
const accounts = (overrides: Raw = {}): Raw => ({ ...FIXTURE, ...overrides });

function fakeConnection(raw: Raw = accounts()) {
  const info = (key: PublicKey): AccountInfo<Buffer> | null => {
    const entry = raw[key.toBase58()];
    return entry ? { owner: new PublicKey(entry.owner), data: Buffer.from(entry.data, "base64"), lamports: 1, executable: false, rentEpoch: 0 } : null;
  };
  const calls: string[][] = [];
  const connection = {
    getAccountInfo: async (key: PublicKey) => { calls.push([key.toBase58()]); return info(key); },
    getMultipleAccountsInfo: async (keys: PublicKey[]) => { calls.push(keys.map((key) => key.toBase58())); return keys.map(info); },
  } as unknown as Connection;
  return { connection, calls };
}
const arrayKey = (start: number) => byrealTickArrayPda(new PublicKey(POOL), start).toBase58();

describe("readByrealPoolLiquidity (captured mainnet SPCX/SPCXx accounts)", () => {
  it("rebuilds the liquidity distribution around the current tick", async () => {
    const { connection, calls } = fakeConnection();
    const chain = await readByrealPoolLiquidity(POOL, connection);
    const pool = decodeByrealPool(Buffer.from(FIXTURE[POOL]!.data, "base64"));
    expect(chain).toMatchObject({
      poolId: POOL, decimalsA: 6, decimalsB: 8, tickSpacing: 1, tickCurrent: pool.tickCurrent, sqrtPriceX64: pool.sqrtPriceX64.toString(),
    });
    // Two reads: the pool, then every tick array covering the window in one batch.
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual(fixture.starts.map(arrayKey));
    // ±300 one-tick bins; the current bin holds exactly the pool's active liquidity.
    expect(chain.bins).toHaveLength(601);
    expect(chain.bins.find((bin) => bin.tick === pool.tickCurrent)!.liquidity).toBe(Number(pool.liquidity));
    expect(chain.bins.every((bin) => bin.liquidity >= 0)).toBe(true);
    // Real liquidity steps exist around the price (positions' edges), so the profile is not flat.
    expect(new Set(chain.bins.map((bin) => bin.liquidity)).size).toBeGreaterThan(3);
  });

  it("treats a missing tick array as having no initialised ticks", async () => {
    const { connection } = fakeConnection(accounts({ [arrayKey(46_020)]: null }));
    const chain = await readByrealPoolLiquidity(POOL, connection);
    const full = await readByrealPoolLiquidity(POOL, fakeConnection().connection);
    expect(chain.bins.map((bin) => bin.liquidity)).not.toEqual(full.bins.map((bin) => bin.liquidity));
  });

  it("refuses non-allowlisted pools without any RPC call", async () => {
    const { connection, calls } = fakeConnection();
    await expect(readByrealPoolLiquidity("5MBpNcWTqiWy3pZX17pYfgP2ZxrSkok4naQWLj3XLDLY", connection)).rejects.toThrow(/allowlisted/);
    expect(calls).toHaveLength(0);
  });

  it("rejects a pool account with the wrong owner", async () => {
    const wrong = { ...FIXTURE[POOL]!, owner: "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK" };
    await expect(readByrealPoolLiquidity(POOL, fakeConnection(accounts({ [POOL]: wrong })).connection)).rejects.toThrow(/does not exist/);
  });

  it("rejects a tick array from another start index or owned by another program", async () => {
    const swapped = accounts({ [arrayKey(46_020)]: FIXTURE[arrayKey(46_080)]! });
    await expect(readByrealPoolLiquidity(POOL, fakeConnection(swapped).connection)).rejects.toThrow(/start index mismatch/);
    const foreign = { ...FIXTURE[arrayKey(46_020)]!, owner: "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK" };
    await expect(readByrealPoolLiquidity(POOL, fakeConnection(accounts({ [arrayKey(46_020)]: foreign })).connection)).rejects.toThrow(/owner mismatch/);
  });
});
