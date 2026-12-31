import { readFile } from "node:fs/promises";
import path from "node:path";
import { publishedAgentFile } from "@/lib/agent-published-files";

export const dynamic = "force-dynamic";

/** Serves the desk network. The MCP URL stays on the canonical production origin. */
export async function GET(request: Request) {
  void request;
  const raw = await readFile(path.join(process.cwd(), "public", "agent", "sofinance_desk.network.json"), "utf8");
  const body = publishedAgentFile(JSON.parse(raw));
  return new Response(`${JSON.stringify(body, null, 2)}\n`, {
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store",
    },
  });
}
