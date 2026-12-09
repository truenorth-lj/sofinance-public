import { observeTransaction } from "@/lib/dex/venue-programs";

/** How many open history rows one portfolio read will look up on chain. */
export const CLOSED_BACKFILL_ROWS = 2;
const CLOSED_BACKFILL_CANDIDATES = 8;
const SIGNATURE_LIMIT = 12;
const TRANSACTION_BUDGET = 4;
const ATTEMPT_TTL_MS = 10 * 60_000;
const DEADLINE_MS = 1_500;

const attempts = new Map<string, number>();

export type BackfillRow = { positionMint: string; positionAccount: string };

/** Skip mints checked recently, and keep the scan to a few rows. */
export function backfillCandidates<T extends { positionMint: string }>(rows: readonly T[], now = Date.now()): T[] {
  return rows.filter((row) => (attempts.get(row.positionMint) ?? 0) + ATTEMPT_TTL_MS <= now).slice(0, CLOSED_BACKFILL_ROWS);
}

export function noteBackfillAttempts(mints: readonly string[], now = Date.now()) {
  for (const mint of mints) {
    attempts.delete(mint);
    attempts.set(mint, now);
  }
  while (attempts.size > 500) attempts.delete(attempts.keys().next().value!);
}

/** Test hook. */
export function resetClosedPositionBackfill() { attempts.clear(); }

export const CLOSED_BACKFILL_CANDIDATE_LIMIT = CLOSED_BACKFILL_CANDIDATES;

export type BackfillChain = {
  getMultipleAccountsInfo(accounts: readonly string[]): Promise<readonly (unknown | null)[]>;
  getSignaturesForAddress(account: string): Promise<readonly { signature: string; err: unknown }[]>;
  getTransaction(signature: string): Promise<unknown>;
};

/**
 * History rows whose position account is gone. The close time comes from the same close/burn
 * check the history parser uses (`transactionClosesPosition`), over a short signature window.
 * An account that still exists is left open, even when its liquidity is 0.
 */
function until<T>(work: Promise<T>, deadline: number): Promise<T> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) return Promise.reject(new Error("deadline"));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("deadline")), remaining);
    work.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

export async function findBurnedPositionCloses(
  rows: readonly BackfillRow[],
  chain: BackfillChain,
  now = Date.now(),
): Promise<{ positionMint: string; closedAt: Date }[]> {
  const due = rows.slice(0, CLOSED_BACKFILL_ROWS);
  const deadline = now + DEADLINE_MS;
  if (!due.length) return [];
  let accounts: readonly (unknown | null)[];
  try {
    accounts = await until(chain.getMultipleAccountsInfo(due.map((row) => row.positionAccount)), deadline);
  } catch {
    return [];
  }
  const found: { positionMint: string; closedAt: Date }[] = [];
  let budget = TRANSACTION_BUDGET;
  for (let index = 0; index < due.length; index += 1) {
    if (Date.now() >= deadline || budget <= 0) break;
    if (accounts[index] !== null) continue;
    const row = due[index]!;
    let signatures: readonly { signature: string; err: unknown }[] = [];
    try {
      signatures = await until(chain.getSignaturesForAddress(row.positionAccount), deadline);
    } catch {
      continue;
    }
    for (const item of signatures.slice(0, SIGNATURE_LIMIT)) {
      if (Date.now() >= deadline || budget <= 0) break;
      if (item.err) continue;
      budget -= 1;
      let raw: unknown;
      try { raw = await until(chain.getTransaction(item.signature), deadline); } catch { continue; }
      const observed = observeTransaction(raw);
      if (!observed?.closesPosition(row.positionMint)) continue;
      found.push({ positionMint: row.positionMint, closedAt: new Date(observed.blockTime * 1000) });
      break;
    }
  }
  return found;
}
