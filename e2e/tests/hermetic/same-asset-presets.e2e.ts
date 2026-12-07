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
  return { context, wallet, page: await context.newPage(), phone };
}

for (const width of [1280, 390]) {
  test(`SPCX same-asset presets are visible at ${width}px on Raydium, Meteora, Orca and Byreal`, async ({ browser, baseURL }) => {
    test.setTimeout(180_000);
    mkdirSync(shotsDir, { recursive: true });
    const { context, page, wallet, phone } = await setup(browser, baseURL, width);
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
      await expect(market, `${venue.protocol}: market-centred`).toBeVisible();
      await expect(fair, `${venue.protocol}: 1:1-centred`).toBeVisible();
      await expect(cover, `${venue.protocol}: cover both`).toBeVisible();
      await expect(dialog.getByText(/Market .+ · 1:1 ·/)).toBeVisible();
      await market.scrollIntoViewIfNeeded();
      await dialog.screenshot({ path: `${shotsDir}/spcx-${venue.id}-${width}.png` });
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
    }
    await context.close();
  });
}
