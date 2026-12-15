// Portfolio's "Reclaim rent": always visible, lists what a scan found, signs each batch in the wallet and reports the SOL back.
// Every API is mocked: the journey checks the screen, the ticks, what the wallet is asked to sign and what is broadcast.
import bs58 from "bs58";
import { Keypair, PublicKey, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { createCloseAccountInstruction, createTransferCheckedInstruction, getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { expect, test } from "../fixtures";
import { ConnectModal } from "../../pages/connect-modal";
import { FakeWallet } from "../../fake-wallet/node-signer";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const key = () => Keypair.generate().publicKey;
const shotDir = process.env.E2E_SHOT_DIR;

test("Reclaim rent lists the leftovers, ticks all but USDC, and one approval per batch brings the SOL back", async ({ page, wallet }) => {
  const owner = new PublicKey(wallet.address);
  const instinct = key().toBase58(), stock = key().toBase58();
  const accountOf = (mint: string, program = TOKEN_PROGRAM_ID) => getAssociatedTokenAddressSync(new PublicKey(mint), owner, false, program).toBase58();
  const closes = (address: string, lamports: number) => [{ address, lamports, required: true }];
  const usdcAta = accountOf(USDC), emptyAta = accountOf(stock), seeded = key().toBase58(), position = key().toBase58();
  const items = [
    { kind: "close-empty", id: emptyAta, address: emptyAta, mint: stock, program: TOKEN_PROGRAM_ID.toBase58(), decimals: 8, isAta: true, defaultSelected: true, closes: closes(emptyAta, 2_039_280), rentLamports: 2_039_280 },
    { kind: "close-empty", id: usdcAta, address: usdcAta, mint: USDC, program: TOKEN_PROGRAM_ID.toBase58(), decimals: 6, isAta: true, defaultSelected: false, closes: closes(usdcAta, 2_039_280), rentLamports: 2_039_280 },
    { kind: "sweep-and-close", id: seeded, address: seeded, mint: instinct, program: TOKEN_2022_PROGRAM_ID.toBase58(), decimals: 8, defaultSelected: true, amount: "243100",
      destination: accountOf(instinct, TOKEN_2022_PROGRAM_ID), createDestination: false, closes: closes(seeded, 3_078_480), rentLamports: 3_078_480 },
    { kind: "close-position", id: position, dex: "meteora-dlmm", positionAddress: position, defaultSelected: true, closes: closes(position, 5_700_000), rentLamports: 5_700_000 },
  ];
  await page.route("**/api/token-metadata", (route) => route.fulfill({ json: { tokens: {
    [USDC]: { mint: USDC, name: "USD Coin", symbol: "USDC", icon: null, isVerified: true, decimals: 6, tokenProgram: null },
    [instinct]: { mint: instinct, name: "Intel xStock", symbol: "INTCx", icon: null, isVerified: true, decimals: 8, tokenProgram: null },
    [stock]: { mint: stock, name: "Hood xStock", symbol: "HOODx", icon: null, isVerified: true, decimals: 8, tokenProgram: null },
  } } }));
  await page.route("**/api/wallet", (route) => route.fulfill({ json: { wallet: wallet.address, slot: 1, fetchedAt: Date.now(), assets: [], positions: [] } }));
  await page.route("**/api/rwa-pairs**", (route) => route.fulfill({ json: { pairs: [] } }));
  await page.route("**/api/protocol-pools**", (route) => route.fulfill({ json: { pairs: [], pools: [] } }));
  await page.route("**/api/dex/*/positions", (route) => route.fulfill({ json: { positions: [] } }));
  await page.route("**/api/portfolio", (route) => route.fulfill({ json: { wallet: wallet.address, positions: [] } }));
  let scans = 0, selectedIds: string[] = [];
  await page.route("**/api/reclaim-rent/scan", (route) => {
    scans++;
    return route.fulfill({ json: { wallet: wallet.address, items: scans === 1 ? items : [], kept: [{ address: key().toBase58(), mint: stock, reason: "holds-balance" }], incomplete: false } });
  });
  const summaryOf = (group: typeof items, blockhash: string) => ({ operation: "reclaim", wallet: wallet.address, items: group, feeLamports: 5000, sizeBytes: 600, blockhash, lastValidBlockHeight: 150, expiresAt: Date.now() + 60_000 });
  await page.route("**/api/reclaim-rent/prepare", (route) => {
    selectedIds = route.request().postDataJSON().ids as string[];
    const chosen = items.filter((item) => selectedIds.includes(item.id));
    const groups = [chosen.slice(0, 2), chosen.slice(2)].filter((group) => group.length);
    const transactions = groups.map((group) => {
      const blockhash = key().toBase58();
      const instructions = group.flatMap((item) => item.kind === "sweep-and-close"
        ? [createTransferCheckedInstruction(new PublicKey(item.address!), new PublicKey(item.mint ?? ""), new PublicKey(item.destination ?? ""), owner, 243_100n, 8, [], TOKEN_2022_PROGRAM_ID),
          createCloseAccountInstruction(new PublicKey(item.address!), owner, owner, [], TOKEN_2022_PROGRAM_ID)]
        : [createCloseAccountInstruction(new PublicKey(item.id), owner, owner)]);
      const tx = new VersionedTransaction(new TransactionMessage({ payerKey: owner, recentBlockhash: blockhash, instructions }).compileToV0Message());
      return { permit: "a".repeat(64), unsignedTransaction: Buffer.from(tx.serialize()).toString("base64"), summary: summaryOf(group, blockhash) };
    });
    return route.fulfill({ json: { wallet: wallet.address, gone: [], failed: [], transactions } });
  });
  const broadcasts: string[] = [];
  await page.route("**/api/reclaim-rent/broadcast", (route) => {
    const body = route.request().postDataJSON();
    const tx = VersionedTransaction.deserialize(Buffer.from(body.signedTransaction, "base64"));
    expect(FakeWallet.verify(wallet.address, tx.message.serialize(), tx.signatures[0]!)).toBe(true);
    const signature = bs58.encode(tx.signatures[0]!);
    broadcasts.push(signature);
    return route.fulfill({ json: { signature } });
  });
  await page.route("**/api/reclaim-rent/confirm", (route) => route.fulfill({ json: { signature: route.request().postDataJSON().signature, status: "success" } }));

  await page.goto("/app/portfolio", { waitUntil: "domcontentloaded" });
  // The button is there before any wallet is connected, and says so when pressed.
  const button = page.getByTestId("reclaim-rent-button");
  await expect(button).toBeVisible();
  await expect(button).toHaveText("Reclaim rent");
  await button.click();
  await expect(page.getByText("Connect your wallet to look for accounts you can close.")).toBeVisible();
  if (shotDir) await page.screenshot({ path: shotDir + "/reclaim-rent-connect-prompt-desktop.png" });
  await page.keyboard.press("Escape");
  await new ConnectModal(page, wallet).connect();
  await expect(page.getByTestId("position-row")).toHaveCount(0);
  await button.click();
  const popup = page.getByTestId("reclaim-rent-popup");
  await expect(popup.getByTestId("reclaim-rent-list").getByRole("listitem")).toHaveCount(4);
  const ticks = popup.getByTestId("reclaim-rent-checkbox");
  // Everything starts ticked except the USDC account; the total follows the ticks.
  await expect(ticks.nth(0)).toBeChecked(); await expect(ticks.nth(1)).not.toBeChecked(); await expect(ticks.nth(2)).toBeChecked(); await expect(ticks.nth(3)).toBeChecked();
  await expect(popup.getByTestId("reclaim-rent-summary")).toHaveText("3 selected · 0.0108 SOL back");
  await expect(popup.getByText("INTCx").first()).toBeVisible();
  await expect(popup.getByText(/balance moves to your main INTCx account/)).toBeVisible();
  await expect(popup.getByText("Empty Meteora position")).toBeVisible();
  await expect(popup.getByText(/Reclaiming rent has no SoFinance fee/)).toBeVisible();
  await expect(popup.getByText(/under 0\.000055 SOL per transaction/)).toBeVisible();
  if (shotDir) await page.screenshot({ path: shotDir + "/reclaim-rent-dialog-desktop.png" });
  if (shotDir) {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.screenshot({ path: shotDir + "/reclaim-rent-dialog-mobile-375.png" });
    await page.setViewportSize({ width: 1280, height: 900 });
  }
  await ticks.nth(1).check();
  await expect(popup.getByTestId("reclaim-rent-summary")).toHaveText("4 selected · 0.0129 SOL back");
  await ticks.nth(1).uncheck();
  await popup.getByTestId("reclaim-rent-submit").click();
  await expect(popup.getByTestId("reclaim-rent-result")).toHaveText("Reclaimed 0.0108 SOL. Accounts closed: 3.", { timeout: 40_000 });
  expect(selectedIds.sort()).toEqual([emptyAta, seeded, position].sort());
  expect(broadcasts).toHaveLength(2);
  await expect(popup.getByTestId("reclaim-rent-empty")).toBeVisible();
  if (shotDir) await page.screenshot({ path: shotDir + "/reclaim-rent-done-desktop.png" });
  expect(wallet.ledger.length).toBe(2);
});
