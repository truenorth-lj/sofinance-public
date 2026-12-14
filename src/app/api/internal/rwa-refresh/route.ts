import { z } from "zod";
import { getRwaConfig } from "@/lib/config/rwa-env";
import { validRwaAuthorization } from "@/lib/rwa-auth";
import { refreshBaseAprOnly, refreshRwaSnapshots } from "@/lib/rwa-refresh";
import { errorForMonitoring } from "@/lib/refresh-monitoring";
import { captureApiRouteError } from "@/lib/sentry/capture";
import { NO_STORE_HEADERS } from "@/lib/http/no-store";
import { RWA_REFRESH_DISABLED_ERROR } from "@/lib/rwa-refresh-trigger";

// Literal for Next's static analysis; `RWA_REFRESH_MAX_DURATION_MS` (rwa-refresh.ts) budgets the jobs to it.
export const maxDuration = 300;
export function GET(request: Request) { return handleRefresh(request, "GET"); }
export function POST(request: Request) { return handleRefresh(request, "POST"); }

async function handleRefresh(request: Request, method: "GET" | "POST") {
  const config = getRwaConfig();
  if (
    !validRwaAuthorization(request.headers.get("authorization"), config.secret)
  )
    return Response.json(
      { error: "Unauthorized" },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  if (!config.refreshEnabled || config.isPreview || (method === "GET" && !config.nativeCronEnabled))
    return Response.json(
      { error: RWA_REFRESH_DISABLED_ERROR },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  let force: boolean | undefined = false;
  let baseOnly = false;
  if (method === "GET") {
    // `force` stays ignored on the query string. `job=base-apr` is the Base-only run; anything else known is the full run.
    const job = new URL(request.url).searchParams.get("job");
    if (job !== null && job !== "full" && job !== "base-apr")
      return Response.json({ error: "Invalid request" }, { status: 400, headers: NO_STORE_HEADERS });
    baseOnly = job === "base-apr";
  } else {
    const parsed = z.object({ force: z.boolean().optional(), job: z.enum(["full", "base-apr"]).optional() }).strict()
      .safeParse(await request.json().catch(() => null));
    if (!parsed.success)
      return Response.json({ error: "Invalid request" }, { status: 400, headers: NO_STORE_HEADERS });
    force = parsed.data.force;
    baseOnly = parsed.data.job === "base-apr";
  }
  // GET never accepts force, so a query cannot bypass due/lease admission.
  try {
    if (baseOnly) {
      const result = await refreshBaseAprOnly({ force });
      return Response.json(result, {
        status: result.baseApr.status === "error" ? 503 : 200,
        headers: NO_STORE_HEADERS,
      });
    }
    const result = await refreshRwaSnapshots({ force });
    return Response.json(result, {
      status: result.discovery.status === "error" || result.apr.status === "error" ? 503 : 200,
      headers: NO_STORE_HEADERS,
    });
  } catch (error) {
    // The HTTP body stays this fixed sentence. Monitoring gets the error name, SQLSTATE, and store code, not the raw message.
    const fallback = "RWA refresh temporarily unavailable";
    captureApiRouteError(errorForMonitoring(error, fallback), { request, route: "/api/internal/rwa-refresh", fallback, status: 503, job: "rwa-refresh" });
    return Response.json(
      { error: "RWA refresh temporarily unavailable" },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}
