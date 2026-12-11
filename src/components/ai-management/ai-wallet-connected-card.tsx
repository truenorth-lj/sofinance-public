import { Wallet } from "lucide-react";
import { InkCard } from "@/components/ink";

/** The connected wallet and its shortened address. */
export function AiWalletConnectedCard({ wallet }: { wallet: string | undefined }) {
  return (
    <InkCard>
      <div className="space-y-6">
        <div className="flex items-start gap-4">
          <div className="rounded-lg border border-mint/30 bg-mint/10 p-3">
            <Wallet className="h-6 w-6 text-mint" />
          </div>
          <div className="flex-1">
            <h2 className="text-lg font-semibold text-cream">
              Wallet connected
            </h2>
            <p className="mt-2 text-sm leading-6 text-smoke">
              Your wallet is connected. Sign below to mint a wallet-bound MCP token — a
              WalletConnect session alone is not enough.
            </p>
            <div className="mt-3 flex items-center gap-2 text-xs">
              <span className="text-smoke">Address:</span>
              <code className="rounded bg-white/10 px-2 py-1 font-mono text-cream/80">
                {wallet ? `${wallet.slice(0, 8)}...${wallet.slice(-8)}` : ""}
              </code>
            </div>
          </div>
        </div>
      </div>
    </InkCard>
  );
}
