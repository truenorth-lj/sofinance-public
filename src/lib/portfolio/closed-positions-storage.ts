/**
 * Closed positions inclusion state: which closed positions should be included
 * in the cumulative fees stat. Persisted in localStorage per wallet.
 */

// Accept any string key (not enforcing PositionKey type to avoid circular deps)
export type ClosedPositionKey = string;

const STORAGE_KEY_PREFIX = "sofinance:closed-positions-included:";

function storageKey(wallet: string): string {
  return `${STORAGE_KEY_PREFIX}${wallet}`;
}

/**
 * Load which closed positions are included for a wallet.
 * Returns a Set of position keys that should be included in stats.
 */
export function loadIncludedClosedPositions(storage: Storage, wallet: string): Set<ClosedPositionKey> {
  try {
    const stored = storage.getItem(storageKey(wallet));
    if (!stored) return new Set();
    const parsed = JSON.parse(stored);
    if (Array.isArray(parsed)) return new Set(parsed.filter((item): item is string => typeof item === "string"));
    return new Set();
  } catch {
    return new Set();
  }
}

/**
 * Save which closed positions are included for a wallet.
 */
export function saveIncludedClosedPositions(storage: Storage, wallet: string, included: Set<ClosedPositionKey>): void {
  try {
    storage.setItem(storageKey(wallet), JSON.stringify([...included]));
  } catch {
    // Silently fail if storage is unavailable
  }
}

/**
 * Toggle inclusion state for one closed position.
 * Returns the new inclusion set.
 */
export function toggleClosedPositionInclusion(
  storage: Storage,
  wallet: string,
  positionKey: ClosedPositionKey,
): Set<ClosedPositionKey> {
  const included = loadIncludedClosedPositions(storage, wallet);
  if (included.has(positionKey)) {
    included.delete(positionKey);
  } else {
    included.add(positionKey);
  }
  saveIncludedClosedPositions(storage, wallet, included);
  return included;
}
