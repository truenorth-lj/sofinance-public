// @vitest-environment happy-dom
// Meteora and Orca Add render the same panel as Raydium. Supported mints come from depositInputs; the quote and
// submit bodies stay the existing routes.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MIN_SOL_LAMPORTS, NATIVE_SOL_MINT, USDC_MINT, USDT_MINT } from "@sofinance/engine/ids";
import { formatAmount } from "@sofinance/engine/amount";
import { addMaxAllowanceLamports, addSolNeed, maxNativeSolAddLamports } from "@/lib/dex/add-sol-budget";
import type { WalletAsset } from "@sofinance/engine/wallet-types";
import { LocaleProvider } from "@/i18n/locale-context";
import { JUPITER_SWAP_SLIPPAGE_ROW, depositInputTokens, dexDescriptors } from "@/lib/dex/client";
import { SOLANA_DEPOSIT_EXTRA_INPUTS } from "@/lib/dex/deposit-inputs";
import { byrealClmmDescriptorFor } from "@/lib/dex/byreal-clmm/descriptor";
import { orcaWhirlpoolDescriptorFor } from "@/lib/dex/orca-whirlpool/descriptor";
import { testKeypair } from "@/lib/test-support/send-fixtures";
import type { UnifiedPosition } from "@/lib/unified-positions/model";
import { AddLiquiditySection } from "../add-liquidity-section";
import { raydiumAddPreview } from "../add-liquidity-preview";
import { RegistryPositionTool } from "./registry-tools";

const WALLET = testKeypair(91).publicKey.toBase58();
const POSITION = testKeypair(94).publicKey.toBase58();
const MINT_A = "TSLAqBbv4CNCnzWFeB7LmydAyEiNMJtve7DYKLpdK4S";
const MINT_B = "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB";
const POOL = "8k2c9Kiavx5pbWc2dmzhL7vFp11sLgMcKFfSueq8haAh";
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const calls: [string, unknown][] = [];

vi.mock("../use-sol-usdc-price", () => ({ useSolUsdcPrices: () => ({ rate: null, usdcUsd: null }) }));
vi.mock("../wallet-connection", () => ({
  useWalletConnection: () => ({
    address: WALLET, connected: true, connect: vi.fn(), disconnect: vi.fn(), isMobile: false, walletsCount: 1,
    connectionError: "", signTransaction: vi.fn(),
  }),
}));

function walletAsset(mint: string, decimals: number, balance: string, extra: Partial<WalletAsset> = {}): WalletAsset {
  return { kind: "token", mint, tokenProgram: TOKEN_PROGRAM, decimals, balance, totalBalance: balance, account: WALLET, eligible: true, reason: null, ...extra };
}
/** A wallet token no Solana DEX deposit takes (not a pool token, not USDC, not SOL). */
const OTHER_MINT = testKeypair(95).publicKey.toBase58();
const ASSETS = [
  walletAsset(MINT_A, 6, "10000000"),
  walletAsset(MINT_B, 8, "100000000"),
  walletAsset(USDC_MINT, 6, "5000000"),
  walletAsset(NATIVE_SOL_MINT, 9, "2000000000", { kind: "native", tokenProgram: null }),
  walletAsset(OTHER_MINT, 6, "1000000"),
];

function position(source: "meteora-dlmm" | "orca-whirlpool" | "byreal-clmm"): UnifiedPosition {
  return {
    key: `${source}:${POSITION}`, source, chain: "solana", nativeId: POSITION, poolId: POOL,
    tokenA: { id: MINT_A, symbol: "TSLA", decimals: 6 }, tokenB: { id: MINT_B, symbol: "TSLAx", decimals: 8 },
    range: { mode: "price", lower: 0.98, upper: 1.02, current: 1 }, rangeStatus: "in", liquidity: "5000", valueUsd: null,
    native: {},
  };
}

let container: HTMLDivElement;
let root: Root;
beforeAll(() => {
  const proto = HTMLDialogElement.prototype as unknown as { showModal?: () => void; close?: () => void };
  proto.showModal ??= function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
  proto.close ??= function (this: HTMLDialogElement) { this.removeAttribute("open"); };
});
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  calls.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input), "http://x");
    calls.push([url.pathname, init?.body ? JSON.parse(String(init.body)) : null]);
    if (url.pathname.endsWith("/quote-add")) return Response.json({});
    return Response.json({ error: "not in this test" }, { status: 503 });
  }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
