import { Code, ShieldCheck } from "lucide-react";

/** While the token is being issued: the wallet prompt step, or the server round trips around it. */
export function McpTokenPending({ signing }: { signing: boolean }) {
  return (
    <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-4">
      <div className="flex items-center gap-2 text-sm text-smoke">
        {signing ? (
          <>
            <ShieldCheck className="h-4 w-4 animate-pulse" />
            Please sign the message in your wallet to prove ownership...
          </>
        ) : (
          <>
            <Code className="h-4 w-4 animate-pulse" />
            Generating MCP connection token...
          </>
        )}
      </div>
    </div>
  );
}

export function McpTokenError({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div className="rounded-2xl border border-white/20 bg-white/[0.04] p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="text-sm text-smoke">
          Failed to generate MCP token: {error}
        </div>
        <button
          type="button"
          onClick={onRetry}
          className="text-xs font-semibold text-cream/80 underline hover:text-cream"
        >
          Retry
        </button>
      </div>
    </div>
  );
}

/** The explicit sign button: nothing prompts the wallet until it is clicked. */
export function McpSignPrompt({ onSign }: { onSign: () => void }) {
  return (
    <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-4">
      <button
        type="button"
        onClick={onSign}
        className="inline-flex items-center justify-center gap-2 rounded-full bg-lemon px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-lemon"
      >
        <ShieldCheck className="h-4 w-4" />
        Sign to get MCP config
      </button>
      <p className="mt-3 text-xs leading-5 text-smoke">
        WalletConnect connects the session; signing proves you control the key for the short-lived token.
      </p>
    </div>
  );
}
