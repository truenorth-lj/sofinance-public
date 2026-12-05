import type { RwaPairRow } from "@/lib/rwa-pairs";

/** Live `/api/protocol-pools?protocol=byreal-clmm` body. Not written into the RWA snapshot. */
export type ByrealPairsResult = {
  protocol: "byreal-clmm";
  readOnly: true;
  pairs: RwaPairRow[];
  fetchedAt: string;
  source: string;
  freezeRiskSource?: "onchain" | "tags" | "mixed";
};
