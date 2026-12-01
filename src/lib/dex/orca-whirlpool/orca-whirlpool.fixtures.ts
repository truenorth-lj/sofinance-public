import { getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import accounts from "../../../../packages/engine/src/fixtures/orca-positions-cbbtc-wbtc.json";

/**
 * Hermetic fixtures: no live API or RPC. The chain is the recorded mainnet capture of the cbBTC/WBTC whirlpool and
 * three of its positions (`orca-positions-cbbtc-wbtc.json`, public program state), plus the two mints and one
 * position NFT held by `owner`. Every money capability is unsupported, so there is nothing to replay over HTTP;
 * any fetch that reached the offline guard would fail the contract suite.
 *
 * Owner is a synthetic key (32 bytes of 7), not a user wallet. This file must not import the contract harness
 * (architecture-dex: only tests import `__contract__`).
 */
const CBBTC = "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij";
const WBTC = "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh";
const OWNER = new PublicKey(Buffer.alloc(32, 7)).toBase58();
/** The captured position below its range (ticks 18–38). */
const HELD_MINT = accounts.positionMints[accounts.positions.indexOf(accounts.positions[2]!)]!;

type Account = { owner: PublicKey; data: Buffer };

function mintAccount(decimals: number): Account {
  const data = Buffer.alloc(82);
  data[44] = decimals;
  data[45] = 1;
  return { owner: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"), data };
}

/** A read-only fake RPC over the captured accounts (what the Orca readers call; nothing can be sent). */
export function orcaFakeConnection() {
  const store = new Map<string, Account>();
  for (const [address, account] of Object.entries(accounts.accounts as Record<string, { owner: string; data: string }>)) {
    store.set(address, { owner: new PublicKey(account.owner), data: Buffer.from(account.data, "base64") });
  }
  store.set(CBBTC, mintAccount(8));
  store.set(WBTC, mintAccount(8));
  const nft = Buffer.alloc(165);
  new PublicKey(HELD_MINT).toBuffer().copy(nft, 0);
  new PublicKey(OWNER).toBuffer().copy(nft, 32);
  nft.writeBigUInt64LE(1n, 64);
  store.set(getAssociatedTokenAddressSync(new PublicKey(HELD_MINT), new PublicKey(OWNER), true, TOKEN_2022_PROGRAM_ID).toBase58(),
    { owner: TOKEN_2022_PROGRAM_ID, data: nft });
  return {
    getAccountInfo: async (key: PublicKey) => store.get(key.toBase58()) ?? null,
    getMultipleAccountsInfo: async (keys: PublicKey[]) => keys.map((key) => store.get(key.toBase58()) ?? null),
    getTokenAccountsByOwner: async (wallet: PublicKey, filter: { programId: PublicKey }) => ({
      context: { slot: 1 },
      value: [...store.entries()]
        .filter(([, account]) => account.owner.equals(filter.programId) && account.data.length === 165 && new PublicKey(account.data.subarray(32, 64)).equals(wallet))
        .map(([address, account]) => ({ pubkey: new PublicKey(address), account: { ...account, executable: false, lamports: 1, rentEpoch: 0 } })),
    }),
    getSignaturesForAddress: async () => [],
    getParsedTransaction: async () => null,
  };
}

export const orcaWhirlpoolFixtures = {
  owner: OWNER,
  expectedPositionKeys: [`orca-whirlpool:${HELD_MINT}`] as const,
  positionKey: `orca-whirlpool:${HELD_MINT}` as const,
  /** Required for every Solana DEX. Nothing prepares steps, so no mints are touched. */
  mintPrograms: {} as const,
  /**
   * The policy charges (Raydium's, LJ 11/30) even read-only, so the contract asks for a fee wallet to check against. A
   * synthetic key (32 bytes of 42); no read-only op prepares a step, so nothing is ever sent to it.
   */
  feeWallet: new PublicKey(Buffer.alloc(32, 42)).toBase58(),
};
