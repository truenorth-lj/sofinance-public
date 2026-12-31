import { readFile } from "node:fs/promises";
import path from "node:path";
import { publishedAgentFile } from "@/lib/agent-published-files";

export const dynamic = "force-dynamic";

/** Serves the agent manifest with allowed_peers for the host that requested it. */
export async function GET(request: Request) {
  return publishedResponse(request, "agent-manifest.json", "manifest");
}

async function publishedResponse(request: Request, name: string, kind: "manifest" | "network") {
  const raw = await readFile(path.join(process.cwd(), "public", "agent", name), "utf8");
  const body = publishedAgentFile(JSON.parse(raw), request.headers.get("host"), kind);
  return new Response(`${JSON.stringify(body, null, 2)}\n`, {
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store",
    },
  });
}
