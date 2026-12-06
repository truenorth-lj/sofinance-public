// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WalletConnectionContext, type WalletConnection } from "../wallet-connection";
import { PlanApp } from "./plan-app";
import { clearPoolYieldMemory } from "./use-pool-yield";

const POOL = "DUzBLHZ5RZdftPuWVijsvjupndogRM1adGJpsR7YTJro";
const OTHER = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const SPCX_B = "So11111111111111111111111111111111111111112";
const METEORA = "8k2c9Kiavx5pbWc2dmzhL7vFp11sLgMcKFfSueq8haAh";
const ORCA = "4v8ufj8Hj7UvFgtofQJAtzUud5xomwZfEqfCTHZ4wM72";

let search = "";
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(search),
  usePathname: () => "/app/plan",
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) =>
    createElement("a", { href, ...rest }, children),
}));

const wallet: WalletConnection = {
  connected: false,
  connect: () => {},
  disconnect: () => {},
  isMobile: false,
  walletsCount: 0,
  connectionError: "",
  signTransaction: async (transaction) => transaction,
};

let node: HTMLDivElement;
let root: Root;
const fetcher = vi.fn();

const DAY_SECONDS = 86_400;
const FIRST_DAY = 1_791_417_600; // 2026-10-08 00:00 UTC

/** One point per complete UTC day, oldest first. `fetchedAt` is well after the last day. */
function aprPayload(aprPct: number | null | Array<number | null> = 36.5, days = 8) {
  const values = Array.isArray(aprPct) ? aprPct : Array.from({ length: days }, () => aprPct);
  return {
    poolId: POOL,
    points: values.map((value, i) => ({
      time: FIRST_DAY + i * DAY_SECONDS,
      date: new Date((FIRST_DAY + i * DAY_SECONDS) * 1000).toISOString().slice(0, 10),
      aprPct: value,
      volumeUsd: 1_000,
      tvlUsd: 10_000,
    })),
    fetchedAt: "2026-12-31T00:00:00.000Z",
  };
}

function mockApr(payload: ReturnType<typeof aprPayload>) {
  fetcher.mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/rwa-pairs")) return { ok: true, json: async () => pairsPayload() };
    return { ok: true, json: async () => payload };
  });
}

function pairsPayload() {
  return {
    pairs: [
      {
        poolAddress: POOL,
        wrappedSymbol: "SPCXx",
        plainSymbol: "SPCX",
        feeTierBps: 1,
        tvlUsd: 1_200_000,
      },
      {
        poolAddress: SPCX_B,
        wrappedSymbol: "SPCXx",
        plainSymbol: "SPCX",
        feeTierBps: 5,
        tvlUsd: 80_000,
      },
      {
        poolAddress: METEORA,
        wrappedSymbol: "TSLAx",
        plainSymbol: "TSLA",
        feeTierBps: 1,
        tvlUsd: 34_600,
        protocol: "meteora-dlmm",
      },
      {
        poolAddress: OTHER,
        wrappedSymbol: "MSTRx",
        plainSymbol: "MSTR",
        feeTierBps: 1,
        tvlUsd: 400_000,
      },
    ],
    scannedPools: 2,
    pagesFetched: 1,
    fetchedAt: "2026-10-10T00:00:00.000Z",
    pairingRuleSummary: "test",
    estimatedFeeAprLabel: "test",
  };
}

async function render(query = "") {
  search = query;
  await act(async () =>
    root.render(createElement(WalletConnectionContext.Provider, { value: wallet }, createElement(PlanApp))),
  );
}
const text = () => node.textContent ?? "";
async function click(label: string) {
  const button = [...node.querySelectorAll("button")].find((b) => b.textContent?.includes(label));
  if (!button) throw new Error(`No button: ${label}`);
  await act(async () => button.click());
}

async function waitForText(snippet: string) {
  for (let i = 0; i < 80; i++) {
    if (text().includes(snippet)) return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 15));
    });
  }
  expect(text()).toContain(snippet);
}

