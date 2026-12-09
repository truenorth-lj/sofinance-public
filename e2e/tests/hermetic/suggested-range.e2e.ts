// Out-of-range "Suggested range" hint on /app/portfolio, on Raydium, Meteora, Orca and Byreal.
// Hermetic: every API answer is a stand-in (e2e/support/suggested-range-fixture.ts); nothing is signed or sent.
// Screenshots go to the Playwright output dir. Set SUGGESTED_RANGE_SHOTS_DIR to copy them to a folder as well.
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page, TestInfo } from "@playwright/test";
import { expect, test } from "../fixtures";
import { ConnectModal } from "../../pages/connect-modal";
import type { FakeWallet } from "../../fake-wallet/node-signer";
import { SUGGESTED_RANGE_MARKET, suggestedRangeCloses, suggestedRangePayload } from "../../support/suggested-range-fixture";

const MINT_A = "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb";
const MINT_B = "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8";
const VENUES = [
  { source: "raydium-clmm", pool: "RaydiumPoo11111111111111111111111111111111", id: "DemoPosition1111111111111111111111111111111" },
  { source: "meteora-dlmm", pool: "MeteoraPoo11111111111111111111111111111111", id: "DemoPosition2222222222222222222222222222222" },
  { source: "orca-whirlpool", pool: "orcaPoo1111111111111111111111111111111111", id: "DemoPosition3333333333333333333333333333333" },
  { source: "byreal-clmm", pool: "ByreaPoo11111111111111111111111111111111", id: "DemoPosition4444444444444444444444444444444" },
] as const;
const HOLDINGS = { liquidityRaw: { a: "1250000", b: "98700000" }, unclaimedFeesRaw: { a: "1500", b: "230000" } };
// Price 1.0006 (tick 6) is above every range below, which tops out at 1.0004 (tick 4).
const NATIVE: Record<string, Record<string, number>> = {
  "meteora-dlmm": { activeBinId: 6, binStep: 1 },
  "orca-whirlpool": { tickCurrent: 6, tickSpacing: 1 },
  "byreal-clmm": { tickCurrent: 6, tickSpacing: 1 },
};
const registryPosition = (source: string, pool: string, id: string) => ({
  key: `${source}:${id}`, source, chain: "solana", nativeId: id, poolId: pool,
  tokenA: { id: MINT_A, symbol: "SPCX", decimals: 6 }, tokenB: { id: MINT_B, symbol: "SPCXx", decimals: 6 },
  range: { mode: "price", lower: 0.998, upper: 1.0004, current: SUGGESTED_RANGE_MARKET }, rangeStatus: "above", liquidity: "5000", valueUsd: null,
  holdings: HOLDINGS, native: NATIVE[source],
});
const raydiumRow = {
  positionMint: VENUES[0].id, positionAccount: VENUES[0].id, poolId: VENUES[0].pool, mintA: MINT_A, mintB: MINT_B,
  symbolA: "SPCX", symbolB: "SPCXx", decimalsA: 6, decimalsB: 6, feeTierBps: 5, tickSpacing: 1,
  tickLower: -20, tickUpper: 4, tickCurrent: 6, rangeSide: "above", liquidity: "5000",
};

// "outside": history centred at 0.9985, so the 1.0006 market price is above every band the median chooses but within reach.
// "far": history centred at 0.9, so no band can be stretched to the market price.
type Mode = "history" | "unavailable" | "outside" | "far";
const CLOSES_CENTER: Record<Mode, number> = { history: 1, unavailable: 1, outside: 0.9985, far: 0.9 };

