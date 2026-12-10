import { Code, ShieldCheck } from "lucide-react";
import { McpConfigOption } from "./mcp-config-option";
import { McpUsageSteps } from "./mcp-usage-steps";

type McpConnectionDetailsProps = {
  expiresIn: number;
  httpConfigJson: string;
  shimConfigJson: string;
  copied: boolean;
  onCopy: (text: string) => void;
};

/** The issued-token panel: both configs, how to use them and the key-custody note. */
export function McpConnectionDetails({ expiresIn, httpConfigJson, shimConfigJson, copied, onCopy }: McpConnectionDetailsProps) {
  return (
    <details className="rounded-2xl border border-white/12 bg-white/[0.04]">
      <summary className="cursor-pointer p-4 text-sm font-semibold text-cream/80 hover:text-cream">
        <Code className="mr-2 inline h-4 w-4" />
        MCP Connection (AI Agents)
        <span className="ml-2 inline-flex items-center" title="Signature verified">
          <ShieldCheck className="inline h-4 w-4 text-mint" />
        </span>
      </summary>

      <div className="space-y-4 border-t border-white/10 p-4">
        <p className="text-xs leading-5 text-smoke">
          Use this configuration to access SoFinance from AI agents like Cursor
          or Claude Desktop. The token is bound to your wallet and expires in{" "}
          <strong className="text-cream/80">{expiresIn} hours</strong>.
        </p>

        <div className="rounded-lg border border-mint/30 bg-mint/10 p-3 text-xs leading-5 text-smoke">
          <ShieldCheck className="mr-2 inline h-4 w-4 text-mint" />
          This token was issued after verifying your wallet signature. Only you can generate tokens for your wallet.
        </div>

        <div className="space-y-4">
          <McpConfigOption
            title="Option A: Direct HTTP (Preferred)"
            hint="Use if your agent supports HTTP MCP with custom headers"
            json={httpConfigJson}
            copied={copied}
            onCopy={onCopy}
          />

          <McpConfigOption
            title="Option B: Zero-Secret Shim (Fallback)"
            hint={<>Use if your agent only supports stdio. Requires your local SoFinance MCP install: set <code className="rounded bg-white/10 px-1">cwd</code> to its folder</>}
            json={shimConfigJson}
            copied={copied}
            onCopy={onCopy}
          />
        </div>

        <McpUsageSteps />

        <div className="flex items-center justify-between border-t border-white/10 pt-3 text-xs">
          <span className="text-smoke">
            Server never holds your private keys. Signing happens locally.
          </span>
        </div>
      </div>
    </details>
  );
}
