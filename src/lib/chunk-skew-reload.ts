/**
 * Recover from Next.js / webpack deploy skew: a tab that kept old HTML or
 * hashed chunks after a Railway deploy can throw ChunkLoadError (old file is
 * gone), a minified export TypeError such as `n.YjP is not a function`
 * (SOFINANCE-PUBLIC-1Z / 1P: stale chunk mixed with a new module graph), or
 * Safari's `undefined is not an object (evaluating 'b[e].call')`
 * (SOFINANCE-PUBLIC-2A: webpack module table miss on a Next chunk).
 *
 * Reloads the page at most once per Next/Railway build (or once per tab
 * session if no build id is available) so the browser picks up the current
 * document and chunks. A persistent error after that reload — stale ISR HTML,
 * a half-rolled-out CDN, or a real bug — must not loop. Real application bugs
 * must not match these shapes.
 */

export const CHUNK_SKEW_RELOAD_STORAGE_KEY = "sofi:chunk-skew-reload";
/** When no build id can be resolved, allow this many reloads in the tab session. */
const CHUNK_SKEW_SESSION_RELOAD_CAP = 1;

type ChunkSkewErrorLike = {
  name?: string;
  message?: string;
  stack?: string;
};

type ChunkSkewReloadRecord = {
  ids: string[];
  count: number;
};

function readString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function trimId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function normalizeChunkSkewError(error: unknown): ChunkSkewErrorLike {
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
 * All-lowercase methods (`n.map`), source-file stacks, and errors with no stack
 * are left alone — an empty stack is not treated as a Next chunk stack.
 */
const MINIFIED_EXPORT_NOT_A_FUNCTION =
  /\b[a-z]\.(?=[A-Za-z0-9]*[A-Z])(?=[A-Za-z0-9]*[a-z])[A-Za-z0-9]{2,4} is not a function/;

function stackLooksLikeNextChunk(stack: string): boolean {
  return /_next\/static\/chunks\//.test(stack) || /webpackChunk_N_E/.test(stack);
}

export function isMinifiedExportMismatch(error: unknown): boolean {
  const { message, stack } = normalizeChunkSkewError(error);
  if (!MINIFIED_EXPORT_NOT_A_FUNCTION.test(message ?? "")) return false;
  if (!stack) return false;
  return stackLooksLikeNextChunk(stack);
}

/**
 * Safari/iOS WKWebView wording for a webpack module table miss after deploy skew
 * (SOFINANCE-PUBLIC-2A): `undefined is not an object (evaluating 'b[e].call')`.
 * Both identifiers are required, and the stack must name a Next chunk file.
 * The same TypeError from app source, or with no stack, is left alone.
 */
const SAFARI_WEBPACK_MODULE_CALL =
  /undefined is not an object \(evaluating '[A-Za-z_$][\w$]*\[[A-Za-z_$][\w$]*\]\.call'\)/;

export function isSafariWebpackModuleCall(error: unknown): boolean {
  const { message, stack } = normalizeChunkSkewError(error);
  if (!SAFARI_WEBPACK_MODULE_CALL.test(message ?? "")) return false;
  if (!stack) return false;
  return /_next\/static\/chunks/.test(stack);
}

export function isChunkSkewError(error: unknown): boolean {
  return isChunkLoadFailure(error) || isMinifiedExportMismatch(error) || isSafariWebpackModuleCall(error);
}

type ChunkSkewBuildIdInput = {
  buildId?: string;
  env?: Record<string, string | undefined>;
  nextData?: { buildId?: unknown };
};

function readGlobalNextDataBuildId(): string | undefined {
  try {
    const data = (globalThis as { __NEXT_DATA__?: { buildId?: unknown } }).__NEXT_DATA__;
    return trimId(data?.buildId);
  } catch {
    return undefined;
  }
}

/**
 * Prefer an explicit id, then the build-inlined commit SHA, then Next's
 * `__NEXT_DATA__.buildId` (pages router). Empty values are treated as missing.
 */
function readNamedPublicBuildId(env: ChunkSkewBuildIdInput["env"]): string | undefined {
  return trimId(env?.NEXT_PUBLIC_SOFI_BUILD_ID);
}

export function resolveChunkSkewBuildId(input: ChunkSkewBuildIdInput = {}): string | undefined {
  const explicit = trimId(input.buildId);
  if (explicit) return explicit;
  if (input.env) {
    const fromInput = readNamedPublicBuildId(input.env);
    if (fromInput) return fromInput;
  } else if (typeof process !== "undefined") {
    // Read only the public build-id keys; never pass the whole process.env object.
    const fromProcess = trimId(process.env.NEXT_PUBLIC_SOFI_BUILD_ID);
    if (fromProcess) return fromProcess;
  }
  if (input.nextData) return trimId(input.nextData.buildId);
  return readGlobalNextDataBuildId();
}

type ChunkSkewReloadStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export function parseChunkSkewReloadRecord(raw: string | null): ChunkSkewReloadRecord {
  if (!raw) return { ids: [], count: 0 };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return { ids: [], count: 0 };
    const record = parsed as { ids?: unknown; count?: unknown };
    const ids = Array.isArray(record.ids)
      ? record.ids.filter((id): id is string => typeof id === "string" && id.length > 0)
      : [];
    const count = typeof record.count === "number" && Number.isFinite(record.count) && record.count > 0
      ? Math.floor(record.count)
      : 0;
    return { ids, count };
  } catch {
    return { ids: [], count: 0 };
  }
}

export function shouldReloadForChunkSkew(
  error: unknown,
  storage: ChunkSkewReloadStorage,
  buildId?: string,
  sessionCap: number = CHUNK_SKEW_SESSION_RELOAD_CAP,
): boolean {
  if (!isChunkSkewError(error)) return false;
  try {
    const record = parseChunkSkewReloadRecord(storage.getItem(CHUNK_SKEW_RELOAD_STORAGE_KEY));
    const id = trimId(buildId);
    if (id) {
      if (record.ids.includes(id)) return false;
      record.ids = [...record.ids, id];
    } else if (record.count >= sessionCap) {
      return false;
    }
    record.count += 1;
    storage.setItem(CHUNK_SKEW_RELOAD_STORAGE_KEY, JSON.stringify(record));
    return true;
  } catch {
    // sessionStorage may be blocked; skip rather than reload in a loop.
    return false;
  }
}

type InstallChunkSkewReloadOptions = {
  target?: Pick<EventTarget, "addEventListener" | "removeEventListener">;
  /** Pass `null` when storage is unavailable; omit to use sessionStorage. */
  storage?: ChunkSkewReloadStorage | null;
  reload?: () => void;
  delayMs?: number;
  buildId?: string;
  sessionCap?: number;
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
  const delayMs = options.delayMs ?? 300;
  const buildId = resolveChunkSkewBuildId({ buildId: options.buildId });
  const sessionCap = options.sessionCap ?? CHUNK_SKEW_SESSION_RELOAD_CAP;

  if (!target || !storage) return () => undefined;

  let scheduled = false;
  const maybeReload = (error: unknown) => {
    if (scheduled) return;
    if (!shouldReloadForChunkSkew(error, storage, buildId, sessionCap)) return;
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
