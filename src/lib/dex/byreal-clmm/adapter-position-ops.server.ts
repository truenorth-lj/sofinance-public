import "@/lib/engine-host";
import "server-only";

import { SLIPPAGE_BPS } from "@sofinance/engine/ids";
import type { PositionKey } from "@/lib/unified-positions/model";
import type { DexAdapter, DexDepositInput, StepContext, StepResult, WithdrawRequest } from "../adapter";
import { DexError, DexUnsupportedError } from "../errors";
import { buildByrealCloseRefund, planByrealDeposit, readByrealPool, readOwnedByrealPosition } from "./open.server";
import { buildByrealAdd, buildByrealWithdraw } from "./manage.server";
import { buildByrealClaim, buildByrealCompound } from "./harvest.server";
import { createdList, guarded, nativeIdOf, type ByrealAdapterContext, type ByrealClmmNative } from "./adapter-shared.server";

// Operations on an existing Byreal position, one wallet step each: add, withdraw, claim, compound
// and closing an empty position.

const solText = (lamports: bigint) => (Number(lamports) / 1e9).toFixed(4);

export function buildByrealPositionOpMethods({ allowed, caps, deps }: ByrealAdapterContext): Pick<DexAdapter<ByrealClmmNative>, "previewWithdraw" | "quoteAdd" | "prepareAdd" | "prepareWithdraw" | "prepareClaim" | "prepareCompound" | "prepareRecovery"> {
  return {
    previewWithdraw: () => Promise.reject(new DexUnsupportedError()),
    quoteAdd: (key: PositionKey, owner: string, input: DexDepositInput) => allowed(caps.deposit).then(() => guarded(async () => {
      const mint = nativeIdOf(key);
      const d = deps();
      const owned = await readOwnedByrealPosition(d.connection, mint, owner, null);
      const pool = await readByrealPool(d, owned.position.poolId);
      await planByrealDeposit(d, { owner, input, slippageBps: SLIPPAGE_BPS }, pool, { tickLower: owned.position.tickLower, tickUpper: owned.position.tickUpper }, "add");
      return {};
    })),
    prepareAdd: (key: PositionKey, owner: string, input: DexDepositInput, context: StepContext) => allowed(caps.deposit).then(() => guarded(async (): Promise<StepResult> => {
      if (context.step !== 1) throw new DexError("INVALID_REQUEST", "Adding to a Byreal position is a single step.");
      const { createdTokenAccounts, ...built } = await buildByrealAdd(deps(), nativeIdOf(key), owner, input);
      return { step: 1, of: 1, label: "Add to the position", done: true, prepared: { kind: "solana-tx", ...built, positionMint: nativeIdOf(key) }, ...createdList(createdTokenAccounts) };
    })),
    prepareWithdraw: (key: PositionKey, owner: string, request: WithdrawRequest, context: StepContext) => allowed(caps.withdraw).then(() => guarded(async (): Promise<StepResult> => {
      if (context.step !== 1) throw new DexError("INVALID_REQUEST", "A Byreal withdraw is a single step.");
      const built = await buildByrealWithdraw(deps(), nativeIdOf(key), owner, request);
      const label = built.full
        ? `Withdraw everything and close the position. Accrued pool fees are sent with the tokens. Its rent (about ${solText(built.rentRefundLamports)} SOL) comes back to your wallet.`
        : `Withdraw ${(built.bps / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}% of the position. Accrued pool fees are sent to your wallet with the tokens.`;
      return { step: 1, of: 1, label, done: true, ...createdList(built.createdTokenAccounts), prepared: { kind: "solana-tx", transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight, positionMint: nativeIdOf(key) } };
    })),
    prepareClaim: (key: PositionKey, owner: string, context: StepContext) => allowed(caps.claim).then(() => guarded(async (): Promise<StepResult> => {
      if (context.step !== 1) throw new DexError("INVALID_REQUEST", "A Byreal claim is a single step.");
      const positionMint = nativeIdOf(key);
      const { createdTokenAccounts, ...built } = await buildByrealClaim(deps(), positionMint, owner);
      return { step: 1, of: 1, label: "Claim unclaimed fees to your wallet", done: true, prepared: { kind: "solana-tx", ...built, positionMint }, ...createdList(createdTokenAccounts) };
    })),
    prepareCompound: (key: PositionKey, owner: string, context: StepContext) => allowed(caps.compound).then(() => guarded(async (): Promise<StepResult> => {
      if (context.step !== 1) throw new DexError("INVALID_REQUEST", "A Byreal compound is a single step.");
      const positionMint = nativeIdOf(key);
      const built = await buildByrealCompound(deps(), positionMint, owner);
      const label = built.swap
        ? "Claim the position's fees, swap part of them so they match the range, and add them back into it."
        : "Claim the position's fees and add them back into it.";
      return {
        step: 1, of: 1, label, done: true, walletLamports: built.walletLamports.toString(), ...createdList(built.createdTokenAccounts),
        prepared: { kind: "solana-tx", transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight, positionMint },
      };
    })),
    prepareRecovery: (key: PositionKey, owner: string, context: StepContext) => allowed(caps.open).then(() => guarded(async (): Promise<StepResult> => {
      if (context.step !== 1) throw new DexError("INVALID_REQUEST", "Closing an empty Byreal position is a single step.");
      const built = await buildByrealCloseRefund(deps(), nativeIdOf(key), owner);
      return { step: 1, of: 1, label: "Close the empty position and get its rent back", done: true, prepared: { kind: "solana-tx", ...built, positionMint: nativeIdOf(key) } };
    })),
  };
}
