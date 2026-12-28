// @vitest-environment happy-dom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NATIVE_SOL_MINT, USDC_MINT } from "@sofinance/engine/ids";
import { useOpenFormState } from "./use-open-form-state";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
let form: ReturnType<typeof useOpenFormState>;

function Harness() {
  const value = useOpenFormState();
  useEffect(() => { form = value; });
  return null;
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("useOpenFormState preview amount", () => {
  it("starts empty, prefills 100 for USDC, and clears when SOL is selected", async () => {
    await act(async () => root.render(createElement(Harness)));
    expect(form.amount).toBe("");

    await act(async () => form.pickInput({ mint: USDC_MINT, kind: "token" }));
    expect(form.inputMint).toBe(USDC_MINT);
    expect(form.amount).toBe("100");

    await act(async () => form.setInputMint(NATIVE_SOL_MINT));
    expect(form.amount).toBe("");

    await act(async () => form.setInputMint(USDC_MINT));
    expect(form.amount).toBe("100");
  });

  it("keeps the default empty when the wallet scan picks SOL", async () => {
    await act(async () => root.render(createElement(Harness)));
    await act(async () => form.pickInput({ mint: NATIVE_SOL_MINT, kind: "native" }));
    expect(form.inputMint).toBe(NATIVE_SOL_MINT);
    expect(form.amount).toBe("");
  });

  it("applies a deep-linked preset and prefills a deep-linked amount only for USDC", async () => {
    function DeepLinkHarness() {
      const value = useOpenFormState({ amount: "50", preset: "tight" });
      useEffect(() => { form = value; });
      return null;
    }
    await act(async () => root.render(createElement(DeepLinkHarness)));
    expect(form.rangePreset).toBe("tight");
    expect(form.amount).toBe("");
    await act(async () => form.pickInput({ mint: USDC_MINT, kind: "token" }));
    expect(form.amount).toBe("50");
    await act(async () => form.setInputMint(NATIVE_SOL_MINT));
    expect(form.amount).toBe("");
  });

  it("keeps a typed amount when the same input is selected again", async () => {
    await act(async () => root.render(createElement(Harness)));
    await act(async () => form.pickInput({ mint: NATIVE_SOL_MINT, kind: "native" }));
    await act(async () => form.setAmount("0.002"));
    await act(async () => form.setInputMint(NATIVE_SOL_MINT));
    expect(form.amount).toBe("0.002");
  });
});
