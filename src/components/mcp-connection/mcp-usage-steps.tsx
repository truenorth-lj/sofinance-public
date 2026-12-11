import { HTTP_TOOL_NAMES, MCP_TOOL_COUNT } from "@/mcp/tool-names";

export function McpUsageSteps() {
  return (
    <div className="space-y-2 rounded-lg border border-white/10 bg-white/[0.03] p-3 text-xs leading-5">
      <div className="font-semibold text-cream/80">How to use:</div>
      <ol className="ml-4 list-decimal space-y-1 text-smoke">
        <li>
          <strong className="text-smoke">Try Option A first:</strong> Direct HTTP is simpler (no local files needed)
        </li>
        <li>
          <strong className="text-smoke">If that doesn&apos;t work:</strong> Use Option B (requires your local SoFinance MCP install)
        </li>
        <li>
          <strong className="text-smoke">Cursor:</strong> Paste into MCP settings
        </li>
        <li>
          <strong className="text-smoke">Claude Desktop:</strong> Add to <code className="rounded bg-white/10 px-1">claude_desktop_config.json</code>
        </li>
        <li className="text-smoke">
          <strong>Tools ({MCP_TOOL_COUNT}):</strong> {HTTP_TOOL_NAMES.join(", ")}
        </li>
      </ol>
    </div>
  );
}
