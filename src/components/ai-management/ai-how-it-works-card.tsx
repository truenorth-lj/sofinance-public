import { Link as LinkIcon } from "lucide-react";
import { InkCard } from "@/components/ink";
import { MCP_TOOL_COUNT } from "@/mcp/tool-names";

/** How the remote MCP flow works, and the security note. */
export function AiHowItWorksCard() {
  return (
    <InkCard>
      <div className="space-y-4">
        <div className="flex items-start gap-4">
          <div className="rounded-lg border border-white/20 bg-white/[0.07] p-3">
            <LinkIcon className="h-6 w-6 text-cream/80" />
          </div>
          <div className="flex-1">
            <h2 className="text-lg font-semibold text-cream">
              How it works
            </h2>
            <div className="mt-4 space-y-3 text-sm leading-6 text-smoke">
              <div className="flex gap-3">
                <span className="font-semibold text-cream/80">1.</span>
                <p>
                  Your AI agent uses the MCP configuration to call the remote SoFinance API
                  at <code className="rounded bg-white/10 px-1.5 py-0.5">/api/mcp</code> over
                  HTTPS ({MCP_TOOL_COUNT} tools, including lp_open_quote / lp_open_prepare / lp_open_submit and live range status). No local RPC or API keys needed.
                </p>
              </div>
              <div className="flex gap-3">
                <span className="font-semibold text-cream/80">2.</span>
                <p>
                  When the agent prepares a transaction, it returns an unsigned transaction
                  and a <code className="rounded bg-white/10 px-1.5 py-0.5">signUrl</code> deep link.
                </p>
              </div>
              <div className="flex gap-3">
                <span className="font-semibold text-cream/80">3.</span>
                <p>
                  Open the <code className="rounded bg-white/10 px-1.5 py-0.5">signUrl</code> in
                  your browser with your wallet connected. Review the transaction details and
                  sign with one click.
                </p>
              </div>
              <div className="flex gap-3">
                <span className="font-semibold text-cream/80">4.</span>
                <p>
                  The signed transaction is automatically submitted and verified. Your private
                  keys never leave your wallet.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-lilac/30 bg-lilac/10 p-4 text-sm leading-6 text-smoke">
          <strong className="text-lilac">Security note:</strong> The MCP server never
          sees or holds your private keys. Transaction signing happens locally in your
          wallet. The access token only allows reading positions and preparing unsigned
          transactions for your wallet address.
        </div>
      </div>
    </InkCard>
  );
}
