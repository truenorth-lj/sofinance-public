import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CHUNK_SKEW_RELOAD_STORAGE_KEY,
  installChunkSkewReload,
  isChunkLoadFailure,
  isChunkSkewError,
  isMinifiedExportMismatch,
  shouldReloadForChunkSkew,
} from "./chunk-skew-reload";

const NEXT_STACK = "at b (app:///_next/static/chunks/webpack-b2f6216874715730.js:1:161)\n at 68054 (app:///_next/static/chunks/9727-b7ada834c2748f9c.js:1:53008)";
const APP_STACK = "at openPosition (src/components/transactions/open/open-position-modal.tsx:40:2)";

function memoryStorage(initial: Record<string, string> = {}) {
  const store: Record<string, string> = { ...initial };
  return {
    store,
    getItem(key: string): string | null {
      const value = store[key];
      return value === undefined ? null : value;
    },
    setItem(key: string, value: string) {
      store[key] = value;
    },
  };
}

describe("isChunkLoadFailure", () => {
  it("matches webpack ChunkLoadError and loading-chunk messages", () => {
    expect(isChunkLoadFailure({ name: "ChunkLoadError", message: "Loading chunk 9727 failed." })).toBe(true);
    expect(isChunkLoadFailure({ message: "Loading CSS chunk 6830 failed.\n(timeout: https://sofinancelab.xyz/_next/static/css/x.css)" })).toBe(true);
    expect(isChunkLoadFailure({ message: "Loading chunk 12 failed.\n(missing: https://example.com/_next/static/chunks/x.js)" })).toBe(true);
  });

  it("does not match unrelated errors", () => {
    expect(isChunkLoadFailure({ name: "TypeError", message: "n.YjP is not a function" })).toBe(false);
    expect(isChunkLoadFailure({ message: "Network Error" })).toBe(false);
  });
});

describe("isMinifiedExportMismatch", () => {
  it("matches SOFINANCE-PUBLIC-1Z and 1P messages", () => {
    expect(isMinifiedExportMismatch({
      name: "TypeError",
      message: "n.YjP is not a function",
      stack: NEXT_STACK,
    })).toBe(true);
    expect(isMinifiedExportMismatch({
      name: "TypeError",
      message: "l.YjP is not a function. (In 'l.YjP()', 'l.YjP' is undefined)",
      stack: NEXT_STACK,
    })).toBe(true);
  });

  it("matches a message without a stack (some browsers omit it)", () => {
    expect(isMinifiedExportMismatch({ message: "n.YjP is not a function" })).toBe(true);
  });

  it("ignores ordinary TypeErrors, even when minified-looking names appear in app source", () => {
    expect(isMinifiedExportMismatch({ message: "foo is not a function", stack: NEXT_STACK })).toBe(false);
    expect(isMinifiedExportMismatch({ message: "n.map is not a function", stack: NEXT_STACK })).toBe(false);
    expect(isMinifiedExportMismatch({ message: "x.YjP is not a function", stack: APP_STACK })).toBe(false);
    expect(isMinifiedExportMismatch({
      message: "callback is not a function",
      stack: NEXT_STACK,
    })).toBe(false);
  });
});

describe("isChunkSkewError", () => {
  it("is the union of load failures and minified export mismatches", () => {
    expect(isChunkSkewError({ name: "ChunkLoadError", message: "Loading chunk 1 failed." })).toBe(true);
    expect(isChunkSkewError({ message: "n.YjP is not a function", stack: NEXT_STACK })).toBe(true);
    expect(isChunkSkewError({ message: "Wallet scan failed" })).toBe(false);
  });
});

describe("shouldReloadForChunkSkew", () => {
  it("reloads once, then respects the cooldown", () => {
    const storage = memoryStorage();
    const error = { message: "n.YjP is not a function", stack: NEXT_STACK };
    expect(shouldReloadForChunkSkew(error, storage, 1_000)).toBe(true);
    expect(storage.store[CHUNK_SKEW_RELOAD_STORAGE_KEY]).toBe("1000");
    expect(shouldReloadForChunkSkew(error, storage, 1_000 + 9_999)).toBe(false);
    expect(shouldReloadForChunkSkew(error, storage, 1_000 + 10_000)).toBe(true);
  });

  it("does not reload or write storage for an unrelated error", () => {
    const storage = memoryStorage();
    expect(shouldReloadForChunkSkew({ message: "boom" }, storage, 1_000)).toBe(false);
    expect(storage.store[CHUNK_SKEW_RELOAD_STORAGE_KEY]).toBeUndefined();
  });

  it("does not reload when storage throws (private mode)", () => {
    const storage = {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("blocked");
      },
    };
    expect(shouldReloadForChunkSkew({ name: "ChunkLoadError", message: "Loading chunk 1 failed." }, storage, 1_000)).toBe(false);
  });
});

describe("installChunkSkewReload", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reloads after a short delay on an unhandled rejection, and uninstalls", () => {
    vi.useFakeTimers();
    const listeners = new Map<string, Set<EventListener>>();
    const target: EventTarget = {
      addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
        const fn = typeof listener === "function" ? listener : listener.handleEvent;
        const set = listeners.get(type) ?? new Set();
        set.add(fn);
        listeners.set(type, set);
      },
      removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
        const fn = typeof listener === "function" ? listener : listener.handleEvent;
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(event: Event) {
        for (const fn of listeners.get(event.type) ?? []) fn(event);
        return true;
      },
    } as EventTarget;

    const reload = vi.fn();
    const storage = memoryStorage();
    const uninstall = installChunkSkewReload({
      target,
      storage,
      reload,
      now: () => 5_000,
      delayMs: 300,
    });

    target.dispatchEvent(new Event("unhandledrejection"));
    // Event without a reason should not match; inject a proper rejection-like event.
    const rejection = new Event("unhandledrejection") as PromiseRejectionEvent;
    Object.defineProperty(rejection, "reason", {
      value: { message: "n.YjP is not a function", stack: NEXT_STACK },
    });
    target.dispatchEvent(rejection);
    expect(reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(299);
    expect(reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(reload).toHaveBeenCalledTimes(1);

    uninstall();
    const again = new Event("unhandledrejection") as PromiseRejectionEvent;
    Object.defineProperty(again, "reason", {
      value: { name: "ChunkLoadError", message: "Loading chunk 1 failed." },
    });
    // cooldown would also block; move clock and use a fresh storage window after uninstall
    target.dispatchEvent(again);
    vi.advanceTimersByTime(300);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("is a no-op when storage is unavailable", () => {
    const reload = vi.fn();
    const uninstall = installChunkSkewReload({
      target: { addEventListener() {}, removeEventListener() {} },
      storage: undefined,
      reload,
    });
    uninstall();
    expect(reload).not.toHaveBeenCalled();
  });
});
