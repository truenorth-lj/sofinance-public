import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { INDEXNOW_KEY, INDEXNOW_KEY_PATH } from "./indexnow";
import { pingIndexNowAfterDeploy, type IndexNowPingDeps } from "./indexnow-ping";

const BASE = "http://127.0.0.1:8080";
const PROD = { railwayProjectId: "proj", appUrl: "https://sofinancelab.xyz" };

function fakeFetch(answers: Record<string, { status: number; body?: string }>) {
  const calls: { url: string; method: string; body: string | null }[] = [];
  const fetchImpl = (async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, method: init?.method ?? "GET", body: typeof init?.body === "string" ? init.body : null });
    const answer = answers[url] ?? answers[new URL(url).pathname] ?? { status: 404 };
    return new Response(answer.body ?? "", { status: answer.status });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

function deps(
  fetchImpl: typeof fetch,
  env: { railwayProjectId?: string; appUrl?: string } = PROD,
): IndexNowPingDeps & { lines: string[] } {
  const lines: string[] = [];
  return { baseUrl: BASE, fetchImpl, ...env, log: (line) => lines.push(line), lines };
}

describe("pingIndexNowAfterDeploy", () => {
  it("POSTs sitemap URLs to IndexNow on a Railway production deploy", async () => {
    const server = fakeFetch({
      [INDEXNOW_KEY_PATH]: { status: 200, body: `${INDEXNOW_KEY}\n` },
      "/sitemap.xml": {
        status: 200,
        body: "<urlset><url><loc>https://sofinancelab.xyz/</loc></url><url><loc>https://sofinancelab.xyz/pools</loc></url></urlset>",
      },
      "https://api.indexnow.org/indexnow": { status: 200 },
    });
    const run = deps(server.fetchImpl);
    expect(await pingIndexNowAfterDeploy(run)).toBe("pinged");
    const post = server.calls.find((call) => call.method === "POST");
    expect(post?.url).toBe("https://api.indexnow.org/indexnow");
    const payload = JSON.parse(post?.body ?? "{}") as { host: string; key: string; keyLocation: string; urlList: string[] };
    expect(payload.host).toBe("sofinancelab.xyz");
    expect(payload.key).toBe(INDEXNOW_KEY);
    expect(payload.keyLocation).toBe(`https://sofinancelab.xyz${INDEXNOW_KEY_PATH}`);
    expect(payload.urlList).toEqual(expect.arrayContaining([
      "https://sofinancelab.xyz/sitemap.xml",
      "https://sofinancelab.xyz/sitemap-index.xml",
      "https://sofinancelab.xyz/sitemap-0.xml",
      "https://sofinancelab.xyz/",
      "https://sofinancelab.xyz/pools",
    ]));
    expect(run.lines.join("\n")).toContain("indexnow pinged");
  });

  it("skips outside Railway production and never throws when IndexNow fails", async () => {
    const skipped = deps(fakeFetch({}).fetchImpl, {});
    expect(await pingIndexNowAfterDeploy(skipped)).toBe("skipped");

    const failing = fakeFetch({
      [INDEXNOW_KEY_PATH]: { status: 200, body: INDEXNOW_KEY },
      "/sitemap.xml": { status: 200, body: "<urlset><url><loc>https://sofinancelab.xyz/</loc></url></urlset>" },
      "https://api.indexnow.org/indexnow": { status: 500 },
    });
    const run = deps(failing.fetchImpl);
    expect(await pingIndexNowAfterDeploy(run)).toBe("failed");
    expect(run.lines.join("\n")).toContain("indexnow failed");
  });

  it("keeps the committed key file, ping module, and Railway entry in step", () => {
    expect(readFileSync(resolve(`public${INDEXNOW_KEY_PATH}`), "utf8").trim()).toBe(INDEXNOW_KEY);
    expect(readFileSync(resolve("src/lib/indexnow-ping.ts"), "utf8")).toContain(INDEXNOW_KEY);
    expect(readFileSync(resolve("src/lib/indexnow-ping.ts"), "utf8")).not.toMatch(/^\s*import\s/m);
    expect(readFileSync(resolve("scripts/railway-web-start.ts"), "utf8")).toContain("pingIndexNowAfterDeploy");
    expect(readFileSync(resolve("docs/deploy/railway.md"), "utf8")).toContain("src/lib/indexnow-ping.ts");
  });
});
