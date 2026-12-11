import "server-only";

import type { AddQuote, DexAdapter, DexDepositInput, StepContext, WithdrawRequest } from "../adapter";
import type { PositionKey } from "@/lib/unified-positions/model";
import { DexError } from "../errors";
import { buildMeteoraCloseRefund } from "./open.server";
import { buildMeteoraAdd, buildMeteoraClaim, buildMeteoraCompound, buildMeteoraWithdraw, quoteMeteoraAdd } from "./manage.server";
import { guarded, nativeIdOf, type MeteoraAdapterContext, type MeteoraDlmmNative } from "./adapter-shared.server";

// Operations on an existing Meteora position, one wallet step each: add, withdraw, claim, compound
// and closing an empty position. The builders check the decoded on-chain owner against `owner`.

function singleStep(context: StepContext, what: string) {
  if (context.step !== 1) throw new DexError("INVALID_REQUEST", `${what} is a single step; step ${context.step} does not exist.`);
}

const solText = (lamports: bigint) => (Number(lamports) / 1e9).toFixed(4);

export function buildMeteoraPositionOpMethods({ options, descriptor, deps, notYet }: MeteoraAdapterContext): Pick<DexAdapter<MeteoraDlmmNative>, "previewWithdraw" | "prepareAdd" | "quoteAdd" | "prepareWithdraw" | "prepareClaim" | "prepareCompound" | "prepareRecovery"> {
  return {
    previewWithdraw: async () => { throw notYet(descriptor.capabilities.exitPreview); },
    // Position ops (PR6): one wallet step each; the builders check the decoded on-chain owner against `owner`.
    prepareAdd: (key: PositionKey, owner: string, input: DexDepositInput, context: StepContext) => guarded(async () => {
      singleStep(context, "Adding to a Meteora position");
      const position = nativeIdOf(key);
      const built = await buildMeteoraAdd(deps(), position, owner, input);
      return { step: 1, of: 1, label: "Add to the position", done: true, prepared: { kind: "solana-tx", ...built, positionMint: position } };
    }),
    quoteAdd: (key: PositionKey, owner: string, input: DexDepositInput) => guarded((): Promise<AddQuote> => quoteMeteoraAdd(deps(), nativeIdOf(key), owner, input, options.quoteLeg, options.usdPrices)),
    prepareWithdraw: (key: PositionKey, owner: string, request: WithdrawRequest, context: StepContext) => guarded(async () => {
      singleStep(context, "A Meteora withdraw");
      const position = nativeIdOf(key);
      const built = await buildMeteoraWithdraw(deps(), position, owner, request);
      const label = built.full
        ? `Withdraw everything, claim fees and close the position. Its rent (about ${solText(built.rentRefundLamports)} SOL) comes back to your wallet.`
        : `Withdraw ${(built.bps / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}% of the position. Unclaimed fees stay in the position.`;
      return {
        step: 1, of: 1, label, done: true,
        prepared: { kind: "solana-tx", transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight, positionMint: position },
      };
    }),
    prepareClaim: (key: PositionKey, owner: string, context: StepContext) => guarded(async () => {
      singleStep(context, "A Meteora fee claim");
      const position = nativeIdOf(key);
      const built = await buildMeteoraClaim(deps(), position, owner);
      return { step: 1, of: 1, label: "Claim unclaimed fees to your wallet", done: true, prepared: { kind: "solana-tx", ...built, positionMint: position } };
    }),
    // PR8: claim + deposit the claimed fees back into the same range, one step, no swap and no fee.
    prepareCompound: (key: PositionKey, owner: string, context: StepContext) => guarded(async () => {
      singleStep(context, "A Meteora compound");
      const position = nativeIdOf(key);
      const built = await buildMeteoraCompound(deps(), position, owner);
      const leftover = built.leftoverX > 0n || built.leftoverY > 0n
        ? " The price is outside the position's range, so fees in the token it can't hold right now go to your wallet instead." : "";
      return {
        step: 1, of: 1, label: `Claim the position's fees and add them back into it. No platform fee.${leftover}`, done: true,
        walletLamports: built.walletLamports.toString(),
        ...(built.createdTokenAccounts.length
          ? { createsTokenAccounts: built.createdTokenAccounts.map((item) => ({ mint: item.mint, rentLamports: item.rentLamports.toString() })) } : {}),
        prepared: { kind: "solana-tx", transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight, positionMint: position },
      };
    }),
    prepareRecovery: (key: PositionKey, owner: string, context: StepContext) => guarded(async () => {
      if (context.step !== 1) throw new DexError("INVALID_REQUEST", "Closing an empty Meteora position is a single step.");
      const position = nativeIdOf(key);
      const built = await buildMeteoraCloseRefund(deps(), position, owner);
      return {
        step: 1, of: 1, label: "Close the empty position and get its rent back", done: true,
        prepared: { kind: "solana-tx", transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight, positionMint: position },
      };
    }),
  };
}
