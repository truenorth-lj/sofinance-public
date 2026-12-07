/**
 * Recover from Next.js / webpack deploy skew: a tab that kept old HTML or
 * hashed chunks after a Railway deploy can throw ChunkLoadError (old file is
 * gone) or a minified export TypeError such as `n.YjP is not a function`
 * (SOFINANCE-PUBLIC-1Z / 1P: stale chunk mixed with a new module graph).
 *
 * Reloads the page once per cooldown so the browser picks up the current
 * document and chunks. Real application bugs must not match these shapes.
 */

export const CHUNK_SKEW_RELOAD_STORAGE_KEY = "sofi:chunk-skew-reload-at";
export const CHUNK_SKEW_RELOAD_COOLDOWN_MS = 10_000;

export type ChunkSkewErrorLike = {
  name?: string;
  message?: string;
  stack?: string;
};

function readString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function normalizeChunkSkewError(error: unknown): ChunkSkewErrorLike {
  if (error && typeof error === "object") {
    const record = error as { name?: unknown; message?: unknown; stack?: unknown };
    return {
      name: readString(record.name),
      message: readString(record.message),
      stack: readString(record.stack),
    };
  }
  if (typeof error === "string") return { message: error };
  if (error === null || error === undefined) return { message: "" };
  return { message: String(error) };
}

export function isChunkLoadFailure(error: unknown): boolean {
  const { name, message } = normalizeChunkSkewError(error);
  if (name === "ChunkLoadError") return true;
  return /Loading (CSS )?chunk .+ failed/i.test(message ?? "");
}

/**
 * Webpack/terser namespace call after a stale/new chunk mix, e.g.
 * `n.YjP is not a function` and Safari's `l.YjP is not a function. (In 'l.YjP()', 'l.YjP' is undefined)`.
 * The callee is a 2–4 character mixed-case export on a single-letter binding.
 * All-lowercase methods (`n.map`) and source-file stacks are left alone.
 */
const MINIFIED_EXPORT_NOT_A_FUNCTION =
  /\b[a-z]\.(?=[A-Za-z0-9]*[A-Z])(?=[A-Za-z0-9]*[a-z])[A-Za-z0-9]{2,4} is not a function/;

function stackLooksLikeNextChunk(stack: string): boolean {
  return /_next\/static\/chunks\//.test(stack) || /webpackChunk_N_E/.test(stack);
}

export function isMinifiedExportMismatch(error: unknown): boolean {
  const { message, stack } = normalizeChunkSkewError(error);
  if (!MINIFIED_EXPORT_NOT_A_FUNCTION.test(message ?? "")) return false;
  if (!stack) return true;
  return stackLooksLikeNextChunk(stack);
}

export function isChunkSkewError(error: unknown): boolean {
  return isChunkLoadFailure(error) || isMinifiedExportMismatch(error);
}

export type ChunkSkewReloadStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export function shouldReloadForChunkSkew(
  error: unknown,
  storage: ChunkSkewReloadStorage,
  now: number,
  cooldownMs: number = CHUNK_SKEW_RELOAD_COOLDOWN_MS,
): boolean {
  if (!isChunkSkewError(error)) return false;
  try {
    const previous = storage.getItem(CHUNK_SKEW_RELOAD_STORAGE_KEY);
    if (previous) {
      const at = Number(previous);
      if (Number.isFinite(at) && now - at < cooldownMs) return false;
    }
    storage.setItem(CHUNK_SKEW_RELOAD_STORAGE_KEY, String(now));
    return true;
  } catch {
    // sessionStorage may be blocked; skip rather than reload in a loop.
    return false;
  }
}

export type InstallChunkSkewReloadOptions = {
  target?: Pick<EventTarget, "addEventListener" | "removeEventListener">;
  storage?: ChunkSkewReloadStorage;
  reload?: () => void;
  now?: () => number;
  delayMs?: number;
  cooldownMs?: number;
};

function defaultStorage(): ChunkSkewReloadStorage | undefined {
  try {
    if (typeof sessionStorage === "undefined") return undefined;
    return sessionStorage;
  } catch {
    return undefined;
  }
}

/**
 * Listen for window `error` and `unhandledrejection`. Returns an uninstall
 * function. Safe to call when `window` / `sessionStorage` are missing (SSR).
 */
export function installChunkSkewReload(
  options: InstallChunkSkewReloadOptions = {},
): () => void {
  const target = options.target ?? (typeof window === "undefined" ? undefined : window);
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const reload = options.reload ?? (() => {
    window.location.reload();
  });
  const now = options.now ?? Date.now;
  const delayMs = options.delayMs ?? 300;
  const cooldownMs = options.cooldownMs ?? CHUNK_SKEW_RELOAD_COOLDOWN_MS;

  if (!target || !storage) return () => undefined;

  let scheduled = false;
  const maybeReload = (error: unknown) => {
    if (scheduled) return;
    if (!shouldReloadForChunkSkew(error, storage, now(), cooldownMs)) return;
    scheduled = true;
    setTimeout(() => {
      reload();
    }, delayMs);
  };

  const onError = (event: Event) => {
    maybeReload((event as ErrorEvent).error ?? (event as ErrorEvent).message);
  };
  const onRejection = (event: Event) => {
    maybeReload((event as PromiseRejectionEvent).reason);
  };

  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onRejection);
  return () => {
    target.removeEventListener("error", onError);
    target.removeEventListener("unhandledrejection", onRejection);
  };
}
