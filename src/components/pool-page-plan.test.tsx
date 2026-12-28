// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/components/range-apr/use-pool-range-apr", async () => {
  const { tslaPayload } = await import("@/lib/range-apr/tsla-payload.fixture");
  return { usePoolRangeApr: () => ({ status: "ready" as const, data: tslaPayload }) };
});

import Link from "next/link";
import { LocaleProvider } from "@/i18n/locale-context";
import type { HomepagePool } from "@/lib/homepage-pools";
import { publicPoolPageModel } from "@/lib/public-pool-pages";
import { homepageWallet } from "./homepage-wallet";
import { PoolPagePlan } from "./pool-page-plan";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pool: HomepagePool = {
  key: "solana:tsla-raydium",
  chain: "solana",
  protocol: "raydium-clmm",
  poolAddress: "tsla-raydium",
  pairLabel: "TSLAx/TSLA",
  symbolA: "TSLAx",
  symbolB: "TSLA",
  nameA: "TSLAx",
  nameB: "TSLA",
  mintA: "TSLAx-mint",
  mintB: "TSLA-mint",
  feeTierBps: 25,
  tvlUsd: 80_000,
  volume24hUsd: 2_000,
  poolFeeApr24hPct: 12,
};

const model = publicPoolPageModel(pool, 10.5, "tsla-tslax");
const openHref = "/pools?openPool=tsla-raydium";

function OpenLink() {
  return <Link href={openHref} aria-label="Open position in TSLAx / TSLA">Open position</Link>;
}

function renderPlan(locale: "en" | "zh-hans" = "en", autoOpen = false) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      <LocaleProvider locale={locale}>
        <PoolPagePlan model={model} autoOpen={autoOpen} preview={autoOpen ? { amount: "100", preset: "tight" } : undefined}><OpenLink /></PoolPagePlan>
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

function tightSelected(root: ParentNode) {
  const tight = root.querySelector('[data-testid="preset-tight"]');
  if (tight?.getAttribute("aria-pressed") === "true") return true;
  // Best hides the matching named preset; Tight is selected when Best resolves to it.
  return root.querySelector('[data-testid="preset-best"]')?.getAttribute("aria-pressed") === "true"
    && /Tight/.test(root.querySelector('[data-testid="best-resolved"]')?.textContent ?? "");
}

function openPreview(container: HTMLElement) {
  const calc = container.querySelector('a[aria-label="Calculate for TSLAx / TSLA"], a[aria-label="计算 TSLAx / TSLA"]');
  expect(calc).not.toBeNull();
  act(() => { (calc as HTMLAnchorElement).click(); });
  return container.querySelector('[data-testid="pool-page-plan-dialog"]');
}

afterEach(() => {
  homepageWallet.reset();
  document.body.replaceChildren();
});

