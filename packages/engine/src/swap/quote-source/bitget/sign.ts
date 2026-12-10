import { createHmac } from "node:crypto";

/**
 * Bitget Wallet API signature (https://web3.bitget.com/en/docs/authentication): HMAC-SHA256 over compact JSON
 * of { apiPath, body, ...query, x-api-key, x-api-timestamp } with keys sorted, base64-encoded. `body` is the
 * raw JSON string exactly as sent.
 */
export function bitgetSignature(input: {
  apiPath: string; body: string; apiKey: string; apiSecret: string; timestamp: string; query?: Record<string, string>;
}): string {
  const fields: Record<string, string> = {
    apiPath: input.apiPath, body: input.body, ...input.query, "x-api-key": input.apiKey, "x-api-timestamp": input.timestamp,
  };
  const sorted = Object.fromEntries(Object.keys(fields).sort().map(key => [key, fields[key]]));
  return createHmac("sha256", input.apiSecret).update(JSON.stringify(sorted)).digest("base64");
}
