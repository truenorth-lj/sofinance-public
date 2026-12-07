import { AccountLayout, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair, PublicKey } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import liquidityFixture from "../../../../packages/engine/src/protocols/byreal/fixtures/spcx-liquidity-accounts.json";
import { BYREAL_ALLOWLISTED_POOLS } from "@sofinance/engine/protocols/byreal/constants";
import { decodeByrealPool, type ByrealPersonalPosition } from "@sofinance/engine/protocols/byreal/layout";
import { listByrealPositions, readByrealUncollectedFees } from "./positions.server";

function nft(owner: PublicKey) {
  const data = Buffer.alloc(AccountLayout.span);
  AccountLayout.encode({
    mint: Keypair.generate().publicKey, owner, amount: 1n, delegateOption: 0, delegate: PublicKey.default, state: 1,
    isNativeOption: 0, isNative: 0n, delegatedAmount: 0n, closeAuthorityOption: 0, closeAuthority: PublicKey.default,
  }, data);
  return { pubkey: Keypair.generate().publicKey, account: { data, owner: TOKEN_2022_PROGRAM_ID, lamports: 1, executable: false, rentEpoch: 0 } };
}

describe("listByrealPositions", () => {
  it("reads personal-position accounts in batches of 100", async () => {
    const owner = Keypair.generate().publicKey;
    const sizes: number[] = [];
    const connection = {
      getTokenAccountsByOwner: async (_wallet: PublicKey, filter: { programId: PublicKey }) => ({
        value: filter.programId.equals(TOKEN_2022_PROGRAM_ID) ? Array.from({ length: 250 }, () => nft(owner)) : [],
      }),
      getMultipleAccountsInfo: async (keys: PublicKey[]) => {
        sizes.push(keys.length);
        return keys.map(() => null);
      },
    };
    await expect(listByrealPositions(owner.toBase58(), connection as never)).resolves.toEqual([]);
    expect(sizes).toEqual([100, 100, 50]);
  });

  it("does not ask for accounts when the wallet holds no amount-1 token", async () => {
    const owner = Keypair.generate().publicKey;
    const connection = {
      getTokenAccountsByOwner: async () => ({ value: [] }),
      getMultipleAccountsInfo: async () => { throw new Error("should not be called"); },
    };
    await expect(listByrealPositions(owner.toBase58(), connection as never)).resolves.toEqual([]);
    expect(TOKEN_PROGRAM_ID).toBeTruthy();
  });
});

describe("readByrealUncollectedFees (live SPCX pool and tick arrays)", () => {
  const ACCOUNTS = liquidityFixture.accounts as Record<string, { owner: string; data: string } | null>;
  const POOL = BYREAL_ALLOWLISTED_POOLS[0]!.poolAddress;
  const state = decodeByrealPool(Buffer.from(ACCOUNTS[POOL]!.data, "base64"));
  const pool = { poolId: POOL, state };
  const connection = {
    getMultipleAccountsInfo: async (keys: PublicKey[]) => keys.map((key) => {
      const entry = ACCOUNTS[key.toBase58()];
      return entry ? { owner: new PublicKey(entry.owner), data: Buffer.from(entry.data, "base64"), lamports: 1, executable: false, rentEpoch: 0 } : null;
    }),
  };
  const position = (over: Partial<ByrealPersonalPosition> = {}): ByrealPersonalPosition => ({
    nftMint: "m", poolId: POOL, tickLower: 46_043, tickUpper: 46_068, liquidity: 1n << 40n,
    feeGrowthInside0LastX64: 0n, feeGrowthInside1LastX64: 0n, tokenFeesOwed0: 5n, tokenFeesOwed1: 7n, rewardOwed: 0n, ...over,
  });

  it("is the settled fees plus liquidity x (fee growth inside the range - its checkpoint)", async () => {
    // inside = global - lower outside - upper outside (the pool's tick 46,060 is inside 46,043..46,068):
    // 0: 157,213,335,005,259 - 117,302,696,859,811 - 2,640,032,687,054 = 37,270,605,458,394 -> x 2^40 / 2^64 = 2,221,501 (+5 owed)
    expect(await readByrealUncollectedFees(connection, pool, position())).toEqual({ a: 2_221_506n, b: 215_118_192n });
  });

  it("counts only the growth since the checkpoint", async () => {
    const caught = position({ feeGrowthInside0LastX64: 37_270_605_458_394n, feeGrowthInside1LastX64: 3_609_084_269_293_237n });
    expect(await readByrealUncollectedFees(connection, pool, caught)).toEqual({ a: 5n, b: 7n });
  });

  it("an empty position owes what it has settled, with no account read", async () => {
    const reads = vi.fn();
    expect(await readByrealUncollectedFees({ getMultipleAccountsInfo: reads }, pool, position({ liquidity: 0n }))).toEqual({ a: 5n, b: 7n });
    expect(reads).not.toHaveBeenCalled();
  });

  it("throws rather than guess when a boundary array or tick cannot be read", async () => {
    await expect(readByrealUncollectedFees({ getMultipleAccountsInfo: async (keys: PublicKey[]) => keys.map(() => null) }, pool, position())).rejects.toThrow(/tick array missing/);
    await expect(readByrealUncollectedFees(connection, pool, position({ tickLower: 46_021 }))).rejects.toThrow(/tick not initialized/);
    const wrongOwner = { getMultipleAccountsInfo: async (keys: PublicKey[]) => (await connection.getMultipleAccountsInfo(keys)).map((info) => (info ? { ...info, owner: PublicKey.default } : info)) };
    await expect(readByrealUncollectedFees(wrongOwner, pool, position())).rejects.toThrow(/tick array missing/);
  });
});
