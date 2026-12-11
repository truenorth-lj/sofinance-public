import "@/lib/engine-host";
import "server-only";

import { rpcConnection } from "@sofinance/engine/rpc";
import { readSwapFeeConfig } from "@sofinance/engine/swap/fee";
import type { DexAdapter } from "../adapter";
import { DexUnsupportedError } from "../errors";
import { bpsFeeStrategy } from "../fees";
import { meteoraDlmmDescriptor } from "./descriptor";
import type { MeteoraOpenDeps } from "./open.server";
import { listedMeteoraPool } from "./pools.server";
import { buildMeteoraReadMethods } from "./adapter-reads.server";
import { buildMeteoraOpenMethods } from "./adapter-open.server";
import { buildMeteoraPositionOpMethods } from "./adapter-position-ops.server";
import type { MeteoraAdapterContext, MeteoraDlmmAdapterOptions, MeteoraDlmmNative } from "./adapter-shared.server";

/**
 * Meteora DLMM adapter. The methods live in three groups: position reads (adapter-reads.server.ts), opening
 * (adapter-open.server.ts) and operations on an existing position (adapter-position-ops.server.ts); the types,
 * error guard and key parsing they share are in adapter-shared.server.ts. It reads and prepares only: nothing here
 * signs or sends.
 */
export function createMeteoraDlmmAdapter(options: MeteoraDlmmAdapterOptions = {}): DexAdapter<MeteoraDlmmNative> {
  const descriptor = meteoraDlmmDescriptor;
  const fees = bpsFeeStrategy(options.feePolicy ?? descriptor.meta.feePolicy);
  if (!["none", "swap-input-bps"].includes(fees.policy.open.kind)) throw new Error("Meteora deposits charge on the swapped input only");
  const deps = (): MeteoraOpenDeps => ({
    connection: (options.connection ?? rpcConnection)(), fees, feeConfig: options.feeConfig ?? readSwapFeeConfig, listedPool: options.listedPool ?? listedMeteoraPool,
  });
  const notYet = (capability: { supported: boolean; reason?: string }) => new DexUnsupportedError(capability.supported ? undefined : capability.reason);
  const context: MeteoraAdapterContext = { options, descriptor, fees, deps, notYet };

  return Object.freeze({
    descriptor,
    fees,
    ...buildMeteoraReadMethods(context),
    ...buildMeteoraOpenMethods(context),
    ...buildMeteoraPositionOpMethods(context),
  } satisfies DexAdapter<MeteoraDlmmNative>);
}
