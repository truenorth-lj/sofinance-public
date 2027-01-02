import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * HMAC issued after the server has simulated a signed cleanup. A later send may skip simulation only when this
 * permit matches that exact wallet, signature and lastValidBlockHeight. The client `rebroadcast` flag is not enough.
 */
function payload(wallet: string, signature: string, lastValidBlockHeight: number) {
  return `sofinance:cleanup-rebroadcast:v1:${wallet}:${signature}:${lastValidBlockHeight}`;
}

export function issueCleanupRebroadcastPermit(secret: string, wallet: string, signature: string, lastValidBlockHeight: number) {
  if (!secret) throw new Error("Missing server signing key");
  if (!Number.isSafeInteger(lastValidBlockHeight) || lastValidBlockHeight <= 0) throw new Error("Invalid last valid block height");
  return createHmac("sha256", secret).update(payload(wallet, signature, lastValidBlockHeight)).digest("hex");
}

export function verifyCleanupRebroadcastPermit(secret: string, wallet: string, signature: string, lastValidBlockHeight: unknown, permit: unknown) {
  if (!secret || typeof permit !== "string" || !/^[0-9a-f]{64}$/.test(permit) ||
    typeof signature !== "string" || !signature ||
    !Number.isSafeInteger(lastValidBlockHeight) || (lastValidBlockHeight as number) <= 0) return false;
  const expected = Buffer.from(issueCleanupRebroadcastPermit(secret, wallet, signature, lastValidBlockHeight as number), "hex");
  return timingSafeEqual(expected, Buffer.from(permit, "hex"));
}
