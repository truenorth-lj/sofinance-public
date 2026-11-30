import bs58 from "bs58";
import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import type { CompoundAccount, CompoundSummary } from "./compound-types";
import type { CompoundRecoverySummary } from "./compound-recovery-types";
import { assertWalletReturnedTransaction } from "./wallet-returned-tx";

type AttemptIdentity = { version: 1; wallet: string; positionMint: string; signature: string; createdAt: number };
export type CompoundAttempt = AttemptIdentity & (
  { kind: "compound"; summary: CompoundSummary } | { kind: "recovery"; summary: CompoundRecoverySummary; sourceSignature?: string }
);
export type CompoundReceipt = { wallet: string; positionMint: string; sourceSignature: string;
  compoundAccounts: [CompoundAccount, CompoundAccount] };
export type CompoundPrepared = { summary: CompoundSummary; permit: string; unsignedTransaction: string };
export type RecoveryPrepared = { summary: CompoundRecoverySummary; permit: string; unsignedTransaction: string };
type StorageRead = Pick<Storage, "getItem">;
type StorageWrite = StorageRead & Pick<Storage, "setItem"> & Partial<Pick<Storage, "removeItem">>;

/** Pre-Phase-B single slot per wallet. Still read and migrated onto the per-position key. */
export const legacyCompoundAttemptKey = (wallet: string) => `sofinance:compound:v1:${wallet}`;
/** One in-flight (or last) attempt per position, so overlapping Compound all rows cannot overwrite each other. */
export const compoundAttemptKey = (wallet: string, positionMint: string) =>
  `sofinance:compound:position:v1:${wallet}:${positionMint}`;
export const compoundReceiptsKey = (wallet: string) => `sofinance:compound-receipts:v1:${wallet}`;
export const receiptId = (receipt: { compoundAccounts: readonly CompoundAccount[] }) => receipt.compoundAccounts.map((item) => item.address).join(":");

