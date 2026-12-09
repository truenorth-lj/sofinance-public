import { getAddress, type Address } from "viem";

/**
 * Canonical Uniswap v4 addresses.
 * Source: https://developers.uniswap.org/docs/protocols/v4/deployments
 * Permit2 is the same address on every chain listed there.
 */
export const PERMIT2: Address = getAddress("0x000000000022D473030F116dDEE9F6B43aC78BA3");

export const V4_ADDRESSES = {
  8453: {
    chainId: 8453 as const,
    name: "Base",
    positionManager: getAddress("0x7c5f5a4bbd8fd63184577525326123b519429bdc"),
    poolManager: getAddress("0x498581ff718922c3f8e6a244956af099b2652b2b"),
    permit2: PERMIT2,
    signable: false,
  },
  84532: {
    chainId: 84532 as const,
    name: "Base Sepolia",
    positionManager: getAddress("0x4b2c77d209d3405f41a037ec6c77f7f5b8e2ca80"),
    poolManager: getAddress("0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408"),
    stateView: getAddress("0x571291b572ed32ce6751a2cb2486ebee8defb9b4"),
    quoter: getAddress("0x5e6B8B8AFA7e5CEF6C09dd2A67aBA9FB12C75623"),
    permit2: PERMIT2,
    signable: true,
  },
} as const;

export type SupportedChainId = keyof typeof V4_ADDRESSES;

export function isSupportedChainId(value: number): value is SupportedChainId {
  return value === 8453 || value === 84532;
}
