// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.hoisted(() => ({ search: "ref=x" }));
vi.mock("next/navigation", () => ({ usePathname: () => "/zh-hans/learn", useSearchParams: () => new URLSearchParams(query.search) }));

const { LanguageSwitch } = await import("./language-switch");
const { LocaleProvider } = await import("@/i18n/locale-context");

let container: HTMLDivElement;
let root: Root;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<LocaleProvider locale="zh-hans"><LanguageSwitch /><button type="button">outside</button></LocaleProvider>));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const trigger = () => container.querySelector<HTMLButtonElement>("[data-testid=language-switch-trigger]")!;
const menu = () => container.querySelector<HTMLElement>("[role=menu]")!;
const items = () => [...container.querySelectorAll<HTMLAnchorElement>("[role=menuitemradio]")];
const key = (target: Element, name: string) => act(async () => { target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true })); });

describe("LanguageSwitch menu (zh page)", () => {
  it("opens on click with the current language focused, and closes on Escape back to the trigger", async () => {
    expect(menu().hidden).toBe(true);
    await act(async () => trigger().click());
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    expect(menu().hidden).toBe(false);
    expect(document.activeElement).toBe(items()[1]);
    expect(items().map((item) => [item.textContent, item.getAttribute("href"), item.getAttribute("aria-checked")]))
      .toEqual([["English", "/learn?ref=x", "false"], ["简体中文", "/zh-hans/learn?ref=x", "true"]]);
    await key(document.activeElement!, "Escape");
    expect(menu().hidden).toBe(true);
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger());
  });

  it("moves focus with the arrow keys, Home and End (wrapping), and opens from the trigger with ArrowDown", async () => {
    await key(trigger(), "ArrowDown");
    expect(menu().hidden).toBe(false);
    expect(document.activeElement).toBe(items()[1]);
    await key(document.activeElement!, "ArrowDown");
    expect(document.activeElement).toBe(items()[0]);
    await key(document.activeElement!, "ArrowUp");
    expect(document.activeElement).toBe(items()[1]);
    await key(document.activeElement!, "Home");
    expect(document.activeElement).toBe(items()[0]);
    await key(document.activeElement!, "End");
    expect(document.activeElement).toBe(items()[1]);
  });

  it("closes on a click outside, and on Tab", async () => {
    await act(async () => trigger().click());
    await act(async () => { container.querySelector("button:not([data-testid])")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); });
    expect(menu().hidden).toBe(true);
    await act(async () => trigger().click());
    await key(document.activeElement!, "Tab");
    expect(menu().hidden).toBe(true);
  });

  it("adds the query string on the client without remounting the links (focus survives hydration)", () => {
    expect(items().map((item) => item.getAttribute("href"))).toEqual(["/learn?ref=x", "/zh-hans/learn?ref=x"]);
  });

  it("navigates by the link alone: no click handler on the options, no cookie or storage", () => {
    for (const item of items()) expect(item.onclick).toBeNull();
    expect(document.cookie).toBe("");
  });
});
