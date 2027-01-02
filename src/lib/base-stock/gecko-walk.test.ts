import { describe, expect, it } from "vitest";
import { ThrottleGate } from "@/lib/range-apr/throttle-gate";
import {
  collectBaseStockBodies, FREE_TIER_PAGE_CAP, GECKO_DEX_PAGE_SIZE, WALK_CONCURRENCY,
} from "./gecko-walk";
import { DEX_SCAN } from "./venues";

const gate = () => new ThrottleGate({ minSpacingMs: 0, sleep: async () => undefined });

function pageOf(count: number) {
  return { data: Array.from({ length: count }, () => ({})), included: [] };
}

function pageNumber(url: string): number {
  return Number(new URL(url).searchParams.get("page"));
}

describe("base stock gecko walk", () => {
  it("stops a dex on the first short page and never requests a page past the free-tier cap", async () => {
    const urls: string[] = [];
    const fetcher = (async (url: string) => {
      urls.push(String(url));
      const page = pageNumber(String(url));
      if (String(url).includes("aero-slipstream-base")) {
        if (page === 1) return Response.json(pageOf(GECKO_DEX_PAGE_SIZE));
        if (page === 2) return Response.json(pageOf(0));
        return Response.json(pageOf(GECKO_DEX_PAGE_SIZE));
      }
      return Response.json(pageOf(0));
    }) as typeof fetch;
    const collected = await collectBaseStockBodies({ fetcher, gate: gate(), walkDeadlineMs: 5_000 }, []);
    const aero = urls.filter((url) => url.includes("aero-slipstream-base")).map(pageNumber);
    expect(aero).toContain(1);
    expect(aero).toContain(2);
    // The short page ends the dex. One wave may already be in flight; nothing after that wave.
    expect(Math.max(...aero)).toBeLessThanOrEqual(1 + WALK_CONCURRENCY);
    expect(aero.some((page) => page > FREE_TIER_PAGE_CAP)).toBe(false);
    expect(urls.some((url) => pageNumber(url) > FREE_TIER_PAGE_CAP)).toBe(false);
    const slipstream = urls.filter((url) => url.includes("aerodrome-slipstream-3")).map(pageNumber);
    expect(slipstream).toEqual([1]);
    expect(collected.failed).toBe(false);
  });

  it("reads a full dex through the free-tier cap without a multi-second gap between pages", async () => {
    const urls: string[] = [];
    const fetcher = (async (url: string) => {
      urls.push(String(url));
      return Response.json(pageOf(GECKO_DEX_PAGE_SIZE));
    }) as typeof fetch;
    const started = Date.now();
    const collected = await collectBaseStockBodies({ fetcher, gate: gate(), walkDeadlineMs: 5_000 }, []);
    expect(Date.now() - started).toBeLessThan(2_000);
    const aero = urls.filter((url) => url.includes("aero-slipstream-base")).map(pageNumber);
    expect(aero).toContain(FREE_TIER_PAGE_CAP);
    expect(aero.some((page) => page > FREE_TIER_PAGE_CAP)).toBe(false);
    const configured = DEX_SCAN.find((scan) => scan.dexId === "aerodrome-slipstream-3");
    const slipstream = urls.filter((url) => url.includes("aerodrome-slipstream-3")).map(pageNumber);
    expect(Math.max(...slipstream)).toBe(configured?.pages);
    expect(collected.cappedDexIds).toContain("aero-slipstream-base");
  }, 3_000);

  it("caps how many upstream calls run at once", async () => {
    let inFlight = 0;
    let max = 0;
    const fetcher = (async () => {
      inFlight += 1;
      max = Math.max(max, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 20));
      inFlight -= 1;
      return Response.json(pageOf(0));
    }) as typeof fetch;
    await collectBaseStockBodies({ fetcher, gate: gate(), walkDeadlineMs: 5_000 }, ["a", "b", "c", "d", "e", "f", "g", "h"]);
    expect(max).toBe(WALK_CONCURRENCY);
    expect(inFlight).toBe(0);
  });

  it("reads dex pages before ticker searches", async () => {
    const order: string[] = [];
    const fetcher = (async (url: string) => {
      order.push(String(url).includes("/search/") ? "search" : "page");
      return Response.json(pageOf(0));
    }) as typeof fetch;
    await collectBaseStockBodies({ fetcher, gate: gate(), walkDeadlineMs: 5_000 }, ["nvdac"]);
    const firstSearch = order.indexOf("search");
    expect(firstSearch).toBeGreaterThan(order.lastIndexOf("page"));
  });

  it("does not retry a 429; the shared gate cools down and the walk keeps going with what it has", async () => {
    let aeroPageOne = 0;
    const shared = gate();
    const fetcher = (async (url: string) => {
      const target = String(url);
      if (target.includes("aero-slipstream-base") && pageNumber(target) === 1) {
        aeroPageOne += 1;
        return new Response("{}", { status: 429, headers: { "retry-after": "0" } });
      }
      return Response.json(pageOf(0));
    }) as typeof fetch;
    const collected = await collectBaseStockBodies({
      fetcher,
      gate: shared,
      walkDeadlineMs: 5_000,
    }, []);
    expect(aeroPageOne).toBe(1);
    expect(shared.hit429).toBe(true);
    expect(collected.failed).toBe(true);
  });

  it("returns when upstream calls hang instead of waiting out the client timeout", async () => {
    const fetcher = ((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      const abort = () => reject(Object.assign(new Error("The operation was aborted"), { name: "AbortError" }));
      if (init?.signal?.aborted) abort();
      init?.signal?.addEventListener("abort", abort, { once: true });
    })) as typeof fetch;
    const started = Date.now();
    const collected = await collectBaseStockBodies(
      { fetcher, gate: gate(), walkDeadlineMs: 300, fetchTimeoutMs: 40 },
      ["nvdac"],
    );
    expect(Date.now() - started).toBeLessThan(1_500);
    expect(collected.failed).toBe(true);
    expect(collected.pages).toEqual([]);
  });
});
