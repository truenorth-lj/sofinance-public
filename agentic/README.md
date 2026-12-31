# Agentic Desk

`sofinance_desk.hocon` is the source of the published network. Rebuild with the official script from the agentic-web repository, then commit the generated files under `public/agent/`. Do not edit `sofinance_desk.network.json` or the discovery files by hand.

```shell
node /path/to/agentic-web/skills/agentify-website/scripts/build_network.mjs \
  agentic/sofinance_desk.hocon \
  --manifest public/agent/agent-manifest.json \
  --runtime public/agent/runtime \
  --out public/agent/sofinance_desk.network.json
```

The committed network lists `https://sofinancelab.xyz/api/mcp`. The reference runtime contacts an MCP server only at a full URL, and the conformance check does not rewrite that URL. On each request, `/agent/agent-manifest.json` and `/agent/sofinance_desk.network.json` are served with the MCP origin of the host that asked, so a local build calls `http://localhost:3000/api/mcp` and production still publishes the absolute HTTPS URL.

The browser runtime in `public/agent/runtime/` is the agentify-website copy, unchanged, including `LICENSE.txt`.
