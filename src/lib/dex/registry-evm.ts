import type { NativeEvmLiquidity } from "./evm-liquidity";
import { DexUnsupportedError } from "./errors";
import type { DexRegistry } from "./registry";
import type { DexModuleLookup } from "./registry-lookup";

/** Native EVM position reads and liquidity (open and exit). */
export function buildEvmRegistry(lookup: DexModuleLookup): Pick<DexRegistry, "evmPositionReadPolicyFor" | "readEvmPositions" | "readEvmPositionValues" | "evmLiquiditySchemasFor" | "runEvmOpen" | "runEvmExit"> {
  return {
    evmPositionReadPolicyFor(id: string) {
      const binding = lookup.module(id)?.evmPositionReads;
      if (!binding) throw new DexUnsupportedError();
      return { parseIds: binding.parseIds, scanFailedMessage: binding.scanFailedMessage };
    },
    async readEvmPositions(id: string, wallet: `0x${string}`, options: { fresh?: boolean } = {}) {
      const binding = lookup.module(id)?.evmPositionReads;
      if (!binding?.enabled()) throw new DexUnsupportedError();
      return binding.scan(wallet, { ...options });
    },
    async readEvmPositionValues(id: string, ids: bigint[]) {
      const binding = lookup.module(id)?.evmPositionReads;
      if (!binding?.enabled()) throw new DexUnsupportedError();
      return binding.values([...ids]);
    },
    evmLiquiditySchemasFor(id: string) {
      const binding = lookup.module(id)?.evmLiquidity;
      if (!binding) throw new DexUnsupportedError();
      return binding.schemas;
    },
    async runEvmOpen(id: string, command: Parameters<NativeEvmLiquidity["open"]>[0]) {
      const binding = lookup.module(id)?.evmLiquidity;
      if (!binding?.enabled()) throw new DexUnsupportedError();
      // Retain the initiating wallet, amount, range and signed Permit2 terms across lazy loading.
      return binding.open(structuredClone(command));
    },
    async runEvmExit(id: string, command: Parameters<NativeEvmLiquidity["exit"]>[0]) {
      const binding = lookup.module(id)?.evmLiquidity;
      if (!binding?.enabled()) throw new DexUnsupportedError();
      return binding.exit(structuredClone(command));
    },
  };
}