async function render(node: ReactNode) {
  await act(async () => root.render(node));
  await settle();
}
const typeAmount = async (value: string) => {
  const input = container.querySelector<HTMLInputElement>("input#amount")!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => { setter.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
};

describe("registry Add through the shared panel", () => {
  it("Orca offers deposit inputs, dims the rest, prices USDC, and posts the existing quote body", async () => {
    const descriptor = orcaWhirlpoolDescriptorFor(true);
    await render(createElement(RegistryPositionTool, {
      position: position("orca-whirlpool"), descriptor, capabilities: descriptor.capabilities, view: "deposit",
      balances: {}, assets: ASSETS, symbolOf: (token) => token.symbol ?? "?", onConfirmed: () => undefined,
    }));
    const panel = container.querySelector("[data-testid=registry-add]")!;
    expect(panel.querySelector("select")).toBeNull();
    expect(panel.querySelector("input#tolerance")).toBeNull();
    expect(panel.textContent).toContain("Advanced settings · Jupiter transaction slippage 0.5%(fixed)");
    expect(panel.textContent).toContain("This swap uses a fixed slippage limit. It cannot be changed here.");
    await act(async () => panel.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog]")!.click());
    const dialog = panel.querySelector("dialog")!;
    const other = dialog.querySelector(`[data-mint="${OTHER_MINT}"]`)!;
    expect(other.getAttribute("title")).toBe("Not supported yet");
    expect(other.getAttribute("aria-disabled")).toBe("true");
    expect(dialog.querySelector(`button[data-mint="${NATIVE_SOL_MINT}"]`)).not.toBeNull();
    const usdc = dialog.querySelector<HTMLButtonElement>(`button[data-mint="${USDC_MINT}"]`)!;
    await act(async () => usdc.click());
    await typeAmount("1.5");
    expect(panel.textContent).toContain("≈ $1.50");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 450)); });
    await settle();
    expect(calls).toContainEqual(["/api/dex/orca-whirlpool/quote-add", {
      owner: WALLET, positionKey: `orca-whirlpool:${POSITION}`, input: { token: USDC_MINT, amountRaw: "1500000" },
    }]);
    expect(panel.textContent).toContain("Checked when you add liquidity");
    expect(panel.textContent).not.toMatch(/backtest|\bearn|yield|\bAPY\b|guarantee|open source/i);
  });

  it.each(["meteora-dlmm", "orca-whirlpool"] as const)("%s: SOL is selectable and posted as the input, on a SOL pool too", async (source) => {
    const descriptor = source === "orca-whirlpool" ? orcaWhirlpoolDescriptorFor(true) : dexDescriptors.descriptorFor(source)!;
    const base = position(source);
    await render(createElement(RegistryPositionTool, {
      position: { ...base, tokenB: { id: NATIVE_SOL_MINT, symbol: "SOL", decimals: 9 } }, descriptor, capabilities: descriptor.capabilities, view: "deposit",
      balances: {}, assets: ASSETS, symbolOf: (token) => token.symbol ?? "?", onConfirmed: () => undefined,
    }));
    const panel = container.querySelector("[data-testid=registry-add]")!;
    await act(async () => panel.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog]")!.click());
    const sol = panel.querySelector<HTMLButtonElement>(`button[data-mint="${NATIVE_SOL_MINT}"]`)!;
    expect(sol.getAttribute("aria-disabled")).toBeNull();
    await act(async () => sol.click());
    await typeAmount("0.25");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 450)); });
    await settle();
    expect(calls).toContainEqual([`/api/dex/${source}/quote-add`, {
      owner: WALLET, positionKey: `${source}:${POSITION}`, input: { token: NATIVE_SOL_MINT, amountRaw: "250000000" },
    }]);
  });

  it.each(["meteora-dlmm", "orca-whirlpool", "byreal-clmm"] as const)("%s: native SOL Max subtracts the reserved SOL and fees, so it is not rejected", async (source) => {
    const descriptor = source === "orca-whirlpool" ? orcaWhirlpoolDescriptorFor(true)
      : source === "byreal-clmm" ? byrealClmmDescriptorFor(true)
      : dexDescriptors.descriptorFor(source)!;
    const total = "2000000000";
    const assets = ASSETS.map((asset) => asset.mint === NATIVE_SOL_MINT ? { ...asset, balance: "1990000000", totalBalance: total } : asset);
    await render(createElement(RegistryPositionTool, {
      position: position(source), descriptor, capabilities: descriptor.capabilities, view: "deposit",
      balances: {}, assets, symbolOf: (token) => token.symbol ?? "?", onConfirmed: () => undefined,
    }));
    const panel = container.querySelector("[data-testid=registry-add]")!;
    await act(async () => panel.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog]")!.click());
    await act(async () => panel.querySelector<HTMLButtonElement>(`button[data-mint="${NATIVE_SOL_MINT}"]`)!.click());
    const expectedRaw = maxNativeSolAddLamports(BigInt(total), addMaxAllowanceLamports([MINT_A, MINT_B], assets));
    expect(expectedRaw).toBe(2_000_000_000n - addSolNeed(addMaxAllowanceLamports([MINT_A, MINT_B], assets)));
    expect(expectedRaw).toBeLessThan(2_000_000_000n - BigInt(MIN_SOL_LAMPORTS));
    await act(async () => [...panel.querySelectorAll("button")].find((button) => button.textContent === "MAX")!.click());
    const input = panel.querySelector<HTMLInputElement>("input#amount")!;
    expect(input.value).toBe(formatAmount(expectedRaw.toString(), 9, 9));
    expect(panel.textContent).toContain(`Available for input balance: ${formatAmount(expectedRaw.toString(), 9, 9)} SOL`);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 450)); });
    await settle();
    expect(calls).toContainEqual([`/api/dex/${source}/quote-add`, {
      owner: WALLET, positionKey: `${source}:${POSITION}`, input: { token: NATIVE_SOL_MINT, amountRaw: expectedRaw.toString() },
    }]);
  });

  it("a native SOL amount that would spend the reserve is refused in the panel before a quote is sent", async () => {
    const descriptor = orcaWhirlpoolDescriptorFor(true);
    const assets = ASSETS.map((asset) => asset.mint === NATIVE_SOL_MINT ? { ...asset, balance: "1990000000", totalBalance: "2000000000" } : asset);
    await render(createElement(RegistryPositionTool, {
      position: position("orca-whirlpool"), descriptor, capabilities: descriptor.capabilities, view: "deposit",
      balances: {}, assets, symbolOf: (token) => token.symbol ?? "?", onConfirmed: () => undefined,
    }));
    const panel = container.querySelector("[data-testid=registry-add]")!;
    await act(async () => panel.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog]")!.click());
    await act(async () => panel.querySelector<HTMLButtonElement>(`button[data-mint="${NATIVE_SOL_MINT}"]`)!.click());
    await typeAmount("1.995"); // 1.995 SOL leaves only 0.005, below the 0.01 reserve
    expect(panel.textContent).toContain("Not enough SOL: this add needs the 0.01 SOL reserve plus fees, and your wallet has 2");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 450)); });
    await settle();
    expect(calls.filter((call) => String(call[0]).endsWith("/quote-add"))).toEqual([]);
  });

  it("a native SOL shortfall is worded in zh-Hans with the 0.01 SOL reserve and fees", async () => {
    const descriptor = orcaWhirlpoolDescriptorFor(true);
    const assets = ASSETS.map((asset) => asset.mint === NATIVE_SOL_MINT ? { ...asset, balance: "1990000000", totalBalance: "2000000000" } : asset);
    await render(<LocaleProvider locale="zh-hans">
      <RegistryPositionTool
        position={position("orca-whirlpool")} descriptor={descriptor} capabilities={descriptor.capabilities} view="deposit"
        balances={{}} assets={assets} symbolOf={(token) => token.symbol ?? "?"} onConfirmed={() => undefined}
      />
    </LocaleProvider>);
    const panel = container.querySelector("[data-testid=registry-add]")!;
    await act(async () => panel.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog]")!.click());
    await act(async () => panel.querySelector<HTMLButtonElement>(`button[data-kind="native"][data-mint="${NATIVE_SOL_MINT}"]`)!.click());
    await typeAmount("1.995");
    expect(panel.textContent).toContain("SOL 不足：本次追加需预留 0.01 SOL 以及手续费，你的钱包有 2");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 450)); });
    await settle();
    expect(calls.filter((call) => String(call[0]).endsWith("/quote-add"))).toEqual([]);
  });

  it("a wSOL token balance is not treated as native SOL lamports", async () => {
    const descriptor = orcaWhirlpoolDescriptorFor(true);
    const wsol = walletAsset(NATIVE_SOL_MINT, 9, "1500000000", { kind: "token", account: "wsol-ata" });
    const assets = [
      ...ASSETS.map((asset) => asset.mint === NATIVE_SOL_MINT ? { ...asset, balance: "1990000000", totalBalance: "2000000000" } : asset),
      wsol,
    ];
    await render(createElement(RegistryPositionTool, {
      position: position("orca-whirlpool"), descriptor, capabilities: descriptor.capabilities, view: "deposit",
      balances: {}, assets, symbolOf: (token) => token.symbol ?? "?", onConfirmed: () => undefined,
    }));
    const panel = container.querySelector("[data-testid=registry-add]")!;
    await act(async () => panel.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog]")!.click());
    const tokenButtons = [...panel.querySelectorAll<HTMLButtonElement>(`button[data-mint="${NATIVE_SOL_MINT}"]`)];
    const wsolBtn = tokenButtons.find((button) => button.getAttribute("data-kind") === "token");
    expect(wsolBtn).toBeTruthy();
    await act(async () => wsolBtn!.click());
    await act(async () => [...panel.querySelectorAll("button")].find((button) => button.textContent === "MAX")!.click());
    const input = panel.querySelector<HTMLInputElement>("input#amount")!;
    expect(input.value).toBe(formatAmount("1500000000", 9, 9));
    expect(input.value).not.toBe(formatAmount(maxNativeSolAddLamports(2_000_000_000n).toString(), 9, 9));
    await typeAmount("1.6");
    expect(panel.textContent).toContain("Not enough SOL: your wallet has 1.5");
    expect(panel.textContent).not.toContain("0.01 SOL reserve");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 450)); });
    await settle();
    expect(calls.filter((call) => String(call[0]).endsWith("/quote-add"))).toEqual([]);
  });

  it("native SOL Max also subtracts rent for pool-token ATAs the add will create", async () => {
    const descriptor = orcaWhirlpoolDescriptorFor(true);
    const total = "2000000000";
    const assets = ASSETS.filter((asset) => asset.mint !== MINT_A && asset.mint !== MINT_B)
      .map((asset) => asset.mint === NATIVE_SOL_MINT ? { ...asset, balance: "1990000000", totalBalance: total } : asset);
    const expectedRaw = maxNativeSolAddLamports(BigInt(total), addMaxAllowanceLamports([MINT_A, MINT_B], assets));
    expect(addMaxAllowanceLamports([MINT_A, MINT_B], assets)).toBeGreaterThan(addMaxAllowanceLamports([MINT_A, MINT_B], ASSETS));
    await render(createElement(RegistryPositionTool, {
      position: position("orca-whirlpool"), descriptor, capabilities: descriptor.capabilities, view: "deposit",
      balances: {}, assets, symbolOf: (token) => token.symbol ?? "?", onConfirmed: () => undefined,
    }));
    const panel = container.querySelector("[data-testid=registry-add]")!;
    await act(async () => panel.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog]")!.click());
    await act(async () => panel.querySelector<HTMLButtonElement>(`button[data-kind="native"][data-mint="${NATIVE_SOL_MINT}"]`)!.click());
    await act(async () => [...panel.querySelectorAll("button")].find((button) => button.textContent === "MAX")!.click());
    const input = panel.querySelector<HTMLInputElement>("input#amount")!;
    expect(input.value).toBe(formatAmount(expectedRaw.toString(), 9, 9));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 450)); });
    await settle();
    expect(calls).toContainEqual([`/api/dex/orca-whirlpool/quote-add`, {
      owner: WALLET, positionKey: `orca-whirlpool:${POSITION}`, input: { token: NATIVE_SOL_MINT, amountRaw: expectedRaw.toString() },
    }]);
  });

  it("dims an unsupported wallet token with the zh-Hans label", async () => {
    const descriptor = dexDescriptors.descriptorFor("meteora-dlmm")!;
    await render(<LocaleProvider locale="zh-hans">
      <RegistryPositionTool
        position={position("meteora-dlmm")} descriptor={descriptor} capabilities={descriptor.capabilities} view="deposit"
        balances={{}} assets={ASSETS} symbolOf={(token) => token.symbol ?? "?"} onConfirmed={() => undefined}
      />
    </LocaleProvider>);
    const panel = container.querySelector("[data-testid=registry-add]")!;
    await act(async () => panel.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog]")!.click());
    const other = panel.querySelector(`[data-mint="${OTHER_MINT}"]`)!;
    expect(other.getAttribute("title")).toBe("暂不支持");
    expect(other.textContent).toContain("暂不支持");
  });
});

