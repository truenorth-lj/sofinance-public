import type { PendingSignPayload } from "@/lib/pending-sign-token";
import { shortAddress } from "@/lib/format/address";
import { formatUtcDateTime } from "@/lib/format/datetime";

const short = shortAddress;

/** The transaction type, wallet, kind-specific rows and expiry of a loaded sign token. */
export function SignPayloadDetails({ payload, kindLabel }: { payload: PendingSignPayload; kindLabel: string }) {
  return (
    <div className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
      <div className="flex items-start justify-between gap-4 text-sm">
        <span className="text-smoke">Transaction type</span>
        <span className="font-medium text-cream">{kindLabel}</span>
      </div>

      <div className="flex items-start justify-between gap-4 text-sm">
        <span className="text-smoke">Wallet</span>
        <span className="font-mono text-xs text-cream/80">{short(payload.wallet)}</span>
      </div>

      {payload.kind === "add-liquidity" && (
        <>
          <div className="flex items-start justify-between gap-4 text-sm">
            <span className="text-smoke">Position</span>
            <span className="font-mono text-xs text-cream/80">
              {short((payload.submitArgs.selection as { positionMint: string }).positionMint)}
            </span>
          </div>

          <div className="flex items-start justify-between gap-4 text-sm">
            <span className="text-smoke">Amount</span>
            <span className="font-medium text-cream">
              {(payload.submitArgs.requested as string) || "—"}
            </span>
          </div>
        </>
      )}

      {payload.kind === "compound" && (
        <div className="flex items-start justify-between gap-4 text-sm">
          <span className="text-smoke">Position</span>
          <span className="font-mono text-xs text-cream/80">
            {short((payload.submitArgs.summary as { positionMint: string }).positionMint)}
          </span>
        </div>
      )}

      {payload.kind === "open-position" && (
        <>
          <div className="flex items-start justify-between gap-4 text-sm">
            <span className="text-smoke">Pool</span>
            <span className="font-mono text-xs text-cream/80">
              {short((payload.submitArgs.summary as { poolId: string }).poolId)}
            </span>
          </div>
          <div className="flex items-start justify-between gap-4 text-sm">
            <span className="text-smoke">New position NFT</span>
            <span className="font-mono text-xs text-cream/80">
              {payload.openRequest ? "Created in your browser when you sign" : short((payload.submitArgs.summary as { nftMint: string }).nftMint)}
            </span>
          </div>
        </>
      )}

      <div className="flex items-start justify-between gap-4 text-sm">
        <span className="text-smoke">Expires</span>
        <span className="text-xs text-smoke">
          {formatUtcDateTime(payload.expiresAt)}
        </span>
      </div>
    </div>
  );
}
