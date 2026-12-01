/**
 * Renders the real CompoundAllDialog with the shared review fixture and writes
 * docs/review/compound-all-{setup|checking|unconfirmed}-{1280|375}.png.
 * The setup scene keeps the historical compound-all-skip-* filenames.
 *
 * Run from the worktree root: `node scripts/compound-all-review-shot/build.mjs`
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import net from "node:net";
import { existsSync, statSync } from "node:fs";
import { mkdir, readFile, writeFile, copyFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
const dist = join(here, "dist");
const docs = join(root, "docs/review");
const requireFromTw = createRequire(
  pathToFileURL(createRequire(pathToFileURL(join(root, "package.json"))).resolve("@tailwindcss/postcss")),
);

async function bundleJs() {
  const nextLink = join(dist, "next-link.mjs");
  await mkdir(dist, { recursive: true });
  await writeFile(nextLink, `import { createElement } from "react";
export default function Link({ href, children, ...rest }) {
  return createElement("a", { href, ...rest }, children);
}
`);
  await esbuild.build({
    absWorkingDir: root,
    entryPoints: [join(here, "mount.tsx")],
    bundle: true,
    format: "iife",
    platform: "browser",
    outfile: join(dist, "mount.js"),
    jsx: "automatic",
    alias: { "next/link": nextLink },
    plugins: [{
      name: "src-alias",
      setup(build) {
        const exts = ["", ".tsx", ".ts", ".jsx", ".js", "/index.tsx", "/index.ts", "/index.js"];
        build.onResolve({ filter: /^@\// }, (args) => {
          const base = join(root, "src", args.path.slice(2));
          for (const ext of exts) {
            const candidate = base + ext;
            if (existsSync(candidate) && statSync(candidate).isFile()) return { path: candidate };
          }
          return { path: base };
        });
      },
    }],
    logLevel: "info",
  });
}

async function bundleCss() {
  const postcss = (await import(pathToFileURL(requireFromTw.resolve("postcss")).href)).default;
  const tailwind = (await import(pathToFileURL(
    createRequire(pathToFileURL(join(root, "package.json"))).resolve("@tailwindcss/postcss"),
  ).href)).default;
  const css = await readFile(join(here, "input.css"), "utf8");
  const result = await postcss([tailwind()]).process(css, { from: join(here, "input.css"), to: join(dist, "styles.css") });
  await writeFile(join(dist, "styles.css"), result.css);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
    server.on("error", reject);
  });
}

function startStaticServer(dir, port) {
  const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    const path = join(dir, pathname === "/" ? "index.html" : decodeURIComponent(pathname));
    if (!path.startsWith(dir)) { res.writeHead(403); res.end(); return; }
    try {
      const body = await readFile(path);
      const ext = path.slice(path.lastIndexOf("."));
      res.writeHead(200, { "content-type": types[ext] ?? "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404); res.end("not found");
    }
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

function chrome(args, extra = {}) {
  return spawn("google-chrome", [
    "--headless=new", "--disable-gpu", "--no-sandbox", "--disable-dev-shm-usage",
    "--hide-scrollbars", "--no-first-run", "--no-default-browser-check",
    `--user-data-dir=/tmp/compound-all-review-shot-profile-${process.pid}`,
    ...args,
  ], { stdio: ["ignore", "pipe", "pipe"], ...extra });
}

function cdpClient(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let next = 1;
  const pending = new Map();
  const ready = new Promise((resolve, reject) => { ws.addEventListener("open", resolve); ws.addEventListener("error", reject); });
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id == null || !pending.has(msg.id)) return;
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(`${msg.error.message ?? JSON.stringify(msg.error)}`));
    else resolve(msg.result);
  });
  return {
    ready,
    send(method, params) {
      const id = next++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
    },
    close() { ws.close(); },
  };
}

async function waitFor(fn, { timeoutMs = 15_000, intervalMs = 100 } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const value = await fn();
    if (value) return value;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error("timed out waiting for review fixture to be ready");
}

async function shot(page, { width, height, scale, out }) {
  await page.send("Emulation.setDeviceMetricsOverride", {
    width, height, deviceScaleFactor: scale, mobile: width < 640, screenWidth: width, screenHeight: height,
  });
  await waitFor(async () => {
    const { result } = await page.send("Runtime.evaluate", {
      expression: "document.documentElement.dataset.reviewReady", returnByValue: true,
    });
    return result?.value === "1";
  });
  await page.send("Runtime.evaluate", { expression: "document.fonts ? document.fonts.ready : Promise.resolve()", awaitPromise: true });
  const { result } = await page.send("Runtime.evaluate", {
    expression: `(() => {
      const dialog = document.querySelector("[data-testid=compound-all-popup]");
      if (!dialog) return null;
      const r = dialog.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    })()`,
    returnByValue: true,
  });
  const box = result?.value;
  if (!box || box.width < 100 || box.height < 100) throw new Error(`dialog box missing or tiny: ${JSON.stringify(box)}`);
  const pad = width >= 640 ? 24 : 0;
  const clip = {
    x: Math.max(0, box.x - pad),
    y: Math.max(0, box.y - pad),
    width: Math.min(width - Math.max(0, box.x - pad), box.width + pad * 2),
    height: Math.min(height - Math.max(0, box.y - pad), box.height + pad * 2),
    scale,
  };
  const { data } = await page.send("Page.captureScreenshot", { format: "png", fromSurface: true, clip, captureBeyondViewport: true });
  await writeFile(out, Buffer.from(data, "base64"));
  console.log(`wrote ${out} (${Math.round(clip.width)}x${Math.round(clip.height)} css px @${scale}x)`);
}

async function main() {
  await mkdir(dist, { recursive: true });
  await mkdir(docs, { recursive: true });
  await bundleJs();
  await bundleCss();
  await copyFile(join(here, "index.html"), join(dist, "index.html"));

  const httpPort = await freePort();
  const cdpPort = await freePort();
  const server = await startStaticServer(dist, httpPort);
  const url = `http://127.0.0.1:${httpPort}/`;
  const child = chrome([`--remote-debugging-port=${cdpPort}`, "--remote-debugging-address=127.0.0.1", "about:blank"]);
  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr += String(chunk); });
  try {
    const version = await waitFor(async () => {
      try { return await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json(); }
      catch { return null; }
    });
    const pages = await waitFor(async () => {
      const list = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
      return list.find((t) => t.type === "page") ?? null;
    });
    const page = cdpClient(pages.webSocketDebuggerUrl);
    await page.ready;
    await page.send("Page.enable");
    await page.send("Runtime.enable");
    const scenes = [
      { query: "", stem: "compound-all-skip" },
      { query: "?scene=checking", stem: "compound-all-checking" },
      { query: "?scene=confirming", stem: "compound-all-confirming" },
      { query: "?scene=unconfirmed", stem: "compound-all-unconfirmed" },
    ];
    for (const scene of scenes) {
      for (const view of [
        { width: 1280, height: 1800, scale: 2, out: join(docs, `${scene.stem}-1280.png`) },
        { width: 375, height: 2000, scale: 2, out: join(docs, `${scene.stem}-375.png`) },
      ]) {
        await page.send("Page.navigate", { url: `${url}${scene.query}` });
        await waitFor(async () => {
          const { result } = await page.send("Runtime.evaluate", { expression: "document.readyState", returnByValue: true });
          return result?.value === "complete";
        });
        await shot(page, view);
      }
    }
    page.close();
    void version;
  } catch (err) {
    console.error(stderr);
    throw err;
  } finally {
    child.kill("SIGKILL");
    server.close();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
