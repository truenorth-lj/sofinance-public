export function writePublicSitemapsFromUrlset(
  urlset: string,
  publicDir?: string,
): { childBytes: number; lastmod: string | null };

export function writePublicSitemaps(publicDir?: string): { childBytes: number; lastmod: string | null };

export function refreshPublicSitemapsFromLive(deps: {
  baseUrl: string;
  publicDir?: string;
  fetchImpl?: typeof fetch;
  log?: (line: string) => void;
}): Promise<"refreshed" | "skipped" | "failed">;
