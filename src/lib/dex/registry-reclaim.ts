import type { TransactionInstruction } from "@solana/web3.js";
import type { PublicKey } from "@solana/web3.js";
import type { ReclaimPositionItem } from "@/lib/reclaim-rent/model";
import { DexUnsupportedError } from "./errors";
import type { DexRegistry } from "./registry";
import type { DexModuleLookup } from "./registry-lookup";
import type { EmptyPositionsInput, EmptyPositionsResult } from "./reclaim-types";

/** Reclaim rent: every venue that can list its empty positions, and the close instruction for one. */
export function buildReclaimRegistry(lookup: DexModuleLookup): Pick<DexRegistry, "findEmptyPositions" | "closeEmptyPosition"> {
  return {
    /** Each venue is read on its own: one that fails marks the scan incomplete and never hides the others' positions. */
    async findEmptyPositions(input: EmptyPositionsInput): Promise<EmptyPositionsResult> {
      const results = await Promise.all(lookup.modules.flatMap((entry) => entry.emptyPositions ? [entry.emptyPositions.findEmpty(input).catch((): EmptyPositionsResult => ({ items: [], incomplete: true }))] : []));
      return { items: results.flatMap((result) => result.items), incomplete: results.some((result) => result.incomplete) };
    },
    async closeEmptyPosition(wallet: PublicKey, item: ReclaimPositionItem): Promise<TransactionInstruction> {
      const binding = lookup.module(item.dex)?.emptyPositions;
      if (!binding) throw new DexUnsupportedError();
      return binding.closeInstruction(wallet, item);
    },
  };
}
