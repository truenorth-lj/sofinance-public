// Closed positions from the history read: checking one adds its collected fees to the header total.
import { existsSync, mkdirSync } from "node:fs";
import { expect, test } from "../fixtures";
import { ConnectModal } from "../../pages/connect-modal";

const openMint = "DemoPosition1111111111111111111111111111111";
const closedMint = "So11111111111111111111111111111111111111112";
const poolId = "DemoPooo111111111111111111111111111111111111";
const mintA = "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb";
const mintB = "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8";
const screenshots = "/opt/cursor/artifacts";

test("checking a closed position adds its collected fees to the header", async ({ page, wallet }) => {
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/wallet") return json({ wallet: wallet.address, slot: 1, fetchedAt: Date.now(), assets: [], positions: [{
      positionMint: openMint, positionAccount: openMint, poolId, mintA, mintB,
      symbolA: "SPCXx", symbolB: "SPCX", decimalsA: 8, decimalsB: 8, feeTierBps: 1,
      tickLower: -10, tickUpper: 10, tickCurrent: 0, rangeSide: "inside", liquidity: "1",
    }] });
    if (path === "/api/portfolio") {
      const body = route.request().postDataJSON() as { positions: { key: string }[] };
      return json({ wallet: wallet.address, positions: body.positions.map(({ key }) => ({ key, status: "ready",
        figures: { stock: "SPCX", shares: 1, valueUsd: 100, unclaimedFeesUsd: 1, cumulativeFeesUsd: 10 },
        evaluatedAt: "2026-11-15T00:00:00Z", historyComplete: true, historyRefreshResolved: true, historyStatus: "fresh",
      })) });
    }
    if (path === "/api/closed-positions") return json({ closedPositions: [{
      positionMint: closedMint, venue: "raydium-clmm", poolId, mintA, mintB,
      symbolA: "SPCX", symbolB: "USDC", openedAt: "2026-01-02T00:00:00.000Z", closedAt: "2026-06-01T00:00:00.000Z",
      lifetimeFeesUsd: 25,
    }] });
    if (path.endsWith("/positions")) return json({ positions: [] });
    return json({});
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/app/portfolio", { waitUntil: "domcontentloaded" });
  const modal = new ConnectModal(page, wallet);
  await modal.connect();
  await expect(modal.navAddress).toBeVisible();
  const fees = page.getByTestId("portfolio-cumulative-fees").locator("p").first();
  await expect(fees).toHaveText("$10.00");
  await expect(page.getByTestId("closed-positions-section")).toBeVisible();
  await expect(page.locator("[data-testid=closed-position-row]:visible")).toContainText("SPCX / USDC");
  const checkbox = page.locator("[data-testid=closed-position-checkbox]:visible");
  await expect(checkbox).not.toBeChecked();
  if (existsSync(screenshots)) {
    mkdirSync(screenshots, { recursive: true });
    await page.screenshot({ path: `${screenshots}/closed-positions-desktop-off.png`, fullPage: true });
  }
  await checkbox.click();
  await expect(checkbox).toBeChecked();
  await expect(fees).toHaveText("$35.00");
  await expect(page.getByTestId("cumulative-fees-subtext")).toHaveText("1 open + 1 closed");
  if (existsSync(screenshots)) await page.screenshot({ path: `${screenshots}/closed-positions-desktop-on.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("closed-position-card")).toBeVisible();
  await expect(page.getByTestId("portfolio-total-value")).toContainText("$35.00");
  if (existsSync(screenshots)) await page.screenshot({ path: `${screenshots}/closed-positions-mobile-on.png`, fullPage: true });
  await page.locator("[data-testid=closed-position-checkbox]:visible").click();
  await expect(page.getByTestId("portfolio-total-value")).toContainText("$10.00");
  expect(wallet.ledger).toEqual([]);
});