describe("Byreal Add through the shared panel", () => {
  it("offers both pool tokens, USDC, USDT and SOL, and posts the existing quote body", async () => {
    const descriptor = byrealClmmDescriptorFor(true);
    const assets = [...ASSETS, walletAsset(USDT_MINT, 6, "5000000")];
    await render(createElement(RegistryPositionTool, {
      position: position("byreal-clmm"), descriptor, capabilities: descriptor.capabilities, view: "deposit",
      balances: {}, assets, symbolOf: (token) => token.symbol ?? "?", onConfirmed: () => undefined,
    }));
    const panel = container.querySelector("[data-testid=registry-add]")!;
    expect(panel.querySelector("input#tolerance")).toBeNull();
    expect(panel.textContent).toContain("Advanced settings · Jupiter transaction slippage 0.5%(fixed)");
    await act(async () => panel.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog]")!.click());
    const dialog = panel.querySelector("dialog")!;
    const sol = dialog.querySelector(`button[data-mint="${NATIVE_SOL_MINT}"]`)!;
    expect(sol.getAttribute("aria-disabled")).toBeNull();
    for (const mint of [MINT_A, MINT_B, USDC_MINT, USDT_MINT, NATIVE_SOL_MINT]) {
      expect(dialog.querySelector(`button[data-mint="${mint}"]`), mint).toBeTruthy();
    }
    const usdc = dialog.querySelector<HTMLButtonElement>(`button[data-mint="${USDC_MINT}"]`)!;
    await act(async () => usdc.click());
    await typeAmount("1.5");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 450)); });
    await settle();
    expect(calls).toContainEqual(["/api/dex/byreal-clmm/quote-add", {
      owner: WALLET, positionKey: `byreal-clmm:${POSITION}`, input: { token: USDC_MINT, amountRaw: "1500000" },
    }]);
    expect(panel.textContent).not.toMatch(/backtest|\bearn|yield|\bAPY\b|guarantee|open source/i);
  });
});

