// Same-asset range presets on SPCX/SPCXx. Hermetic: pool lists and the range-APR payload come from
// e2e/support/layout-mocks.ts. Nothing is signed. Screenshots land in docs/screenshots.
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Browser } from "@playwright/test";
import { installFakeWallet } from "../../fake-wallet/install";
import { FakeWallet } from "../../fake-wallet/node-signer";
import { ConnectModal } from "../../pages/connect-modal";
import { installLayoutMocks } from "../../support/layout-mocks";
import { meteoraSameAssetBins } from "../../../src/lib/dex/meteora-dlmm/bin-price";

// Fixture pool price is 1.0007478499006681, tick spacing / bin step 10, decimals 8 and 6, fair price 1.
// Premium is about 7.5 bps. The mocked hourly closes cover more than 3 days, so the default is
// historical average (7d). Best on this APR fixture is Standard, except Meteora where the 70-bin cap makes it Micro.
const MARKET = 1.0007478499006681;
const band = {
  "market-centered": { min: "0.9974039462207726", max: "1.0034060581277993", ticks: [-46080, -46020] as const, center: false },
  "fair-centered": { min: "0.9974039462207726", max: "1.0034060581277993", ticks: [-46080, -46020] as const, center: true },
  "cover-both": { min: "0.9964070906273649", max: "1.0044099158390827", ticks: [-46090, -46010] as const, center: false },
};
const microCover = { min: "0.9974039462207726", max: "1.0034060581277993", ticks: [-46080, -46020] as const, center: false };
const dexId = { meteora: "meteora-dlmm", orca: "orca-whirlpool", byreal: "byreal-clmm" } as const;
type VenueId = "raydium" | "meteora" | "orca" | "byreal";
type WidthId = "standard" | "micro";
type HistoryWindow = "7d" | "30d";

// Tick-snapped historical bands for the hermetic hourly fixture (currency=token stand-in).
// 7d centre is 1, so Standard collapses to one tick spacing and Micro is ±2. 30d centre is higher.
const history = {
  "7d": {
    standard: { min: "0.9994006503182357", max: "1.0004005008187953", ticks: [-46060, -46050] as const, bins: [-4608, -4607] as const },
    micro: { min: "0.9984017991184785", max: "1.0024032037223258", ticks: [-46070, -46030] as const, bins: [-4609, -4605] as const },
  },
  "30d": {
    standard: { min: "0.9994006503182357", max: "1.0318970153404095", ticks: [-46060, -45740] as const, bins: [-4608, -4577] as const },
    micro: { min: "1.0134899499539278", max: "1.017551824997902", ticks: [-45920, -45880] as const, bins: [-4594, -4590] as const },
  },
};

function historyUnits(window: HistoryWindow, width: WidthId, venue: VenueId) {
  const prices = history[window][width];
  const units = venue === "meteora" ? prices.bins : prices.ticks;
  return { lower: units[0], upper: units[1], min: prices.min, max: prices.max, center: false };
}

function bins(strategy: "market-centered" | "fair-centered" | "cover-both", width: WidthId) {
  return meteoraSameAssetBins({
    strategy, width, marketPrice: MARKET, fairPrice: 1, step: 10, decimalsA: 8, decimalsB: 6,
  });
}

const shotsDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../docs/screenshots");

const venues = [
  { id: "raydium", protocol: "Raydium" },
  { id: "meteora", protocol: "Meteora" },
  { id: "orca", protocol: "Orca" },
  { id: "byreal", protocol: "Byreal" },
] as const;

