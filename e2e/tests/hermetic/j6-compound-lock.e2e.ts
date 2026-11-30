import bs58 from "bs58";
import { VersionedTransaction } from "@solana/web3.js";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { ConnectModal } from "../../pages/connect-modal";
import { closePopup, openRowTool, positionRow, selectPosition } from "../../pages/all-positions";
import { randomAddress, buildSingleSignerTx } from "../../support/tx";
import type { FakeWallet } from "../../fake-wallet/node-signer";

type Reply = { status: "pending" | "success" | "failed" | "expired" | "manual-review";
  chainStatus?: "pending" | "success" | "failed" | "expired" | "unknown"; signature?: string };

/** API answers and keys are synthetic. No funded wallet or mainnet send enters this lane. */
async function setup(page: Page, wallet: FakeWallet, reply: Reply, otherWalletRecord = false) {
  const positionMint = randomAddress(), oldMint = randomAddress(), mintA = randomAddress(), mintB = randomAddress();
  const inputMint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const poolId = randomAddress(), positionAccount = randomAddress();
  const selection = { positionMint, inputMint, inputKind: "token" };
  const state = { wallet: wallet.address, ...selection, poolId, positionAccount, programId: "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK",
    slot: 42, solLamports: 1_000_000_000, inputDecimals: 6, inputBalance: "200000311", inputAccount: randomAddress(), nftAta: randomAddress(),
    mintA, mintB, decimalsA: 6, decimalsB: 6, ownsNft: true, sufficientSol: true, unsupportedExtensions: [],
    paused: false, frozen: false, transferFee: false, rangeSide: "inside", inRange: true,
    price: "1", tickLower: -10, tickUpper: 10, liquidity: "100", currentAmounts: { a: "1000000", b: "1000000" },
    balances: { input: "200000311", a: "0", b: "0" }, fees: { a: "10", b: "20" }, rewards: [], eligible: true,
    vaultA: randomAddress(), vaultB: randomAddress() };
  const recordWallet = otherWalletRecord ? randomAddress() : wallet.address;
  const accounts = [mintA, mintB].map((mint, index) => ({ mint, seed: String(index).repeat(22), address: randomAddress(),
    program: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", space: 165, rentLamports: 2039280 }));
  const createdAt = Date.now();
  const attempt = { version: 1, kind: "compound", wallet: recordWallet, positionMint: oldMint, signature: bs58.encode(new Uint8Array(64).fill(42)), createdAt,
    summary: { operation: "compound", simulated: true, state: { ...state, wallet: recordWallet, positionMint: oldMint }, positionMint: oldMint, positionAccount, poolId,
      compoundAccounts: accounts, blockhash: randomAddress(), lastValidBlockHeight: 150, expiresAt: createdAt + 75000,
      liquidity: "100", startingLiquidity: "100", amountMaxA: "10", amountMaxB: "20", simulatedEndingLiquidity: "200",
      simulatedDustA: "0", simulatedDustB: "0", simulatedSolDebitLamports: "5000", maxSolDebitLamports: "5000000",
      simulatedHarvest: { a: "10", b: "20" }, simulatedRewards: [], feeLamports: 5000, rentLamports: 4078560, swaps: [], priorSources: [] } };
  const attemptKey = `sofinance:compound:position:v1:${recordWallet}:${oldMint}`, receiptsKey = `sofinance:compound-receipts:v1:${recordWallet}`;
  await page.addInitScript(({ attemptKey, receiptsKey, attempt }) => {
    if (localStorage.getItem(attemptKey) === null) {
      localStorage.setItem(attemptKey, JSON.stringify(attempt));
      localStorage.setItem(receiptsKey, JSON.stringify([{ wallet: attempt.wallet, positionMint: attempt.positionMint,
        sourceSignature: attempt.signature, compoundAccounts: attempt.summary.compoundAccounts }]));
    }
  }, { attemptKey, receiptsKey, attempt });
  const calls: string[] = [];
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url()), path = url.pathname;
    calls.push(path);
    const body = route.request().method() === "POST" ? route.request().postDataJSON() : {};
    const currentMint = body.positionMint ?? url.searchParams.get("positionMint") ?? positionMint;
    const quote = { wallet: wallet.address, ...selection, positionMint: currentMint, poolId, positionAccount, inputDecimals: 6,
      requested: String(Math.round(Number(body.amount ?? "1") * 1e6)), floorBps: body.floorBps ?? 9900,
      toleranceBps: body.toleranceBps ?? 100, expiresAt: Date.now() + 75000, passesFloor: false,
      spendA: "500000", spendB: "500000", minOutA: "495000", minOutB: "495000", decimalsA: 6, decimalsB: 6,
      mintA, mintB, liquidity: "100", roundtripCostInput: null };
    let value: unknown = {};
    if (path === "/api/wallet") value = { wallet: wallet.address, slot: 1, fetchedAt: Date.now(),
      positions: [positionMint, oldMint].map((mint) => ({ ...state, positionMint: mint, symbolA: "AAA", symbolB: "BBB", feeTierBps: 1, tickCurrent: 0 })),
      assets: [{ kind: "token", mint: inputMint, eligible: true, decimals: 6, balance: "200000311", totalBalance: "200000311", reason: null }] };
    if (path === "/api/selected-state" || path === "/api/compound-state") value = { ...state, positionMint: currentMint };
    if (path === "/api/selected-quote") value = quote;
    if (path === "/api/compound-confirm") value = { signature: attempt.signature, state: null, ...reply };
    if (path === "/api/selected-preflight") throw new Error("Automatic preflight must not run");
    if (path === "/api/selected-prepare") {
      const built = buildSingleSignerTx(wallet.address);
      value = { quote, simulated: true, expiresAt: quote.expiresAt, permit: "test-permit", unsignedTransaction: built.b64,
        blockhash: built.tx.message.recentBlockhash, lastValidBlockHeight: 1000, startingLiquidity: state.liquidity, startingBalances: state.balances };
    }
    if (/(broadcast|tx-send)$/.test(path)) throw new Error("This journey must never broadcast");
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(value) });
  });
  await page.goto("/app?view=deposit");
  const modal = new ConnectModal(page, wallet);
  await modal.connect(); await expect(modal.navAddress).toBeVisible();
  await selectPosition(page, `raydium-clmm:${positionMint}`);
  await page.getByRole("textbox", { name: "Input limit" }).fill("1");
  await expect(page.getByText("Estimated liquidity added", { exact: true })).toBeVisible();
  return { calls, oldMint, first: `raydium-clmm:${positionMint}`, attemptKey, receiptsKey, attempt,
    add: page.getByRole("button", { name: "Add liquidity", exact: true }), setReply: (next: Reply) => { reply = next; } };
}

