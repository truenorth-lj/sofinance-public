import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CHUNK_SKEW_RELOAD_STORAGE_KEY,
  installChunkSkewReload,
  isChunkLoadFailure,
  isChunkSkewError,
  isMinifiedExportMismatch,
  isSafariWebpackModuleCall,
  parseChunkSkewReloadRecord,
  resolveChunkSkewBuildId,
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

function mockEventTarget(): EventTarget {
  const listeners = new Map<string, Set<EventListener>>();
  return {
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

  it("does not match when the stack is missing", () => {
    expect(isMinifiedExportMismatch({ message: "n.YjP is not a function" })).toBe(false);
    expect(isMinifiedExportMismatch({ message: "n.YjP is not a function", stack: "" })).toBe(false);
  });

  it("ignores ordinary TypeErrors, even when minified-looking names appear in app source", () => {
    expect(isMinifiedExportMismatch({ message: "foo is not a function", stack: NEXT_STACK })).toBe(false);
    expect(isMinifiedExportMismatch({ message: "n.map is not a function", stack: NEXT_STACK })).toBe(false);
    expect(isMinifiedExportMismatch({ message: "x.YjP is not a function", stack: APP_STACK })).toBe(false);
    expect(isMinifiedExportMismatch({
      message: "e.AbC is not a function",
      stack: APP_STACK,
    })).toBe(false);
    expect(isMinifiedExportMismatch({
      message: "callback is not a function",
      stack: NEXT_STACK,
    })).toBe(false);
  });
});

describe("isSafariWebpackModuleCall", () => {
  const safari = {
    name: "TypeError",
    message: "undefined is not an object (evaluating 'b[e].call')",
    stack: NEXT_STACK,
  };

  it("matches SOFINANCE-PUBLIC-2A Safari webpack module-table misses on a Next chunk stack", () => {
    expect(isSafariWebpackModuleCall(safari)).toBe(true);
    expect(isSafariWebpackModuleCall({
      ...safari,
      message: "undefined is not an object (evaluating 't[e].call')",
    })).toBe(true);
  });

  it("does not match without a Next chunk stack, or for a different Safari TypeError", () => {
    expect(isSafariWebpackModuleCall({ message: safari.message })).toBe(false);
    expect(isSafariWebpackModuleCall({ message: safari.message, stack: "" })).toBe(false);
    expect(isSafariWebpackModuleCall({ message: safari.message, stack: APP_STACK })).toBe(false);
    expect(isSafariWebpackModuleCall({
      message: "undefined is not an object (evaluating 'foo.bar')",
      stack: NEXT_STACK,
    })).toBe(false);
    expect(isSafariWebpackModuleCall({
      message: "undefined is not an object (evaluating 'b.call')",
      stack: NEXT_STACK,
    })).toBe(false);
    expect(isSafariWebpackModuleCall({
      message: "Cannot read properties of undefined (reading 'call')",
      stack: NEXT_STACK,
    })).toBe(false);
  });
});

describe("isChunkSkewError", () => {
  it("is the union of load failures, minified export mismatches, and Safari webpack module-table misses", () => {
    expect(isChunkSkewError({ name: "ChunkLoadError", message: "Loading chunk 1 failed." })).toBe(true);
    expect(isChunkSkewError({ message: "n.YjP is not a function", stack: NEXT_STACK })).toBe(true);
    expect(isChunkSkewError({
      message: "undefined is not an object (evaluating 'b[e].call')",
      stack: NEXT_STACK,
    })).toBe(true);
    expect(isChunkSkewError({ message: "Wallet scan failed" })).toBe(false);
    expect(isChunkSkewError({
      message: "undefined is not an object (evaluating 'b[e].call')",
      stack: APP_STACK,
    })).toBe(false);
  });
});

describe("resolveChunkSkewBuildId", () => {
  it("prefers an explicit id, then NEXT_PUBLIC_SOFI_BUILD_ID, then __NEXT_DATA__.buildId", () => {
    expect(resolveChunkSkewBuildId({
      buildId: "explicit",
      env: { NEXT_PUBLIC_SOFI_BUILD_ID: "from-env" },
      nextData: { buildId: "from-next-data" },
    })).toBe("explicit");
    expect(resolveChunkSkewBuildId({
      env: { NEXT_PUBLIC_SOFI_BUILD_ID: "from-env" },
      nextData: { buildId: "from-next-data" },
    })).toBe("from-env");
    expect(resolveChunkSkewBuildId({
      env: { NEXT_PUBLIC_SOFI_BUILD_ID: "  " },
      nextData: { buildId: "from-next-data" },
    })).toBe("from-next-data");
    expect(resolveChunkSkewBuildId({ env: {}, nextData: { buildId: "" } })).toBeUndefined();
  });
});

