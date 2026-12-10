import { describe, expect, it } from "vitest";
import { NATIVE_SOL_MINT, USDC_MINT } from "@sofinance/engine/ids";
import { positionKey } from "@/lib/unified-positions/model";
import {
  addActivity,
  cleanupActivities,
  figuresStateOf,
  inlineTokenLabel,
  positionNumber,
  positionUrl,
  raydiumSavedSignatures,
  roundtripCostPercent,
  toolPopupTitle,
} from "./selected-app-model";

type Arg<F extends (...args: never[]) => unknown, I extends number = 0> = Parameters<F>[I];

describe("selected-app-model", () => {
  it("labels SOL and USDC by name and other mints by their short address", () => {
    expect(inlineTokenLabel(NATIVE_SOL_MINT)).toBe("SOL");
    expect(inlineTokenLabel(USDC_MINT)).toBe("USDC");
    const other = "So1anaTokenMint1111111111111111111111111111";
    expect(inlineTokenLabel(other)).not.toBe(other);
  });

  it("keeps short position ids and shortens long ones", () => {
    expect(positionNumber(42)).toBe("#42");
    expect(positionNumber("123456789012")).toBe("#123456789012");
    expect(positionNumber("ABCDEFGHIJKLMNOPQRSTUVWXYZ")).not.toBe("#ABCDEFGHIJKLMNOPQRSTUVWXYZ");
  });

  it("reports the round-trip cost as a two-decimal percent, or null", () => {
    expect(roundtripCostPercent(null as Arg<typeof roundtripCostPercent>)).toBeNull();
    expect(roundtripCostPercent({ requested: "1000", roundtripCostInput: "25" } as unknown as Arg<typeof roundtripCostPercent>)).toBe("2.50");
    expect(roundtripCostPercent({ requested: "0", roundtripCostInput: "25" } as unknown as Arg<typeof roundtripCostPercent>)).toBeNull();
  });

  it("puts the selection in the URL and drops legacy mint params", () => {
    const detail = positionUrl("https://example.test/app?mint=a&positionMint=b&x=1", "raydium-clmm:abc", "performance");
    expect(detail.searchParams.get("position")).toBe("raydium-clmm:abc");
    expect(detail.searchParams.get("view")).toBe("performance");
    expect(detail.searchParams.has("mint")).toBe(false);
    expect(detail.searchParams.has("positionMint")).toBe(false);
    expect(detail.searchParams.get("x")).toBe("1");
    expect(positionUrl(detail.href, "raydium-clmm:abc").searchParams.has("view")).toBe(false);
  });

  it("maps loaded figures to a report state", () => {
    expect(figuresStateOf(undefined)).toEqual({ status: "loading" });
    expect(figuresStateOf({ status: "failed" } as Arg<typeof figuresStateOf>)).toEqual({ status: "failed" });
  });

  it("titles the tool popup, with Close position for a closing withdraw", () => {
    const closing = { actions: [{ tool: "withdraw", label: "Close" }] } as unknown as Arg<typeof toolPopupTitle, 1>;
    expect(toolPopupTitle("deposit", undefined)).toBe("Add to position");
    expect(toolPopupTitle("withdraw", undefined)).toBe("Withdraw");
    expect(toolPopupTitle("withdraw", closing)).toBe("Close position");
    expect(toolPopupTitle("activity", undefined)).toBe("Activity");
  });

  it("records Add and cleanup activity with the same ids and copy", () => {
    const attempt = { signature: "sig1", positionMint: "mint1" } as Arg<typeof addActivity, 1>;
    expect(addActivity("raydium-clmm", attempt, "success", "")).toMatchObject({ id: "add:sig1", positionKey: positionKey("raydium-clmm", "mint1"), status: "success", title: "Liquidity added" });
    expect(addActivity("raydium-clmm", attempt, "failed", "boom")).toMatchObject({ status: "failed", title: "Add did not complete", detail: "boom" });
    expect(addActivity("raydium-clmm", attempt, "pending", "")).toMatchObject({ status: "pending", title: "Add confirming" });
    const batch = { transactions: [
      { signature: "a", status: "success" },
      { signature: "b", status: "pending" },
      { signature: "c", status: "failed" },
      { signature: "d", status: "success", unsent: true },
    ] } as unknown as Arg<typeof cleanupActivities, 1>;
    expect(cleanupActivities("raydium-clmm", batch, "mint1").map((entry) => [entry.id, entry.title])).toEqual([
      ["cleanup:a", "Harvest accounts cleaned"],
      ["cleanup:b", "Cleanup confirming"],
      ["cleanup:c", "Cleanup did not complete"],
    ]);
    expect(raydiumSavedSignatures({ attempt: { signature: "x" }, cleanup: { compoundSignature: "y" }, cleanupBatch: batch } as unknown as Arg<typeof raydiumSavedSignatures>))
      .toEqual(["x", "y", "a", "b", "c"]);
  });
});
