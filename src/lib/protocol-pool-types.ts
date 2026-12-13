/** Runtime-free DTO facade; protocol readers own the HTTP field types. */
import type { BasePairsResult } from "./base-clmm/listing";
import type { ByrealPairsResult } from "./dex/byreal-clmm/pairs-types";
import type { ByrealRangeAprPayload } from "./dex/byreal-clmm/range-apr.server";
import type { OrcaPairsResult } from "./dex/orca-whirlpool/pairs";
import type { MeteoraPairsResult } from "./dex/meteora-dlmm/pairs";
import type { RhcUniv4PoolsResult } from "./dex/uniswap-v4-rhc/pools";
import type { OrcaRangeAprPayload } from "./dex/orca-whirlpool/range-apr";
import type { MeteoraRangeAprPayload } from "./dex/meteora-dlmm/range-apr";
import type { getRhcAprSnapshot } from "./dex/uniswap-v4-rhc/snapshot";
export type ProtocolPoolListing = OrcaPairsResult | MeteoraPairsResult | RhcUniv4PoolsResult | ByrealPairsResult | BasePairsResult;
export type ProtocolPoolRangeApr = OrcaRangeAprPayload | ByrealRangeAprPayload | MeteoraRangeAprPayload | Awaited<ReturnType<typeof getRhcAprSnapshot>> | import("./range-apr/types").PoolRangeAprPayload;
