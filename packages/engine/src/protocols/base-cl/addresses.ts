import { getAddress, type Address } from "viem";
import { BASE_CHAIN_ID, BASE_PUBLIC_RPC_URL } from "../../chains/base";

export { BASE_CHAIN_ID, BASE_PUBLIC_RPC_URL };

/** Native ETH. A deposit of this address is wrapped to WETH before it is added. The wrap is not a swap. */
export const NATIVE_ETH: Address = getAddress("0x0000000000000000000000000000000000000000");
export const WETH: Address = getAddress("0x4200000000000000000000000000000000000006");
export const USDC: Address = getAddress("0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913");
export const USDT: Address = getAddress("0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2");

/** Canonical Permit2. Only Uniswap v4 names this spender. v3 and Slipstream approve their position manager. */
export const PERMIT2: Address = getAddress("0x000000000022D473030F116dDEE9F6B43aC78BA3");

export const AERODROME_POSITION_MANAGER: Address = getAddress("0x827922686190790b37229fd06084350E74485b72");
export const AERODROME_SWAP_ROUTER: Address = getAddress("0xBE6D8f0d05cC4be24d5167a3eF062215bE6D18a5");
/** Slipstream QuoterV2. `quoteExactInputSingle` is not a view; call it with eth_call. */
export const AERODROME_QUOTER: Address = getAddress("0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0");
export const UNISWAP_V3_POSITION_MANAGER: Address = getAddress("0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1");
export const UNISWAP_V3_SWAP_ROUTER: Address = getAddress("0x2626664c2603336E57B271c5C0b26F421741e481");
export const UNISWAP_V3_QUOTER_V2: Address = getAddress("0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a");
export const UNISWAP_V4_POSITION_MANAGER: Address = getAddress("0x7c5f5a4bbd8fd63184577525326123b519429bdc");
export const UNISWAP_V4_STATE_VIEW: Address = getAddress("0xa3c0c9b65bad0b08107aa264b0f3db444b867a71");

export const ZERO_HOOKS: Address = NATIVE_ETH;

/** 10 bps, charged only on the swapped leg of a deposit. */
export const BASE_SWAP_FEE_BPS = 10;
