// @vitest-environment happy-dom
import { act, createElement, useEffect, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const nav = vi.hoisted(() => ({ pathname: "/pools" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/homepage-wallet-island", () => ({
  HomepageWalletIsland: () => null,
}));

import { installGrowthClientForTests, resetGrowthAnalyticsForTests } from "@/lib/analytics/client";
import { GROWTH_EVENTS } from "@/lib/analytics/events";
import {
  captureWalletConnectFailed,
  captureWalletConnectStarted,
  noteWalletConnectSucceeded,
  resetWalletConnectSessionForTests,
} from "@/lib/analytics/wallet-connect-session";
import { recordTermsAcceptance, TERMS_STORAGE_KEY } from "@/lib/terms-acceptance";
import { useSolanaConnectFlow } from "./use-solana-connect-flow";
import { TermsGate } from "./terms-gate";
import { WalletConnectionContext, useWalletConnection, type WalletConnection } from "./wallet-connection";
import { SiteHeader } from "./site-header";
import { homepageWallet, useHomepageWallet } from "./homepage-wallet";
import { ConnectWalletPrompt } from "./connect-wallet-prompt";
import { OpenPositionFormFields } from "./open-position/open-position-form";

const capture = vi.fn();
const openModal = vi.fn();

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function desktopNavigator() {
  Object.defineProperty(window.navigator, "userAgent", { configurable: true, value: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/120.0.0.0" });
  Object.defineProperty(window.navigator, "userAgentData", { configurable: true, value: { mobile: false } });
  Object.defineProperty(window.navigator, "maxTouchPoints", { configurable: true, value: 0 });
}

function FlowTree({ children, accepted }: { children: ReactNode; accepted: boolean }) {
  const flow = useSolanaConnectFlow(openModal);
  const value: WalletConnection = {
    connected: false,
    connect: flow.connect,
    disconnect: vi.fn(),
    isMobile: false,
    walletsCount: 1,
    connectionError: "",
    signTransaction: async (transaction) => transaction,
  };
  useEffect(() => {
    if (accepted && !window.localStorage.getItem(TERMS_STORAGE_KEY)) recordTermsAcceptance();
  }, [accepted]);
  return createElement(WalletConnectionContext.Provider, { value }, createElement(TermsGate, null, children));
}

function GatedConnectButton({ testId, label }: { testId: string; label: string }) {
  const { connect, restoring } = useWalletConnection();
  return createElement("button", { type: "button", "data-testid": testId, disabled: restoring, onClick: connect }, label);
}

function AppHeader() {
  const { address, connected, restoring, restoreStalled, connect, disconnect } = useWalletConnection();
  return <SiteHeader wallet={address} connected={connected} restoring={restoring} restoreStalled={restoreStalled} onConnect={connect} onDisconnect={disconnect} />;
}

function MarketingHeaderWithBridge() {
  const { connect, restoring, address, connected } = useWalletConnection();
  const { connectRequests } = useHomepageWallet();
  const current = connected && address ? address : null;
  useEffect(() => {
    if (!restoring && homepageWallet.takeConnectRequest() && !current) connect();
  }, [connectRequests, current, restoring, connect]);
  return createElement(SiteHeader);
}

function PageConnectButtons() {
  const { connect } = useWalletConnection();
  return createElement("div", null,
    createElement(GatedConnectButton, { testId: "ai-connect", label: "Connect wallet" }),
    createElement(GatedConnectButton, { testId: "recovery-connect", label: "Connect wallet" }),
    createElement(GatedConnectButton, { testId: "sign-connect", label: "Connect wallet" }),
    createElement(ConnectWalletPrompt, { onConnect: connect }),
    createElement(OpenPositionFormFields, {
      amount: "",
      onAmountChange: () => {},
      onFillMax: () => {},
      connected: false,
      onConnect: connect,
      submitLabel: "Open",
      onSubmit: () => {},
    }),
  );
}

let host: HTMLDivElement;
let root: Root;

function eventNames() {
  return capture.mock.calls.map((call) => call[0]);
}

describe("Solana Connect entry points share one funnel", () => {
  beforeEach(() => {
    resetGrowthAnalyticsForTests();
    resetWalletConnectSessionForTests();
    homepageWallet.reset();
    capture.mockReset();
    openModal.mockReset();
    installGrowthClientForTests({ capture, register: vi.fn(), identify: vi.fn() });
    desktopNavigator();
    window.localStorage.clear();
    nav.pathname = "/pools";
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    homepageWallet.reset();
    resetGrowthAnalyticsForTests();
    resetWalletConnectSessionForTests();
  });

  async function render(node: ReactNode, accepted = true) {
    if (accepted) recordTermsAcceptance();
    await act(async () => root.render(<FlowTree accepted={accepted}>{node}</FlowTree>));
  }

  it("app header Connect (pools / portfolio / plan) goes through useSolanaConnectFlow", async () => {
    nav.pathname = "/app/portfolio";
    await render(createElement(AppHeader));
    await act(async () => { host.querySelector<HTMLButtonElement>("[data-testid=nav-solana-wallet]")!.click(); });
    expect(capture).toHaveBeenCalledWith(GROWTH_EVENTS.walletConnectClicked, undefined);
    expect(eventNames().filter((name) => name === GROWTH_EVENTS.walletConnectClicked)).toHaveLength(1);
    expect(openModal).toHaveBeenCalledTimes(1);
  });

  it("marketing / pool-slug header requestConnect reaches the same hook once providers answer", async () => {
    nav.pathname = "/";
    await render(createElement(MarketingHeaderWithBridge));
    await act(async () => { host.querySelector<HTMLButtonElement>("[data-testid=nav-solana-wallet]")!.click(); });
    expect(capture).toHaveBeenCalledWith(GROWTH_EVENTS.walletConnectClicked, undefined);
    expect(eventNames().filter((name) => name === GROWTH_EVENTS.walletConnectClicked)).toHaveLength(1);
    expect(openModal).toHaveBeenCalledTimes(1);
  });

  it("in-page Connect buttons (AI, recovery, sign, prompt, open-position) share the hook", async () => {
    await render(createElement(PageConnectButtons));
    const buttons = Array.from(host.querySelectorAll("button")).filter((button) => /Connect/i.test(button.textContent ?? ""));
    expect(buttons).toHaveLength(5);
    for (const [index, button] of buttons.entries()) {
      await act(async () => { button.click(); });
      expect(eventNames().filter((name) => name === GROWTH_EVENTS.walletConnectClicked)).toHaveLength(index + 1);
    }
    expect(openModal).toHaveBeenCalledTimes(5);
  });

  it("does not fire clicked until terms are accepted, then fires clicked / started / failed exactly once", async () => {
    await render(createElement(GatedConnectButton, { testId: "gated", label: "Connect wallet" }), false);
    await act(async () => { host.querySelector<HTMLButtonElement>("[data-testid=gated]")!.click(); });
    expect(eventNames()).not.toContain(GROWTH_EVENTS.walletConnectClicked);
    expect(openModal).not.toHaveBeenCalled();
    const dialog = host.querySelector("[role=dialog]")!;
    await act(async () => { (dialog.querySelector("input[type=checkbox]") as HTMLInputElement).click(); });
    const accept = Array.from(dialog.querySelectorAll("button")).at(-1)!;
    await act(async () => { accept.click(); });
    expect(capture).toHaveBeenCalledWith(GROWTH_EVENTS.walletConnectClicked, undefined);
    expect(eventNames().filter((name) => name === GROWTH_EVENTS.walletConnectClicked)).toHaveLength(1);
    expect(openModal).toHaveBeenCalledTimes(1);

    captureWalletConnectStarted({ wallet_name: "Phantom", chain: "solana" });
    captureWalletConnectStarted({ wallet_name: "Phantom", chain: "solana" });
    expect(eventNames().filter((name) => name === GROWTH_EVENTS.walletConnectStarted)).toHaveLength(1);
    expect(capture).toHaveBeenCalledWith(GROWTH_EVENTS.walletConnectStarted, expect.objectContaining({
      wallet_name: "Phantom", chain: "solana", device: "desktop",
    }));

    captureWalletConnectFailed(Object.assign(new Error("User rejected the request."), { code: 4001 }), { wallet_name: "Phantom" });
    captureWalletConnectFailed(Object.assign(new Error("User rejected the request."), { code: 4001 }), { wallet_name: "Phantom" });
    expect(eventNames().filter((name) => name === GROWTH_EVENTS.walletConnectFailed)).toHaveLength(1);
    expect(eventNames()).not.toContain(GROWTH_EVENTS.walletConnected);
  });

  it("after a successful connect, a later started or failed does not fire again", async () => {
    await render(createElement(GatedConnectButton, { testId: "ok", label: "Connect wallet" }));
    await act(async () => { host.querySelector<HTMLButtonElement>("[data-testid=ok]")!.click(); });
    captureWalletConnectStarted({ wallet_name: "Phantom", chain: "solana" });
    noteWalletConnectSucceeded();
    captureWalletConnectStarted({ wallet_name: "Phantom", chain: "solana" });
    captureWalletConnectFailed(new Error("late"), { wallet_name: "Phantom" });
    expect(eventNames()).toEqual([
      GROWTH_EVENTS.walletConnectClicked,
      GROWTH_EVENTS.walletConnectStarted,
    ]);
  });

  it("keeps every production Connect CTA on the shared hook or the homepage requestConnect bridge", () => {
    const files: Record<string, string[]> = {
      "src/components/providers.tsx": ["useSolanaConnectFlow", "connect: flow.connect"],
      "src/components/mobile-wallet-provider.tsx": ["useSolanaConnectFlow", "connect: flow.connect"],
      "src/components/use-solana-connect-flow.ts": ["GROWTH_EVENTS.walletConnectClicked", "openWalletConnectSession"],
      "src/components/homepage-wallet-root.tsx": ["takeConnectRequest()", "connect()"],
      "src/components/site-header.tsx": ["onConnect: props.onConnect", "onConnect: homepageWallet.requestConnect"],
      "src/components/unified-pools/pools-page.tsx": ["onConnect={connect}"],
      "src/components/selected-app.tsx": ["onConnect={connect}"],
      "src/components/plan/plan-app.tsx": ["onConnect={wallet.connect}"],
      "src/components/portfolio/recovery-page.tsx": ["onClick={connect}"],
      "src/app/[locale]/app/ai/page.tsx": ["connect={connect}"],
      "src/components/ai-management/ai-connect-steps-card.tsx": ["onClick={connect}"],
      "src/app/[locale]/app/sign/[token]/page.tsx": ["onConnect={connect}"],
      "src/components/sign/sign-actions.tsx": ["onClick={onConnect}"],
      "src/components/open-position-modal.tsx": ["onConnect={c.connect}"],
      "src/components/unified-pools/registry-open-modal.tsx": ["onConnect={connect}"],
      "src/components/stocks/spot-swap-modal.tsx": ["onClick={connect}"],
    };
    for (const [file, needles] of Object.entries(files)) {
      const source = readFileSync(file, "utf8");
      for (const needle of needles) {
        expect(source, `${file} should contain ${needle}`).toContain(needle);
      }
    }
  });
});
