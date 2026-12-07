// J9: the All positions row actions (Compound, Add, Withdraw, Activity) stay on one line on desktop widths, idle and while
// a compound waits for the wallet; on narrower screens Compound takes its own line above the other three. Each button
// opens a popup: a centered modal on desktop, a bottom sheet on a phone (LJ 11/14).
// Hermetic: API answers come from e2e/support/layout-mocks.ts (plus a synthetic compound prepare); every other host is
// blocked. The wallet prompt is held open and the context closes before anything could be signed; nothing is sent.
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import { installFakeWallet } from "../../fake-wallet/install";
import { FakeWallet } from "../../fake-wallet/node-signer";
import { ConnectModal } from "../../pages/connect-modal";
import { installLayoutMocks } from "../../support/layout-mocks";
import { buildSingleSignerTx, randomAddress } from "../../support/tx";

async function setup(browser: Browser, baseURL: string | undefined, width: number, signing: "held" | "normal" = "held") {
  const phone = width < 640;
  const context = await browser.newContext({ baseURL, viewport: { width, height: 800 }, isMobile: phone, hasTouch: phone, reducedMotion: "reduce" });
  const origin = new URL(baseURL ?? "http://localhost").origin;
  await context.route((url) => url.origin !== origin, (route) => route.abort());
  // Held: the prompt stays open for the whole test. Normal: the fake wallet signs; tx-send is answered below, never broadcast.
  const wallet = new FakeWallet(signing === "held" ? { mode: "slow", slowMs: 600_000 } : { mode: "normal" });
  await installFakeWallet(context, wallet);
  await installLayoutMocks(context, wallet.address);
  let position: Record<string, unknown> | null = null;
  context.on("response", async (response) => {
    if (new URL(response.url()).pathname === "/api/wallet") position = ((await response.json()) as { positions: Record<string, unknown>[] }).positions[0]!;
  });
  await context.route("**/api/compound-prepare", async (route) => {
    const s = position!; const built = buildSingleSignerTx(wallet.address);
    await route.fulfill({ json: { permit: "e2e-permit", unsignedTransaction: built.b64, summary: { operation: "compound", simulated: true, state: s,
      positionMint: s.positionMint, positionAccount: s.positionAccount, poolId: s.poolId, priorSources: [],
      compoundAccounts: [s.mintA, s.mintB].map((mint, i) => ({ mint, seed: String(i).repeat(22), address: randomAddress(), program: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", space: 165, rentLamports: 2039280 })),
      blockhash: built.tx.message.recentBlockhash, lastValidBlockHeight: 150, expiresAt: Date.now() + 75000, simulatedAt: Date.now(),
      liquidity: "100", startingLiquidity: "123456789", amountMaxA: "800", amountMaxB: "90000", simulatedEndingLiquidity: "123456889",
      simulatedDustA: "0", simulatedDustB: "0", simulatedSolDebitLamports: "5000", maxSolDebitLamports: "5000000",
      simulatedHarvest: { a: "901", b: "90100" }, simulatedRewards: [], feeLamports: 5000, rentLamports: 4078560,
      swaps: [{ inputMint: s.mintB, outputMint: s.mintA, inputAmount: "45000", minOutputAmount: "440", quotedOutputAmount: "449", inputDecimals: 8, outputDecimals: 6,
        poolId: s.poolId, sqrtPriceAfterX64: "1", feeAmount: "45", feeBps: 10 }], feeAmount: "45", feeBps: 10, feeWallet: randomAddress(), sizeBytes: 1000 } } });
  });
  if (signing === "held") await context.route("**/api/tx-send", (route) => route.abort());
  else {
    await context.route("**/api/tx-send", (route) => {
      const tx = VersionedTransaction.deserialize(Buffer.from(route.request().postDataJSON().signedTransaction, "base64"));
      return route.fulfill({ json: { signature: bs58.encode(tx.signatures[0]!) } });
    });
    await context.route("**/api/compound-confirm", (route) => route.fulfill({ json: {
      signature: route.request().postDataJSON().attempt.signature, status: "success", chainStatus: "success", state: null } }));
    await context.route("**/api/compound-recover-prepare", (route) => route.fulfill({ status: 400, json: { error: "Nothing to clean up in this test" } }));
  }
  const page = await context.newPage();
  await page.goto("/app/portfolio", { waitUntil: "domcontentloaded" });
  await new ConnectModal(page, wallet).connect();
  await expect(page.getByTestId("position-fallback-select")).toHaveCount(2, { timeout: 30_000 });
  return { context, wallet, page };
}

type Box = { text: string | null; top: number; middle: number; height: number; right: number; barRight: number };
async function rowButtons(page: Page): Promise<Box[][]> {
  return page.getByTestId("row-actions").evaluateAll((bars) => bars.map((bar) => Array.from(bar.querySelectorAll("button")).map((button) => {
    const box = button.getBoundingClientRect();
    return { text: button.textContent, top: Math.round(box.top), middle: Math.round(box.top + box.height / 2), height: Math.round(box.height),
      right: Math.round(box.right), barRight: Math.round(bar.getBoundingClientRect().right) };
  })));
}
const sameLine = (buttons: Box[]) => Math.max(...buttons.map((b) => b.middle)) - Math.min(...buttons.map((b) => b.middle));

/**
 * Desktop (from 1024 px): every row's four buttons share one line. Narrower: Compound has its own line and Add, Withdraw
 * and Activity share the next. Never a wrapped label (one text line tall) or a button outside its bar.
 */
async function expectRowLayout(page: Page, label: string, desktop: boolean) {
  const rows = await rowButtons(page);
  expect(rows.length, label).toBeGreaterThan(0);
  for (const buttons of rows) {
    expect(buttons.map((b) => b.text), label).toEqual([expect.any(String), "Add", "Withdraw", "Activity"]);
    if (desktop) expect(sameLine(buttons), `${label}: ${JSON.stringify(buttons)}`).toBeLessThanOrEqual(1);
    else {
      expect(sameLine(buttons.slice(1)), `${label}: ${JSON.stringify(buttons)}`).toBeLessThanOrEqual(1);
      expect(buttons[0]!.top + buttons[0]!.height, `${label}: Compound above the others`).toBeLessThanOrEqual(buttons[1]!.top);
    }
    for (const b of buttons) expect(b.height, `${label}: ${b.text} on one text line`).toBeLessThanOrEqual(44);
    for (const b of buttons) expect(b.right, `${label}: ${b.text} inside its bar`).toBeLessThanOrEqual(b.barRight + 1);
  }
}
const raydiumRow = (page: Page) => page.getByTestId("position-row").filter({ has: page.locator('[data-position-key^="raydium-clmm:"]') });

for (const width of [1024, 1280, 1440, 768, 390, 375]) {
  test(`row actions keep their layout at ${width}px, idle and while confirming in the wallet`, async ({ browser, baseURL }) => {
    const desktop = width >= 1024;
    const { context, page } = await setup(browser, baseURL, width);
    await expectRowLayout(page, `idle ${width}`, desktop);
    const row = raydiumRow(page);
    await row.locator('[data-tool="compound"]').click();
    const popup = page.locator('dialog[data-testid="compound-popup"][data-open="true"]');
    await expect(popup).toBeVisible();
    await expect(popup.getByTestId("compound-confirm-unclaimed")).toBeVisible();
    await expect(popup.getByTestId("compound-confirm-fee")).toHaveCount(0);
    await expect(popup.getByText("Protocol fee")).toHaveCount(0);
    const confirm = popup.getByTestId("compound-confirm-button");
    await expect(confirm).toBeEnabled({ timeout: 15_000 });
    await confirm.click();
    await expect(row.locator('[data-tool="compound"]')).toHaveText("Confirming in wallet…");
    await expect(popup.getByTestId("compound-protocol-fee")).toHaveCount(0);
    await expect(popup.getByText("Protocol fee")).toHaveCount(0);
    // Closing the popup leaves the compound running; the row keeps its stage label.
    await popup.locator('button[aria-label="Close"]').first().click();
    await expect(popup).toHaveCount(0);
    await expectRowLayout(page, `confirming ${width}`, desktop);
    // From 1280 px the longest status label fits in full; narrower screens truncate it (the button's title keeps it).
    const label = row.locator('[data-tool="compound"] span');
    if (width >= 1280) expect(await label.evaluate((span) => span.scrollWidth <= span.clientWidth)).toBe(true);
    await expect(row.locator('[data-tool="compound"]')).toHaveAttribute("title", "Confirming in wallet…");
    await context.close();
  });
}

for (const width of [375, 1280]) {
  test(`popups are a ${width < 640 ? "bottom sheet" : "centered modal"} at ${width}px, and the row click opens the detail`, async ({ browser, baseURL }) => {
    const { context, page } = await setup(browser, baseURL, width);
    const row = raydiumRow(page);
    await row.locator('[data-tool="deposit"]').click();
    const add = page.locator('dialog[data-testid="deposit-popup"][data-open="true"]');
    await expect(add).toBeVisible();
    const box = (await add.boundingBox())!;
    const viewport = page.viewportSize()!;
    if (width < 640) {
      expect(Math.round(box.x)).toBe(0);
      expect(Math.round(box.width)).toBe(viewport.width);
      expect(Math.round(box.y + box.height)).toBe(viewport.height);
    } else {
      expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(2);
      expect(box.y).toBeGreaterThan(0);
    }
    await page.keyboard.press("Escape");
    await expect(add).toHaveCount(0);
    // The row itself (outside its buttons) opens the Performance detail; keyboard reaches it through its title button.
    await row.getByTestId("position-row-title").click();
    await expect(page.locator('dialog[data-testid="performance-popup"][data-open="true"]')).toBeVisible();
    await expect(page).toHaveURL(/view=performance/);
    await page.keyboard.press("Escape");
    await row.getByTestId("position-fallback-select").focus();
    await page.keyboard.press("Enter");
    await expect(page.locator('dialog[data-testid="performance-popup"][data-open="true"]')).toBeVisible();
    await context.close();
  });
}

/** No visible transaction notice overlaps any of `targets` (each must be on screen and fully clear of every notice). */
async function expectClearOfNotices(page: Page, targets: Locator[], label: string) {
  const notices = await page.locator("[data-tx-notice]").evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON() as DOMRect));
  expect(notices.length, `${label}: a notice is showing`).toBeGreaterThan(0);
  const viewport = page.viewportSize()!;
  for (const target of targets) {
    await target.scrollIntoViewIfNeeded();
    const box = (await target.boundingBox())!;
    expect(box.y, `${label}: on screen`).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height, `${label}: on screen`).toBeLessThanOrEqual(viewport.height + 1);
    for (const n of notices) {
      const overlaps = box.x < n.right && box.x + box.width > n.left && box.y < n.bottom && box.y + box.height > n.top;
      expect(overlaps, `${label}: ${JSON.stringify({ box, notice: n })}`).toBe(false);
    }
  }
}

