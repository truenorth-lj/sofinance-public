import { describe, expect, it } from "vitest";
import { NATIVE_SOL_MINT, USDC_MINT, USDT_MINT } from "@sofinance/engine/ids";
import { NATIVE_ETH, USDC as BASE_USDC, USDT as BASE_USDT } from "@sofinance/engine/protocols/base-cl";
import { defaultOpenPreviewAmount, isUsdStableMint, preferredOpenInputId } from "./open-preview-amount";

const CBBTC = "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf";

describe("open preview amount", () => {
  it("treats Solana and Base USDC/USDT as USD stables, including lowercase Base addresses", () => {
    expect(isUsdStableMint(USDC_MINT)).toBe(true);
    expect(isUsdStableMint(USDT_MINT)).toBe(true);
    expect(isUsdStableMint(BASE_USDC)).toBe(true);
    expect(isUsdStableMint(BASE_USDC.toLowerCase())).toBe(true);
    expect(isUsdStableMint(BASE_USDT)).toBe(true);
    expect(isUsdStableMint(NATIVE_SOL_MINT)).toBe(false);
    expect(isUsdStableMint(NATIVE_ETH)).toBe(false);
    expect(isUsdStableMint(CBBTC)).toBe(false);
  });

  it("prefills 100 only for USD stablecoins", () => {
    expect(defaultOpenPreviewAmount(USDC_MINT)).toBe("100");
    expect(defaultOpenPreviewAmount(BASE_USDT.toLowerCase())).toBe("100");
    expect(defaultOpenPreviewAmount(NATIVE_SOL_MINT)).toBe("");
    expect(defaultOpenPreviewAmount(NATIVE_ETH)).toBe("");
    expect(defaultOpenPreviewAmount(CBBTC)).toBe("");
    expect(defaultOpenPreviewAmount(null)).toBe("");
  });

  it("prefers Base USDC over ETH when both are listed", () => {
    expect(preferredOpenInputId([{ id: NATIVE_ETH }, { id: CBBTC }, { id: BASE_USDC }])).toBe(BASE_USDC);
    expect(preferredOpenInputId([{ id: NATIVE_SOL_MINT }, { id: USDT_MINT }])).toBe(USDT_MINT);
  });
});