async function typeInto(pill: RegExp, inputLabel: string, value: string) {
  const button = [...node.querySelectorAll("button")].find((b) => pill.test(b.textContent ?? ""));
  if (!button) throw new Error(`pill missing: ${pill}`);
  await act(async () => button.click());
  const input = node.querySelector<HTMLInputElement>(`input[aria-label="${inputLabel}"]`);
  if (!input) throw new Error(`input missing: ${inputLabel}`);
  const assign = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  await act(async () => {
    assign?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const setAmount = (value: string) => typeInto(/^\s*[\d,.]+ USDC/, "Amount to put in, in USDC", value);
const setDays = (value: string) => typeInto(/^\s*\d+ days?\s*$/, "Days it stays in", value);
const aprFetches = () => fetcher.mock.calls.filter((call) => String(call[0]).includes("/api/pool-daily-apr")).length;

beforeEach(() => {
  clearPoolYieldMemory();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", fetcher);
  fetcher.mockReset();
  fetcher.mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/rwa-pairs")) {
      return { ok: true, json: async () => pairsPayload() };
    }
    if (url.includes("/api/pool-daily-apr")) {
      return { ok: true, json: async () => aprPayload() };
    }
    throw new Error(`unexpected ${url}`);
  });
  node = document.createElement("div");
  document.body.append(node);
  root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  vi.unstubAllGlobals();
});