describe("shouldReloadForChunkSkew", () => {
  const error = { message: "n.YjP is not a function", stack: NEXT_STACK };

  it("reloads once per build id and never again for that same id", () => {
    const storage = memoryStorage();
    expect(shouldReloadForChunkSkew(error, storage, "build-a")).toBe(true);
    expect(parseChunkSkewReloadRecord(storage.getItem(CHUNK_SKEW_RELOAD_STORAGE_KEY))).toEqual({
      ids: ["build-a"],
      count: 1,
    });
    expect(shouldReloadForChunkSkew(error, storage, "build-a")).toBe(false);
    expect(parseChunkSkewReloadRecord(storage.getItem(CHUNK_SKEW_RELOAD_STORAGE_KEY))).toEqual({
      ids: ["build-a"],
      count: 1,
    });
  });

  it("allows one reload for a later build id after the previous build already reloaded", () => {
    const storage = memoryStorage();
    expect(shouldReloadForChunkSkew(error, storage, "build-a")).toBe(true);
    expect(shouldReloadForChunkSkew(error, storage, "build-b")).toBe(true);
    expect(shouldReloadForChunkSkew(error, storage, "build-b")).toBe(false);
  });

  it("caps reloads at once per session when no build id is available", () => {
    const storage = memoryStorage();
    expect(shouldReloadForChunkSkew(error, storage)).toBe(true);
    expect(shouldReloadForChunkSkew(error, storage)).toBe(false);
    expect(shouldReloadForChunkSkew(error, storage, undefined)).toBe(false);
  });

  it("does not reload or write storage for an unrelated error", () => {
    const storage = memoryStorage();
    expect(shouldReloadForChunkSkew({ message: "boom" }, storage, "build-a")).toBe(false);
    expect(storage.store[CHUNK_SKEW_RELOAD_STORAGE_KEY]).toBeUndefined();
  });

  it("reloads once per build for the Safari webpack module-table miss, then stops", () => {
    const storage = memoryStorage();
    const safari = {
      message: "undefined is not an object (evaluating 'b[e].call')",
      stack: NEXT_STACK,
    };
    expect(shouldReloadForChunkSkew(safari, storage, "build-a")).toBe(true);
    expect(shouldReloadForChunkSkew(safari, storage, "build-a")).toBe(false);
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
    expect(shouldReloadForChunkSkew({ name: "ChunkLoadError", message: "Loading chunk 1 failed." }, storage, "build-a")).toBe(false);
  });
});

describe("installChunkSkewReload", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reloads after a short delay on an unhandled rejection, and uninstalls", () => {
    vi.useFakeTimers();
    const target = mockEventTarget();
    const reload = vi.fn();
    const storage = memoryStorage();
    const uninstall = installChunkSkewReload({
      target,
      storage,
      reload,
      delayMs: 300,
      buildId: "build-a",
    });

    target.dispatchEvent(new Event("unhandledrejection"));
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
    target.dispatchEvent(again);
    vi.advanceTimersByTime(300);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("reloads after a short delay on a window error event", () => {
    vi.useFakeTimers();
    const target = mockEventTarget();
    const reload = vi.fn();
    const storage = memoryStorage();
    installChunkSkewReload({
      target,
      storage,
      reload,
      delayMs: 300,
      buildId: "build-a",
    });

    const event = new Event("error") as ErrorEvent;
    Object.defineProperty(event, "error", {
      value: { name: "ChunkLoadError", message: "Loading chunk 1 failed." },
    });
    target.dispatchEvent(event);
    vi.advanceTimersByTime(300);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload when storage is unavailable", () => {
    vi.useFakeTimers();
    const target = mockEventTarget();
    const reload = vi.fn();
    const add = vi.fn();
    const trackedTarget = {
      addEventListener: add,
      removeEventListener: vi.fn(),
      dispatchEvent: target.dispatchEvent.bind(target),
    } as EventTarget;
    const uninstall = installChunkSkewReload({
      target: trackedTarget,
      storage: null,
      reload,
      delayMs: 300,
      buildId: "build-a",
    });

    expect(add).not.toHaveBeenCalled();
    const event = new Event("error") as ErrorEvent;
    Object.defineProperty(event, "error", {
      value: { name: "ChunkLoadError", message: "Loading chunk 1 failed." },
    });
    target.dispatchEvent(event);
    vi.advanceTimersByTime(300);
    expect(reload).not.toHaveBeenCalled();
    uninstall();
  });
});
