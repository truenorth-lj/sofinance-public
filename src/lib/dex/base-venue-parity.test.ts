import { describe, expect, it } from "vitest";
import { BASE_POOLS } from "@sofinance/engine/protocols/base-cl";
import { compoundAllFlowFor } from "@/lib/compound-all/state";
import { dexDescriptors } from "./client";
import { SOLANA_SWAP_FEE_BPS } from "@/lib/dex/fees";
import { conversionFeeLine, solanaDepositFeeHelp } from "@/lib/solana-fee-copy";

const VENUES = ["aerodrome-slipstream", "uniswap-v3-base", "uniswap-v4-base"] as const;
const BANNED = [/backtest/i, /回測/, /\bearn\b/i, /\byield\b/i, /\bAPY\b/, /open source/i, /auto-rebalance/i, /零费用/, /免费/, /免手续费/, /收益率/, /保证/, /自動管理/];

describe("Base venue parity", () => {
  it("supports open, add, remove, close, claim and compound the same way on every Base venue", () => {
    for (const id of VENUES) {
      const descriptor = dexDescriptors.descriptorFor(id)!;
      expect(descriptor.chain).toBe("base");
      expect(descriptor.capabilities.signer).toBe("evm-wallet");
      expect(descriptor.ui?.openUi).toBe("registry");
      expect(descriptor.meta.evmChainId).toBe(8453);
      expect(descriptor.capabilities.open.supported).toBe(true);
      expect(descriptor.capabilities.deposit.supported).toBe(true);
      expect(descriptor.capabilities.withdraw).toMatchObject({ supported: true, partial: true, partialLeavesFees: true });
      expect(descriptor.capabilities.withdrawOutputs).toEqual(["pool-tokens"]);
      expect(descriptor.capabilities.claim.supported).toBe(true);
      expect(descriptor.capabilities.compound.supported).toBe(true);
      expect(descriptor.capabilities.plan.supported).toBe(true);
      expect(compoundAllFlowFor(descriptor)).toBe("evm-registry");
    }
  });

  it("offers the pool's two tokens plus ETH, WETH, USDC and USDT", () => {
    for (const id of VENUES) {
      const inputs = dexDescriptors.descriptorFor(id)!.meta.depositInputs;
      expect(inputs.poolTokens).toBe(true);
      expect(inputs.extra.map((token) => token.symbol)).toEqual(["ETH", "WETH", "USDC", "USDT"]);
    }
  });

  it("charges 10 bps on a swapped deposit and nothing on a direct pool-token deposit", () => {
    for (const id of VENUES) {
      const policy = dexDescriptors.descriptorFor(id)!.meta.feePolicy;
      expect(policy.open).toEqual({ kind: "swap-input-bps", bps: 10 });
      expect(policy.add).toEqual({ kind: "swap-input-bps", bps: 10 });
      expect(policy.compound).toEqual({ kind: "swap-input-bps", bps: 10 });
      expect(policy.withdrawUsdc).toEqual({ kind: "swap-output-bps", bps: 10 });
      expect(policy.claim).toEqual({ kind: "none" });
    }
  });

  it("lists the nine verified same-asset pools and no stock or Hydrex pools", () => {
    expect(BASE_POOLS).toHaveLength(9);
    expect(BASE_POOLS.map((pool) => `${pool.venue}:${pool.labelA}/${pool.labelB}`)).toEqual([
      "aerodrome-slipstream:LBTC/cbBTC",
      "aerodrome-slipstream:cbETH/WETH",
      "aerodrome-slipstream:wstETH/WETH",
      "uniswap-v3-base:USDe/USDC",
      "uniswap-v3-base:USDT/USDC",
      "uniswap-v3-base:tBTC/cbBTC",
      "uniswap-v3-base:WBTC/cbBTC",
      "uniswap-v3-base:DAI/USDC",
      "uniswap-v4-base:WBTC/cbBTC",
    ]);
  });

  it("reuses the approved Solana fee copy and no banned public words", () => {
    for (const id of VENUES) {
      const copy = dexDescriptors.descriptorFor(id)!.meta.feeCopy;
      expect(copy).toBeDefined();
      if (!copy) return;
      expect(copy.open).toBe(solanaDepositFeeHelp(SOLANA_SWAP_FEE_BPS));
      expect(copy.add).toBe(solanaDepositFeeHelp(SOLANA_SWAP_FEE_BPS));
      expect(copy.withdrawUsdc).toBe(conversionFeeLine(SOLANA_SWAP_FEE_BPS));
      for (const text of [copy.open, copy.add, copy.withdrawUsdc]) {
        for (const pattern of BANNED) expect(text).not.toMatch(pattern);
      }
    }
  });
});
