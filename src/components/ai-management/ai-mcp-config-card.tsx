import { Code } from "lucide-react";
import { InkCard } from "@/components/ink";
import { McpConnectionCard } from "@/components/mcp-connection-card";

/** Sign-to-get-config instructions and the wallet-bound MCP connection card. */
export function AiMcpConfigCard({ wallet }: { wallet: string | undefined }) {
  return (
    <InkCard>
      <div className="mb-6">
        <div className="flex items-start gap-4">
          <div className="rounded-lg border border-white/20 bg-white/[0.07] p-3">
            <Code className="h-6 w-6 text-cream/80" />
          </div>
          <div className="flex-1">
            <h2 className="text-lg font-semibold text-cream">
              MCP configuration
            </h2>
            <p className="mt-2 text-sm leading-6 text-smoke">
              Click Sign to get MCP config, approve the challenge in your wallet, then paste
              the configuration into your AI agent&apos;s MCP settings. The token is bound
              to your wallet and requires no local secrets.
            </p>
          </div>
        </div>
      </div>

      {wallet && <McpConnectionCard wallet={wallet} />}
    </InkCard>
  );
}
