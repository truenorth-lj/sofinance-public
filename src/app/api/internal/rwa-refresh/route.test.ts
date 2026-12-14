import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/rwa-refresh", () => ({ refreshRwaSnapshots: vi.fn(), refreshBaseAprOnly: vi.fn() }));
vi.mock("@/lib/sentry/capture", () => ({ captureApiRouteError: vi.fn() }));
import { refreshBaseAprOnly, refreshRwaSnapshots } from "@/lib/rwa-refresh";
import { captureApiRouteError } from "@/lib/sentry/capture";
import { GET, POST, maxDuration } from "./route";

const secret = "test-only-".repeat(8);
const result = { discovery: { status: "skipped" }, apr: { status: "ok" } };
const baseResult = { baseApr: { status: "ok" } };
function request(method: string, body?: string, query = "", auth: string | null = secret) {
  return new Request(`https://app.invalid/api/internal/rwa-refresh${query}`, {
    method, headers: auth ? { Authorization: `Bearer ${auth}` } : {}, ...(body === undefined ? {} : { body }),
  });
}
beforeEach(() => {
  vi.stubEnv("CRON_SECRET", secret);
  vi.stubEnv("SOFINANCE_RWA_REFRESH_ENABLED", "true");
  vi.stubEnv("SOFINANCE_RWA_NATIVE_CRON_ENABLED", "true");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.mocked(refreshRwaSnapshots).mockResolvedValue(result as Awaited<ReturnType<typeof refreshRwaSnapshots>>);
  vi.mocked(refreshBaseAprOnly).mockResolvedValue(baseResult as Awaited<ReturnType<typeof refreshBaseAprOnly>>);
});
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });
describe("native cron adapter", () => {
  it("runs a bodyless GET with normal due semantics and no-store", async () => {
    expect(maxDuration).toBe(300);
    const response = await GET(request("GET"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual(result);
    expect(refreshRwaSnapshots).toHaveBeenCalledWith({ force: false });
  });
  it("ignores query force and repeated ticks still use the normal lease path", async () => {
    await GET(request("GET", undefined, "?force=true"));
    await GET(request("GET", undefined, "?force=1"));
    expect(refreshRwaSnapshots).toHaveBeenCalledTimes(2);
    for (const call of vi.mocked(refreshRwaSnapshots).mock.calls) expect(call).toEqual([{ force: false }]);
  });
  it.each([null, "wrong"])("rejects absent/wrong authorization %s", async (auth) => {
    expect((await GET(request("GET", undefined, "", auth))).status).toBe(401);
    expect(refreshRwaSnapshots).not.toHaveBeenCalled();
  });
  it("rejects an unconfigured secret", async () => {
    vi.stubEnv("CRON_SECRET", undefined);
    expect((await GET(request("GET"))).status).toBe(401);
  });
  it("disables native GET by default while old timer POST still works", async () => {
    vi.stubEnv("SOFINANCE_RWA_NATIVE_CRON_ENABLED", undefined);
    expect((await GET(request("GET"))).status).toBe(503);
    expect(refreshRwaSnapshots).not.toHaveBeenCalled();
    expect((await POST(request("POST", "{}"))).status).toBe(200);
    expect(refreshRwaSnapshots).toHaveBeenCalledWith({ force: undefined });
  });
  it.each(["preview", "development"])("gates both methods in %s", async (environment) => {
    vi.stubEnv("VERCEL_ENV", environment);
    expect((await GET(request("GET"))).status).toBe(503);
    expect((await POST(request("POST", "{}"))).status).toBe(503);
    expect(refreshRwaSnapshots).not.toHaveBeenCalled();
  });
  it("gates both methods when refresh is disabled", async () => {
    vi.stubEnv("SOFINANCE_RWA_REFRESH_ENABLED", "false");
    expect((await GET(request("GET"))).status).toBe(503);
    expect((await POST(request("POST", "{}"))).status).toBe(503);
    expect(refreshRwaSnapshots).not.toHaveBeenCalled();
  });
  it.each(["", "null", "[]", "{", '{"force":"true"}', '{"extra":1}'])("preserves strict POST JSON for %s", async (body) => {
    expect((await POST(request("POST", body))).status).toBe(400);
    expect(refreshRwaSnapshots).not.toHaveBeenCalled();
  });
  it("preserves authenticated POST force", async () => {
    expect((await POST(request("POST", '{"force":true}'))).status).toBe(200);
    expect(refreshRwaSnapshots).toHaveBeenCalledWith({ force: true });
  });
  it("returns 503 for either failed job", async () => {
    for (const job of ["discovery", "apr"]) {
      vi.mocked(refreshRwaSnapshots).mockResolvedValue({ ...result, [job]: { status: "error" } } as Awaited<ReturnType<typeof refreshRwaSnapshots>>);
      expect((await GET(request("GET"))).status).toBe(503);
    }
  });
  it("sanitizes thrown errors before monitoring and recovers on the next tick", async () => {
    const password = "super-secret-db-password";
    const databaseUrl = `postgres://sofinance_owner:${password}@ep-private.neon.tech/sofinance`;
    const failure = Object.assign(new Error(`connect failed ${databaseUrl} DATABASE_URL=${databaseUrl}`), { code: "08006" });
    failure.name = "PostgresError";
    vi.mocked(refreshRwaSnapshots).mockRejectedValueOnce(failure);
    const response = await GET(request("GET"));
    expect(response.status).toBe(503);
    const body = await response.text();
    expect(body).toContain("RWA refresh temporarily unavailable");
    expect(body).not.toContain(password);
    expect(body).not.toContain("postgres://");
    expect(body).not.toContain("DATABASE_URL");
    const [captured, options] = vi.mocked(captureApiRouteError).mock.calls[0] ?? [];
    const monitored = captured as Error & { pgCode?: string; code?: string; message: string };
    expect(monitored.message).toBe("RWA refresh temporarily unavailable");
    expect(monitored.name).toBe("PostgresError");
    expect(monitored.pgCode).toBe("08006");
    expect(options).toMatchObject({ route: "/api/internal/rwa-refresh", status: 503, job: "rwa-refresh", fallback: "RWA refresh temporarily unavailable" });
    const payload = JSON.stringify(vi.mocked(captureApiRouteError).mock.calls, (_key, item) => (
      item instanceof Error ? { ...item, name: item.name, message: item.message, stack: item.stack } : item
    ));
    expect(payload).not.toContain(password);
    expect(payload).not.toContain("postgres://");
    expect(payload).not.toContain("DATABASE_URL");
    expect(payload).not.toContain("neon.tech");
    expect((await GET(request("GET"))).status).toBe(200);
  });
  it("runs only the Base APR job for GET ?job=base-apr and still ignores force", async () => {
    expect((await GET(request("GET", undefined, "?job=base-apr"))).status).toBe(200);
    expect((await GET(request("GET", undefined, "?job=base-apr&force=true"))).status).toBe(200);
    expect(refreshBaseAprOnly).toHaveBeenCalledTimes(2);
    for (const call of vi.mocked(refreshBaseAprOnly).mock.calls) expect(call).toEqual([{ force: false }]);
    expect(refreshRwaSnapshots).not.toHaveBeenCalled();
  });
  it("keeps job=full on the full refresh", async () => {
    expect((await GET(request("GET", undefined, "?job=full"))).status).toBe(200);
    expect(refreshRwaSnapshots).toHaveBeenCalledWith({ force: false });
    expect(refreshBaseAprOnly).not.toHaveBeenCalled();
  });
  it.each(["?job=solana", "?job="])("rejects unknown GET job %s", async (query) => {
    expect((await GET(request("GET", undefined, query))).status).toBe(400);
    expect(refreshRwaSnapshots).not.toHaveBeenCalled();
    expect(refreshBaseAprOnly).not.toHaveBeenCalled();
  });
  it("runs only the Base APR job from a POST job field", async () => {
    expect((await POST(request("POST", '{"job":"base-apr"}'))).status).toBe(200);
    expect(refreshBaseAprOnly).toHaveBeenCalledWith({ force: undefined });
    expect((await POST(request("POST", '{"job":"base-apr","force":true}'))).status).toBe(200);
    expect(refreshBaseAprOnly).toHaveBeenLastCalledWith({ force: true });
    expect(refreshRwaSnapshots).not.toHaveBeenCalled();
  });
  it("rejects an unknown POST job", async () => {
    expect((await POST(request("POST", '{"job":"solana"}'))).status).toBe(400);
    expect(refreshBaseAprOnly).not.toHaveBeenCalled();
    expect(refreshRwaSnapshots).not.toHaveBeenCalled();
  });
  it("does not run a Base-only GET while native cron is off", async () => {
    vi.stubEnv("SOFINANCE_RWA_NATIVE_CRON_ENABLED", undefined);
    expect((await GET(request("GET", undefined, "?job=base-apr"))).status).toBe(503);
    expect(refreshBaseAprOnly).not.toHaveBeenCalled();
    expect(refreshRwaSnapshots).not.toHaveBeenCalled();
  });
  it("returns 503 when the Base-only job errors", async () => {
    vi.mocked(refreshBaseAprOnly).mockResolvedValue({ baseApr: { status: "error" } } as Awaited<ReturnType<typeof refreshBaseAprOnly>>);
    expect((await GET(request("GET", undefined, "?job=base-apr"))).status).toBe(503);
  });
  it("still requires the bearer for the Base-only job", async () => {
    expect((await GET(request("GET", undefined, "?job=base-apr", null))).status).toBe(401);
    expect((await POST(request("POST", '{"job":"base-apr"}', "", null))).status).toBe(401);
    expect(refreshBaseAprOnly).not.toHaveBeenCalled();
  });
});