it("shows the range fee estimate without a wallet, with the hint above Connect", () => {
  const { container, unmount } = renderPlan();
  try {
    expect(container.querySelector(`a[href="${openHref}"]`)).not.toBeNull();
    expect(container.querySelector('a[href="/pools?calc=tsla-raydium"]')).not.toBeNull();
    const dialog = openPreview(container);
    expect(dialog).not.toBeNull();
    const headline = dialog!.querySelector('[data-testid="range-apr-headline"]')?.textContent ?? "";
    expect(headline).toMatch(/%/);
    expect(headline).not.toBe("—");
    const amount = dialog!.querySelector('[data-testid="pool-page-plan-amount"]') as HTMLInputElement;
    expect(amount).not.toBeNull();
    expect(amount.value).toBe("100");
    expect([...dialog!.querySelectorAll("button")].map((button) => button.textContent)).toEqual(expect.arrayContaining(["$10", "$50", "$100"]));
    expect(container.querySelector('[data-testid="pool-page-inline-amount"]')).not.toBeNull();
    expect((container.querySelector('[data-testid="pool-page-inline-amount"]') as HTMLInputElement).value).toBe("100");
    expect(dialog!.querySelector('[data-testid="preset-best"]')).not.toBeNull();
    expect(dialog!.querySelector('[data-testid="preset-standard"]')).not.toBeNull();
    const hint = dialog!.querySelector('[data-testid="pool-page-preview-hint"]');
    expect(hint?.textContent).toBe("Preview the range and fee estimate first. You only need a wallet to open.");
    const connect = dialog!.querySelector('[data-testid="pool-page-preview-connect"] button');
    expect(connect?.textContent).toBe("Connect wallet");
    expect(hint!.compareDocumentPosition(connect!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Opening a position still uses the existing deep link, including from the preview.
    expect(dialog!.querySelector(`a[href="${openHref}"]`)).not.toBeNull();
    const other = dialog!.querySelector('[data-testid="preset-wide"], [data-testid="preset-standard"]') as HTMLButtonElement;
    act(() => { other.click(); });
    expect(dialog!.querySelector('[data-testid="range-apr-headline"]')?.textContent).toMatch(/%/);
  } finally {
    unmount();
  }
});

it("keeps the existing open-position link when a wallet is already connected", () => {
  act(() => homepageWallet.report("So11111111111111111111111111111111111111112"));
  const { container, unmount } = renderPlan();
  try {
    expect(container.querySelector(`a[href="${openHref}"][aria-label="Open position in TSLAx / TSLA"]`)).not.toBeNull();
    const dialog = openPreview(container);
    expect(dialog).not.toBeNull();
    expect(dialog!.querySelector('[data-testid="range-apr-headline"]')?.textContent).toMatch(/%/);
    expect(dialog!.querySelector('[data-testid="pool-page-preview-connect"]')).toBeNull();
    expect(dialog!.querySelector('[data-testid="pool-page-preview-hint"]')).toBeNull();
    expect(dialog!.querySelector(`a[href="${openHref}"][aria-label="Open position in TSLAx / TSLA"]`)).not.toBeNull();
    expect(container.querySelector('a[href="/pools?calc=tsla-raydium"]')).not.toBeNull();
  } finally {
    unmount();
  }
});

it("applies deep-linked amount and preset on the inline preview and Calculate dialog", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      <LocaleProvider locale="en">
        <PoolPagePlan model={model} preview={{ amount: "50", preset: "tight" }}><OpenLink /></PoolPagePlan>
      </LocaleProvider>,
    );
  });
  try {
    expect((container.querySelector('[data-testid="pool-page-inline-amount"]') as HTMLInputElement).value).toBe("50");
    expect(tightSelected(container)).toBe(true);
    const dialog = openPreview(container);
    expect((dialog!.querySelector('[data-testid="pool-page-plan-amount"]') as HTMLInputElement).value).toBe("50");
    expect(tightSelected(dialog!)).toBe(true);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

it("uses the zh-Hans hint and connect copy", () => {
  const { container, unmount } = renderPlan("zh-hans");
  try {
    const dialog = openPreview(container);
    expect(dialog!.querySelector('[data-testid="pool-page-preview-hint"]')?.textContent)
      .toBe("可以先看区间和手续费估算，开仓时才需要连接钱包。");
    expect(dialog!.querySelector('[data-testid="pool-page-preview-connect"] button')?.textContent).toBe("连接钱包");
  } finally {
    unmount();
  }
});

it("expands the open-position preview when autoOpen is set", () => {
  const { container, unmount } = renderPlan("en", true);
  try {
    const dialog = container.querySelector('[data-testid="pool-page-plan-dialog"]');
    expect(dialog).not.toBeNull();
    expect((dialog!.querySelector('[data-testid="pool-page-plan-amount"]') as HTMLInputElement).value).toBe("100");
    expect(tightSelected(dialog!)).toBe(true);
  } finally {
    unmount();
  }
});

it("does not fire a connect request when opening the preview or changing the amount", () => {
  const { container, unmount } = renderPlan();
  try {
    const before = homepageWallet.get().connectRequests;
    const dialog = openPreview(container)!;
    act(() => {
      const amount = dialog.querySelector('[data-testid="pool-page-plan-amount"]') as HTMLInputElement;
      amount.value = "5000";
      amount.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(homepageWallet.get().connectRequests).toBe(before);
    act(() => { (dialog.querySelector('[data-testid="pool-page-preview-connect"] button') as HTMLButtonElement).click(); });
    expect(homepageWallet.get().connectRequests).toBe(before + 1);
  } finally {
    unmount();
  }
});
