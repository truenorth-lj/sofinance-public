import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parsePreviewAmountParam, parsePreviewPresetParam } from "@/lib/pool-preview-params";
import { POOL_PREVIEW_PRESETS } from "../../../../public/agent/pool-presets.js";
import { previewAmountParam, registerActions } from "../../../../public/agent/site-actions.js";

const LISTED = "tslax-usdc-raydium";

function deskActions() {
  const registered: Array<{ name: string; execute: (args: Record<string, unknown>) => Promise<Record<string, unknown>> | Record<string, unknown>; inputSchema: { properties?: { preset?: { enum?: string[] } } } }> = [];
  registerActions({ register(action: (typeof registered)[number]) { registered.push(action); } });
  return registered;
}

function stubPage() {
  const root = {
    hidden: true,
    replaceChildren() {},
    append() {},
  };
  vi.stubGlobal("location", { origin: "http://localhost:3000" });
  vi.stubGlobal("document", {
    querySelector: () => root,
    createElement: () => ({ textContent: "", href: "" }),
  });
}

function stubPools(slugs: string[]) {
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({
    pools: slugs.map((pool_slug) => ({ pool_slug, pair: "TSLAx/USDC", chain: "Solana", venue: "Raydium" })),
  }), { status: 200, headers: { "Content-Type": "application/json" } }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("agent desk actions", () => {
  const source = readFileSync("public/agent/site-actions.js", "utf8");

  it("registers only read actions and never signs or builds a transaction", () => {
    expect(source).toContain('effect: "read"');
    expect(source).not.toContain('effect: "write"');
    expect(source).not.toContain('effect: "irreversible"');
    expect(source).not.toMatch(/signTransaction|prepareOpen|submitSigned|ethereum\.request/i);
    expect(source).toContain("/api/pools");
    expect(source).toContain("Fees not guaranteed");
  });

  it("emits only presets the pool page accepts", async () => {
    expect(POOL_PREVIEW_PRESETS).toEqual(["micro", "tight", "standard", "wide"]);
    for (const preset of POOL_PREVIEW_PRESETS) {
      expect(parsePreviewPresetParam(preset)).toBe(preset);
    }
    expect(parsePreviewPresetParam("full")).toBeNull();

    stubPage();
    stubPools([LISTED]);
    const open = deskActions().find((action) => action.name === "open_pool_page");
    expect(open?.inputSchema.properties?.preset?.enum).toEqual([...POOL_PREVIEW_PRESETS]);
    for (const preset of POOL_PREVIEW_PRESETS) {
      const result = await open!.execute({ slug: LISTED, preset });
      expect(result.ok).toBe(true);
      const emitted = new URL(String(result.path), "http://localhost:3000").searchParams.get("preset") ?? "";
      expect(parsePreviewPresetParam(emitted)).toBe(preset);
    }
    const rejected = await open!.execute({ slug: LISTED, preset: "full" });
    expect(rejected).toEqual({ ok: false, reason: "Preset must be micro, tight, standard, wide." });
  });

  it("clamps the preview amount and writes a plain decimal", async () => {
    expect(previewAmountParam(1e21)).toBe("1000000");
    expect(previewAmountParam(1e21)).not.toMatch(/e/i);
    expect(parsePreviewAmountParam(previewAmountParam(1e21) ?? "")).toBe("1000000");
    expect(previewAmountParam(100)).toBe("100");
    expect(previewAmountParam(0)).toBeNull();

    stubPage();
    stubPools([LISTED]);
    const open = deskActions().find((action) => action.name === "open_pool_page");
    const result = await open!.execute({ slug: LISTED, amount: 1e21 });
    expect(result.ok).toBe(true);
    expect(result.path).toBe(`/pools/${LISTED}?amount=1000000`);
    expect(String(result.path)).not.toContain("e");
  });

  it("refuses a slug that is not in the listed pool feed", async () => {
    stubPage();
    stubPools([LISTED]);
    const actions = deskActions();
    const open = actions.find((action) => action.name === "open_pool_page");
    const compare = actions.find((action) => action.name === "show_range_comparison");
    const unknown = await open!.execute({ slug: "not-a-listed-pool" });
    expect(unknown).toEqual({
      ok: false,
      reason: "Unknown pool slug: not-a-listed-pool. Use a slug from the listed pools.",
    });
    const comparison = await compare!.execute({
      slug: "not-a-listed-pool",
      rows: [{ label: "Tight", value: "1" }],
    });
    expect(comparison.ok).toBe(false);
    expect(String(comparison.reason)).toContain("Unknown pool slug");
  });
});
