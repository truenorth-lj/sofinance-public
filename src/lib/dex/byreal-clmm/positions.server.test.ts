import { AccountLayout, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair, PublicKey } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { listByrealPositions } from "./positions.server";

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
