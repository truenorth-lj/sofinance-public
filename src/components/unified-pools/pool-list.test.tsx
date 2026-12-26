// @vitest-environment happy-dom

import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SORT } from "@/lib/unified-pools/model";
import { solanaPool, type SolanaPoolRow } from "@/lib/unified-pools/rows";
import { PoolTable, rangeApr7dLabel } from "./pool-list";

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: unknown }) => createElement("a", { href, ...rest }, children as never) }));

const pool = solanaPool({
  poolAddress: "spcx-pool", mintA: "mint-w", mintB: "mint-p", symbolA: "SPCXx", symbolB: "SPCX", wrappedSymbol: "SPCXx", plainSymbol: "SPCX",
  feeTierBps: 1, tvlUsd: 256_900, volume24hUsd: 10_000, estimatedFeeAprPct: 12, freezeRisk: true, token2022A: true, token2022B: false,
  nameA: "SPCX xStock", nameB: "SPCX", wrapKind: "suffix-x",
} as unknown as SolanaPoolRow);

const render = () => {
  const html = renderToString(createElement(PoolTable, {
    pools: [pool], apr: { [pool.key]: { status: "ready", aprPct: 31.85 } } as never, sort: DEFAULT_SORT,
    actionFor: () => ({ kind: "link" as const, href: "/pools?openPool=spcx-pool" }),
  }));
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  return doc;
};
const cls = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/);

describe("PoolTable responsive layout (shared by the homepage and /pools)", () => {
  it("below 768px keeps only Pool (with TVL under the name), Chain, Est. APR · 7d and Open, with no forced width", () => {
    const doc = render();
    const table = doc.querySelector("table")!;
    expect(cls(table)).toEqual(expect.arrayContaining(["min-w-[980px]", "max-md:min-w-0"]));
    const headers = [...doc.querySelectorAll("thead th")];
    const hiddenBelowMd = headers.filter((th) => cls(th).includes("max-md:hidden")).map((th) => th.textContent);
    expect(hiddenBelowMd).toEqual(["Protocol", "TVL", "24h vol"]);
    const cells = [...doc.querySelectorAll("tbody tr td")];
    expect(cells.filter((td) => !cls(td).includes("max-md:hidden"))).toHaveLength(4);
    expect(cells.filter((td) => cls(td).includes("max-md:hidden"))).toHaveLength(3);
    // Not pinned below 768px (nothing scrolls sideways there); pinned from 768px up as before.
    expect(cls(cells[0]!)).toEqual(expect.arrayContaining(["sticky", "max-md:static"]));
    const tvl = doc.querySelector("[data-testid=tvl-narrow]")!;
    expect(tvl.textContent).toBe("TVL $256.9k");
    expect(cls(tvl)).toContain("md:hidden");
    // From 768px up the names subtitle is capped (ellipsis), with the full names on hover; hidden below 768px.
    const subtitle = cells[0]!.querySelector("p.truncate")!;
    expect(cls(subtitle)).toEqual(expect.arrayContaining(["truncate", "max-w-[8rem]", "max-md:hidden"]));
    expect(subtitle.getAttribute("title")).toBe(subtitle.textContent);
    expect(cells[3]!.querySelector("[data-testid=apr7d]")!.textContent).toBe("31.85%");
    // Icon-only Open below 768px; the label stays for screen readers and from 768px up.
    const open = cells[cells.length - 1]!.querySelector("a")!;
    expect(open.getAttribute("aria-label")).toBe("Open position in SPCXx/SPCX");
    expect(cls(open.querySelector("span"))).toContain("max-md:sr-only");
    expect(open.textContent).toBe("Preview & Open");
  });

  it("keeps every column and the sticky pool column from 768px up", () => {
    const doc = render();
    expect([...doc.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual(
      ["Pool", "Chain", "Protocol", "Est. APR 7d", "TVL", "24h vol", "Preview & Open"]);
    const row = doc.querySelector("tbody tr")!;
    expect(row.textContent).toContain("Raydium");
    expect(row.textContent).toContain("$10.0k");
    // No Risk column: a freeze-authority / Token-2022 pool shows no risk flags (the API rows still carry them).
    expect(row.textContent).not.toMatch(/Freeze risk|Token-2022|No flags|Pool warning/);
  });
});

describe("PoolTable Open cell below 768px (a 360 px screen fits every row)", () => {
  const renderWith = (action: Parameters<typeof PoolTable>[0]["actionFor"]) => new DOMParser().parseFromString(`<body>${renderToString(createElement(PoolTable, {
    pools: [pool], apr: { [pool.key]: { status: "ready", aprPct: 31.85 } } as never, sort: DEFAULT_SORT, actionFor: action,
  }))}</body>`, "text/html");
  const REASON = "This token uses a balance multiplier, which we don't support yet.";

  it("a token that is not supported yet shows a greyed arrow and an ⓘ below 768px, the pill from 768px up, and no Open action", () => {
    const doc = renderWith(() => ({ kind: "unsupported", reason: REASON }));
    const cell = doc.querySelector("[data-testid=open-unsupported]")!;
    expect(cell.getAttribute("title")).toBe(REASON);
    const narrow = cell.querySelector("[data-testid=open-unsupported-narrow]")!;
    expect(cls(narrow)).toContain("md:hidden");
    expect(narrow.querySelector("button[disabled]")!.getAttribute("aria-label")).toBe(`SPCXx/SPCX: Not supported yet. ${REASON}`);
    expect(narrow.querySelector("[aria-label^='Why SPCXx/SPCX is not supported yet']")).toBeTruthy();
    const pill = [...cell.children].find((child) => child.textContent?.includes("Not supported yet") && child !== narrow)!;
    expect(cls(pill)).toContain("max-md:hidden");
    expect(cell.querySelector("[aria-label^='Open position']")).toBeNull();
  });

  it("a pool that cannot be opened from the list hides its reason text below 768px behind an ⓘ", () => {
    const doc = renderWith(() => ({ kind: "disabled", reason: "Opening Meteora positions isn't available yet" }));
    const cell = doc.querySelector("[data-testid=open-disabled]")!;
    const reason = [...cell.querySelectorAll("span")].find((span) => span.textContent === "Opening Meteora positions isn't available yet" && !span.querySelector("*"))!;
    expect(cls(reason)).toContain("max-md:hidden");
    expect(cell.querySelector(".md\\:hidden [aria-label^='Why SPCXx/SPCX cannot be opened here']")).toBeTruthy();
  });
});

describe("rangeApr7dLabel", () => {
  it("names the card's highest range instead of a generic APR", () => {
    expect(rangeApr7dLabel("Tight (±0.05%)")).toBe("Tight-range APR · 7d");
    expect(rangeApr7dLabel("Standard (±0.3%)")).toBe("Standard-range APR · 7d");
    expect(rangeApr7dLabel("Micro")).toBe("Micro-range APR · 7d");
    expect(rangeApr7dLabel(null)).toBe("Est. APR · 7d");
  });
});