async function setup(browser: Browser, baseURL: string | undefined, width: number) {
  const phone = width < 640;
  const context = await browser.newContext({
    baseURL, viewport: { width, height: 900 }, isMobile: phone, hasTouch: phone, reducedMotion: "reduce",
  });
  const origin = new URL(baseURL ?? "http://localhost").origin;
  await context.route((url) => url.origin !== origin, (route) => route.abort());
  const wallet = new FakeWallet({ mode: "reject" });
  await installFakeWallet(context, wallet);
  await installLayoutMocks(context, wallet.address);
  const page = await context.newPage();
  const quotes: { url: string; body: Record<string, unknown> }[] = [];
  const keep = async (route: { request: () => { url: () => string; postDataJSON: () => unknown }; fulfill: (opts: { status: number; contentType: string; body: string }) => Promise<void> }) => {
    quotes.push({ url: route.request().url(), body: route.request().postDataJSON() as Record<string, unknown> });
    await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "quote mocked" }) });
  };
  await page.route("**/api/open-quote", keep);
  await page.route("**/quote-open", keep);
  return { context, wallet, page, phone, quotes };
}

for (const width of [1280, 390]) {
  test(`SPCX same-asset presets are visible at ${width}px on Raydium, Meteora, Orca and Byreal`, async ({ browser, baseURL }) => {
    test.setTimeout(180_000);
    mkdirSync(shotsDir, { recursive: true });
    const { context, page, wallet, phone, quotes } = await setup(browser, baseURL, width);
    await page.goto("/app/portfolio", { waitUntil: "domcontentloaded" });
    const connect = new ConnectModal(page, wallet);
    await connect.connect();
    await connect.navAddress.waitFor();
    if (phone) await page.getByTestId("nav-menu").click();
    await page.getByRole("navigation", { name: "App" }).getByRole("link", { name: "Pools" }).click();
    await page.getByRole("button", { name: /^Open position in / }).first().waitFor();

    // The sort menu's options also include "Protocol", so a substring label match hits both selects.
    const protocol = page.locator("label", { has: page.locator("span.sr-only", { hasText: /^Protocol$/ }) }).locator("select");
    for (const venue of venues) {
      await protocol.selectOption({ label: venue.protocol });
      const open = page.getByRole("button", { name: "Open position in SPCXx/SPCX", exact: true });
      await expect(open, `${venue.protocol} lists an SPCX pool`).toHaveCount(1);
      await open.click();
      const dialog = page.getByRole("dialog").first();
      await dialog.waitFor();
      const market = dialog.getByTestId("same-asset-strategy-market-centered");
      const fair = dialog.getByTestId("same-asset-strategy-fair-centered");
      const cover = dialog.getByTestId("same-asset-strategy-cover-both");
      const historical = dialog.getByTestId("same-asset-strategy-historical-average");
      await expect(market, `${venue.protocol}: market-centred`).toBeVisible();
      await expect(fair, `${venue.protocol}: 1:1-centred`).toBeVisible();
      await expect(cover, `${venue.protocol}: cover both`).toBeVisible();
      await expect(historical, `${venue.protocol}: historical average`).toBeVisible();
      await expect(dialog.getByText(/Market .+ · 1:1 ·/)).toBeVisible();
      const checkbox = dialog.getByTestId("center-on-fair-price");
      await expect(historical, `${venue.protocol}: historical average (7d) is the default`).toHaveClass(/bg-lemon/);
      await expect(dialog.getByTestId("historical-coverage")).toContainText(/In range \d+% of the past 7 days/);
      await expect(dialog.getByTestId("same-asset-strategy-historical-average")).toContainText("Historical average");
      await expect(dialog.getByTestId("preset-best")).not.toContainText("±");
      if (venue.id === "meteora") {
        await expect(dialog.getByTestId("historical-coverage-standard")).toHaveCount(0);
        await expect(dialog.getByTestId("historical-coverage-wide")).toHaveCount(0);
        await expect(dialog.getByTestId("bin-cap-note")).toContainText("70 bins");
      } else {
        await expect(dialog.getByTestId("historical-outside")).toBeVisible();
        await expect(dialog.getByTestId("bin-cap-note")).toHaveCount(0);
      }
      await expect(checkbox, `${venue.protocol}: historical average leaves the fair-price box unchecked`).toBeVisible();
      await expect(checkbox).not.toBeChecked();
      // Keep the strategy row, the coverage line and the unchecked fair-price box in the same frame.
      await dialog.getByTestId("historical-coverage").evaluate((node) => node.scrollIntoView({ block: "center", inline: "nearest" }));
      await dialog.screenshot({ path: `${shotsDir}/spcx-${venue.id}-${width}.png` });

      const before = quotes.length;
      await dialog.locator("#open-amount, #registry-open-amount").fill("1");
      // Meteora's 70-bin cap hides Standard (80 bins in the fixture), so Best is Micro there. The others keep Standard.
      const bestLabel = (await dialog.getByTestId("best-resolved").innerText()).toLowerCase();
      const openedWidth = bestLabel.includes("micro") ? "micro" as const : "standard" as const;
      let previousKey = "";
      const expectPrices = async (
        prices: { min: string; max: string; center: boolean },
        units: { lower: number; upper: number },
        widthId: WidthId,
        start: number,
      ) => {
        const key = venue.id === "raydium"
          ? `${widthId}|${prices.min}|${prices.max}|${prices.center}`
          : `${widthId}|${units.lower}|${units.upper}`;
        if (key === previousKey) return;
        previousKey = key;
        await expect.poll(() => {
          const hit = quotes.slice(start).find((captured) => {
            if (venue.id === "raydium") {
              return captured.body.rangePreset === widthId && captured.body.centerOnParity === prices.center
                && captured.body.tickLower === units.lower && captured.body.tickUpper === units.upper
                && !("minPrice" in captured.body) && !("maxPrice" in captured.body);
            }
            const request = captured.body.request as { range?: { kind?: string; lower?: number; upper?: number } } | undefined;
            return captured.url.includes(`/api/dex/${dexId[venue.id]}/quote-open`)
              && request?.range?.kind === "units" && request.range.lower === units.lower && request.range.upper === units.upper;
          });
          return hit ? "ok" : JSON.stringify(quotes.at(-1)?.body ?? "waiting").slice(0, 500);
        }, { timeout: 15_000 }).toBe("ok");
      };
      const expectRange = async (strategy: keyof typeof band, widthId: WidthId, start: number) => {
        const prices = widthId === "micro" && strategy === "cover-both" ? microCover : band[strategy];
        const units = venue.id === "meteora"
          ? bins(strategy, widthId)
          : { lower: prices.ticks[0], upper: prices.ticks[1] };
        await expectPrices(prices, units, widthId, start);
      };
      const expectHistory = async (window: HistoryWindow, widthId: WidthId, start: number) => {
        const prices = historyUnits(window, widthId, venue.id);
        await expectPrices(prices, prices, widthId, start);
      };
      await expectHistory("7d", openedWidth, before);

      const pick = async (strategy: keyof typeof band) => {
        const start = quotes.length;
        await dialog.getByTestId(`same-asset-strategy-${strategy}`).click();
        await expect(checkbox).toBeChecked({ checked: band[strategy].center });
        await expectRange(strategy, openedWidth, start);
      };
      await pick("market-centered");
      await pick("fair-centered");
      await pick("cover-both");
      let activeWidth: WidthId = openedWidth;
      if (openedWidth !== "micro") {
        const microStart = quotes.length;
        await dialog.getByTestId("preset-micro").click();
        await expect(checkbox).not.toBeChecked();
        await expectRange("cover-both", "micro", microStart);
        activeWidth = "micro";
      }
      if (venue.id === "raydium") {
        const monthStart = quotes.length;
        await dialog.getByTestId("history-window-30d").click();
        await expect(dialog.getByTestId("historical-coverage")).toContainText(/In range \d+% of the past 30 days/);
        await expect(checkbox).not.toBeChecked();
        await expectHistory("30d", activeWidth, monthStart);
      }

      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
    }
    await context.close();
  });
}
