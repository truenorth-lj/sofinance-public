// @vitest-environment happy-dom
// Add-to-position input picker: no Token-2022 tag; ineligible assets stay blocked with their reason.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { WalletAsset } from "@sofinance/engine/protocols/raydium/flows/wallet-discovery";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { NATIVE_SOL_MINT } from "@sofinance/engine/ids";
import { TokenPicker, assetSymbol } from "./token-picker";

const T22 = TOKEN_2022_PROGRAM_ID.toBase58();
const asset = (mint: string, over: Partial<WalletAsset> = {}): WalletAsset => ({
  kind: "token", mint, tokenProgram: T22, decimals: 8, balance: "100000000", totalBalance: "100000000", account: `${mint}-ata`,
  eligible: true, reason: null, ...over } as WalletAsset);
const metadata = {
  SpcxMint1111111111111111111111111111111111: { symbol: "SPCX", name: "SpaceX Backpack", icon: null, isVerified: true, decimals: 8, tokenProgram: T22 },
  Blocked111111111111111111111111111111111111: { symbol: "BLK", name: "Blocked token", icon: null, isVerified: false, decimals: 8, tokenProgram: T22 },
  UsdcMint1111111111111111111111111111111111: { symbol: "USDC", name: "USD Coin", icon: null, isVerified: true, decimals: 6, tokenProgram: TOKEN_PROGRAM_ID.toBase58() },
} as never;

let root: Root; let container: HTMLDivElement;
beforeAll(() => {
  const proto = HTMLDialogElement.prototype as unknown as { showModal?: () => void; close?: () => void };
  proto.showModal ??= function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
  proto.close ??= function (this: HTMLDialogElement) { this.removeAttribute("open"); };
});
beforeEach(() => { container = document.createElement("div"); document.body.append(container); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); });

