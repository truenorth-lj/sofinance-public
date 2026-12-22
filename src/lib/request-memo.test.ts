import { describe, expect, it, vi } from "vitest";
import { memoizeRequest } from "./request-memo";

describe("memoizeRequest", () => {
  it("runs the loader once for concurrent callers with the same key", async () => {
    let resolveLoad: (value: string) => void = () => undefined;
    const load = vi.fn((id: string) => new Promise<string>((resolve) => {
      void id;
      resolveLoad = resolve;
    }));
    const read = memoizeRequest(load, (id: string) => id);

    const first = read("pool-a");
    const second = read("pool-a");
    const third = read("pool-a");
    expect(load).toHaveBeenCalledTimes(1);

    resolveLoad("ok");
    await expect(Promise.all([first, second, third])).resolves.toEqual(["ok", "ok", "ok"]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("does not share in-flight work across different keys", async () => {
    const load = vi.fn(async (id: string) => id);
    const read = memoizeRequest(load, (id: string) => id);
    await expect(Promise.all([read("a"), read("b")])).resolves.toEqual(["a", "b"]);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("does not pin a failed load", async () => {
    const load = vi.fn()
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce("ok");
    const read = memoizeRequest(load, () => "k");
    await expect(read()).rejects.toThrow("down");
    await expect(read()).resolves.toBe("ok");
    expect(load).toHaveBeenCalledTimes(2);
  });
});
