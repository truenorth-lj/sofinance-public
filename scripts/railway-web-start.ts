/**
 * Railway `web` entry (railway/web.Dockerfile CMD): runs `next start` on 0.0.0.0:$PORT and, once it is healthy,
 * warms the store-backed ISR pages (`src/lib/isr-warmup.ts`), refreshes the static public sitemaps from the live
 * `/sitemap.xml`, and pings IndexNow (`src/lib/indexnow-ping.ts`).
 * The server's exit code is the container's; signals are passed on so Railway's SIGTERM drains it as before.
 * A failed warm-up, sitemap refresh, or IndexNow ping only logs: the pages then refresh on their normal ISR window,
 * and the deploy still succeeds.
 */
import { spawn } from "node:child_process";
import { pingIndexNowAfterDeploy } from "../src/lib/indexnow-ping.ts";
import { runIsrWarmup } from "../src/lib/isr-warmup.ts";
import { refreshPublicSitemapsFromLive } from "./write-public-sitemaps.mjs";

const port = process.env.PORT || "8080";
const log = (line: string) => process.stdout.write(`${line}\n`);
const baseUrl = `http://127.0.0.1:${port}`;

const server = spawn("node_modules/.bin/next", ["start", "--hostname", "0.0.0.0", "--port", port], { stdio: "inherit" });
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => server.kill(signal));
server.on("exit", (code, signal) => process.exit(code ?? (signal ? 128 + 15 : 1)));

runIsrWarmup({ baseUrl, secret: process.env.CRON_SECRET, log })
  .then((result) => log(`isr-warmup ${result}`))
  .catch(() => log("isr-warmup failed: unexpected error"))
  .then(() => refreshPublicSitemapsFromLive({ baseUrl, log }))
  .then((result) => log(`sitemap-refresh ${result}`))
  .catch(() => log("sitemap-refresh failed: unexpected error"))
  .then(() => pingIndexNowAfterDeploy({ baseUrl, log }))
  .then((result) => log(`indexnow ${result}`))
  .catch(() => log("indexnow failed: unexpected error"));
