import { PublicKey } from "@solana/web3.js";
import { rpcConnection } from "@sofinance/engine/rpc";
import { z } from "zod";
import "server-only";
import { NO_STORE_HEADERS } from "@/lib/http/no-store";
import { POSITION_CLOSED_RETRY_AFTER_SECONDS, positionClosedIpLimited, positionClosedWalletLimited } from "@/lib/portfolio/position-closed-rate-limit";
import { readPositionCloseTarget, recordVerifiedClose } from "@/lib/portfolio/update-position-tracking";
import { assessPositionClose, observeTransaction, type CloseRejection } from "@/lib/portfolio/verify-position-closed";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  positionMint: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  wallet: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  signature: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/),
});

const REJECTION: Record<CloseRejection, string> = {
  bad_signature: "Transaction is not finalized",
  wrong_signer: "Transaction was not signed by this position's owner",
  wrong_program: "Transaction does not close this position",
  position_still_open: "Position is still open",
};

const json = (body: unknown, status = 200, extra?: Record<string, string>) =>
  Response.json(body, { status, headers: { ...NO_STORE_HEADERS, ...extra } });

const tooMany = () => json({ error: "Too many requests. Please wait a minute." }, 429, {
  "Retry-After": String(POSITION_CLOSED_RETRY_AFTER_SECONDS),
});

/**
 * Mark a history row closed only after the finalized transaction checks out.
 * The signer must be the close or burn authority, and the position account must be gone.
 * A client-supplied mint and wallet is not enough: claims skip closed rows, so a forged
 * close would freeze another wallet's history and hide the position from stats.
 */
export async function POST(request: Request) {
  if (positionClosedIpLimited(request)) return tooMany();
  let body: z.infer<typeof requestSchema>;
  try {
    body = requestSchema.parse(await request.json());
  } catch {
    return json({ error: "Invalid request" }, 400);
  }
  const { positionMint, wallet, signature } = body;
  try {
    const row = await readPositionCloseTarget(positionMint);
    if (!row) return json({ error: "Position history was not found" }, 404);
    if (row.wallet && row.wallet !== wallet) return json({ error: "Position belongs to a different wallet" }, 409);
    if (row.closedAt) return json({ ok: true });
    const connection = rpcConnection();
    const raw = await connection.getTransaction(signature, { commitment: "finalized", maxSupportedTransactionVersion: 0 });
    const observed = observeTransaction(raw);
    if (!observed) return json({ error: REJECTION.bad_signature }, 400);
    if (!observed.signers.includes(wallet)) return json({ error: REJECTION.wrong_signer }, 400);
    if (positionClosedWalletLimited(wallet)) return tooMany();
    let accountKey: PublicKey;
    try { accountKey = new PublicKey(row.positionAccount); } catch {
      return json({ error: REJECTION.wrong_program }, 400);
    }
    const info = await connection.getAccountInfo(accountKey, "finalized");
    const account = info ? { owner: info.owner.toBase58(), data: info.data } : null;
    const verdict = assessPositionClose({
      wallet, positionMint, positionAccount: row.positionAccount, programId: row.programId,
      transaction: observed, account,
    });
    if (!verdict.ok) return json({ error: REJECTION[verdict.reason] }, 400);
    const recorded = await recordVerifiedClose(positionMint, verdict.closedAt, wallet);
    if (recorded === "conflict") return json({ error: "Position belongs to a different wallet" }, 409);
    if (recorded === "missing") return json({ error: "Position history was not found" }, 404);
    return json({ ok: true });
  } catch {
    return json({ error: "Could not check Solana right now" }, 502);
  }
}
