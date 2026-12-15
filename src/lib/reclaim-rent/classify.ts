import { UNSELECTED_BY_DEFAULT_MINTS, type KeptReason } from "./model";

/** Token-2022 account extensions that do not stop an account from being emptied and closed. */
const SAFE_ACCOUNT_EXTENSIONS: ReadonlySet<string> = new Set([
  "immutableOwner", "transferHookAccount", "pausableAccount", "transferFeeAmount", "memoTransfer", "cpiGuard",
]);

const NATIVE_MINT = "So11111111111111111111111111111111111111112";

/** What the scan read about one wallet token account (and, for a sweep, its mint and the destination). */
export type TokenAccountFacts = {
  address: string;
  wallet: string;
  owner: string;
  mint: string;
  amount: bigint;
  decimals: number;
  state: string;
  isNative: boolean;
  delegate: string | null;
  closeAuthority: string | null;
  extensions: readonly string[];
  /** Token-2022 transfer fees withheld inside the account. Must be zero to close. */
  withheld: bigint;
  isAta: boolean;
  /** The account was created by a `createAccountWithSeed` from this wallet (a harvest account). null: not looked up. */
  seededByWallet: boolean | null;
  /** Mint rules that decide whether a balance can be moved with a plain transfer. */
  mintRules: { transferHookProgram: string | null; transferFeeBps: number; paused: boolean } | null;
  /** The wallet's main account for the mint: whether it exists and can take a transfer. */
  destination: { exists: boolean; usable: boolean } | null;
};

type Verdict = { action: "close-empty" } | { action: "sweep" } | { action: "keep"; reason: KeptReason };
const keep = (reason: KeptReason): Verdict => ({ action: "keep", reason });

/**
 * Decides what the Reclaim rent button may do with one token account.
 *
 * - An empty account closes. A wSOL account with no balance counts as empty.
 * - A balance only moves out of a temporary account this wallet created itself (a seeded harvest account), into the
 *   wallet's own main account for that mint, and only when a plain transfer is allowed. Any other account that holds
 *   a balance, including every main (associated) account, stays.
 * - A position NFT (one token, no decimals) stays: an open position still needs it.
 * - Frozen, delegated, close-authority and unknown-extension accounts stay.
 */
export function classifyTokenAccount(account: TokenAccountFacts): Verdict {
  if (account.owner !== account.wallet) return keep("close-authority");
  if (account.state !== "initialized") return keep("frozen");
  if (account.delegate) return keep("delegate");
  if (account.closeAuthority && account.closeAuthority !== account.wallet) return keep("close-authority");
  if (account.extensions.some((name) => !SAFE_ACCOUNT_EXTENSIONS.has(name))) return keep("unsupported-extension");
  if (account.decimals === 0 && account.amount === 1n) return keep("position-nft");
  if (account.amount === 0n) return account.withheld > 0n ? keep("withheld-fees") : { action: "close-empty" };
  if (account.isNative) return keep("native-balance");
  if (account.isAta) return keep("holds-balance");
  if (account.mint === NATIVE_MINT) return keep("native-mint");
  if (account.seededByWallet !== true) return account.seededByWallet === false ? keep("holds-balance") : keep("unverified-origin");
  const rules = account.mintRules;
  if (!rules) return keep("unverified-origin");
  if (rules.transferHookProgram) return keep("transfer-hook");
  if (rules.transferFeeBps > 0) return keep("transfer-fee");
  if (rules.paused) return keep("paused");
  if (!account.destination?.usable) return keep("destination-unusable");
  return { action: "sweep" };
}

/** Everything starts ticked except the USDC and USDT main accounts (LJ 12/15). */
export function selectedByDefault(account: { mint: string; isAta: boolean }): boolean {
  return !(account.isAta && UNSELECTED_BY_DEFAULT_MINTS.has(account.mint));
}
