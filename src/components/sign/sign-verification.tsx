import { shortAddress } from "@/lib/format/address";
import { solscanTxUrl } from "@/lib/format/explorer";

const short = shortAddress;

/** The pending-open note and the explorer link of the submitted (or original open-position) transaction. */
export function SignVerification({ isOpen, openPending, openError, verificationSignature }: {
  isOpen: boolean; openPending: boolean; openError: string; verificationSignature: string;
}) {
  return (
    <>
      {isOpen && openPending && <p role="status" className="text-sm text-smoke">
        Checking the original open-position transaction before opening again.{openError ? ` ${openError}` : ""}
      </p>}
      {verificationSignature && (
        <div className="rounded-2xl border border-mint/30 bg-mint/10 p-4">
          <p className="text-sm font-medium text-mint">{isOpen ? "Original open-position transaction" : "Transaction submitted"}</p>
          <p className="mt-2 text-xs text-mint">
            <a
              href={solscanTxUrl(verificationSignature)}
              target="_blank"
              rel="noreferrer"
              className="underline"
            >
              View on Solscan: {short(verificationSignature)}
            </a>
          </p>
        </div>
      )}
    </>
  );
}
