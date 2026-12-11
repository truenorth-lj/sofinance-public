import { LoaderCircle } from "lucide-react";
import { signBusyLabel, type SignPageStatus } from "@/lib/sign-page/sign-page-model";

/** Connect, Sign and submit, and Disconnect (wrong wallet) buttons of the sign card. */
export function SignActions(props: {
  status: SignPageStatus; showConnect: boolean; showSign: boolean; isBusy: boolean; restoring: boolean | undefined;
  onConnect: () => void; onSign: () => void; onDisconnect: () => void;
}) {
  const { status, showConnect, showSign, isBusy, restoring, onConnect, onSign, onDisconnect } = props;
  return (
    <div className="flex flex-col gap-3 sm:flex-row">
      {showConnect && (
        <button
          onClick={onConnect}
          disabled={restoring}
          aria-busy={restoring || undefined}
          className="flex-1 rounded-full bg-lemon px-5 py-3 text-sm font-semibold text-ink transition-colors hover:bg-[#fff27f] disabled:cursor-wait disabled:opacity-60"
        >
          {restoring ? "Connecting…" : "Connect wallet"}
        </button>
      )}

      {showSign && (
        <button
          onClick={onSign}
          disabled={isBusy}
          className="flex-1 rounded-full bg-lemon px-5 py-3 text-sm font-semibold text-ink transition-colors hover:bg-[#fff27f] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isBusy ? (
            <span className="inline-flex items-center gap-2">
              <LoaderCircle className="h-4 w-4 animate-spin" />
              {signBusyLabel(status)}
            </span>
          ) : (
            "Sign and submit"
          )}
        </button>
      )}

      {status === "wallet-mismatch" && (
        <button
          onClick={onDisconnect}
          className="flex-1 rounded-full border border-white/25 px-5 py-3 text-sm font-semibold text-cream/85 transition-colors hover:border-white/70"
        >
          Disconnect wallet
        </button>
      )}
    </div>
  );
}
