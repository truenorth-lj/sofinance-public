/**
 * Post-start IndexNow ping for a Railway production deploy (`scripts/railway-web-start.ts`).
 *
 * Runs inside the Railway web entry with Node's type stripping, so it must stay dependency-free: no imports,
 * erasable TypeScript only. A failed ping only logs: it never fails the deploy or stops the server.
 *
 * IndexNow is not pinged anywhere else today (no Vercel hook, no cron). This is the production ping.
 */

const INDEXNOW_KEY = "ccbe7823cb859a455fba5bbbcf0b87cd";
const INDEXNOW_HOST = "sofinancelab.xyz";
const INDEXNOW_ORIGIN = "https://sofinancelab.xyz";
const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";
const INDEXNOW_KEY_PATH = `/${INDEXNOW_KEY}.txt`;
const MAX_URLS = 10_000;

type IndexNowPingResult = "pinged" | "skipped" | "failed";

export interface IndexNowPingDeps {
  /** Loopback base of the local server, e.g. `http://127.0.0.1:8080`. */
  readonly baseUrl: string;
  readonly log: (line: string) => void;
  readonly fetchImpl?: typeof fetch;
  readonly railwayProjectId?: string;
  readonly appUrl?: string;
}

function productionPingEnabled(railwayProjectId: string | undefined, appUrl: string | undefined): boolean {
  if (!railwayProjectId) return false;
  return (appUrl ?? "").replace(/\/$/, "") === INDEXNOW_ORIGIN;
}

function sitemapLocs(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((match) => match[1]!).filter((loc) => loc.startsWith(`${INDEXNOW_ORIGIN}/`) || loc === INDEXNOW_ORIGIN);
}

async function request(deps: IndexNowPingDeps, url: string, init?: RequestInit): Promise<Response | null> {
  try {
    return await (deps.fetchImpl ?? fetch)(url, { ...init, signal: AbortSignal.timeout(30_000) });
  } catch {
    return null;
  }
}

export async function pingIndexNowAfterDeploy(deps: IndexNowPingDeps): Promise<IndexNowPingResult> {
  const railwayProjectId = deps.railwayProjectId ?? process.env.RAILWAY_PROJECT_ID;
  const appUrl = deps.appUrl ?? process.env.NEXT_PUBLIC_APP_URL;
  if (!productionPingEnabled(railwayProjectId, appUrl)) {
    deps.log("indexnow skipped: not a Railway production deploy");
    return "skipped";
  }

  const keyFile = await request(deps, new URL(INDEXNOW_KEY_PATH, deps.baseUrl).href);
  const keyBody = keyFile?.ok ? (await keyFile.text()).trim() : "";
  if (keyBody !== INDEXNOW_KEY) {
    deps.log(`indexnow failed: key file answered ${keyFile?.status ?? "no response"}`);
    return "failed";
  }

  const sitemap = await request(deps, new URL("/sitemap.xml", deps.baseUrl).href);
  if (!sitemap?.ok) {
    deps.log(`indexnow failed: sitemap answered ${sitemap?.status ?? "no response"}`);
    return "failed";
  }
  const urlList = [...new Set([
    `${INDEXNOW_ORIGIN}/sitemap.xml`,
    `${INDEXNOW_ORIGIN}/sitemap-index.xml`,
    `${INDEXNOW_ORIGIN}/sitemap-0.xml`,
    ...sitemapLocs(await sitemap.text()),
  ])].slice(0, MAX_URLS);

  const posted = await request(deps, INDEXNOW_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({
      host: INDEXNOW_HOST,
      key: INDEXNOW_KEY,
      keyLocation: `${INDEXNOW_ORIGIN}${INDEXNOW_KEY_PATH}`,
      urlList,
    }),
  });
  if (!posted || (posted.status !== 200 && posted.status !== 202)) {
    deps.log(`indexnow failed: endpoint answered ${posted?.status ?? "no response"}`);
    return "failed";
  }
  deps.log(`indexnow pinged ${JSON.stringify({ status: posted.status, urls: urlList.length })}`);
  return "pinged";
}
