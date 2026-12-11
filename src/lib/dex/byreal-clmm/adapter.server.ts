import "@/lib/engine-host";
import "server-only";

import { rpcConnection } from "@sofinance/engine/rpc";
import { readSwapFeeConfig } from "@sofinance/engine/swap/fee";
import type { DexAdapter } from "../adapter";
import { DexUnsupportedError } from "../errors";
import { bpsFeeStrategy } from "../fees";
import { byrealClmmDescriptor } from "./descriptor";
import type { ByrealOpenDeps } from "./open.server";
import { buildByrealReadMethods } from "./adapter-reads.server";
import { buildByrealOpenMethods } from "./adapter-open.server";
import { buildByrealPositionOpMethods } from "./adapter-position-ops.server";
import type { ByrealAdapterContext, ByrealAdapterOptions, ByrealClmmNative } from "./adapter-shared.server";

/**
 * Byreal CLMM adapter. The methods live in three groups: position reads (adapter-reads.server.ts), opening
 * (adapter-open.server.ts) and operations on an existing position (adapter-position-ops.server.ts); the types,
 * error guard and key parsing they share are in adapter-shared.server.ts. It reads and prepares only: nothing here
 * signs or sends.
 */
export function createByrealClmmAdapter(options: ByrealAdapterOptions = {}): DexAdapter<ByrealClmmNative> {
  const descriptor = options.descriptor ?? byrealClmmDescriptor;
  const connectionOf = () => (options.connection ?? rpcConnection)();
  const fees = bpsFeeStrategy(options.feePolicy ?? descriptor.meta.feePolicy);
  const allowed = (capability: { supported: boolean }) => (capability.supported ? Promise.resolve() : Promise.reject(new DexUnsupportedError()));
  const caps = descriptor.capabilities;
  const deps = (): ByrealOpenDeps => ({ connection: connectionOf(), fees, feeConfig: options.feeConfig ?? readSwapFeeConfig });
  const context: ByrealAdapterContext = { options, descriptor, fees, connectionOf, allowed, caps, deps };

  return Object.freeze({
    descriptor,
    fees,
    ...buildByrealReadMethods(context),
    ...buildByrealOpenMethods(context),
    ...buildByrealPositionOpMethods(context),
  } satisfies DexAdapter<ByrealClmmNative>);
}
