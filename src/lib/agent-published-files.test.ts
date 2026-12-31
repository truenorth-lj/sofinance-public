import { describe, expect, it } from "vitest";
import { PRODUCTION_MCP_URL, publishedAgentFile, publishedOrigin } from "./agent-published-files";

describe("publishedOrigin", () => {
  it("keeps a local page on its own http origin", () => {
    expect(publishedOrigin("localhost:3000")).toBe("http://localhost:3000");
    expect(publishedOrigin("127.0.0.1:3000")).toBe("http://127.0.0.1:3000");
  });

  it("publishes a public host as https", () => {
    expect(publishedOrigin("sofinancelab.xyz")).toBe("https://sofinancelab.xyz");
    expect(publishedOrigin("preview.example:443")).toBe("https://preview.example:443");
  });

  it("rejects a host that is not a hostname", () => {
    expect(publishedOrigin("evil.example/path")).toBeNull();
    expect(publishedOrigin(null)).toBeNull();
  });
});

describe("publishedAgentFile", () => {
  const manifest = { allowed_peers: ["https://sofinancelab.xyz"] };
  const network = { tools: [{ tools: [{ url: PRODUCTION_MCP_URL, tools: ["pools_list"] }] }] };

  it("leaves the production files on the absolute HTTPS MCP URL", () => {
    expect(publishedAgentFile(manifest, "sofinancelab.xyz", "manifest")).toEqual(manifest);
    expect(publishedAgentFile(network, "sofinancelab.xyz", "network")).toEqual(network);
  });

  it("points a local build at its own MCP server and allows that origin", () => {
    expect(publishedAgentFile(manifest, "localhost:3000", "manifest")).toEqual({
      allowed_peers: ["https://sofinancelab.xyz", "http://localhost:3000"],
    });
    expect(publishedAgentFile(network, "localhost:3000", "network")).toEqual({
      tools: [{ tools: [{ url: "http://localhost:3000/api/mcp", tools: ["pools_list"] }] }],
    });
  });
});