function publicKey(value: unknown): value is string {
  try { return typeof value === "string" && new PublicKey(value).toBase58() === value; } catch { return false; }
}
function signature(value: unknown): value is string {
  try { return typeof value === "string" && bs58.decode(value).length === 64; } catch { return false; }
}
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
const raw = (value: unknown): value is string => typeof value === "string" && /^\d{1,40}$/.test(value);
const signedRaw = (value: unknown): value is string => typeof value === "string" && /^-?\d{1,40}$/.test(value);
const positiveInteger = (value: unknown) => Number.isSafeInteger(value) && (value as number) > 0;
const decimals = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 255;
function accounts(value: unknown): value is CompoundAccount[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 2 && value.every((item) => object(item) &&
    typeof item.seed === "string" && /^(?:[0-9a-f]{32}|[A-Za-z0-9_-]{22})$/.test(item.seed) &&
    publicKey(item.address) && publicKey(item.mint) && publicKey(item.program) &&
    [TOKEN_PROGRAM_ID.toBase58(), TOKEN_2022_PROGRAM_ID.toBase58()].includes(item.program) &&
    positiveInteger(item.space) && positiveInteger(item.rentLamports));
}
function completeSummary(summary: Record<string, unknown>) {
  const state = summary.state;
  if (!object(state) || !["mintA", "mintB", "nftAta", "programId", "vaultA", "vaultB"].every((key) => publicKey(state[key])) ||
    !decimals(state.decimalsA) || !decimals(state.decimalsB) || !Array.isArray(state.rewards) ||
    !state.rewards.every((reward) => object(reward) && publicKey(reward.mint) && publicKey(reward.vault) &&
      publicKey(reward.account) && decimals(reward.decimals) && raw(reward.estimatedAmount) && typeof reward.compounded === "boolean")) return false;
  if (summary.swaps !== undefined && (!Array.isArray(summary.swaps) || summary.swaps.length > 4 ||
    !summary.swaps.every((swap) => object(swap) && publicKey(swap.inputMint) && publicKey(swap.outputMint) &&
      publicKey(swap.poolId) && raw(swap.inputAmount) && raw(swap.minOutputAmount) && raw(swap.quotedOutputAmount) &&
      raw(swap.sqrtPriceAfterX64) && decimals(swap.inputDecimals) && decimals(swap.outputDecimals) &&
      (swap.simulatedOutputAmount === undefined || raw(swap.simulatedOutputAmount))))) return false;
  if (summary.priorSources !== undefined && (!Array.isArray(summary.priorSources) || summary.priorSources.length > 6 ||
    !summary.priorSources.every((source) => object(source) && signature(source.sourceSignature) &&
      ["address", "mint", "program", "destination"].every((key) => publicKey(source[key])) && raw(source.amount) &&
      positiveInteger(source.refundLamports)))) return false;
  return ["liquidity", "startingLiquidity", "amountMaxA", "amountMaxB", "simulatedEndingLiquidity", "simulatedDustA", "simulatedDustB", "maxSolDebitLamports"].every((key) => raw(summary[key])) &&
    signedRaw(summary.simulatedSolDebitLamports) &&
    object(summary.simulatedHarvest) && raw(summary.simulatedHarvest.a) && raw(summary.simulatedHarvest.b) &&
    Number.isSafeInteger(summary.feeLamports) && Number.isSafeInteger(summary.rentLamports) &&
    Array.isArray(summary.simulatedRewards) && summary.simulatedRewards.every((reward) => object(reward) && publicKey(reward.mint) && raw(reward.amount));
}
function completeRecoveryAccount(value: unknown) {
  return object(value) && raw(value.amount) && decimals(value.decimals) && publicKey(value.destination) && positiveInteger(value.sourceLamports);
}
export function parseCompoundAttempt(value: unknown, wallet: string): CompoundAttempt | null {
  if (!object(value) || value.version !== 1 || value.wallet !== wallet || !publicKey(value.wallet) ||
    !publicKey(value.positionMint) || !signature(value.signature) || !Number.isSafeInteger(value.createdAt) ||
    !object(value.summary) || !accounts(value.summary.compoundAccounts) ||
    !publicKey(value.summary.blockhash) || !positiveInteger(value.summary.lastValidBlockHeight) ||
    !positiveInteger(value.summary.expiresAt)) return null;
  if (value.kind === "compound") {
    const summary = value.summary;
    if (summary.operation !== "compound" || summary.simulated !== true || !accounts(summary.compoundAccounts) || summary.compoundAccounts.length !== 2 || summary.positionMint !== value.positionMint ||
      !object(summary.state) || summary.state.wallet !== wallet || typeof summary.liquidity !== "string" ||
      !/^\d+$/.test(summary.liquidity) || !publicKey(summary.positionAccount) || !publicKey(summary.poolId) || !completeSummary(summary)) return null;
  } else if (value.kind === "recovery") {
    if (value.summary.simulated !== true || value.summary.wallet !== wallet || value.summary.operation !== "recovery" ||
      !value.summary.compoundAccounts.every(completeRecoveryAccount) ||
      (value.sourceSignature !== undefined && !signature(value.sourceSignature))) return null;
  } else return null;
  return value as unknown as CompoundAttempt;
}
function readAttempt(storage: StorageRead, key: string, wallet: string) {
  const raw = storage.getItem(key);
  if (raw === null) return { attempt: null, invalid: false, raw: null as string | null };
  try {
    const attempt = parseCompoundAttempt(JSON.parse(raw), wallet);
    return { attempt, invalid: attempt === null, raw };
  } catch { return { attempt: null, invalid: true, raw }; }
}

/**
 * Load this position's attempt. If the per-position key is empty, a legacy per-wallet
 * record that belongs to this position is returned (and treated as invalid if it cannot be parsed).
 * A legacy record for a different position is ignored.
 */
export function loadCompoundAttempt(storage: StorageRead, wallet: string, positionMint: string) {
  const current = readAttempt(storage, compoundAttemptKey(wallet, positionMint), wallet);
  if (current.raw !== null) return { attempt: current.attempt, invalid: current.invalid };
  const legacy = readAttempt(storage, legacyCompoundAttemptKey(wallet), wallet);
  if (legacy.raw === null) return { attempt: null, invalid: false };
  if (legacy.invalid) return { attempt: null, invalid: true };
  if (legacy.attempt?.positionMint !== positionMint) return { attempt: null, invalid: false };
  return { attempt: legacy.attempt, invalid: false };
}

