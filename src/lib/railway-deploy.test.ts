import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BASE_APR_ONLY_CRON, RWA_REFRESH_CRON } from "./rwa-freshness";

/** Keeps the Railway Dockerfiles, the deploy doc and the code in step (docs/deploy/railway.md). */
const read = (path: string) => readFileSync(resolve(path), "utf8");
const webDockerfile = read("railway/web.Dockerfile");
const cronDockerfile = read("railway/rwa-refresh-cron.Dockerfile");
const doc = read("docs/deploy/railway.md");
const dbReadme = read("db/README.md");

const buildArgs = new Set([...webDockerfile.matchAll(/^ARG ([A-Z0-9_]+)$/gm)].map((m) => m[1]!));
/** Inlined from VERCEL_ENV in next.config.ts / local screenshot builds only — never set by hand. */
const DERIVED_OR_LOCAL_PUBLIC = new Set(["NEXT_PUBLIC_SOFI_DEPLOY_ENV", "NEXT_PUBLIC_SOFI_BUILD_ID", "NEXT_PUBLIC_CELEBRATION_PREVIEW"]);

function appSources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return appSources(path);
    return /\.(?:ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Doc table rows `| \`NAME\` | build | ...` → name → build column. */
function documentedEnv(): Map<string, string> {
  const rows = [...doc.matchAll(/^\| `([A-Z0-9_]+)` \| ([^|]*) \|/gm)];
  return new Map(rows.map((m) => [m[1]!, m[2]!.trim()]));
}

describe("railway/web.Dockerfile", () => {
  it("declares every NEXT_PUBLIC_* the app reads as a build ARG (Railway only passes declared ARGs to the build)", () => {
    const sources = [...appSources(resolve("src")), resolve("next.config.ts")].map((p) => readFileSync(p, "utf8")).join("\n");
    const publicNames = new Set([...sources.matchAll(/process\.env(?:\.|\[")(NEXT_PUBLIC_[A-Z0-9_]+)/g)].map((m) => m[1]!));
    const missing = [...publicNames].filter((name) => !DERIVED_OR_LOCAL_PUBLIC.has(name) && !buildArgs.has(name));
    expect(missing).toEqual([]);
  });

  it("documents every build ARG in the env checklist, and marks public/sentry ones as build-time", () => {
    const documented = documentedEnv();
    const builtInRailway = new Set(["RAILWAY_GIT_COMMIT_SHA"]);
    for (const name of buildArgs) {
      if (builtInRailway.has(name)) continue;
      expect(documented.has(name), `${name} missing from docs/deploy/railway.md`).toBe(true);
      if (name.startsWith("NEXT_PUBLIC_")) expect(documented.get(name)).toBe("public");
      if (name.startsWith("SENTRY_") && name !== "SENTRY_DSN") expect(documented.get(name)).toBe("sentry");
    }
  });

  it("passes no server value into the build: only NEXT_PUBLIC_* and the Sentry release names (Railway has no secret mounts)", () => {
    const allowed = new Set(["SENTRY_ORG", "SENTRY_PROJECT", "RAILWAY_GIT_COMMIT_SHA"]);
    expect([...buildArgs].filter((name) => !name.startsWith("NEXT_PUBLIC_") && !allowed.has(name))).toEqual([]);
  });

  it("does not pass Railway-only runtime switches into the build", () => {
    for (const name of ["PORT", "RAILWAY_PROJECT_ID", "SOFINANCE_TRUST_CLOUDFLARE_HEADERS", "VERCEL", "VERCEL_ENV", "VERCEL_URL"])
      expect(buildArgs.has(name), name).toBe(false);
  });

  it("starts through the warm-up entry, which serves next start on 0.0.0.0:$PORT", () => {
    expect(webDockerfile).toContain('CMD ["node", "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/railway-web-start.ts"]');
    const entry = read("scripts/railway-web-start.ts");
    expect(entry).toContain('spawn("node_modules/.bin/next", ["start", "--hostname", "0.0.0.0", "--port", port]');
    expect(entry).toContain('const port = process.env.PORT || "8080";');
    // Migrations are a pre-deploy step, not process startup (db/README.md).
    expect(entry).not.toContain("rwa-migrate");
    expect(entry).not.toContain("railway-predeploy");
    // Node type stripping cannot resolve `@/` aliases: the entry imports node builtins, the dependency-free warm-up and IndexNow modules, and the shared sitemap writer.
    expect([...entry.matchAll(/from "([^"]+)"/g)].map((m) => m[1])).toEqual([
      "node:child_process",
      "../src/lib/indexnow-ping.ts",
      "../src/lib/isr-warmup.ts",
      "./write-public-sitemaps.mjs",
    ]);
    expect(entry).toContain("refreshPublicSitemapsFromLive");
    expect(entry.indexOf("refreshPublicSitemapsFromLive({")).toBeLessThan(entry.indexOf("pingIndexNowAfterDeploy({"));
    expect(entry.indexOf("runIsrWarmup({")).toBeLessThan(entry.indexOf("refreshPublicSitemapsFromLive({"));
    expect(entry).toContain("pingIndexNowAfterDeploy");
    expect(entry).toContain("indexnow failed: unexpected error");
    expect(entry).not.toContain("plain-crawler-proxy");
    expect(webDockerfile).toContain("COPY --from=build --chown=node:node /app /app");
    expect(webDockerfile).toContain("USER node");
  });

  it("the documented healthcheck route exists", () => {
    expect(doc).toContain("| Healthcheck path | `/api/health`");
    expect(existsSync(resolve("src/app/api/health/route.ts"))).toBe(true);
  });
});

describe("railway/rwa-refresh-cron.Dockerfile", () => {
  it("documents the same schedule as RWA_REFRESH_CRON (and vercel.json)", () => {
    const documented = /\| Cron schedule \| `([^`]+)`/.exec(doc)?.[1];
    expect(documented).toBe(RWA_REFRESH_CRON);
    expect(cronDockerfile).toContain(`"${RWA_REFRESH_CRON}" UTC`);
    expect([...doc.matchAll(/\| Cron schedule \| `([^`]+)`/g)].map((match) => match[1])).toEqual([
      RWA_REFRESH_CRON, BASE_APR_ONLY_CRON,
    ]);
    expect(doc).toContain("?job=base-apr");
    expect(doc).toContain("rwa-base-apr-cron");
  });

  it("copies everything the dependency-free entry needs", () => {
    const entry = read("scripts/rwa-refresh-cron.ts");
    const trigger = read("src/lib/rwa-refresh-trigger.ts");
    expect([...entry.matchAll(/from "([^"]+)"/g)].map((m) => m[1])).toEqual(["../src/lib/rwa-refresh-trigger.ts"]);
    expect(trigger).not.toMatch(/^\s*import\s/m);
    expect(cronDockerfile).toContain("COPY src/lib/rwa-refresh-trigger.ts ./src/lib/rwa-refresh-trigger.ts");
    expect(cronDockerfile).toContain("COPY scripts/rwa-refresh-cron.ts ./scripts/rwa-refresh-cron.ts");
  });

  it("copies the shared pre-deploy script and not the migrator", () => {
    const copies = [...cronDockerfile.matchAll(/^COPY (\S+)/gm)].map((match) => match[1]);
    expect(copies).toContain("scripts/railway-predeploy.mjs");
    expect(copies).not.toContain("scripts/rwa-migrate.ts");
    expect(copies.join("\n")).not.toMatch(/drizzle/);
    expect(doc).toContain("`scripts/railway-predeploy.mjs`");
  });
});

describe("railway pre-deploy migrations", () => {
  it("documents the dashboard pre-deploy command for web", () => {
    expect(existsSync(resolve("railway.json"))).toBe(false);
    expect(doc).toContain("The Railway dashboard is the source of truth");
    expect(doc).toContain("`node scripts/railway-predeploy.mjs`, set in the Railway dashboard for service `web`");
    expect(doc).toContain("SOFINANCE_RWA_REFRESH_INTERNAL_URL");
    expect(doc).toContain("http://${{web.RAILWAY_PRIVATE_DOMAIN}}:8080/api/internal/rwa-refresh");
    expect(doc).toContain("SOFINANCE_RWA_MIGRATION_DATABASE_URL");
    expect(doc).toContain("${{Postgres.DATABASE_URL}}");
    expect(doc).toContain("rwa-migrate: skipped");
    expect(dbReadme).toContain("node scripts/railway-predeploy.mjs");
    expect(dbReadme).not.toMatch(/not applied by the build or the cron: run `pnpm db:migrate`/);
  });

  it("does not ship SQL that cannot run inside the migrator's one transaction", () => {
    const sql = readdirSync(resolve("drizzle")).filter((name) => name.endsWith(".sql")).map((name) => read(join("drizzle", name))).join("\n");
    expect(sql).not.toMatch(/\bCONCURRENTLY\b/);
    expect(doc).toContain("CONCURRENTLY");
    expect(dbReadme).toContain("one transaction");
  });

  it("keeps the migrator and SQL in the web image build context", () => {
    const ignored = new Set(read(".dockerignore").split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#")));
    for (const path of ["drizzle", "scripts", "scripts/rwa-migrate.ts", "scripts/railway-predeploy.mjs"])
      expect(ignored.has(path), path).toBe(false);
    expect(webDockerfile).toContain("COPY . .");
    expect(existsSync(resolve("drizzle/0006_base-pool-apr.sql"))).toBe(true);
  });

  it("skips when this image has no migrator, without reading a database URL", () => {
    const root = mkdtempSync(join(tmpdir(), "rwa-predeploy-"));
    mkdirSync(join(root, "scripts"));
    writeFileSync(join(root, "scripts", "railway-predeploy.mjs"), read("scripts/railway-predeploy.mjs"));
    const result = spawnSync(process.execPath, ["scripts/railway-predeploy.mjs"], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, SOFINANCE_RWA_MIGRATION_DATABASE_URL: "postgres://sofinance:secret@db.invalid/sofinance" },
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("rwa-migrate: skipped (this image does not carry migrations)");
    expect(`${result.stdout}${result.stderr}`).not.toContain("secret");
  });
});
