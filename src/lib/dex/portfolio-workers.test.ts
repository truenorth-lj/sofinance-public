import { afterEach, describe, expect, it, vi } from "vitest";
import { portfolioAbortable, PORTFOLIO_HISTORY_DEADLINE_MS, PORTFOLIO_POSITION_DEADLINE_MS } from "./portfolio-workers";

describe("portfolio worker deadlines", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("keeps the history deadline inside the row deadline", () => {
    expect(PORTFOLIO_HISTORY_DEADLINE_MS).toBeLessThan(PORTFOLIO_POSITION_DEADLINE_MS);
  });

  it("rejects hanging work as soon as the signal aborts", async () => {
    vi.useFakeTimers();
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException("deadline", "TimeoutError")), ms);
      return controller.signal;
    });
    const pending = portfolioAbortable(new Promise(() => {}), AbortSignal.timeout(PORTFOLIO_POSITION_DEADLINE_MS));
    const failed = expect(pending).rejects.toMatchObject({ name: "TimeoutError" });
    await vi.advanceTimersByTimeAsync(PORTFOLIO_POSITION_DEADLINE_MS + 1);
    await failed;
  });
});
