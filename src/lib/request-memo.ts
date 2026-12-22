/**
 * Deduplicate identical async reads that overlap in time.
 *
 * Concurrent callers share one in-flight promise. Failures are not kept: the
 * in-flight entry is dropped when the promise settles, so the next caller retries.
 * This module stays free of React so transaction prepare paths can import APR
 * readers without pulling an adapter package.
 */
export function memoizeRequest<Args extends unknown[], Result>(
  fn: (...args: Args) => Promise<Result>,
  keyOf: (...args: Args) => string,
): (...args: Args) => Promise<Result> {
  const pending = new Map<string, Promise<Result>>();
  return (...args: Args): Promise<Result> => {
    const key = keyOf(...args);
    const existing = pending.get(key);
    if (existing) return existing;
    let load: Promise<Result>;
    try {
      load = fn(...args);
    } catch (error) {
      load = Promise.reject(error);
    }
    const started: Promise<Result> = load.finally(() => {
      if (pending.get(key) === started) pending.delete(key);
    });
    pending.set(key, started);
    return started;
  };
}
