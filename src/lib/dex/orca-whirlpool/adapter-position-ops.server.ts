import "server-only";

import type { PositionKey } from "@/lib/unified-positions/model";
import type { DexAdapter, DexDepositInput, StepContext, StepResult, WithdrawRequest } from "../adapter";
import { DexError, DexUnsupportedError } from "../errors";
import { buildOrcaCloseRefund } from "./open.server";
import { buildOrcaAdd, buildOrcaClaim, buildOrcaCompound, buildOrcaWithdraw } from "./manage.server";
import { createdList, guarded, nativeIdOf, type OrcaAdapterContext, type OrcaWhirlpoolNative } from "./adapter-shared.server";

// Operations on an existing Orca position, one wallet step each: add, withdraw, claim, compound
// and closing an empty position.

function singleStep(context: StepContext, what: string) {
  if (context.step !== 1) throw new DexError("INVALID_REQUEST", `${what} is a single step; step ${context.step} does not exist.`);
}

const solText = (lamports: bigint) => (Number(lamports) / 1e9).toFixed(4);

export function buildOrcaPositionOpMethods({ allowed, caps, deps }: OrcaAdapterContext): Pick<DexAdapter<OrcaWhirlpoolNative>, "previewWithdraw" | "prepareAdd" | "prepareWithdraw" | "prepareClaim" | "prepareCompound" | "prepareRecovery"> {
  return {
    previewWithdraw: () => Promise.reject(new DexUnsupportedError()),
    prepareAdd: (key: PositionKey, owner: string, input: DexDepositInput, context: StepContext) => allowed(caps.deposit).then(() => guarded(async (): Promise<StepResult> => {
      singleStep(context, "Adding to an Orca position");
      const positionMint = nativeIdOf(key);
      const { createdTokenAccounts, ...built } = await buildOrcaAdd(deps(), positionMint, owner, input);
      return { step: 1, of: 1, label: "Add to the position", done: true, prepared: { kind: "solana-tx", ...built, positionMint }, ...createdList(createdTokenAccounts) };
    })),
    prepareWithdraw: (key: PositionKey, owner: string, request: WithdrawRequest, context: StepContext) => allowed(caps.withdraw).then(() => guarded(async (): Promise<StepResult> => {
      singleStep(context, "An Orca withdraw");
      const positionMint = nativeIdOf(key);
      const built = await buildOrcaWithdraw(deps(), positionMint, owner, request);
      const label = built.full
        ? `Withdraw everything, claim fees and close the position. Its rent (about ${solText(built.rentRefundLamports)} SOL) comes back to your wallet.`
        : `Withdraw ${(built.bps / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}% of the position. Unclaimed fees stay in the position.`;
      return {
        step: 1, of: 1, label, done: true, ...createdList(built.createdTokenAccounts),
        prepared: { kind: "solana-tx", transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight, positionMint },
      };
    })),
    prepareClaim: (key: PositionKey, owner: string, context: StepContext) => allowed(caps.claim).then(() => guarded(async (): Promise<StepResult> => {
      singleStep(context, "An Orca fee claim");
      const positionMint = nativeIdOf(key);
      const { createdTokenAccounts, ...built } = await buildOrcaClaim(deps(), positionMint, owner);
      return { step: 1, of: 1, label: "Claim unclaimed fees to your wallet", done: true, prepared: { kind: "solana-tx", ...built, positionMint }, ...createdList(createdTokenAccounts) };
    })),
    prepareCompound: (key: PositionKey, owner: string, context: StepContext) => allowed(caps.compound).then(() => guarded(async (): Promise<StepResult> => {
      singleStep(context, "An Orca compound");
      const positionMint = nativeIdOf(key);
      const built = await buildOrcaCompound(deps(), positionMint, owner);
      const label = built.swap
        ? "Claim the position's fees, swap part of them so they match the range, and add them back into it."
        : "Claim the position's fees and add them back into it.";
      return {
        step: 1, of: 1, label, done: true, walletLamports: built.walletLamports.toString(), ...createdList(built.createdTokenAccounts),
        prepared: { kind: "solana-tx", transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight, positionMint },
      };
    })),
    prepareRecovery: (key: PositionKey, owner: string, context: StepContext) => allowed(caps.open).then(() => guarded(async (): Promise<StepResult> => {
      if (context.step !== 1) throw new DexError("INVALID_REQUEST", "Closing an empty Orca position is a single step.");
      const positionMint = nativeIdOf(key);
      const built = await buildOrcaCloseRefund(deps(), positionMint, owner);
      return {
        step: 1, of: 1, label: "Close the empty position and get its rent back", done: true,
        prepared: { kind: "solana-tx", transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight, positionMint },
      };
    })),
  };
}
