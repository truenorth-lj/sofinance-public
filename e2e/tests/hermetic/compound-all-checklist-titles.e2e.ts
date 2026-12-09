import { expect, test } from "../fixtures";
import { ConnectModal } from "../../pages/connect-modal";

const POOL = "DemoPooo111111111111111111111111111111111111";
const MINT_A = "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb";
const MINT_B = "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8";
const ids = {
  raydium: "DemoPosition1111111111111111111111111111111",
  meteora: "DemoPosition2222222222222222222222222222222",
  orca: "DemoPosition3333333333333333333333333333333",
  byreal: "DemoPosition4444444444444444444444444444444",
};
const HOLDINGS = { liquidityRaw: { a: "1250000", b: "98700000" }, unclaimedFeesRaw: { a: "1500", b: "230000" } };
const reg = (source: string, id: string) => ({
  key: `${source}:${id}`, source, chain: "solana", nativeId: id, poolId: POOL,
  tokenA: { id: MINT_A, symbol: "SPCX", decimals: 6 }, tokenB: { id: MINT_B, symbol: "SPCXx", decimals: 8 },
  range: { mode: "price", lower: 0.98, upper: 1.02, current: 1 }, rangeStatus: "in", liquidity: "5000", valueUsd: null,
  holdings: HOLDINGS, native: {},
});
const raydium = {
  positionMint: ids.raydium, positionAccount: ids.raydium, poolId: POOL, mintA: MINT_A, mintB: MINT_B,
  symbolA: "SPCX", symbolB: "SPCXx", decimalsA: 6, decimalsB: 8, feeTierBps: 1,
  tickLower: -10, tickUpper: 10, tickCurrent: 0, rangeSide: "inside", liquidity: "5000",
};

test("Compound all checklist titles show the pair on Raydium, Meteora, Orca and Byreal", async ({ page, wallet }) => {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (url.pathname === "/api/wallet") return json({ wallet: wallet.address, slot: 1, fetchedAt: Date.now(), assets: [], positions: [raydium] });
    if (url.pathname === "/api/portfolio") {
      const body = route.request().postDataJSON() as { positions: { key: string }[] };
      return json({ wallet: wallet.address, positions: body.positions.map(({ key }) => ({ key, status: "ready",
        figures: { stock: "SPCX", shares: 1, valueUsd: 100, unclaimedFeesUsd: 1, cumulativeFeesUsd: 2 },
        evaluatedAt: "2026-11-15T00:00:00Z", historyComplete: true, historyRefreshResolved: true })) });
    }
    const match = url.pathname.match(/^\/api\/dex\/([^/]+)\/positions$/);
    if (match) {
      const source = match[1]!;
      const id = source === "meteora-dlmm" ? ids.meteora : source === "orca-whirlpool" ? ids.orca : source === "byreal-clmm" ? ids.byreal : null;
      return json({ positions: id ? [reg(source, id)] : [] });
    }
    return json({});
  });
  await page.goto("/app/portfolio", { waitUntil: "domcontentloaded" });
  const modal = new ConnectModal(page, wallet);
  await modal.connect();
  await expect(page.getByTestId("position-row")).toHaveCount(4);
  await page.getByRole("button", { name: "Compound all (4)" }).click();
  const rows = page.getByTestId("compound-all-row");
  await expect(rows).toHaveCount(4);
  const titles = await rows.locator("p.text-sm").allTextContents();
  expect(titles).toEqual(["SPCX / SPCXx", "SPCX / SPCXx", "SPCX / SPCXx", "SPCX / SPCXx"]);
  await page.screenshot({ path: "/workspace/compound-all-label-shots/compound-all-checklist-titles.png", fullPage: true });

  for (const source of ["raydium-clmm", "meteora-dlmm", "orca-whirlpool", "byreal-clmm"]) {
    await page.keyboard.press("Escape");
    const row = page.locator(`[data-testid="position-row"][data-row-key^="${source}:"]`);
    await row.locator('[data-tool="deposit"]').click();
    const add = page.locator('dialog[data-testid="deposit-popup"][data-open="true"]');
    await expect(add).toBeVisible();
    await page.screenshot({ path: `/workspace/compound-all-label-shots/add-liquidity-${source}.png` });
    await add.locator('button[aria-label="Close"]').first().click();
  }
});
