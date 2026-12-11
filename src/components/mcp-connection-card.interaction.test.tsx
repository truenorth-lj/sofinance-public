// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import bs58 from "bs58";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { McpConnectionCard } from "./mcp-connection-card";
import { MCP_INSTALL_DIR_PLACEHOLDER } from "./mcp-connection/mcp-connection-model";
import { WalletConnectionContext, type WalletConnection } from "./wallet-connection";

const wallet = "11111111111111111111111111111111";
const NOW = 1_700_000_000_000;
const signature = new Uint8Array(64).fill(7);
let root: Root, container: HTMLDivElement;

beforeEach(() => {
  (globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});

function stubFetch(challenge = Response.json({ message: "Sign in to SoFinance MCP" }),
  token = Response.json({ token: "tok", expiresAt: NOW + 24 * 3600_000 + 1 })) {
  const fetcher = vi.fn(async (url: string) => (url.startsWith("/api/mcp-token?") ? challenge : token));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

async function render(signMessage: WalletConnection["signMessage"]) {
  const value = { connected: true, connect: () => undefined, disconnect: () => undefined, isMobile: false, walletsCount: 1,
    connectionError: "", signTransaction: async <T,>(tx: T) => tx, signMessage } as WalletConnection;
  await act(async () => root.render(createElement(WalletConnectionContext.Provider, { value }, createElement(McpConnectionCard, { wallet }))));
}

async function click(label: string, index = 0) {
  const button = Array.from(container.querySelectorAll("button")).filter((b) => b.textContent?.includes(label))[index];
  if (!button) throw new Error("no button " + label);
  await act(async () => { button.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
}

it("signs the challenge only after the click, exchanges it for a token and shows both configs", async () => {
  const fetcher = stubFetch();
  const signMessage = vi.fn<(message: Uint8Array) => Promise<Uint8Array>>(async () => signature);
  await render(signMessage);
  expect(fetcher).not.toHaveBeenCalled();

  await click("Sign to get MCP config");
  expect(fetcher.mock.calls[0]).toEqual([`/api/mcp-token?wallet=${wallet}`]);
  expect(new TextDecoder().decode(signMessage.mock.calls[0]?.[0])).toBe("Sign in to SoFinance MCP");
  expect(fetcher.mock.calls[1]).toEqual(["/api/mcp-token", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ wallet, message: "Sign in to SoFinance MCP", signature: bs58.encode(signature) }),
  }]);

  const text = container.textContent ?? "";
  expect(text).toContain("MCP Connection (AI Agents)");
  expect(text).toContain("expires in 24 hours");
  const [http, shim] = Array.from(container.querySelectorAll("pre code")).map((code) => JSON.parse(code.textContent ?? ""));
  expect(http.mcpServers.sofinance).toEqual({ url: `${location.origin}/api/mcp`, headers: { Authorization: "Bearer tok" } });
  expect(shim.mcpServers.sofinance.cwd).toBe(MCP_INSTALL_DIR_PLACEHOLDER);
  expect(shim.mcpServers.sofinance.env).toEqual({ SOFINANCE_MCP_URL: `${location.origin}/api/mcp`, SOFINANCE_MCP_TOKEN: "tok" });
});

it("copies the chosen config and marks both Copy buttons as copied", async () => {
  stubFetch();
  const writeText = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  await render(async () => signature);
  await click("Sign to get MCP config");
  await click("Copy", 1);
  expect(writeText).toHaveBeenCalledWith(container.querySelectorAll("pre code")[1]?.textContent);
  expect(Array.from(container.querySelectorAll("button")).map((b) => b.textContent)).toEqual(["Copied", "Copied"]);
});

it("shows the wallet step while the signature is pending", async () => {
  stubFetch();
  await render(() => new Promise<Uint8Array>(() => undefined));
  await click("Sign to get MCP config");
  expect(container.textContent).toContain("Please sign the message in your wallet to prove ownership...");
});

it("turns a wallet rejection into the retry hint, and Retry starts over", async () => {
  const fetcher = stubFetch();
  await render(async () => { throw new Error("User rejected the request"); });
  await click("Sign to get MCP config");
  expect(container.textContent).toContain("Failed to generate MCP token: Signature rejected by wallet. Please try again and approve the message.");
  await click("Retry");
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("shows the server's challenge error and never prompts the wallet", async () => {
  stubFetch(Response.json({ error: "Rate limited" }, { status: 429 }));
  const signMessage = vi.fn(async () => signature);
  await render(signMessage);
  await click("Sign to get MCP config");
  expect(container.textContent).toContain("Failed to generate MCP token: Rate limited");
  expect(signMessage).not.toHaveBeenCalled();
});

it("falls back to the generic token error when the server gives no reason", async () => {
  stubFetch(undefined, Response.json({}, { status: 500 }));
  await render(async () => signature);
  await click("Sign to get MCP config");
  expect(container.textContent).toContain("Failed to generate MCP token: Failed to generate token");
});

it("refuses wallets without message signing before any request", async () => {
  const fetcher = stubFetch();
  await render(undefined);
  await click("Sign to get MCP config");
  expect(container.textContent).toContain("Your wallet does not support message signing.");
  expect(fetcher).not.toHaveBeenCalled();
});
