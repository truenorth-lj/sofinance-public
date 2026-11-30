import { vi } from "vitest";

const chain = vi.hoisted(() => ({ connection: undefined as unknown }));

vi.mock("server-only", () => ({}));
vi.mock("@sofinance/engine/rpc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sofinance/engine/rpc")>()),
  rpcConnection: () => chain.connection,
}));
// Performance reads the position's own history (none in the capture); offline: no Jupiter prices, no token metadata.
vi.mock("@/lib/orca-positions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/orca-positions")>();
  return { ...actual, getOrcaPositionPerformance: (mint: string, options: Parameters<typeof actual.getOrcaPositionPerformance>[1] = {}) =>
    actual.getOrcaPositionPerformance(mint, { ...options, connection: chain.connection as never, skipPricing: true,
      fetcher: (async () => Response.json([])) as typeof fetch }) };
});

import { describeDexContract } from "../__contract__/dex-contract";
import { orcaFakeConnection, orcaWhirlpoolFixtures } from "./orca-whirlpool.fixtures";
import { orcaWhirlpoolModule } from "./module";

/**
 * Orca Whirlpool against the shared DEX contract, offline: the RPC is a fake chain over the recorded cbBTC/WBTC
 * whirlpool capture. Read-only: the owner's one position is listed and its performance read; every money op is
 * unsupported. fetch is blocked by the vitest setup file; these fixtures answer no HTTP.
 */
chain.connection = orcaFakeConnection();
describeDexContract(orcaWhirlpoolModule, orcaWhirlpoolFixtures);
