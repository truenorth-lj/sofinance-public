import { vi } from "vitest";

const chain = vi.hoisted(() => ({ connection: undefined as unknown }));

vi.mock("server-only", () => ({}));
vi.mock("@sofinance/engine/rpc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sofinance/engine/rpc")>()),
  rpcConnection: () => chain.connection,
}));
// Performance reads the position's own history (none in the capture); offline: no Jupiter prices, no token metadata.
vi.mock("@/lib/dex/orca-whirlpool/positions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/dex/orca-whirlpool/positions")>();
  return { ...actual, getOrcaPositionPerformance: (mint: string, options: Parameters<typeof actual.getOrcaPositionPerformance>[1] = {}) =>
    actual.getOrcaPositionPerformance(mint, { ...options, connection: chain.connection as never, historyStore: null, skipPricing: true,
      fetcher: (async () => Response.json([])) as typeof fetch }) };
});

import { describeDexContract } from "../__contract__/dex-contract";
import { orcaFakeConnection, orcaWhirlpoolFixtures } from "./orca-whirlpool.fixtures";
import type { DexModule } from "../registry";
import { createOrcaWhirlpoolAdapter } from "./adapter.server";
import { orcaWhirlpoolDescriptorFor } from "./descriptor";
import { orcaWhirlpoolModule } from "./module";

/**
 * Orca Whirlpool against the shared DEX contract, offline: the RPC is a fake chain over the recorded cbBTC/WBTC
 * whirlpool capture. Read-only, as where the money-ops flag is off (preview): the owner's one position is listed and its
 * performance read; every money op is unsupported. The money ops (production and development) run the same contract in
 * `orca-whirlpool.money.contract.test.ts`. fetch is blocked by the vitest setup file; these fixtures answer no HTTP.
 */
const descriptor = orcaWhirlpoolDescriptorFor(false);
const readOnlyModule: DexModule = Object.freeze({ ...orcaWhirlpoolModule, descriptor, adapter: async () => createOrcaWhirlpoolAdapter({ descriptor }) });
chain.connection = orcaFakeConnection();
describeDexContract(readOnlyModule, orcaWhirlpoolFixtures);