for (const width of [375, 1280]) {
  test(`transaction notices never cover a popup's actions at ${width}px`, async ({ browser, baseURL }) => {
    test.setTimeout(120_000);
    const { context, page } = await setup(browser, baseURL, width, "normal");
    const row = raydiumRow(page);
    await row.locator('[data-tool="compound"]').click();
    const popup = page.locator('dialog[data-testid="compound-popup"][data-open="true"]');
    await expect(popup.getByTestId("compound-confirm-button")).toBeEnabled({ timeout: 15_000 });
    await popup.getByTestId("compound-confirm-button").click();
    // A notice appears for the send and stays after success; the result's Done stays clear of it.
    await expect(popup.getByRole("heading", { name: "Compound confirmed" })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator("[data-tx-notice]").first()).toBeVisible();
    await expectClearOfNotices(page, [popup.getByTestId("compound-submit-done")], `${width} done`);
    // Nothing plays on the confirmation itself: Done plays the success coins (from itself) and closes the popup at once.
    await expect(page.getByTestId("compound-token-burst")).toHaveCount(0);
    await popup.getByTestId("compound-submit-done").click();
    await expect(popup).toHaveCount(0);
    await expect(page.getByTestId("compound-token-burst")).toBeAttached();
    // Another sheet opened while the notice shows: its unclaimed-fees line and Confirm stay clear.
    const meteora = page.getByTestId("position-row").filter({ has: page.locator('[data-position-key^="meteora-dlmm:"]') });
    await meteora.locator('[data-tool="compound"]').click();
    await expect(popup.getByTestId("compound-confirm-button")).toBeVisible();
    await expectClearOfNotices(page, [popup.getByTestId("compound-confirm-unclaimed"), popup.getByTestId("compound-confirm-button")], `${width} confirm`);
    await context.close();
  });
}

