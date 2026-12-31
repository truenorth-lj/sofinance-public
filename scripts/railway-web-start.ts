/**
 * Railway `web` entry (railway/web.Dockerfile CMD): runs `next start` on loopback and a front proxy on
 * 0.0.0.0:$PORT. The proxy strips Next.js RSC `Vary` values from sitemap responses. Once the public
 * port is healthy, the entry warms the store-backed ISR pages (`src/lib/isr-warmup.ts`) and pings
 * IndexNow (`src/lib/indexnow-ping.ts`).
 * The server's exit code is the container's; signals are passed on so Railway's SIGTERM drains it as before.
 * A failed warm-up or IndexNow ping only logs: the pages then refresh on their normal ISR window, and the deploy
 * still succeeds.
 */
import { spawn } from "node:child_process";
import { pingIndexNowAfterDeploy } from "../src/lib/indexnow-ping.ts";
import { runIsrWarmup } from "../src/lib/isr-warmup.ts";
import { listenPlainCrawlerProxy, nextInternalPort } from "../src/lib/plain-crawler-proxy.ts";

const port = process.env.PORT || "8080";
const internalPort = nextInternalPort(port);
const log = (line: string) => process.stdout.write(`${line}\n`);
const baseUrl = `http://127.0.0.1:${port}`;

const server = spawn("node_modules/.bin/next", ["start", "--hostname", "127.0.0.1", "--port", internalPort], { stdio: "inherit" });
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => server.kill(signal));
server.on("exit", (code, signal) => process.exit(code ?? (signal ? 128 + 15 : 1)));

await listenPlainCrawlerProxy({
  listenHost: "0.0.0.0",
  listenPort: port,
  upstreamHost: "127.0.0.1",
  upstreamPort: internalPort,
});

runIsrWarmup({ baseUrl, secret: process.env.CRON_SECRET, log })
  .then((result) => log(`isr-warmup ${result}`))
  .catch(() => log("isr-warmup failed: unexpected error"))
  .then(() => pingIndexNowAfterDeploy({ baseUrl, log }))
  .then((result) => log(`indexnow ${result}`))
  .catch(() => log("indexnow failed: unexpected error"));