describe("Raydium Add stays on the shared panel", () => {
  it("keeps the editable tolerance and the quote preview, and dims mints outside the shared input set", async () => {
    const descriptor = dexDescriptors.descriptorFor("raydium-clmm")!;
    const preview = raydiumAddPreview({
      calculating: false,
      quote: {
        requested: "10000000", inputDecimals: 9, spendA: "0", spendB: "0", expiresAt: Date.now() + 30_000,
        liquidity: "1",
      },
      fresh: true, now: Date.now(), result: null, totalCostPercent: "1.37", inputLabel: "SOL",
      poolA: "Pool A", poolB: "Pool B", slippage: descriptor.meta.addUi?.fixedSwapSlippage,
    });
    expect(preview.footnote).toContain("It does not block signing.");
    expect(preview.rows?.some((row) => row.kind === "row" && row.title === "Total cost" && row.value === "~1.37%")).toBe(true);
    expect(preview.rows?.some((row) => row.kind === "row" && row.title === "Jupiter transaction slippage" && row.value === "0.5%(fixed)")).toBe(true);
    const tolerance = descriptor.meta.addUi?.priceTolerance;
    const allowed = new Set(depositInputTokens(descriptor.meta.depositInputs, {
      tokenA: { id: MINT_A, symbol: "A", decimals: 6 }, tokenB: { id: MINT_B, symbol: "B", decimals: 8 },
    }).map((token) => token.id));
    await render(createElement(AddLiquiditySection, {
      hidden: false,
      description: "Choose an asset from your wallet.",
      assetOptions: ASSETS,
      unsupportedMints: new Set(ASSETS.filter((asset) => !allowed.has(asset.mint)).map((asset) => asset.mint)),
      selectedAsset: ASSETS[3],
      metadata: {},
      busy: false,
      onSelectAsset: () => undefined,
      inputUsdPerRawUnit: null,
      amount: "1",
      onChangeAmount: () => undefined,
      onFillMax: () => undefined,
      inputLabel: "SOL",
      amountDisabled: false,
      availableText: "2",
      priceTolerance: tolerance ? { ...tolerance, percent: "1.0", onChange: () => undefined } : null,
      fixedSlippage: descriptor.meta.addUi?.fixedSwapSlippage ?? null,
      actionDisabled: false,
      actionLoading: false,
      buttonClass: "",
      buttonLabel: "Add liquidity",
      onPrimaryAction: () => undefined,
      addStatus: "",
      connected: true,
      connectionError: "",
      displayError: "",
      showQuoteRecalculate: false,
      onRetryCalculation: () => undefined,
      reprepare: false,
      preview,
      showTransactionCard: false,
      attempt: null,
      positionRefLabel: "NFT",
      visibleAttempt: null,
      attemptStatus: "",
    }));
    expect(container.querySelector("input#tolerance")).toBeTruthy();
    expect(container.textContent).toContain("Add liquidity preview");
    expect(container.textContent).toContain("~1.37%");
    await act(async () => container.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog]")!.click());
    const sol = container.querySelector(`[data-mint="${NATIVE_SOL_MINT}"]`)!;
    expect(sol.closest("button")).toBeTruthy();
    expect(sol.getAttribute("aria-disabled")).toBeNull();
    const other = container.querySelector(`[data-mint="${OTHER_MINT}"]`)!;
    expect(other.getAttribute("aria-disabled")).toBe("true");
    expect(other.getAttribute("title")).toBe("Not supported yet");
  });
});

