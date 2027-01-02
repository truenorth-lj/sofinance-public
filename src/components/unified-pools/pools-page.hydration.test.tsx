// @vitest-environment happy-dom
import { act, createElement } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const seen = vi.hoisted(() => ({
  autoOpenFlagship: [] as boolean[],
  connected: true,
  address: "Wallet1111111111111111111111111111111111111" as string | null,
}));

vi.mock("../ink", () => ({
  InkShell: ({ children }: { children: unknown }) => createElement("main", null, children as never),
}));
vi.mock("../site-header", () => ({ SiteHeader: () => null }));
vi.mock("../site-footer", () => ({ SiteFooter: () => null }));
vi.mock("../wallet-connection", () => ({
  useWalletConnection: () => ({
    address: seen.address,
    connected: seen.connected,
    connect: vi.fn(),
    disconnect: vi.fn(),
  }),
}));
vi.mock("./unified-pools-panel", () => ({
  UnifiedPoolsPanel: (props: { autoOpenFlagship?: boolean }) => {
    seen.autoOpenFlagship.push(Boolean(props.autoOpenFlagship));
    return createElement("section", { id: "pools" });
  },
}));

import { LocaleProvider } from "@/i18n/locale-context";
import { POST_CONNECT_PREVIEW_DISMISS_KEY } from "@/lib/post-connect-guidance";
import { EvmWalletProvider } from "../evm-wallet-connection";
import { createEvmSession } from "@/lib/rhc-wallet/evm-session";
import { PoolsPage } from "./pools-page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const discover = async () => [];
const page = () => createElement(
  LocaleProvider,
  {
    locale: "en" as const,
    children: createElement(
      EvmWalletProvider,
      {
        enabled: false,
        session: createEvmSession({ discover }),
        children: createElement(PoolsPage, { flags: { orca: false, meteora: false, rhc: true }, rhcSigningEnabled: true }),
      },
    ),
  },
);

let root: Root | null = null;
let container: HTMLDivElement;

beforeEach(() => {
  seen.autoOpenFlagship = [];
  seen.connected = true;
  seen.address = "Wallet1111111111111111111111111111111111111";
  sessionStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith("/api/wallet")) return Response.json({ positions: [] });
    if (url.includes("/positions")) return Response.json({ positions: [] });
    return Response.json({ pairs: [] });
  }));
});

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  container.remove();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("PoolsPage hydration", () => {
  it("hydrates without a mismatch when the preview-dismiss flag is already in sessionStorage", async () => {
    container.innerHTML = renderToString(page());
    sessionStorage.setItem(POST_CONNECT_PREVIEW_DISMISS_KEY, "1");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const recoverable: unknown[] = [];
    await act(async () => {
      root = hydrateRoot(container, page(), { onRecoverableError: (error) => recoverable.push(error) });
    });
    expect(recoverable).toEqual([]);
    expect(errors.mock.calls.flat().join(" ")).not.toMatch(/hydrat|#418/i);
  });
});