describe("PlanApp", () => {
  it("opens on \"I'll put in 1,000 USDC for 365 days\" for the default SPCXx/SPCX pool", async () => {
    await render();
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    expect(text()).toContain("I'll put in 1,000 USDC for 365 days.");
    expect(node.querySelector<HTMLSelectElement>('select[aria-label="Pool"]')?.value).toBe(POOL);
    expect(fetcher.mock.calls.some((call) => String(call[0]).includes("/api/rwa-pairs"))).toBe(true);
    expect(fetcher.mock.calls.some((call) => String(call[0]).includes(`/api/pool-daily-apr?poolId=${POOL}`))).toBe(true);
    const options = [...node.querySelectorAll<HTMLOptionElement>("select[aria-label='Pool'] option")].map((o) => o.textContent);
    expect(options.some((label) => label?.includes("0.01% fee") && label.includes("DUzB"))).toBe(true);
    expect(options.some((label) => label?.includes("0.05% fee") && label.includes("So11"))).toBe(true);
    expect(new Set(options).size).toBe(options.length);
  });

  it("no longer asks for a net-gain aim", async () => {
    await render();
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    expect(text()).not.toMatch(/I want|to net|net gain you're aiming|your aim|aim \+|Pace to your aim|Aim for/i);
    expect(node.querySelector('[aria-label="Target gain as a share of the amount"]')).toBeNull();
    expect([...node.querySelectorAll("button")].some((b) => /net|take profit|beat holding/i.test(b.textContent ?? ""))).toBe(false);
  });

  it("projects the final value, net gain, % and break-even from the best fee APR (compounded daily)", async () => {
    await render(`pool=${POOL}&days=30`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    // 36.5% pool APR × 84% (after Raydium's 16% cut) = 30.66% to LPs; 1,000 × (1 + 0.3066/365)^30 = 1,025.51;
    // minus the 10.00 opening cost = 1,015.51; minus 1% to swap back to USDC = 1,005.35.
    expect(text()).toMatch(/Projected final value\s*1,005\.35 USDC/);
    expect(text()).toMatch(/Net gain\s*\+5\.35 USDC · \+0\.5\d%/);
    expect(text()).toMatch(/Opening cost, day 0\s*−10\.00 USDC \(about 1%\)/);
    expect(text()).toMatch(/Closing cost, at exit\s*−10\.16 USDC \(about 1% to swap back to USDC\)/);
    expect(text()).toMatch(/Est\. best fee APR used \(compounded daily\) · not a prediction\s*35\.9% est\./);
    expect(text()).toContain("30.7% to LPs after Raydium's 16% cut");
    expect(text()).toMatch(/Break-even\s*Day 24/);
    expect(text()).toContain("SoFinance vs hold");
    expect(text()).toContain("break-even day 24");
    expect(text()).toContain("plus the closing cost of the exit you chose");
    expect(text()).toContain("Best case, not a probability or a promise");
    expect(text()).toContain("Network fees are ignored");
    expect(text()).not.toMatch(/bps|swap fee/i);
    expect(aprFetches()).toBe(1);
  });

  it("projects a series flagged net of the protocol fee as is, and says the cut is already out (#551)", async () => {
    const payload = aprPayload();
    mockApr({ ...payload, points: payload.points.map((point) => ({ ...point, feesNetOfProtocol: true })) });
    await render(`pool=${POOL}&days=30`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    // 36.5% is already the LP share: 1,000 × (1 + 0.365/365)^30 = 1,030.44; minus 10.00 to open; minus 1% to close = 1,010.23.
    expect(text()).toMatch(/Projected final value\s*1,010\.23 USDC/);
    expect(text()).toContain("36.5% to LPs net of Raydium's 16% cut");
    expect(text()).not.toContain("after Raydium's 16% cut");
    expect(text()).toMatch(/Break-even\s*Day 20/);
  });

  it("uses the highest of the 7, 30 and 90-day averages and says which one", async () => {
    mockApr(aprPayload([...Array.from({ length: 33 }, () => 10), ...Array.from({ length: 7 }, () => 50)]));
    await render(`pool=${POOL}`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    expect(text()).toContain("7-day average fee APR of 50%");
    expect(text()).toContain("over 7 complete UTC days");
    expect(text()).toMatch(/Windows checked\s*7d 50% · 30d 19\.3% · 90d 17%/);
    // The best window's 50% pool APR is 42% to LPs after Raydium's 16% cut, compounded daily.
    expect(text()).toContain("Est. best fee APR (compounded daily) 52.2% (not a prediction)");
  });

  it("shows the estimate from the days of data when the sample is under 7 days", async () => {
    mockApr(aprPayload(141.8, 3));
    await render(`pool=${POOL}`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    expect(text()).toMatch(/3-day avg|3 complete UTC days|Based on 3 days of data/);
    expect(text()).not.toContain("this estimate is unreliable");
    expect(text()).not.toContain("too short to treat as a forecast");
  });

  it("resolves a pair-only link from the cached RWA list", async () => {
    await render("pair=MSTRx%2FMSTR");
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    expect(node.querySelector<HTMLSelectElement>('select[aria-label="Pool"]')?.value).toBe(OTHER);
    expect(
      fetcher.mock.calls.some((call) => String(call[0]).includes(`/api/pool-daily-apr?poolId=${OTHER}`)),
    ).toBe(true);
  });

  it("explains an unknown pair-only link instead of fabricating a pool", async () => {
    await render("pair=NVDAx%2FNVDA");
    await waitForText("This link names a pair but has no pool id");
    expect(text()).not.toContain("Est. best fee APR used (compounded daily) · not a prediction");
    expect(fetcher.mock.calls.some((call) => String(call[0]).includes("/api/pool-daily-apr"))).toBe(false);
  });

  it("opens the chart in SPCX shares and switches to USDC", async () => {
    await render(`pool=${POOL}`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    // 30.66% LP APR over 365 days, minus 1% to open and 1% to swap back to USDC: +33.51 per 100 held.
    expect(text()).toContain("+33.51 SPCX per 100 held vs hold");
    const usdc = [...node.querySelectorAll<HTMLButtonElement>('[aria-label="Chart unit"] button')].find((b) => b.textContent === "USDC")!;
    await act(async () => usdc.click());
    expect(usdc.getAttribute("aria-pressed")).toBe("true");
    expect(text()).toContain("+335.14 USDC vs hold");
    expect(text()).not.toContain("per 100 held vs hold");
  });

  it("updates the amount from the ruler without refetching", async () => {
    await render(`pool=${POOL}&days=30`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    const before = aprFetches();
    const slider = node.querySelector<HTMLElement>('[role="slider"]')!;
    expect(slider.getAttribute("aria-label")).toBe("Amount to put in");
    await act(async () => {
      slider.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    });
    expect(text()).toContain("I'll put in 750 USDC for 30 days.");
    expect(text()).toMatch(/Projected final value\s*754\.02 USDC/);
    expect(aprFetches()).toBe(before);
  });

  it("lets a click on the far right of the ruler reach the last stop", async () => {
    await render(`pool=${POOL}`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    const slider = node.querySelector<HTMLElement>('[role="slider"]')!;
    const wrapper = slider.parentElement!;
    slider.getBoundingClientRect = () =>
      ({ left: 0, width: 200, right: 200, top: 0, bottom: 24, height: 24, x: 0, y: 0, toJSON: () => ({}) });
    await act(async () => {
      wrapper.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, bubbles: true }));
    });
    expect(text()).toContain("I'll put in 100,000 USDC");
  });

  it("takes any number of days and re-projects over that horizon", async () => {
    await render(`pool=${POOL}`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    await setDays("45");
    expect(text()).toContain("for 45 days.");
    expect(text()).toContain("Projected value after 45 days");
    // 30.66% LP APR over 45 days, after 1% to open and 1% to close: +18.22.
    expect(text()).toMatch(/Net gain\s*\+18\.22 USDC/);
    expect(node.querySelector('svg[role="img"]')?.getAttribute("aria-label")).toContain("after 45 days");
    await setDays("1");
    expect(text()).toContain("for 1 day.");
    expect(text()).not.toContain("1 days");
    expect(text()).toMatch(/Break-even\s*Not within this period/);
  });

  it("keeps the loss alert and exit asset as optional secondary controls", async () => {
    await render(`pool=${POOL}`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    expect(text()).toMatch(/Optional\s*Warn me if I'm down 50 USDC, and exit to USDC\./);
    expect(text()).toMatch(/Warn me if down\s*−50 USDC \(5%\)/);
    const exitPill = [...node.querySelectorAll("button")].find((b) => b.textContent?.trim() === "USDC");
    await act(async () => exitPill!.click());
    await click("Keep the tokens");
    expect(text()).toMatch(/Exit to\s*The tokens, price exposure stays/);
  });

  it("rescales the loss alert when the amount goes 1 → 10,000", async () => {
    await render(`pool=${POOL}`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    expect(text()).toContain("50 USDC");
    await setAmount("1");
    expect(text()).toContain("0.05 USDC");
    await setAmount("10000");
    expect(text()).toContain("500 USDC");
    expect(text()).not.toMatch(/Warn me if I'm down 1 USDC/);
  });

  it("opens with a plan carried in the link", async () => {
    await render(`pool=${POOL}&amount=5000&days=90&alert=250&exit=tokens&edit=days`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    expect(text()).toContain("I'll put in 5,000 USDC for 90 days.");
    expect(text()).toContain("250 USDC");
    expect(node.querySelector('input[aria-label="Days it stays in"]')).not.toBeNull();
    expect(text()).toMatch(/Exit to\s*The tokens/);
  });

  it("still opens from old goal-first links without crashing", async () => {
    await render(`pool=${POOL}&amount=5000&days=90&goal=beat-holding&target=500&aim=500&edit=target`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    expect(text()).toContain("I'll put in 5,000 USDC for 90 days.");
    expect(text()).not.toMatch(/beat holding|your aim|aim \+/i);
    expect(node.querySelector('input[aria-label="Amount to put in, in USDC"]')).not.toBeNull();
  });

  it("stays unavailable when the series has no complete days", async () => {
    mockApr(aprPayload(null));
    await render(`pool=${POOL}`);
    await waitForText("No complete UTC days");
    expect(text()).not.toContain("Est. best fee APR used (compounded daily) · not a prediction");
    expect(text()).toContain("No average fee rate for this pool.");
  });

  it("Meteora pool: exit, opening cost and the Create link follow the DEX descriptor", async () => {
    await render(`pool=${METEORA}&exit=usdc`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    // withdrawOutputs is pool tokens only: no USDC exit, even from an exit=usdc link.
    expect(text()).toMatch(/Exit to\s*TSLAx and TSLA, the pool tokens; price exposure stays/);
    expect(text()).not.toContain("USDC, plus a small SOL refund");
    expect(text()).toContain("and exit to the original tokens.");
    await click("the original tokens");
    expect([...node.querySelectorAll('[role="radiogroup"] [role="radio"], [role="radiogroup"] button')].map((el) => el.textContent))
      .toEqual([expect.stringContaining("Keep the tokens")]);
    // Opening cost: the shared 1% swap estimate plus the 0.1% platform fee on the swapped USDC (1,000 USDC → 11.00), rent stated and not subtracted.
    expect(text()).toMatch(/Opening cost, day 0\s*−11\.00 USDC \(about 1% swap cost plus the 0\.1% platform fee\)/);
    expect(node.querySelector('[data-testid="plan-open-rent"]')?.textContent).toBe("Plus about 0.0419 SOL position rent, refunded on full close");
    expect(text()).not.toContain("around 1%");
    expect(text()).not.toContain("(about 1%)"); // not the legacy Raydium label
    expect(text()).toContain("covers the opening cost: about 1% to swap the deposit into the pool tokens plus the 0.1% platform fee on the swapped part (all of a USDC deposit); about 0.0419 SOL of position rent is set aside on top and refunded when you fully withdraw, so it is not subtracted, plus the closing cost of the exit you chose.");
    // Plan keeps its own existing disabled CTA, independently of the generic open capability.
    const cta = node.querySelector('[data-testid="plan-open-unavailable"]');
    expect(cta?.getAttribute("aria-disabled")).toBe("true");
    expect(cta?.getAttribute("title")).toBe("Opening Meteora positions isn't available yet");
    expect(node.querySelector('[data-testid="plan-open-reason"]')?.textContent).toBe("Opening Meteora positions isn't available yet");
    expect([...node.querySelectorAll("a")].some((a) => a.textContent?.includes("Create a position in this pool"))).toBe(false);
  });

  it("the best-rate explanation sits on its own line under the label and value", async () => {
    await render(`pool=${POOL}`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    const note = node.querySelector('[data-testid="plan-apy-note"]');
    expect(note?.textContent).toMatch(/compounded daily, over/);
    expect(note?.tagName).toBe("DD");
    expect(note?.className).toContain("w-full");
    expect(note?.previousElementSibling?.textContent).toMatch(/% est\.$/);
  });

  it("Meteora link while the pool list is still loading: Meteora terms from `protocol`, no Create link yet", async () => {
    fetcher.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/rwa-pairs")) return new Promise(() => {});
      if (url.includes("/api/pool-daily-apr")) return { ok: true, json: async () => aprPayload() };
      throw new Error(`unexpected ${url}`);
    });
    await render(`pool=${METEORA}&protocol=meteora-dlmm`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    expect(text()).toMatch(/Opening cost, day 0\s*−11\.00 USDC \(about 1% swap cost plus the 0\.1% platform fee\)/);
    expect(node.querySelector('[data-testid="plan-open-rent"]')).not.toBeNull();
    expect(text()).not.toContain("USDC, plus a small SOL refund");
    expect([...node.querySelectorAll("a")].some((a) => a.textContent?.includes("Create a position in this pool"))).toBe(false);
    expect(node.querySelector('[data-testid="plan-open-reason"]')?.textContent).toBe("Reading the SoFinance pool list.");
  });

  it("Meteora link for a pool the list no longer has: Meteora terms, and it can't be opened from here", async () => {
    const unlisted = "5pw5tNUaZJpUCnYjZ1V3gd7XkLbrb4zA9pir4LFph2mj";
    await render(`pool=${unlisted}&protocol=meteora-dlmm`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    expect(text()).toMatch(/Opening cost, day 0\s*−11\.00 USDC \(about 1% swap cost plus the 0\.1% platform fee\)/);
    expect(text()).not.toContain("(about 1%)");
    expect([...node.querySelectorAll("a")].some((a) => a.textContent?.includes("Create a position in this pool"))).toBe(false);
  });

  it("a pool the list doesn't have and no `protocol`: no Create link, and the reason says why", async () => {
    const unlisted = "5pw5tNUaZJpUCnYjZ1V3gd7XkLbrb4zA9pir4LFph2mj";
    await render(`pool=${unlisted}`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    expect([...node.querySelectorAll("a")].some((a) => a.textContent?.includes("Create a position in this pool"))).toBe(false);
    expect(node.querySelector('[data-testid="plan-open-reason"]')?.textContent).toBe("This pool isn't on the SoFinance pool list, so it can't be opened from here.");
  });

  it("keeps the pool's DEX in the page URL", async () => {
    window.history.replaceState(null, "", "/app/plan");
    await render(`pool=${METEORA}`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    expect(new URLSearchParams(window.location.search).get("protocol")).toBe("meteora-dlmm");
  });

  it("Orca pool: projects from its daily series with Orca's terms (87% LP share, 0.0071 SOL rent), never the legacy ~1% cost or Raydium's cut", async () => {
    fetcher.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/rwa-pairs")) {
        const body = pairsPayload();
        return { ok: true, json: async () => ({ ...body, pairs: [...body.pairs, { poolAddress: ORCA, wrappedSymbol: "cbBTC", plainSymbol: "WBTC", feeTierBps: 1, tvlUsd: 1_100_000, protocol: "orca-whirlpool" }] }) };
      }
      if (url.includes("/api/pool-daily-apr")) return { ok: true, json: async () => aprPayload() };
      throw new Error(`unexpected ${url}`);
    });
    await render(`pool=${ORCA}`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    expect(text()).not.toContain("Planning isn't available");
    expect(text()).toContain("Opening cost, day 0");
    expect(text()).not.toMatch(/about 1%\)|around 1%|Raydium/);
    expect(text()).toMatch(/Orca/);
    expect(node.querySelector('[data-testid="plan-open-rent"]')).not.toBeNull();
    expect(aprFetches()).toBe(1);
  });

  it("Orca link while the pool list is still loading: reads the series from `protocol` alone", async () => {
    fetcher.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/rwa-pairs")) return new Promise(() => {});
      if (url.includes("/api/pool-daily-apr")) return { ok: true, json: async () => aprPayload() };
      throw new Error(`unexpected ${url}`);
    });
    await render(`pool=${ORCA}&protocol=orca-whirlpool`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    expect(text()).not.toContain("Planning isn't available");
    expect(aprFetches()).toBe(1);
  });

  it("a DEX whose plan capability is off (e.g. money ops off in preview): no projection and no fee series is read, whatever the pool list says", async () => {
    const support = await import("@/lib/unified-pools/plan-support");
    const spy = vi.spyOn(support, "poolPlanCapability").mockReturnValue({ supported: false, reason: "Not available yet" } as never);
    try {
      fetcher.mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/rwa-pairs")) return new Promise(() => {});
        if (url.includes("/api/pool-daily-apr")) return { ok: true, json: async () => aprPayload() };
        throw new Error(`unexpected ${url}`);
      });
      await render(`pool=${ORCA}&protocol=orca-whirlpool`);
      await waitForText("Planning isn't available for Orca pools yet, so there is no estimate.");
      expect(text()).not.toContain("Opening cost, day 0");
      expect(aprFetches()).toBe(0);
    } finally {
      spy.mockRestore();
    }
  });

  it("Raydium pool (no descriptor): the original ~1% cost, USDC exit and Create link", async () => {
    await render(`pool=${POOL}`);
    await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
    expect(text()).toMatch(/Opening cost, day 0\s*−10\.00 USDC \(about 1%\)/);
    expect(text()).toMatch(/Exit to\s*USDC, plus a small SOL refund/);
    expect(node.querySelector('[data-testid="plan-open-rent"]')).toBeNull();
    expect(node.querySelector('[data-testid="plan-open-unavailable"]')).toBeNull();
    const link = [...node.querySelectorAll("a")].find((a) => a.textContent?.includes("Create a position in this pool"));
    expect(link?.getAttribute("href")).toContain(POOL);
  });

  it("shows the planning end date in UTC after mount", async () => {
    const now = Date.parse("2026-11-25T14:22:17.000Z");
    const spy = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      await render(`pool=${POOL}&days=90&edit=days`);
      await waitForText("Est. best fee APR used (compounded daily) · not a prediction");
      expect(text()).toContain("Ends Feb 23, 2027 (UTC).");
    } finally {
      spy.mockRestore();
    }
  });
});
