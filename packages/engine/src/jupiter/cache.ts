import { createCacheScope, type RpcCacheStore } from "../rpc/cache";

const jupiterScope = createCacheScope();

export function getJupiterCache(): RpcCacheStore {
  return jupiterScope.get();
}

export function setJupiterCache(next: RpcCacheStore | null): void {
  jupiterScope.set(next);
}

export function resetJupiterCache(): void {
  jupiterScope.reset();
}

export function withJupiterCache<T>(
  key: string | null,
  ttlMs: number | null,
  run: () => Promise<T>,
): Promise<{ value: T; cacheHit: boolean }> {
  return jupiterScope.run(key, ttlMs, run);
}

export function quoteCacheKey(input: {
  inputMint: string;
  outputMint: string;
  amount: string;
  slippageBps: number;
  maxAccounts?: number;
  onlyDirectRoutes?: boolean;
}): string {
  return [
    "quote",
    input.inputMint,
    input.outputMint,
    input.amount,
    String(input.slippageBps),
    input.maxAccounts ?? "",
    input.onlyDirectRoutes ? "1" : "0",
  ].join(":");
}
