/**
 * One-off backfill of past daily TVL for the Base pools (NOT part of any cron, cycle or deploy).
 *
 *   collect  RPC only. Reads each pool's day-end reserves from archive state and writes a points file. No database.
 *            pnpm base-tvl:collect -- --out=/tmp/base-tvl.json [--days=8] [--pool=0x...] [--rpc=url,url]
 *   apply    Reads the points file and, for each pool, fills past days that have a volume row and no cron TVL.
 *            Default is a dry run that prints what would change. --write saves (same runtime database as the app).
 *            pnpm base-tvl:apply -- --in=/tmp/base-tvl.json [--write]
 *
 * The backfill window is 8 days (the default of --days), the complete UTC days 2026-12-06..2026-12-13 when run on
 * 2026-12-14. baseRangeApr averages every complete day that has a TVL, and the v4 WBTC/cbBTC pool grew from about
 * $27k to about $3.1M over the last 30 days, so older days would pull its average far from the current pool.
 *
 * Rerunning either step is safe: collect resumes, apply only touches days that are empty or already backfilled.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { BASE_POOLS } from "@sofinance/engine/protocols/base-cl";
import { isBackfilledDay } from "../src/lib/base-clmm/days";
import { applyPoolBackfill } from "../src/lib/base-clmm/tvl-history/apply";
import { saveBasePoolAprDaysIfUnchanged } from "../src/lib/base-clmm/apr-store";
import { readBasePoolApr } from "../src/lib/base-clmm/apr-store";
import { createArchiveClient, FREE_ARCHIVE_RPC_URLS } from "../src/lib/base-clmm/tvl-history/chain";
import {
  collectPoints, completeDayStarts, emptyPointsFile, isStoredPoint, pointsForPool, type PointsFile,
} from "../src/lib/base-clmm/tvl-history/collect";

function flag(name: string): string | undefined {
  const hit = process.argv.find((arg) => arg.startsWith(`--${name}=`));
  return hit?.slice(name.length + 3);
}
const has = (name: string) => process.argv.includes(`--${name}`);
const BACKFILL_DAYS = 8;
const day = (time: number) => new Date(time * 1000).toISOString().slice(0, 10);

async function collect() {
  const out = flag("out");
  if (!out) throw new Error("--out=<points.json> is required");
  const count = Number(flag("days") ?? BACKFILL_DAYS);
  if (!Number.isInteger(count) || count < 1 || count > 60) throw new Error("--days must be 1..60");
  const only = flag("pool")?.toLowerCase();
  const pools = BASE_POOLS.filter((pool) => !only || pool.poolId.toLowerCase() === only);
  if (!pools.length) throw new Error("No such pool");
  let file: PointsFile;
  try { file = JSON.parse(readFileSync(out, "utf8")) as PointsFile; } catch { file = emptyPointsFile(Date.now()); }
  const client = createArchiveClient(flag("rpc")?.split(",") ?? FREE_ARCHIVE_RPC_URLS);
  await collectPoints({
    client, pools, days: completeDayStarts(Date.now(), count), file, concurrency: 3,
    onProgress: (done, total, label) => { writeFileSync(out, JSON.stringify(file)); console.log(`${done}/${total} ${label}`); },
  });
  writeFileSync(out, JSON.stringify(file));
  const failed = Object.values(file.pools).flatMap((bucket) => Object.values(bucket)).filter((point) => !isStoredPoint(point)).length;
  console.log(`collect done: ${Object.keys(file.pools).length} pools, ${failed} unread points (rerun to retry)`);
}

async function apply() {
  const input = flag("in");
  if (!input) throw new Error("--in=<points.json> is required");
  const file = JSON.parse(readFileSync(input, "utf8")) as PointsFile;
  const todayStart = Math.floor(Date.now() / 1000 / 86_400) * 86_400;
  const write = has("write");
  const store = { read: readBasePoolApr, saveDaysIfUnchanged: saveBasePoolAprDaysIfUnchanged };
  let conflictsLeft = 0;
  for (const pool of BASE_POOLS) {
    const label = `${pool.labelA}/${pool.labelB} ${pool.venue}`;
    const result = await applyPoolBackfill({
      poolId: pool.poolId, points: pointsForPool(file, pool.poolId), todayStart, feeRate: pool.listedFeeBps / 10_000, write, store,
    });
    if (result.status === "missing") { console.log(label + ": no APR row yet, skipped"); continue; }
    if (result.status === "conflict") {
      conflictsLeft += 1;
      console.log(label + ": aborted after " + result.attempts + " attempts because the row kept changing (" + result.conflicts + " conflicts); nothing written, rerun apply");
      continue;
    }
    const filled = result.days.filter(isBackfilledDay);
    const retried = result.conflicts ? ", retried after " + result.conflicts + " concurrent write(s)" : "";
    console.log(label + ": " + result.applied + " days filled (" + filled.length + " backfilled in total)" + retried + ", " + result.status + ", skipped " + JSON.stringify(result.skipped.map((s) => day(s.time) + " " + s.reason)));
  }
  console.log(write ? "apply done" : "dry run only: pass --write to save");
  if (conflictsLeft) process.exitCode = 2;
}

const mode = process.argv[2];
const run = mode === "collect" ? collect : mode === "apply" ? apply : null;
if (!run) throw new Error("Usage: base-tvl-backfill.ts collect|apply");
run().then(() => process.exit(process.exitCode ?? 0), (error: unknown) => { console.error(error instanceof Error ? error.message : "failed"); process.exit(1); });