/** Move a legacy per-wallet record onto its per-position key so a later persist cannot clobber it. */
export function migrateLegacyCompoundAttempt(storage: StorageWrite, wallet: string) {
  const legacyKey = legacyCompoundAttemptKey(wallet);
  const legacy = readAttempt(storage, legacyKey, wallet);
  if (legacy.raw === null) return;
  if (legacy.attempt) {
    const dest = compoundAttemptKey(wallet, legacy.attempt.positionMint);
    if (storage.getItem(dest) === null) {
      storage.setItem(dest, legacy.raw);
      if (storage.getItem(dest) !== legacy.raw) throw new Error("Unable to migrate previous transaction record; transaction not broadcast");
    }
  } else {
    archiveRaw(storage, legacyKey, String(Date.now()));
  }
  if (!storage.removeItem) return;
  storage.removeItem(legacyKey);
  if (storage.getItem(legacyKey) !== null) throw new Error("Unable to clear previous transaction record; transaction not broadcast");
  if (legacy.attempt) rememberAttemptMint(storage, wallet, legacy.attempt.positionMint);
}

export const compoundAttemptIndexKey = (wallet: string) => `sofinance:compound:positions:v1:${wallet}`;

function readAttemptIndex(storage: StorageRead, wallet: string): string[] {
  const raw = storage.getItem(compoundAttemptIndexKey(wallet));
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.every((item) => publicKey(item))) return [];
    return parsed as string[];
  } catch {
    return [];
  }
}

function writeAttemptIndex(storage: StorageWrite, wallet: string, mints: readonly string[]) {
  const unique = [...new Set(mints)];
  const key = compoundAttemptIndexKey(wallet);
  if (unique.length === 0) {
    storage.removeItem?.(key);
    return;
  }
  storage.setItem(key, JSON.stringify(unique));
}

function rememberAttemptMint(storage: StorageWrite, wallet: string, positionMint: string) {
  const current = readAttemptIndex(storage, wallet);
  if (!current.includes(positionMint)) writeAttemptIndex(storage, wallet, [...current, positionMint]);
}

function forgetAttemptMint(storage: StorageWrite, wallet: string, positionMint: string) {
  const current = readAttemptIndex(storage, wallet);
  const next = current.filter((mint) => mint !== positionMint);
  if (next.length !== current.length) writeAttemptIndex(storage, wallet, next);
}

function enumeratedAttemptMints(storage: StorageRead, wallet: string): string[] {
  const store = storage as Partial<Storage>;
  if (typeof store.length !== "number" || typeof store.key !== "function") return [];
  const prefix = `sofinance:compound:position:v1:${wallet}:`;
  const mints: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (!key || !key.startsWith(prefix)) continue;
    const mint = key.slice(prefix.length);
    if (publicKey(mint)) mints.push(mint);
  }
  return mints;
}

/** Every saved per-position attempt for this wallet (legacy slot is migrated first). */
export function listCompoundAttempts(storage: StorageRead, wallet: string): { attempts: CompoundAttempt[]; invalid: boolean } {
  migrateLegacyCompoundAttempt(storage as StorageWrite, wallet);
  const mints = [...new Set([...readAttemptIndex(storage, wallet), ...enumeratedAttemptMints(storage, wallet)])];
  const attempts: CompoundAttempt[] = [];
  let invalid = false;
  for (const positionMint of mints) {
    const saved = readAttempt(storage, compoundAttemptKey(wallet, positionMint), wallet);
    if (saved.raw !== null && !saved.attempt) invalid = true;
    else if (saved.attempt) attempts.push(saved.attempt);
  }
  return { attempts, invalid };
}

/** Wallet-level recovery (no selected NFT): the newest saved attempt, if any. */
export function loadPrimaryWalletCompoundAttempt(storage: StorageRead, wallet: string) {
  const { attempts, invalid } = listCompoundAttempts(storage, wallet);
  if (invalid) return { attempt: null as CompoundAttempt | null, invalid: true };
  const attempt = attempts.slice().sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
  return { attempt, invalid: false };
}

export function loadCompoundReceipts(storage: StorageRead, wallet: string) {
  const raw = storage.getItem(compoundReceiptsKey(wallet));
  if (raw === null) return { receipts: [] as CompoundReceipt[], invalid: false };
  try {
    const values: unknown = JSON.parse(raw);
    if (!Array.isArray(values) || !values.every((value) => object(value) && value.wallet === wallet &&
      publicKey(value.positionMint) && signature(value.sourceSignature) && accounts(value.compoundAccounts) && value.compoundAccounts.length === 2)) {
      return { receipts: [] as CompoundReceipt[], invalid: true };
    }
    return { receipts: values as CompoundReceipt[], invalid: false };
  } catch { return { receipts: [] as CompoundReceipt[], invalid: true }; }
}