async function mockApis(page: Page, walletAddress: string, mode: Mode) {
  const calls = { closes: [] as string[], rangeApr: [] as string[] };
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (url.pathname === "/api/wallet") return json({ wallet: walletAddress, slot: 1, fetchedAt: Date.now(), assets: [], positions: [raydiumRow] });
    if (url.pathname === "/api/portfolio") {
      const body = route.request().postDataJSON() as { positions: { key: string }[] };
      return json({ wallet: walletAddress, positions: body.positions.map(({ key }) => ({ key, status: "ready",
        figures: { stock: "SPCX", shares: 1, valueUsd: 100, unclaimedFeesUsd: 1, cumulativeFeesUsd: 2 },
        evaluatedAt: "2026-11-15T00:00:00Z", historyComplete: true, historyRefreshResolved: true })) });
    }
    const match = url.pathname.match(/^\/api\/dex\/([^/]+)\/positions$/);
    if (match) {
      const venue = VENUES.find((item) => item.source === match[1]);
      return json({ positions: venue && venue.source !== "raydium-clmm" ? [registryPosition(venue.source, venue.pool, venue.id)] : [] });
    }
    // "unavailable" is what the routes answer when GeckoTerminal has nothing: no closes, and a degraded range-APR payload.
    if (url.pathname === "/api/pool-hourly-closes") {
      calls.closes.push(url.searchParams.get("poolId") ?? "");
      return json({ closes: mode === "unavailable" ? [] : suggestedRangeCloses(undefined, CLOSES_CENTER[mode]), fetchedAt: new Date().toISOString() });
    }
    if (url.pathname === "/api/pool-range-apr" || url.pathname === "/api/protocol-pools/range-apr") {
      calls.rangeApr.push(url.searchParams.get("poolId") ?? "");
      return json(suggestedRangePayload(url.searchParams.get("poolId") ?? "", Date.now(), mode === "unavailable"));
    }
    return json({});
  });
  return calls;
}

function keep(testInfo: TestInfo, name: string) {
  const path = testInfo.outputPath(name);
  const dir = process.env.SUGGESTED_RANGE_SHOTS_DIR;
  return {
    path,
    copy: () => {
      if (!dir) return;
      mkdirSync(dir, { recursive: true });
      copyFileSync(path, join(dir, name));
    },
  };
}

async function openPortfolio(page: Page, wallet: FakeWallet) {
  await page.goto("/app/portfolio", { waitUntil: "domcontentloaded" });
  await new ConnectModal(page, wallet).connect();
  await expect(page.getByTestId("position-row")).toHaveCount(4);
}

function rowFor(page: Page, source: string) {
  return page.locator(`[data-testid="position-row"][data-row-key^="${source}:"]`);
}

test("out-of-range rows suggest a 30-day-median range on Raydium, Meteora, Orca and Byreal", async ({ page, wallet }, testInfo) => {
  const calls = await mockApis(page, wallet.address, "history");
  await openPortfolio(page, wallet);

  const suggested: Record<string, string> = {};
  for (const { source } of VENUES) {
    const row = rowFor(page, source);
    await expect(row.getByTestId("position-health-suggested-range")).toBeVisible();
    await expect(row.getByTestId("position-health-suggested-basis")).toContainText(/Centered on the \d+-day median price, with the width that had the highest estimated fees \(estimate, not a prediction\)/);
    await expect(row).toContainText(/Would have covered \d+% of the last \d+ days of prices/);
    suggested[source] = (await row.getByTestId("position-health-suggested-range").innerText()).trim();
    const [lower, upper] = suggested[source]!.replace(/^Suggested range:\s*/, "").split("–").map(Number);
    // Median centre: the band holds 1.000 and the 1.0006 market price, and the 1.08 spikes are not in it.
    expect(lower).toBeLessThanOrEqual(1);
    expect(upper).toBeGreaterThanOrEqual(SUGGESTED_RANGE_MARKET);
    expect(upper).toBeLessThan(1.02);
  }
  // Same history, same range on every venue.
  expect(new Set(Object.values(suggested)).size).toBe(1);
  // One closes read and one range-APR read per pool, however many times the page renders.
  expect([...calls.closes].sort()).toEqual(VENUES.map((venue) => venue.pool).sort());
  expect([...calls.rangeApr].sort()).toEqual(VENUES.map((venue) => venue.pool).sort());

  const shot = keep(testInfo, "suggested-range-history.png");
  await page.screenshot({ path: shot.path, fullPage: true });
  shot.copy();
  for (const { source } of VENUES) {
    const rowShot = keep(testInfo, `suggested-range-history-${source}.png`);
    await rowFor(page, source).screenshot({ path: rowShot.path });
    rowShot.copy();
  }

  // Compound all still lists all four positions with the hint on the page.
  await page.getByRole("button", { name: "Compound all (4)" }).click();
  await expect(page.getByTestId("compound-all-row")).toHaveCount(4);
  const compound = keep(testInfo, "suggested-range-compound-all.png");
  await page.screenshot({ path: compound.path, fullPage: true });
  compound.copy();
});