describe("Add descriptor data", () => {
  it("declares tolerance only where prepare accepts it, and leaves fees and withdraw outputs alone", () => {
    const raydium = dexDescriptors.descriptorFor("raydium-clmm")!;
    const meteora = dexDescriptors.descriptorFor("meteora-dlmm")!;
    const orca = orcaWhirlpoolDescriptorFor(true);
    const readOnly = orcaWhirlpoolDescriptorFor(false);
    const byreal = byrealClmmDescriptorFor(true);
    const byrealOff = byrealClmmDescriptorFor(false);
    expect(raydium.meta.addUi?.priceTolerance).toMatchObject({ minPercent: 0, maxPercent: 5, stepPercent: 0.1, defaultPercent: "1.0" });
    expect(raydium.meta.addUi?.fixedSwapSlippage).toBe(JUPITER_SWAP_SLIPPAGE_ROW);
    expect(meteora.meta.addUi?.priceTolerance).toBeUndefined();
    expect(meteora.meta.addUi?.fixedSwapSlippage).toBe(JUPITER_SWAP_SLIPPAGE_ROW);
    expect(orca.meta.addUi?.fixedSwapSlippage?.value).toBe("0.5%(fixed)");
    expect(orca.meta.addUi?.priceTolerance).toBeUndefined();
    expect(readOnly.meta.addUi).toBeUndefined();
    expect(meteora.meta.feePolicy.add).toEqual({ kind: "swap-input-bps", bps: 10 });
    expect(orca.meta.feePolicy).toBe(raydium.meta.feePolicy);
    expect(meteora.capabilities.withdrawOutputs).toEqual(["pool-tokens"]);
    expect(orca.capabilities.withdrawOutputs).toEqual(["pool-tokens"]);
    // Every Solana venue takes the same extra inputs: USDC, USDT and native SOL.
    for (const descriptor of [raydium, meteora, orca, byreal]) {
      expect(descriptor.meta.depositInputs.extra).toBe(SOLANA_DEPOSIT_EXTRA_INPUTS);
      expect(descriptor.meta.depositInputs.extra.map((token) => token.symbol)).toEqual(["USDC", "USDT", "SOL"]);
    }
    expect(byreal.meta.addUi?.fixedSwapSlippage).toBe(JUPITER_SWAP_SLIPPAGE_ROW);
    expect(byreal.meta.addUi?.priceTolerance).toBeUndefined();
    expect(byreal.meta.feePolicy.open).toEqual({ kind: "swap-input-bps", bps: 10 });
    expect(byrealOff.meta.addUi).toBeUndefined();
    expect(byrealOff.ui?.openUi).toBe("none");
    expect(byrealOff.capabilities.open.supported).toBe(false);
    expect(byrealOff.meta.depositInputs.extra).toEqual([]);
  });

  it("does not branch the shared panel on a DEX id", () => {
    const section = readFileSync(resolve("src/components/add-liquidity-section.tsx"), "utf8");
    const form = readFileSync(resolve("src/components/unified-positions/registry-add-form.tsx"), "utf8");
    for (const source of [section, form]) {
      expect(source).not.toMatch(/raydium-clmm|meteora-dlmm|orca-whirlpool|byreal-clmm/);
      expect(source).not.toMatch(/protocol\s*===/);
    }
  });
});
