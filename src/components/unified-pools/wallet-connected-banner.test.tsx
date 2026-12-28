// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { LocaleProvider } from "@/i18n/locale-context";
import { WalletConnectedBanner } from "./wallet-connected-banner";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  sessionStorage.clear();
  document.body.replaceChildren();
});

function renderBanner(locale: "en" | "zh-hans", connected: boolean, guidance?: Parameters<typeof WalletConnectedBanner>[0]["guidance"]) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      <LocaleProvider locale={locale}>
        <WalletConnectedBanner connected={connected} guidance={guidance} />
      </LocaleProvider>,
    );
  });
  return {
    container,
    unmount() {
      act(() => root.unmount());
      container.remove();
    },
  };
}

it("shows the connected guidance on /pools and lets the visitor dismiss it", () => {
  const hidden = renderBanner("en", false);
  expect(hidden.container.querySelector('[data-testid="pools-wallet-connected-banner"]')).toBeNull();
  hidden.unmount();

  const shown = renderBanner("en", true);
  try {
    const banner = shown.container.querySelector('[data-testid="pools-wallet-connected-banner"]');
    expect(banner?.textContent).toContain("Wallet connected — pick a pool below to preview a deposit.");
    act(() => { (banner!.querySelector("button") as HTMLButtonElement).click(); });
    expect(shown.container.querySelector('[data-testid="pools-wallet-connected-banner"]')).toBeNull();
  } finally {
    shown.unmount();
  }

  const again = renderBanner("en", true);
  try {
    expect(again.container.querySelector('[data-testid="pools-wallet-connected-banner"]')).toBeNull();
  } finally {
    again.unmount();
  }
});

it("uses the zh-Hans connected guidance", () => {
  const shown = renderBanner("zh-hans", true);
  try {
    expect(shown.container.textContent).toContain("钱包已连接 — 请在下方选择一个流动性池以预览存入。");
  } finally {
    shown.unmount();
  }
});

it("shows a loading banner and does not offer Compound all while positions are loading", () => {
  const shown = renderBanner("en", true, { kind: "loading" });
  try {
    const banner = shown.container.querySelector('[data-testid="pools-wallet-connected-banner"]');
    expect(banner?.getAttribute("data-guidance")).toBe("loading");
    expect(banner?.textContent).toContain("Wallet connected — checking your positions…");
    expect(banner?.textContent).not.toContain("pick a pool below");
    expect(shown.container.querySelector('[data-testid="pools-wallet-compound-all"]')).toBeNull();
    expect(shown.container.querySelector('[data-testid="pools-wallet-add-liquidity"]')).toBeNull();
  } finally {
    shown.unmount();
  }
});

it("offers Compound all and Add liquidity when the wallet has active positions", () => {
  const shown = renderBanner("en", true, { kind: "has-positions", addPositionKey: "raydium-clmm:Mint111" });
  try {
    const banner = shown.container.querySelector('[data-testid="pools-wallet-connected-banner"]')!;
    expect(banner.getAttribute("data-guidance")).toBe("has-positions");
    expect(banner.textContent).toContain("compound fees or add liquidity");
    const compound = banner.querySelector('[data-testid="pools-wallet-compound-all"]') as HTMLAnchorElement;
    const add = banner.querySelector('[data-testid="pools-wallet-add-liquidity"]') as HTMLAnchorElement;
    expect(compound.getAttribute("href")).toBe("/app/portfolio?compoundAll=1");
    expect(add.getAttribute("href")).toBe("/app/portfolio?position=raydium-clmm%3AMint111&add=1");
    expect(compound.textContent).toBe("Compound all");
    expect(add.textContent).toBe("Add liquidity");
  } finally {
    shown.unmount();
  }
});