test("without price history the hint keeps the market-price range and says so, on all four venues", async ({ page, wallet }, testInfo) => {
  await mockApis(page, wallet.address, "unavailable");
  await openPortfolio(page, wallet);
  for (const { source } of VENUES) {
    const row = rowFor(page, source);
    await expect(row.getByTestId("position-health-suggested-range")).toBeVisible();
    await expect(row.getByTestId("position-health-suggested-basis")).toHaveText("Based on the current market price (price history not available)");
    await expect(row).not.toContainText("Would have covered");
  }
  const shot = keep(testInfo, "suggested-range-market-fallback.png");
  await page.screenshot({ path: shot.path, fullPage: true });
  shot.copy();
});

test("when the market price is above the median bands, the history range is stretched to hold it, on all four venues", async ({ page, wallet }, testInfo) => {
  await mockApis(page, wallet.address, "outside");
  await openPortfolio(page, wallet);
  const suggested: Record<string, string> = {};
  for (const { source } of VENUES) {
    const row = rowFor(page, source);
    await expect(row.getByTestId("position-health-suggested-range")).toBeVisible();
    await expect(row.getByTestId("position-health-suggested-basis")).toContainText(/-day median price.* · Widened to include the current price$/);
    await expect(row.getByTestId("position-health-suggested-basis")).not.toContainText("price history not available");
    await expect(row).toContainText(/Would have covered \d+% of the last 30 days of prices/);
    suggested[source] = (await row.getByTestId("position-health-suggested-range").innerText()).trim();
    const [lower, upper] = suggested[source]!.replace(/^Suggested range:\s*/, "").split("–").map(Number);
    expect(lower).toBeLessThan(SUGGESTED_RANGE_MARKET);
    expect(upper).toBeGreaterThan(SUGGESTED_RANGE_MARKET);
  }
  expect(new Set(Object.values(suggested)).size).toBe(1);
  const shot = keep(testInfo, "suggested-range-widened.png");
  await page.screenshot({ path: shot.path, fullPage: true });
  shot.copy();
});

test("when the market price is far outside the history, the hint says so and uses the market-price range, on all four venues", async ({ page, wallet }, testInfo) => {
  await mockApis(page, wallet.address, "far");
  await openPortfolio(page, wallet);
  for (const { source } of VENUES) {
    const row = rowFor(page, source);
    await expect(row.getByTestId("position-health-suggested-range")).toBeVisible();
    await expect(row.getByTestId("position-health-suggested-basis")).toHaveText("The current price is outside the last 30 days' range, so this is based on the current price");
    await expect(row).not.toContainText("price history not available");
  }
  const shot = keep(testInfo, "suggested-range-outside-history.png");
  await page.screenshot({ path: shot.path, fullPage: true });
  shot.copy();
});

// Raydium's Add window is its own inline form ("popup-target"); Meteora, Orca and Byreal share the registry Add panel on top of it.
// That split is older than this change (nothing here touches the Add window). The check: every venue opens the window,
// the three registry venues have identical parts, and Raydium has the same parts minus the registry panel.
test("the Add liquidity window opens with the same parts on Raydium, Meteora, Orca and Byreal", async ({ page, wallet }, testInfo) => {
  await mockApis(page, wallet.address, "history");
  await openPortfolio(page, wallet);
  const signatures: Record<string, string[]> = {};
  for (const { source } of VENUES) {
    await page.keyboard.press("Escape");
    await rowFor(page, source).locator('[data-tool="deposit"]').click();
    const add = page.locator('dialog[data-testid="deposit-popup"][data-open="true"]');
    await expect(add).toBeVisible();
    signatures[source] = await add.evaluate((dialog) => Array.from(new Set(Array.from(dialog.querySelectorAll("[data-testid]")).map((node) => node.getAttribute("data-testid") ?? ""))).sort());
    const shot = keep(testInfo, `suggested-range-add-liquidity-${source}.png`);
    await page.screenshot({ path: shot.path });
    shot.copy();
    await add.locator('button[aria-label="Close"]').first().click();
  }
  const registry = VENUES.filter((venue) => venue.source !== "raydium-clmm").map((venue) => signatures[venue.source]!);
  expect(registry[0]).toContain("registry-add");
  for (const other of registry) expect(other).toEqual(registry[0]);
  expect(signatures["raydium-clmm"]).toEqual(registry[0]!.filter((id) => id !== "registry-add"));
});
