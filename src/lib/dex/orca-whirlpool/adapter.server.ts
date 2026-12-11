import "@/lib/engine-host";
import "server-only";

import { rpcConnection } from "@sofinance/engine/rpc";
import { readSwapFeeConfig } from "@sofinance/engine/swap/fee";
import type { DexAdapter } from "../adapter";
import { DexUnsupportedError } from "../errors";
import { bpsFeeStrategy } from "../fees";
import { orcaWhirlpoolDescriptor } from "./descriptor";
import type { OrcaOpenDeps } from "./open.server";
import { buildOrcaReadMethods } from "./adapter-reads.server";
import { buildOrcaOpenMethods } from "./adapter-open.server";
import { buildOrcaPositionOpMethods } from "./adapter-position-ops.server";
import type { OrcaAdapterContext, OrcaWhirlpoolAdapterOptions, OrcaWhirlpoolNative } from "./adapter-shared.server";

/**
 * Orca Whirlpool adapter: My positions (the wallet's position NFTs in the curated pools, found on chain like Raydium),
 * the Performance tab, and open / add / withdraw / claim / compound / recovery (open.server.ts, manage.server.ts).
 * It reads and prepares only: nothing here signs or sends.
 * The methods live in three groups: position reads (adapter-reads.server.ts), opening (adapter-open.server.ts)
 * and operations on an existing position (adapter-position-ops.server.ts); the types, error guard and key parsing
 * they share are in adapter-shared.server.ts.
 */
export function createOrcaWhirlpoolAdapter(options: OrcaWhirlpoolAdapterOptions = {}): DexAdapter<OrcaWhirlpoolNative> {
  const descriptor = options.descriptor ?? orcaWhirlpoolDescriptor;
  const connectionOf = () => (options.connection ?? rpcConnection)();
  const fees = bpsFeeStrategy(options.feePolicy ?? descriptor.meta.feePolicy);
  /** Money ops follow the descriptor: read-only (production until LJ signs off) refuses before any read. */
  const allowed = (capability: { supported: boolean }) => (capability.supported ? Promise.resolve() : Promise.reject(new DexUnsupportedError()));
  const caps = descriptor.capabilities;
  const deps = (): OrcaOpenDeps => ({ connection: connectionOf(), fees, feeConfig: options.feeConfig ?? readSwapFeeConfig });
  const context: OrcaAdapterContext = { options, descriptor, fees, connectionOf, allowed, caps, deps };

  return Object.freeze({
    descriptor,
    fees,
    ...buildOrcaReadMethods(context),
    ...buildOrcaOpenMethods(context),
    ...buildOrcaPositionOpMethods(context),
  } satisfies DexAdapter<OrcaWhirlpoolNative>);
}
