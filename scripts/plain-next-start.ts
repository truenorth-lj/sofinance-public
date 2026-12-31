/**
 * Local / generic production start: `next start` on a loopback port, with a front proxy on `$PORT`
 * that strips Next.js RSC `Vary` values from sitemap and other crawler-file responses.
 *
 * Railway uses `scripts/railway-web-start.ts`, which starts the same proxy and then warms ISR / pings IndexNow.
 */
import { spawn } from "node:child_process";
import { listenPlainCrawlerProxy, nextInternalPort } from "../src/lib/plain-crawler-proxy.ts";

function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  if (index < 0) return undefined;
  return process.argv[index + 1];
}

const port = argValue("--port") || process.env.PORT || "3000";
const hostname = argValue("--hostname") || "0.0.0.0";
const internalPort = nextInternalPort(port);

const server = spawn("node_modules/.bin/next", ["start", "--hostname", "127.0.0.1", "--port", internalPort], {
  stdio: "inherit",
});
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => server.kill(signal));
server.on("exit", (code, signal) => process.exit(code ?? (signal ? 128 + 15 : 1)));

await listenPlainCrawlerProxy({
  listenHost: hostname,
  listenPort: port,
  upstreamHost: "127.0.0.1",
  upstreamPort: internalPort,
});
