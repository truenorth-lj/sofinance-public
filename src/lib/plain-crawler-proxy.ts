/**
 * Front proxy for `next start`. Next.js appends RSC `Vary` values after the proxy and `headers()` in
 * next.config, so sitemap (and other crawler-file) responses are rewritten here to `Vary: Accept-Encoding`.
 *
 * Dependency-free: Railway starts this with Node's type stripping.
 */
import http from "node:http";
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from "node:http";

const PLAIN_VARY = "Accept-Encoding";
const RSC_VARY_TOKENS = new Set([
  "rsc",
  "next-router-state-tree",
  "next-router-prefetch",
  "next-router-segment-prefetch",
  "next-url",
]);
const PLAIN_CRAWLER_PATHS = new Set([
  "/sitemap.xml",
  "/sitemap-index.xml",
  "/sitemap-0.xml",
  "/robots.txt",
  "/llms.txt",
]);
const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
]);

export function nextInternalPort(publicPort: string): string {
  const port = Number(publicPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`invalid port ${publicPort}`);
  }
  return String(port === 65535 ? port - 1 : port + 1);
}

export function isPlainCrawlerPath(pathname: string): boolean {
  return PLAIN_CRAWLER_PATHS.has(pathname);
}

export function plainCrawlerVary(current: string | string[] | undefined): string {
  const raw = Array.isArray(current) ? current.join(", ") : current;
  if (!raw) return PLAIN_VARY;
  const kept = raw.split(",").map((part) => part.trim()).filter((part) => {
    const lower = part.toLowerCase();
    return lower.length > 0 && !RSC_VARY_TOKENS.has(lower);
  });
  if (!kept.some((part) => part.toLowerCase() === "accept-encoding")) kept.push(PLAIN_VARY);
  return kept.join(", ");
}

function requestPathname(url: string | undefined): string {
  try {
    return new URL(url ?? "/", "http://127.0.0.1").pathname;
  } catch {
    return "/";
  }
}

function forwardedHeaders(headers: IncomingHttpHeaders): IncomingHttpHeaders {
  const next: IncomingHttpHeaders = {};
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined || HOP_BY_HOP.has(key.toLowerCase())) continue;
    next[key] = value;
  }
  return next;
}

function responseHeaders(pathname: string, headers: IncomingHttpHeaders): IncomingHttpHeaders {
  const next = forwardedHeaders(headers);
  if (isPlainCrawlerPath(pathname)) next.vary = plainCrawlerVary(headers.vary);
  return next;
}

export interface PlainCrawlerProxyOptions {
  readonly listenHost: string;
  readonly listenPort: string | number;
  readonly upstreamHost: string;
  readonly upstreamPort: string | number;
}

export function listenPlainCrawlerProxy(options: PlainCrawlerProxyOptions): Promise<http.Server> {
  const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    const pathname = requestPathname(req.url);
    const upstream = http.request({
      hostname: options.upstreamHost,
      port: options.upstreamPort,
      path: req.url,
      method: req.method,
      headers: forwardedHeaders(req.headers),
    }, (up) => {
      res.writeHead(up.statusCode ?? 502, responseHeaders(pathname, up.headers));
      up.pipe(res);
    });
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
      res.end("Bad gateway");
    });
    req.pipe(upstream);
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(Number(options.listenPort), options.listenHost, () => {
      server.off("error", reject);
      resolve(server);
    });
  });
}
