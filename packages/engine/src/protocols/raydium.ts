import { CLMM_PROGRAM_ID } from "@raydium-io/raydium-sdk-v2";
import { buildAndSimulateCompound, compileCompoundTransaction } from "./raydium/flows/compound-atomic";
import { buildPositionExitInstructions } from "./raydium/flows/lp-exit-instructions";
import { buildAndSimulateOpenPosition } from "./raydium/flows/open-atomic";
import { getOpenPositionQuoteBundle } from "./raydium/flows/open-quote";
import { estimateOpenPositionRent } from "./raydium/flows/open-rent";
import { readOpenPoolState } from "./raydium/flows/open-state";
import { readSelectedPositionState } from "./raydium/flows/selected-state";
import { compoundProtocolInstructions } from "../swap/receipt";
import { discoverWallet } from "./raydium/flows/wallet-discovery";
import { readRaydiumPositionAccounts, readRaydiumUncollectedFees } from "./raydium/position-snapshot";
import type { ClmmProtocolAdapter } from "./types";

/**
 * Raydium CLMM behind the protocol-adapter contract. Every member resolves to
 * the existing builder itself (not a wrapper), so routing through the adapter
 * is byte-for-byte identical to calling the builders directly. Members are
 * read lazily through getters so that importing the registry never touches a
 * builder a caller does not use (keeps partial module mocks in tests valid).
 */
export const raydiumClmmAdapter: ClmmProtocolAdapter = Object.freeze({
  id: "raydium-clmm",
  label: "Raydium CLMM",
  get programId() { return CLMM_PROGRAM_ID; },
  get readOpenPoolState() { return readOpenPoolState; },
  get estimateOpenPositionRent() { return estimateOpenPositionRent; },
  get getOpenPositionQuoteBundle() { return getOpenPositionQuoteBundle; },
  get buildAndSimulateOpenPosition() { return buildAndSimulateOpenPosition; },
  get readPositionState() { return readSelectedPositionState; },
  get buildAndSimulateCompound() { return buildAndSimulateCompound; },
  get compileCompoundTransaction() { return compileCompoundTransaction; },
  get buildPositionExitInstructions() { return buildPositionExitInstructions; },
  get discoverWallet() { return discoverWallet; },
  get protocolInstructions() { return compoundProtocolInstructions; },
  get readPositionAccounts() { return readRaydiumPositionAccounts; },
  get readUncollectedFees() { return readRaydiumUncollectedFees; },
} satisfies ClmmProtocolAdapter);