describe("TokenPicker (add to position)", () => {
  it("shows no Token-2022 tag on Token-2022 assets and still blocks ineligible assets with their reason", async () => {
    const onSelect = vi.fn();
    const assets = [
      asset("SpcxMint1111111111111111111111111111111111"),
      asset("UsdcMint1111111111111111111111111111111111", { tokenProgram: TOKEN_PROGRAM_ID.toBase58(), decimals: 6 }),
      asset("Blocked111111111111111111111111111111111111", { eligible: false, reason: "Transfer fee charged" }),
    ];
    await act(async () => root.render(createElement(TokenPicker, { assets, selectedAsset: undefined, metadata, disabled: false, onSelect })));
    await act(async () => container.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog]")!.click());
    const dialog = container.querySelector("dialog")!;
    expect(dialog.textContent).toContain("SPCX");
    expect(dialog.textContent).not.toContain("Token-2022");
    expect(dialog.textContent).toContain("Not available for deposit · 1");
    expect(dialog.textContent).toContain("Transfer fee charged");
    const blocked = [...dialog.querySelectorAll("[aria-disabled=true]")];
    expect(blocked).toHaveLength(1);
    expect(blocked[0]!.textContent).toContain("BLK");
    expect(blocked[0]!.closest("button")).toBeNull();
    await act(async () => [...dialog.querySelectorAll("button")].find((b) => b.textContent?.includes("SPCX"))!.click());
    expect(onSelect).toHaveBeenCalledWith("token", "SpcxMint1111111111111111111111111111111111");
  });

  it("labels native SOL lamports as SOL and a WSOL token-account balance as SOL (wrapped)", async () => {
    const tokenProgram = TOKEN_PROGRAM_ID.toBase58();
    const native = asset(NATIVE_SOL_MINT, {
      kind: "native", tokenProgram, decimals: 9, balance: "2000000000", account: "", eligible: true,
    });
    const wrapped = asset(NATIVE_SOL_MINT, {
      kind: "token", tokenProgram, decimals: 9, balance: "1500000000", account: "wsol-ata", eligible: true,
    });
    const meta = {
      [NATIVE_SOL_MINT]: { symbol: "WSOL", name: "Wrapped SOL", icon: null, isVerified: true, decimals: 9, tokenProgram },
    } as never;
    expect(assetSymbol(native, meta[NATIVE_SOL_MINT])).toBe("SOL");
    expect(assetSymbol(wrapped, meta[NATIVE_SOL_MINT])).toBe("SOL (wrapped)");
    const onSelect = vi.fn();
    await act(async () => root.render(createElement(TokenPicker, {
      assets: [native, wrapped], selectedAsset: undefined, metadata: meta, disabled: false, onSelect,
    })));
    await act(async () => container.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog]")!.click());
    const dialog = container.querySelector("dialog")!;
    expect(dialog.textContent).toContain("SOL (wrapped)");
    expect([...dialog.querySelectorAll("button, [aria-disabled]")].some((el) => {
      const text = el.textContent ?? "";
      return text.includes("SOL (wrapped)") && !text.includes("native");
    })).toBe(true);
    // Native row still shows SOL, not the wrapped label
    const labels = [...dialog.querySelectorAll("span.truncate, span.font-semibold")].map((el) => el.textContent);
    expect(labels).toContain("SOL");
    expect(labels).toContain("SOL (wrapped)");
  });

  it("dims unsupported wallet tokens after eligible ones and refuses to select them", async () => {
    const onSelect = vi.fn();
    const bonk = "BonkMint1111111111111111111111111111111111";
    const usdc = "UsdcMint1111111111111111111111111111111111";
    const assets = [
      asset(bonk, { eligible: true, reason: null }),
      asset(usdc, { tokenProgram: TOKEN_PROGRAM_ID.toBase58(), decimals: 6 }),
    ];
    await act(async () => root.render(createElement(TokenPicker, {
      assets, selectedAsset: assets[1], metadata, disabled: false, onSelect,
      unsupportedMints: new Set([bonk]),
    })));
    expect(container.textContent).toContain("Asset address and balance source");
    expect(container.textContent).toContain(usdc);
    await act(async () => container.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog]")!.click());
    const dialog = container.querySelector("dialog")!;
    const rows = [...dialog.querySelectorAll<HTMLElement>("[data-mint]")];
    expect(rows.map((row) => row.getAttribute("data-mint"))).toEqual([usdc, bonk]);
    const blocked = dialog.querySelector<HTMLElement>(`[data-mint="${bonk}"]`)!;
    expect(blocked.tagName).not.toBe("BUTTON");
    expect(blocked.getAttribute("aria-disabled")).toBe("true");
    expect(blocked.getAttribute("title")).toBe("Not supported yet");
    expect(blocked.textContent).toContain("Not supported yet");
    expect(blocked.className).toContain("opacity-60");
    expect(blocked.className).toContain("cursor-not-allowed");
    await act(async () => blocked.click());
    expect(onSelect).not.toHaveBeenCalled();
    await act(async () => dialog.querySelector<HTMLButtonElement>(`[data-mint="${usdc}"]`)!.click());
    expect(onSelect).toHaveBeenCalledWith("token", usdc);
  });

  it("uses a caller-supplied unsupported label", async () => {
    const bonk = "BonkMint1111111111111111111111111111111111";
    await act(async () => root.render(createElement(TokenPicker, {
      assets: [asset(bonk)], selectedAsset: undefined, metadata, disabled: false, onSelect: vi.fn(),
      unsupportedMints: new Set([bonk]), unsupportedLabel: "暂不支持",
    })));
    await act(async () => container.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog]")!.click());
    const blocked = container.querySelector<HTMLElement>(`[data-mint="${bonk}"]`)!;
    expect(blocked.getAttribute("title")).toBe("暂不支持");
    expect(blocked.textContent).toContain("暂不支持");
    expect(blocked.closest("button")).toBeNull();
  });

  it("keeps every discovered asset selectable when no unsupported set is passed", async () => {
    const onSelect = vi.fn();
    const bonk = "BonkMint1111111111111111111111111111111111";
    await act(async () => root.render(createElement(TokenPicker, {
      assets: [asset(bonk)], selectedAsset: undefined, metadata, disabled: false, onSelect,
    })));
    await act(async () => container.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog]")!.click());
    const row = container.querySelector<HTMLButtonElement>(`button[data-mint="${bonk}"]`)!;
    expect(row).toBeTruthy();
    expect(row.getAttribute("title")).toBeNull();
    await act(async () => row.click());
    expect(onSelect).toHaveBeenCalledWith("token", bonk);
  });
});