// The layout mocks pin finality to pending, even when compound-confirm says success. In production the independent
// notice watcher sees the real chain status: verify it replaces the loading toast once finality reports confirmed.
test("the compound notice flips to confirmed when the finality endpoint confirms the signature", async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const { context, page } = await setup(browser, baseURL, 1280, "normal");
  let confirmed = false;
  await context.route("**/api/transaction-finality", (route) => route.fulfill({ json: { status: confirmed ? "confirmed" : "pending" } }));
  await raydiumRow(page).locator('[data-tool="compound"]').click();
  const popup = page.locator('dialog[data-testid="compound-popup"][data-open="true"]');
  await expect(popup.getByTestId("compound-confirm-button")).toBeEnabled({ timeout: 15_000 });
  await popup.getByTestId("compound-confirm-button").click();
  await expect(popup.getByRole("heading", { name: "Compound confirmed" })).toBeVisible({ timeout: 20_000 });
  // Reproduces the shots while the deliberately contradictory mocks say success here, pending to the notice watcher.
  await expect(page.locator('[data-tx-notice="loading"]')).toContainText("Confirming on Solana…");
  confirmed = true;
  await expect(page.locator('[data-tx-notice="success"]')).toContainText("Compound confirmed", { timeout: 10_000 });
  await expect(page.locator('[data-tx-notice="loading"]')).toHaveCount(0);
  await context.close();
});