function archiveRaw(storage: StorageWrite, key: string, suffix: string) {
  const value = storage.getItem(key);
  if (value === null) return;
  let archiveKey = `${key}:history:${suffix}`;
  for (let index = 1; storage.getItem(archiveKey) !== null && storage.getItem(archiveKey) !== value; index++) {
    archiveKey = `${key}:history:${suffix}:${index}`;
  }
  storage.setItem(archiveKey, value);
  if (storage.getItem(archiveKey) !== value) throw new Error("Unable to preserve previous transaction record; transaction not broadcast");
}

/**
 * Apply a synchronous update to the wallet's receipt list. Re-reads immediately before
 * writing so two overlapping confirms cannot drop each other's receipts.
 */
function updateCompoundReceipts(
  storage: StorageWrite,
  wallet: string,
  mutate: (receipts: CompoundReceipt[]) => CompoundReceipt[],
  options: { archiveInvalid?: boolean; emptyError: string; writeError: string; invalidError: string },
) {
  const key = compoundReceiptsKey(wallet);
  const previous = loadCompoundReceipts(storage, wallet);
  if (previous.invalid) {
    if (!options.archiveInvalid) throw new Error(options.invalidError);
    archiveRaw(storage, key, String(Date.now()));
  }
  const baseline = previous.invalid ? [] : previous.receipts;
  const next = mutate(baseline);
  if (next === baseline) return;
  // Re-read: a same-tick caller may have appended already; merge from the latest snapshot.
  const latest = loadCompoundReceipts(storage, wallet);
  if (!previous.invalid && latest.invalid) throw new Error(options.invalidError);
  const latestList = latest.invalid ? [] : latest.receipts;
  const merged = latestList === baseline ? next : mutate(latestList);
  const body = JSON.stringify(merged);
  storage.setItem(key, body);
  if (storage.getItem(key) !== body) throw new Error(options.writeError);
}

export function persistCompoundReceipt(storage: StorageWrite, receipt: CompoundReceipt, archiveInvalid = false) {
  if (!publicKey(receipt.wallet) || !publicKey(receipt.positionMint) || !signature(receipt.sourceSignature) ||
    !accounts(receipt.compoundAccounts) || receipt.compoundAccounts.length !== 2) {
    throw new Error("Harvest account record cannot be verified");
  }
  updateCompoundReceipts(storage, receipt.wallet, (receipts) => {
    const next = [...receipts.filter((item) => receiptId(item) !== receiptId(receipt)), receipt];
    return next.length === receipts.length && receipts.some((item) => receiptId(item) === receiptId(receipt)
      && item.sourceSignature === receipt.sourceSignature) ? receipts : next;
  }, {
    archiveInvalid,
    invalidError: "Compound balance record cannot be read; please verify records, transaction not broadcast",
    writeError: "Unable to save harvest account record; transaction not broadcast",
    emptyError: "",
  });
}

// Persist recovery addresses first. A storage failure must prevent broadcast; prior unresolved receipts survive.
export function persistCompoundAttempt(storage: StorageWrite, attempt: CompoundAttempt) {
  migrateLegacyCompoundAttempt(storage, attempt.wallet);
  rememberAttemptMint(storage, attempt.wallet, attempt.positionMint);
  const key = compoundAttemptKey(attempt.wallet, attempt.positionMint);
  const previous = loadCompoundAttempt(storage, attempt.wallet, attempt.positionMint);
  if (storage.getItem(key) !== null) {
    archiveRaw(storage, key, previous.attempt?.signature ?? String(Date.now()));
  }
  if (attempt.kind === "compound") {
    const receipt: CompoundReceipt = { wallet: attempt.wallet, positionMint: attempt.positionMint,
      sourceSignature: attempt.signature, compoundAccounts: attempt.summary.compoundAccounts };
    persistCompoundReceipt(storage, receipt, true);
  }
  storage.setItem(key, JSON.stringify(attempt));
  if (storage.getItem(key) !== JSON.stringify(attempt)) {
    throw new Error("Unable to save transaction signature; transaction not broadcast");
  }
}
export function removeRecoveredReceipt(storage: StorageWrite, attempt: CompoundAttempt) {
  updateCompoundReceipts(storage, attempt.wallet, (receipts) => {
    const recoveredAddresses = attempt.summary.compoundAccounts.map((item) => item.address);
    return receipts.filter((item) =>
      attempt.kind === "recovery" && attempt.sourceSignature ? item.sourceSignature !== attempt.sourceSignature :
        !item.compoundAccounts.every((account) => recoveredAddresses.includes(account.address)));
  }, {
    invalidError: "Balance recovered, but local records need verification",
    writeError: "Balance recovered, but unable to update local harvest account records",
    emptyError: "",
  });
}

