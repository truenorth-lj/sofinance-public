import { useEffect, useState } from "react";
import { dexDescriptors, fetchOpenRanges, type OpenRanges } from "@/lib/dex/client";
import type { UnifiedPool } from "@/lib/unified-pools/model";
import type { PoolRangeAprPayload } from "@/lib/range-apr/types";
import { loadPoolRangeApr, type RangeAprProtocol } from "../../range-apr/pool-range-apr-client";
import { EMPTY_POOL_PREVIEW, type PoolPreviewParams } from "@/lib/pool-preview-params";
import { RegistryOpenModal } from "../registry-open-modal";

/** The registry open dialog with its pool's preset ranges (the same range APR payload the cards read). */
export function RegistryOpenDialog({ pool, rwaList, preview = EMPTY_POOL_PREVIEW, onClose }: { pool: UnifiedPool; rwaList: boolean; preview?: PoolPreviewParams; onClose: () => void }) {
  const descriptor = dexDescriptors.descriptorFor(pool.protocol);
  const [ranges, setRanges] = useState<OpenRanges | Error | null>(null);
  const [apr, setApr] = useState<PoolRangeAprPayload | Error | null>(null);
  const dexId = descriptor?.id ?? "";
  useEffect(() => {
    if (!dexId) return;
    let live = true;
    const fail = (fallback: string) => (error: unknown) => (error instanceof Error ? error : new Error(fallback));
    // Ranges come from the server's own calculation (on-chain only); the APR feed is optional and may be down.
    fetchOpenRanges(dexId, pool.poolAddress).then((value) => { if (live) setRanges(value); },
      (error: unknown) => { if (live) setRanges(fail("The server could not work out this pool's ranges.")(error)); });
    const protocol = pool.protocol as RangeAprProtocol;
    (rwaList ? loadPoolRangeApr(pool.poolAddress, protocol, { rwaList: true }) : loadPoolRangeApr(pool.poolAddress, protocol)).then(
      (payload) => { if (live) setApr(payload); },
      (error: unknown) => { if (live) setApr(fail("APR data is unavailable right now.")(error)); },
    );
    return () => { live = false; };
  }, [dexId, pool.poolAddress, pool.protocol, rwaList]);
  if (!descriptor) return null;
  return <RegistryOpenModal pool={pool} descriptor={descriptor} ranges={ranges} apr={apr} preview={preview} onClose={onClose} />;
}
