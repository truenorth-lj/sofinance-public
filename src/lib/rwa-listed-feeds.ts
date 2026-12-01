import { FEED_KEY, FEED_KEY_METEORA, FEED_KEY_ORCA, type SolanaFeedKey } from "./rwa-store-types";

/**
 * The Solana feeds the pool list reads (`/api/rwa-pairs`, `/pools`, homepage): the Raydium feed, the
 * Meteora DLMM scan feed and the curated Orca Whirlpool feed.
 */
export function listedSolanaFeedKeys(): SolanaFeedKey[] {
  return [FEED_KEY, FEED_KEY_METEORA, FEED_KEY_ORCA];
}

/**
 * Rollout guard: the listed feeds a gateway on the previous store build accepts (its request schema predates the
 * Orca feed key and answers 400 INVALID_REQUEST). Equal to `keys` when nothing needs dropping. Removable once the
 * gateway and the web app run the same build.
 */
export function feedKeysForPreviousGateway(keys: readonly SolanaFeedKey[]): SolanaFeedKey[] {
  return keys.filter((key) => key !== FEED_KEY_ORCA);
}