// Pre-broadcast receipts exist so a crash after send can still recover ATAs. Expired or
// failed compounds never create those accounts (Solana txs are atomic); drop only this
// attempt's receipt so the next prepare does not look up a signature that never landed.
export function abandonUnsentCompoundAttempt(storage: StorageWrite, attempt: CompoundAttempt) {
  removeUnconfirmedCompoundReceipt(storage, attempt);
  const saved = loadCompoundAttempt(storage, attempt.wallet, attempt.positionMint);
  if (saved.invalid) throw new Error("Compound was not sent, but local records need verification");
  if (saved.attempt?.signature !== attempt.signature) return;
  const key = compoundAttemptKey(attempt.wallet, attempt.positionMint);
  if (!storage.removeItem) throw new Error("Unable to clear unsent compound record");
  storage.removeItem(key);
  if (storage.getItem(key) !== null) throw new Error("Unable to clear unsent compound record");
  forgetAttemptMint(storage, attempt.wallet, attempt.positionMint);
  const legacyKey = legacyCompoundAttemptKey(attempt.wallet);
  const legacy = readAttempt(storage, legacyKey, attempt.wallet);
  if (legacy.attempt?.signature === attempt.signature) {
    storage.removeItem(legacyKey);
    if (storage.getItem(legacyKey) !== null) throw new Error("Unable to clear unsent compound record");
  }
}

export function removeUnconfirmedCompoundReceipt(storage: StorageWrite, attempt: CompoundAttempt) {
  if (attempt.kind !== "compound") return;
  updateCompoundReceipts(storage, attempt.wallet, (receipts) => {
    const remaining = receipts.filter((receipt) => receipt.sourceSignature !== attempt.signature);
    return remaining.length === receipts.length ? receipts : remaining;
  }, {
    invalidError: "Compound did not complete, but local harvest account records need verification",
    writeError: "Unable to clear unconfirmed harvest account record",
    emptyError: "",
  });
}

// Call only after chain confirmation: a prepared or ambiguous transaction has not consumed the old accounts.
export function removeConsumedCompoundReceipts(storage: StorageWrite, attempt: CompoundAttempt) {
  if (attempt.kind !== "compound") return;
  const sources = attempt.summary.priorSources || [];
  if (sources.length === 0) return;
  const saved = loadCompoundReceipts(storage, attempt.wallet);
  if (saved.invalid) throw new Error("Compound confirmed, but prior harvest account records need verification");
  const serialized = JSON.stringify(saved.receipts.filter((receipt) =>
    receipt.sourceSignature === attempt.signature || !receipt.compoundAccounts.every((account) =>
      sources.some((source) => source.sourceSignature === receipt.sourceSignature && source.address === account.address))));
  storage.setItem(compoundReceiptsKey(attempt.wallet), serialized);
  if (storage.getItem(compoundReceiptsKey(attempt.wallet)) !== serialized) {
    throw new Error("Compound confirmed, but unable to update prior harvest account records");
  }
}

// Wallet-returned tx is the source of truth. Extra Lighthouse / compute-budget
// instructions are allowed; dropping a required signer or core ix is not.
export function signedCompoundTransaction(signed: VersionedTransaction, prepared: VersionedTransaction, wallet: string) {
  assertWalletReturnedTransaction(prepared, signed, wallet);
  if (signed.message.staticAccountKeys[0]?.toBase58() !== wallet) throw new Error("Signing wallet does not match transaction payer");
  const bytes = signed.signatures[0];
  if (!bytes || bytes.every((byte) => byte === 0)) throw new Error("Wallet did not return transaction signature");
  return { signature: bs58.encode(bytes), signedTransaction: btoa(String.fromCharCode(...signed.serialize())) };
}
