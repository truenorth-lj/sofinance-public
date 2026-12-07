// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClosedPositionsSection, type ClosedPositionRow } from "./closed-positions-section";
import { I18nProvider } from "@/i18n/client";

const messages = {
  chrome: {
    portfolio: {
      closedPositions: "Closed positions",
      includeInStats: "Include in stats",
      pair: "Pair",
      venue: "Venue",
      positionId: "Position ID",
      opened: "Opened",
      closed: "Closed",
      finalValue: "Final value",
      feesCollected: "Fees collected",
      noClosedPositions: "No closed positions",
      closedPositionsNote: "Closed positions are no longer active. Check \"Include in stats\" to add their collected fees to the Cumulative fees total above.",
    },
  },
} as const;

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function render(rows: ClosedPositionRow[], includedKeys: Set<string>, onToggle: (key: string) => void) {
  act(() => {
    root.render(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test fixture with partial messages
      <I18nProvider locale="en" messages={messages as any}>
        <ClosedPositionsSection rows={rows} includedKeys={includedKeys} onToggle={onToggle} />
      </I18nProvider>
    );
  });
}

const q = (sel: string) => container.querySelector<HTMLElement>(`[data-testid=${sel}]`);
const qa = (sel: string) => [...container.querySelectorAll<HTMLElement>(`[data-testid=${sel}]`)];

describe("ClosedPositionsSection", () => {
  it("renders nothing when there are no closed positions", () => {
    render([], new Set(), vi.fn());
    expect(q("closed-positions-section")).toBeNull();
  });

  it("renders closed positions with correct data", () => {
    const rows: ClosedPositionRow[] = [
      {
        key: "raydium-clmm:pos1",
        pair: "SPCX / SPCXx",
        venue: "Raydium CLMM",
        positionId: "28op…PMb1",
        opened: "2024-01-01",
        closed: "2024-01-15",
        finalValue: 1000,
        feesCollected: 145,
      },
    ];
    render(rows, new Set(), vi.fn());

    expect(q("closed-positions-section")).not.toBeNull();
    expect(container.textContent).toContain("Closed positions");
    expect(container.textContent).toContain("SPCX / SPCXx");
    expect(container.textContent).toContain("Raydium CLMM");
    expect(container.textContent).toContain("$145.00");
  });

  it("renders checkboxes unchecked by default", () => {
    const rows: ClosedPositionRow[] = [
      {
        key: "raydium-clmm:pos1",
        pair: "SPCX / SPCXx",
        venue: "Raydium CLMM",
        positionId: "28op…PMb1",
        opened: null,
        closed: null,
        finalValue: null,
        feesCollected: 145,
      },
    ];
    render(rows, new Set(), vi.fn());

    const checkboxes = qa("closed-position-checkbox") as HTMLInputElement[];
    expect(checkboxes.length).toBeGreaterThan(0);
    expect(checkboxes.every((cb) => !cb.checked)).toBe(true);
  });

  it("renders checkboxes checked when in includedKeys", () => {
    const rows: ClosedPositionRow[] = [
      {
        key: "raydium-clmm:pos1",
        pair: "SPCX / SPCXx",
        venue: "Raydium CLMM",
        positionId: "28op…PMb1",
        opened: null,
        closed: null,
        finalValue: null,
        feesCollected: 145,
      },
    ];
    render(rows, new Set(["raydium-clmm:pos1"]), vi.fn());

    const checkboxes = qa("closed-position-checkbox") as HTMLInputElement[];
    expect(checkboxes.every((cb) => cb.checked)).toBe(true);
  });

  it("calls onToggle when checkbox is clicked", async () => {
    const onToggle = vi.fn();
    const rows: ClosedPositionRow[] = [
      {
        key: "raydium-clmm:pos1",
        pair: "SPCX / SPCXx",
        venue: "Raydium CLMM",
        positionId: "28op…PMb1",
        opened: null,
        closed: null,
        finalValue: null,
        feesCollected: 145,
      },
    ];
    render(rows, new Set(), onToggle);

    const checkbox = qa("closed-position-checkbox")[0] as HTMLInputElement;
    await act(async () => {
      checkbox.click();
    });

    expect(onToggle).toHaveBeenCalledWith("raydium-clmm:pos1");
  });

  it("renders multiple closed positions", () => {
    const rows: ClosedPositionRow[] = [
      {
        key: "raydium-clmm:pos1",
        pair: "SPCX / SPCXx",
        venue: "Raydium CLMM",
        positionId: "28op…PMb1",
        opened: null,
        closed: null,
        finalValue: null,
        feesCollected: 145,
      },
      {
        key: "meteora-dlmm:pos2",
        pair: "SOL / USDC",
        venue: "Meteora DLMM",
        positionId: "k8xh…phjR",
        opened: null,
        closed: null,
        finalValue: null,
        feesCollected: 55,
      },
    ];
    render(rows, new Set(), vi.fn());

    const positionRows = qa("closed-position-row");
    expect(positionRows.length).toBe(2);
  });

  it("renders mobile cards on small screens", () => {
    const rows: ClosedPositionRow[] = [
      {
        key: "raydium-clmm:pos1",
        pair: "SPCX / SPCXx",
        venue: "Raydium CLMM",
        positionId: "28op…PMb1",
        opened: null,
        closed: null,
        finalValue: null,
        feesCollected: 145,
      },
    ];
    render(rows, new Set(), vi.fn());

    const cards = qa("closed-position-card");
    expect(cards.length).toBe(1);
  });

  it("sorts rows by fees collected when no closed date", () => {
    const rows: ClosedPositionRow[] = [
      {
        key: "raydium-clmm:pos1",
        pair: "A / B",
        venue: "Raydium CLMM",
        positionId: "pos1",
        opened: null,
        closed: null,
        finalValue: null,
        feesCollected: 50,
      },
      {
        key: "meteora-dlmm:pos2",
        pair: "C / D",
        venue: "Meteora DLMM",
        positionId: "pos2",
        opened: null,
        closed: null,
        finalValue: null,
        feesCollected: 150,
      },
    ];
    render(rows, new Set(), vi.fn());

    const positionRows = qa("closed-position-row");
    // First row should have the higher fees (150)
    expect(positionRows[0]?.textContent).toContain("C / D");
    expect(positionRows[1]?.textContent).toContain("A / B");
  });
});