test("health hint shows for out-of-range position", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  const origin = new URL(baseURL ?? "http://localhost").origin;
  await context.route((url) => url.origin !== origin, (route) => route.abort());
  const wallet = new FakeWallet({ mode: "reject" });
  await installFakeWallet(context, wallet);
  
  // Mock /api/rwa-pairs first
  await context.route("**/api/rwa-pairs**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        pairs: [{
          poolAddress: "DUzBLHZ5RZdftPuWVijsvjupndogRM1adGJpsR7YTJro",
          protocol: "raydium-clmm",
          symbolA: "SPCX",
          symbolB: "SPCXx",
          mintA: "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb",
          mintB: "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8",
          tvlUsd: 100000,
          fees24hUsd: 500,
          feeTierBps: 1,
        }],
      }),
    });
  });
  
  // Override with an out-of-range position
  const outOfRangeMint = randomAddress();
  const outOfRangeAccount = randomAddress();
  await context.route("**/api/wallet**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        wallet: wallet.address,
        slot: 42,
        fetchedAt: Date.now(),
        positions: [{
          positionMint: outOfRangeMint,
          positionAccount: outOfRangeAccount,
          poolId: "DUzBLHZ5RZdftPuWVijsvjupndogRM1adGJpsR7YTJro", // SPCX Raydium pool from fixture
          symbolA: "SPCX",
          symbolB: "SPCXx",
          mintA: "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb",
          mintB: "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8",
          decimalsA: 6,
          decimalsB: 8,
          feeTierBps: 1,
          tickCurrent: 100, // Far above range
          tickLower: -10,
          tickUpper: 10,
          price: "1.05",
          liquidity: "50000000",
          currentAmounts: { a: "0", b: "0" },
          balances: { input: "1234567890", a: "50000000", b: "5000000000" },
          fees: { a: "1000", b: "100000" },
          rewards: [],
          rangeSide: "above",
          inRange: false,
          eligible: true,
          valueUsd: 50000,
          solLamports: 1_000_000_000,
          inputDecimals: 6,
          inputBalance: "1234567890",
          inputAccount: randomAddress(),
          nftAta: randomAddress(),
          ownsNft: true,
          sufficientSol: true,
          unsupportedExtensions: [],
          paused: false,
          frozen: false,
          transferFee: false,
        }],
        assets: [
          { kind: "token", mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", eligible: true, decimals: 6, balance: "1000000000", totalBalance: "1000000000", reason: null },
          { kind: "native", mint: "So11111111111111111111111111111111111111112", eligible: true, decimals: 9, balance: "5000000000", totalBalance: "5000000000", reason: null },
        ],
      }),
    });
  });
  
  const page = await context.newPage();
  await page.goto("/app/portfolio", { waitUntil: "domcontentloaded" });
  await new ConnectModal(page, wallet).connect();
  
  // Wait for position to load
  await expect(page.getByTestId("position-fallback-select")).toHaveCount(1, { timeout: 30_000 });
  
  // Wait for health checks (usePoolMetrics fetch)
  await page.waitForTimeout(3000);
  
  // Verify out-of-range badge shows
  await expect(page.getByTestId("range-badge")).toHaveText("Out of range");
  
  // Verify health hint appears (critical severity for out-of-range)
  const hint = page.locator('[data-testid="position-health-hint-compact"]');
  await expect(hint).toBeVisible();
  await expect(hint).toHaveAttribute("data-severity", "critical");
  
  await context.close();
});