/** Compound lives only in the position row's popup (LJ 11/14). Its button shows the stage while it runs. */
function rowCompound(page: Page, key: string) {
  const row = positionRow(page, key);
  return { button: row.locator('[data-testid="position-row-action"][data-tool="compound"]'), status: row.getByTestId("compound-popup") };
}
async function confirmCompound(page: Page, key: string) {
  const popup = await openRowTool(page, key, "compound");
  await expect(popup.getByTestId("compound-confirm-button")).toBeEnabled();
  await popup.getByTestId("compound-confirm-button").click();
}
async function showWarning(page: Page, key: string, text: RegExp) {
  await closePopup(page);
  const popup = await openRowTool(page, key, "activity");
  await expect(popup.getByText(text)).toBeVisible();
  await closePopup(page);
  await selectPosition(page, key);
}
async function noCompoundTab(page: Page) {
  await expect(page.getByRole("button", { name: "Compound fees", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Compound fees", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "One-click compound", exact: true })).toHaveCount(0);
}

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test(`fresh harvest replaces the compound simulation before cleanup at ${viewport.width}px`, async ({ page, wallet, guards }) => {
    await page.setViewportSize(viewport);
    guards.allowConsole(/^Failed to load resource: the server responded with a status of 400/);
    const flow = await setup(page, wallet, { status: "success", chainStatus: "success" });
    await closePopup(page);
    await selectPosition(page, `raydium-clmm:${flow.oldMint}`);
    const freshState = { ...flow.attempt.summary.state, fees: { a: "0", b: "2" } };
    let compounded = false;
    await page.route("**/api/compound-state", route => route.fulfill({ json: compounded ? freshState : flow.attempt.summary.state }));
    await page.route("**/api/compound-prepare", route => {
      const built = buildSingleSignerTx(wallet.address);
      return route.fulfill({ json: { permit: "test-permit", unsignedTransaction: built.b64,
        summary: { ...flow.attempt.summary, blockhash: built.tx.message.recentBlockhash, expiresAt: Date.now() + 75000 } } });
    });
    await page.route("**/api/tx-send", route => {
      const tx = VersionedTransaction.deserialize(Buffer.from(route.request().postDataJSON().signedTransaction, "base64"));
      compounded = true;
      return route.fulfill({ json: { signature: bs58.encode(tx.signatures[0]!) } });
    });
    await page.route("**/api/compound-confirm", route => route.fulfill({ json: {
      signature: route.request().postDataJSON().attempt.signature, status: "success", chainStatus: "success", state: compounded ? freshState : null,
    } }));
    let finishCleanup!: () => void;
    const cleanup = new Promise<void>(resolve => { finishCleanup = resolve; });
    await page.route("**/api/compound-recover-prepare", async route => {
      await cleanup;
      await route.fulfill({ status: 400, json: { error: "Cleanup stopped for test" } });
    });
    await noCompoundTab(page);
    // No "Fees to compound" card (LJ 11/14): the position's row shows its fees.
    await expect(page.getByRole("region", { name: "Fees to compound", exact: true })).toHaveCount(0);
    const row = rowCompound(page, `raydium-clmm:${flow.oldMint}`);
    await closePopup(page);
    await confirmCompound(page, `raydium-clmm:${flow.oldMint}`);
    await expect(row.button).toHaveText("Preparing cleanup…");
    await expect(row.button).toBeEnabled(); // reopens its own popup
    await expect(row.status.getByText("Compound confirmed", { exact: true })).toBeVisible();
    finishCleanup();
    await expect(row.status.getByText("Cleanup paused.", { exact: false }).first()).toBeVisible();
    expect(wallet.signedTransactions).toHaveLength(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
  test(`other-position recovery failures remain visible beside their receipt at ${viewport.width}px`, async ({ page, wallet, guards }) => {
    await page.setViewportSize(viewport);
    guards.allowConsole(/^Failed to load resource: the server responded with a status of 400/);
    const flow = await setup(page, wallet, { status: "success", chainStatus: "success" });
    await page.route("**/api/compound-recover-prepare", route => route.fulfill({ status: 400, contentType: "application/json",
      body: JSON.stringify({ error: "Recovery simulation failed" }) }));
    // Harvest account management is on the recovery page, linked from the Raydium position's details (LJ 11/14).
    await expect(page.locator("summary").filter({ hasText: "Harvest account management" })).toHaveCount(0);
    await closePopup(page);
    await openRowTool(page, flow.first, "activity");
    await page.getByTestId("harvest-recovery-link").click();
    await expect(page).toHaveURL(/\/app\/portfolio\/recovery\?position=raydium-clmm/);
    const recovery = page.getByTestId("harvest-recovery-page");
    await recovery.locator("summary").filter({ hasText: "Harvest account management" }).click();
    await recovery.locator("summary").filter({ hasText: "Other positions (1 records)" }).click();
    await recovery.getByRole("button", { name: "Retrieve this balance", exact: true }).click();
    const alert = recovery.getByRole("alert");
    await expect(alert).toBeVisible(); await expect(alert).toHaveText("Recovery simulation failed");
    expect(await alert.evaluate(node => node.closest("details")?.querySelector("summary")?.textContent)).toBe("Other positions (1 records)");
    expect(JSON.parse((await page.evaluate(key => localStorage.getItem(key), flow.receiptsKey))!)).toHaveLength(1);
    expect(wallet.ledger).toEqual([]);
    expect(flow.calls.some(path => /(broadcast|tx-send)$/.test(path))).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
  test(`compound history and recovery records stay scoped to the selected NFT at ${viewport.width}px`, async ({ page, wallet, guards }) => {
    await page.setViewportSize(viewport);
    guards.allowConsole(/^Failed to load resource: the server responded with a status of 400/);
    const flow = await setup(page, wallet, { status: "success", chainStatus: "success" });
    await page.route("**/api/compound-prepare", route => route.fulfill({ status: 400, contentType: "application/json",
      body: JSON.stringify({ error: "Complete compound transaction 1268 bytes, exceeds 1,232 byte limit; no transaction was sent" }) }));
    await noCompoundTab(page);
    const first = flow.first;
    expect(first).not.toBe(`raydium-clmm:${flow.oldMint}`);
    await closePopup(page);
    const firstRow = rowCompound(page, first);
    await confirmCompound(page, first);
    await expect(firstRow.status.getByRole("alert")).toContainText("1268 bytes");
    await expect(firstRow.button).toBeEnabled();
    expect(wallet.ledger).toEqual([]);
    expect(flow.calls.some(path => /(broadcast|tx-send)$/.test(path))).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`compound-error-scoped-${viewport.width}.png`), fullPage: true });
    await closePopup(page);
    // Only the old NFT's Activity shows its saved transaction; a prepare refusal on the first NFT did not replace it.
    const activity = await openRowTool(page, `raydium-clmm:${flow.oldMint}`, "activity");
    await expect(activity.getByText("Compound confirmed on-chain", { exact: true })).toBeVisible();
    await closePopup(page);
    const oldRow = rowCompound(page, `raydium-clmm:${flow.oldMint}`);
    await confirmCompound(page, `raydium-clmm:${flow.oldMint}`);
    await expect(oldRow.status.getByRole("alert")).toContainText("1268 bytes");
    // Records stay scoped to the NFT the recovery page was opened for.
    await closePopup(page);
    await openRowTool(page, `raydium-clmm:${flow.oldMint}`, "activity");
    await page.getByTestId("harvest-recovery-link").click();
    const recovery = page.getByTestId("harvest-recovery-page");
    const management = recovery.locator("summary").filter({ hasText: "Harvest account management" });
    await expect(management).toContainText("1 records for this position");
    await management.click();
    await expect(recovery.locator("summary").filter({ hasText: "Other positions (1 records)" })).toHaveCount(0);
    await page.getByRole("link", { name: "← Back to Portfolio" }).click();
    await openRowTool(page, first, "activity");
    await page.getByTestId("harvest-recovery-link").click();
    await expect(management).toContainText("0 records for this position");
    await management.click();
    await recovery.locator("summary").filter({ hasText: "Previous transaction for another position" }).click();
    await expect(recovery.getByText("Compound confirmed on-chain", { exact: true })).toBeVisible();
    await recovery.locator("summary").filter({ hasText: "Other positions (1 records)" }).click();
    await expect(recovery.getByRole("button", { name: "Retrieve this balance" })).toBeVisible();
    expect(wallet.ledger).toEqual([]);
  });
  test(`finalized receipt warning permits add and final prepare at ${viewport.width}px`, async ({ page, wallet }) => {
    await page.setViewportSize(viewport); wallet.mode = "reject";
    const flow = await setup(page, wallet, { status: "manual-review", chainStatus: "success" });
    await expect(flow.add).toBeEnabled();
    await showWarning(page, flow.first, /harvest details need verification/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`compound-unlocked-${viewport.width}.png`) });
    await flow.add.click();
    // A wallet cancel quietly returns the panel to idle (no failure toast), like other dapps.
    await expect.poll(() => wallet.ledger.length).toBe(1);
    await expect(flow.add).toBeEnabled();
    await expect(page.locator("[data-tx-notice=failure]")).toHaveCount(0);
    expect(flow.calls.filter((p) => p === "/api/selected-prepare")).toHaveLength(1);
    expect(wallet.ledger).toMatchObject([{ outcome: "rejected" }]);
    expect(flow.calls.some((p) => /(broadcast|tx-send)$/.test(p))).toBe(false);
    expect(await page.evaluate((key) => localStorage.getItem(key), flow.attemptKey)).toBe(JSON.stringify(flow.attempt));
    expect(JSON.parse((await page.evaluate((key) => localStorage.getItem(key), flow.receiptsKey))!)).toHaveLength(1);
    await page.reload();
    const activity = await openRowTool(page, flow.first, "activity");
    await expect(activity.getByText(/harvest details need verification/)).toBeVisible();
    await closePopup(page); await selectPosition(page, flow.first);
    await page.getByRole("textbox", { name: "Input limit" }).fill("1"); await expect(flow.add).toBeEnabled();
  });
}

test("unknown compound history stays a warning on that position across 30 seconds and does not auto-submit when changing NFTs", async ({ page, wallet }) => {
  await page.clock.install();
  const flow = await setup(page, wallet, { status: "pending", chainStatus: "pending" });
  await expect(flow.add).toBeEnabled();
  await page.clock.fastForward(31000);
  // The selected NFT is not the one with the pending attempt: it must not inherit that warning.
  await closePopup(page);
  const other = await openRowTool(page, flow.first, "activity");
  await expect(other.getByText(/previous compound transaction is unresolved/i)).toHaveCount(0);
  // showWarning starts by closing the open popup.
  await showWarning(page, `raydium-clmm:${flow.oldMint}`, /previous compound transaction is unresolved/i);
  flow.setReply({ status: "manual-review", chainStatus: "unknown" });
  await closePopup(page);
  await selectPosition(page, `raydium-clmm:${flow.oldMint}`);
  // Selecting another NFT intentionally clears its amount and preview.
  await expect(page.getByRole("textbox", { name: "Input limit" })).toHaveValue("");
  await page.getByRole("textbox", { name: "Input limit" }).fill("1");
  await expect(flow.add).toBeEnabled();
  const checks = flow.calls.filter((p) => p === "/api/compound-confirm").length;
  await page.clock.runFor(4000);
  await expect.poll(() => flow.calls.filter((p) => p === "/api/compound-confirm").length).toBeGreaterThan(checks);
  await expect(flow.add).toBeEnabled();
  flow.setReply({ status: "manual-review", chainStatus: "success" });
  await page.clock.runFor(4000); await expect(flow.add).toBeEnabled();
  expect(wallet.ledger).toEqual([]); expect(flow.calls).not.toContain("/api/selected-prepare");
});

for (const status of ["failed", "expired"] as const) {
  test(`confirmed ${status} releases add and removes the unconfirmed receipt`, async ({ page, wallet }) => {
    const flow = await setup(page, wallet, { status, chainStatus: status });
    await expect(flow.add).toBeEnabled();
    expect(JSON.parse((await page.evaluate((key) => localStorage.getItem(key), flow.receiptsKey))!)).toEqual([]);
    expect(await page.evaluate((key) => localStorage.getItem(key), flow.attemptKey)).not.toBeNull();
    expect(wallet.ledger).toEqual([]);
  });
}

test("a different wallet's unresolved record cannot lock the connected wallet", async ({ page, wallet }) => {
  const flow = await setup(page, wallet, { status: "pending", chainStatus: "pending" }, true);
  await expect(flow.add).toBeEnabled(); expect(flow.calls).not.toContain("/api/compound-confirm");
  expect(await page.evaluate((key) => localStorage.getItem(key), flow.attemptKey)).not.toBeNull();
  expect(wallet.ledger).toEqual([]);
});
