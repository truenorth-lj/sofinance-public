import { Code, Link as LinkIcon, Wallet } from "lucide-react";
import { InkCard } from "@/components/ink";
import { MCP_TOOL_COUNT } from "@/mcp/tool-names";

/** Before a wallet is connected: the three setup steps, with Connect wallet on step 1. */
export function AiConnectStepsCard({ connect, restoring }: { connect: () => void; restoring: boolean | undefined }) {
  return (
    <InkCard className="mt-3">
      <div className="space-y-6">
        <div className="flex items-start gap-4">
          <div className="rounded-lg border border-white/20 bg-white/[0.07] p-3">
            <Wallet className="h-6 w-6 text-cream/80" />
          </div>
          <div className="flex-1">
            <h2 className="text-lg font-semibold text-cream">
              Step 1: Connect your wallet
            </h2>
            <p className="mt-2 text-sm leading-6 text-smoke">
              Connect your wallet to start. Connecting only opens a session — you&apos;ll
              still sign a message in the next step to prove you control the key.
            </p>
            <button
              onClick={connect}
              disabled={restoring}
              aria-busy={restoring || undefined}
              className="mt-4 inline-flex items-center justify-center gap-2 rounded-full bg-lemon px-5 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-[#fff27f] disabled:cursor-wait disabled:opacity-60"
            >
              <Wallet className="h-4 w-4" />
              {restoring ? "Connecting…" : "Connect wallet"}
            </button>
          </div>
        </div>

        <div className="border-t border-white/10 pt-6">
          <div className="flex items-start gap-4 opacity-50">
            <div className="rounded-lg border border-white/20 bg-white/[0.07] p-3">
              <Code className="h-6 w-6 text-cream/80" />
            </div>
            <div className="flex-1">
              <h2 className="text-lg font-semibold text-cream">
                Step 2: Copy MCP configuration
              </h2>
              <p className="mt-2 text-sm leading-6 text-smoke">
                After connecting, click Sign to get MCP config, approve the wallet prompt,
                then copy the snippet into your AI agent&apos;s MCP settings.
              </p>
            </div>
          </div>
        </div>

        <div className="border-t border-white/10 pt-6">
          <div className="flex items-start gap-4 opacity-50">
            <div className="rounded-lg border border-white/20 bg-white/[0.07] p-3">
              <LinkIcon className="h-6 w-6 text-cream/80" />
            </div>
            <div className="flex-1">
              <h2 className="text-lg font-semibold text-cream">
                Step 3: Start using AI agents
              </h2>
              <p className="mt-2 text-sm leading-6 text-smoke">
                Your AI agent will be able to list positions and pools, quote add-liquidity /
                compound / open-position, and prepare unsigned transactions ({MCP_TOOL_COUNT} MCP tools). When
                ready to sign, open the provided link with your wallet connected for one-click approval.
              </p>
            </div>
          </div>
        </div>
      </div>
    </InkCard>
  );
}
