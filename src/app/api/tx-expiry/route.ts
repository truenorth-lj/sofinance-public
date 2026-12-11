import "@/lib/engine-host";
import { json } from "@/lib/api/route";
import { apiError } from "@/lib/api-response";
import { parseInput } from "@/lib/api/parse-input";
import { txExpiryCheckBody } from "@/lib/api/transaction-request-schemas";
import { checkVoidedTx } from "@/lib/tx-simulate/expiry.server";
import { parsePermittedTx } from "@/lib/tx-simulate/permitted-input.server";
import { publicConnection } from "@/lib/tx-simulate/simulate.server";
import { clientIp } from "@/lib/request-origin/client-ip";
import { txExpiryCheckRateLimited, txExpiryRateLimited } from "@/lib/tx-send/rate-limit";

/**
 * Read-only, public RPC: after a voided wallet prompt, has the old transaction landed, or has its blockhash expired?
 * The browser keeps Try again disabled until this says "expired". Rate limited per IP, per permit and per wallet.
 */
export async function POST(request: Request) {
  if (txExpiryRateLimited(clientIp(request))) return tooMany();
  let input: Parameters<typeof checkVoidedTx>[1];
  let permit: string;
  try {
    const body: unknown = await request.json();
    // The permit is checked before the rest of the body, as it always was: the order decides which refusal is returned.
    const parsed = parsePermittedTx(body);
    const { signature, preparedAt, checked } = parseInput(txExpiryCheckBody, body, "Invalid transaction input");
    const now = Math.floor(Date.now() / 1000);
    // Same window as /api/tx-landed: at least 5 min back from the server clock, at most 15.
    const notBefore = Math.max(now - 900, Math.min(now - 300, Math.floor(preparedAt / 1000) - 120));
    input = { wallet: parsed.wallet, prepared: parsed.transaction, lastValidBlockHeight: parsed.lastValidBlockHeight, notBefore,
      ...(signature ? { signature } : {}), ...(checked ? { checked } : {}) };
    permit = parsed.landedPermit;
  } catch (error) {
    return apiError(error, "Transaction check failed", 400);
  }
  if (txExpiryCheckRateLimited(permit, input.wallet)) return tooMany();
  try {
    return json(await checkVoidedTx(publicConnection(), input));
  } catch {
    // RPC trouble is never "expired": the browser keeps waiting.
    return json({ error: "Could not check Solana right now" }, 502);
  }
}

function tooMany() {
  return json({ error: "Too many checks. Wait a moment and try again." }, 429, { "Retry-After": "10" });
}
