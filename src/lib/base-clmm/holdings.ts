import { getAddress } from "viem";
import { readVenuePosition, scanVenuePositions, type BaseVenueId } from "@sofinance/engine/protocols/base-cl";
import type { BaseHolding } from "./holding";

/** On-chain positions for one venue. A failed read is an empty list, never a thrown error. */
export function baseHoldings(venue: BaseVenueId) {
  return {
    async listHoldings(owner: string): Promise<BaseHolding[]> {
      try {
        return await scanVenuePositions(venue, getAddress(owner));
      } catch {
        return [];
      }
    },
    async readHolding(tokenId: string): Promise<BaseHolding | null> {
      if (!/^\d+$/.test(tokenId)) return null;
      try {
        return await readVenuePosition(venue, BigInt(tokenId));
      } catch {
        return null;
      }
    },
  };
}
