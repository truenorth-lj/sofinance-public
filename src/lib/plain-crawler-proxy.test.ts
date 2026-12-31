import http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import {
  isPlainCrawlerPath,
  listenPlainCrawlerProxy,
  nextInternalPort,
  plainCrawlerVary,
} from "./plain-crawler-proxy";

const servers: http.Server[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  })));
});

function listen(server: http.Server): Promise<number> {
  servers.push(server);
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") reject(new Error("no port"));
      else resolve(address.port);
    });
  });
}

describe("plain crawler proxy", () => {
  it("picks a loopback port next to the public port", () => {
    expect(nextInternalPort("8080")).toBe("8081");
    expect(nextInternalPort("65535")).toBe("65534");
  });

  it("strips RSC Vary tokens and keeps Accept-Encoding", () => {
    expect(plainCrawlerVary("Accept-Encoding, rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch"))
      .toBe("Accept-Encoding");
    expect(plainCrawlerVary("rsc, next-router-prefetch")).toBe("Accept-Encoding");
    expect(isPlainCrawlerPath("/sitemap.xml")).toBe(true);
    expect(isPlainCrawlerPath("/sitemap-index.xml")).toBe(true);
    expect(isPlainCrawlerPath("/sitemap-0.xml")).toBe(true);
    expect(isPlainCrawlerPath("/pools")).toBe(false);
  });

  it("rewrites sitemap Vary on the proxied response and leaves page Vary alone", async () => {
    const upstream = http.createServer((req, res) => {
      res.writeHead(200, {
        "content-type": req.url === "/sitemap.xml" ? "application/xml; charset=utf-8" : "text/html; charset=utf-8",
        vary: "Accept-Encoding, rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch",
      });
      res.end(req.url === "/sitemap.xml" ? "<urlset/>" : "ok");
    });
    const upstreamPort = await listen(upstream);
    const proxy = await listenPlainCrawlerProxy({
      listenHost: "127.0.0.1",
      listenPort: 0,
      upstreamHost: "127.0.0.1",
      upstreamPort,
    });
    servers.push(proxy);
    const address = proxy.address();
    if (!address || typeof address === "string") throw new Error("proxy has no port");

    const sitemap = await fetch(`http://127.0.0.1:${address.port}/sitemap.xml`);
    expect(sitemap.status).toBe(200);
    expect(sitemap.headers.get("vary")).toBe("Accept-Encoding");
    expect(sitemap.headers.get("vary")).not.toMatch(/rsc|next-router/);
    expect(await sitemap.text()).toBe("<urlset/>");

    const page = await fetch(`http://127.0.0.1:${address.port}/`);
    expect(page.headers.get("vary")).toContain("rsc");
  });
});
