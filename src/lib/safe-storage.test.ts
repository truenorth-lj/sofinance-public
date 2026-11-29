// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { safeLocalStorage, safeSessionStorage } from "./safe-storage";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("safeLocalStorage", () => {
  it("reads and writes through the real localStorage when it is available", () => {
    const key = "sofi-test-safe-storage";
    safeLocalStorage().removeItem(key);
    safeLocalStorage().setItem(key, "ok");
    expect(safeLocalStorage().getItem(key)).toBe("ok");
    expect(window.localStorage.getItem(key)).toBe("ok");
    safeLocalStorage().removeItem(key);
  });

  it("falls back to memory when reading localStorage throws SecurityError", () => {
    vi.stubGlobal("localStorage", undefined);
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() { throw new DOMException("Access is denied for this document.", "SecurityError"); },
    });
    const storage = safeLocalStorage();
    expect(() => storage.setItem("k", "v")).not.toThrow();
    expect(storage.getItem("k")).toBe("v");
  });
});

describe("safeSessionStorage", () => {
  it("falls back to memory when sessionStorage is blocked", () => {
    Object.defineProperty(window, "sessionStorage", {
      configurable: true,
      get() { throw new DOMException("The operation is insecure.", "SecurityError"); },
    });
    const storage = safeSessionStorage();
    storage.setItem("k", "v");
    expect(storage.getItem("k")).toBe("v");
  });
});
