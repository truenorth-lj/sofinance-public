import { describe, expect, it } from "vitest";
import { GET as getManifest } from "@/app/api/agent-published/manifest/route";
import { GET as getNetwork } from "@/app/api/agent-published/network/route";
import { PRODUCTION_MCP_URL, publishedAgentFile } from "./agent-published-files";

describe("publishedAgentFile", () => {
  it("returns the committed file unchanged", () => {
    const manifest = { allowed_peers: ["https://sofinancelab.xyz"] };
    const network = { tools: [{ tools: [{ url: PRODUCTION_MCP_URL }] }] };
    expect(publishedAgentFile(manifest)).toEqual(manifest);
    expect(publishedAgentFile(network)).toEqual(network);
  });
});

describe("published agent routes", () => {
  it("keeps the canonical production origin when the Host header is spoofed", async () => {
    const spoofed = new Request("https://sofinancelab.xyz/agent/agent-manifest.json", {
      headers: { host: "evil.example" },
    });
    const manifestResponse = await getManifest(spoofed);
    const networkResponse = await getNetwork(spoofed);
    const manifest = await manifestResponse.json() as { allowed_peers: string[] };
    const networkText = await networkResponse.text();

    expect(manifest.allowed_peers).toEqual(["https://sofinancelab.xyz"]);
    expect(manifest.allowed_peers).not.toContain("https://evil.example");
    expect(networkText).toContain(PRODUCTION_MCP_URL);
    expect(networkText).not.toContain("evil.example");
    expect(networkText).not.toContain("localhost");
  });
});
