import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/dex", () => ({ readLpExitPreview: vi.fn() }));
vi.mock("@/lib/sentry/capture", () => ({ captureApiRouteError: vi.fn() }));
vi.mock("@sofinance/engine/jupiter", () => ({ logExitPreviewFailure: vi.fn() }));

import { logExitPreviewFailure } from "@sofinance/engine/jupiter";
import { readLpExitPreview } from "@/lib/dex";
import { captureApiRouteError } from "@/lib/sentry/capture";
import { GET } from "./route";

const POSITION = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const request = () => new Request(`http://localhost/api/lp-decision/exit-preview?positionId=${POSITION}`);

describe("GET /api/lp-decision/exit-preview", () => {
  afterEach(() => vi.clearAllMocks());

  it("answers 499 and reports nothing when the browser hung up mid-request (SOFINANCE-PUBLIC-1Q/1R)", async () => {
    vi.mocked(readLpExitPreview).mockRejectedValue(Object.assign(new Error(""), { name: "ResponseAborted" }));
    expect((await GET(request())).status).toBe(499);
    vi.mocked(readLpExitPreview).mockRejectedValue(new Error(`failed to get info about account ${POSITION}: ResponseAborted`));
    expect((await GET(request())).status).toBe(499);
    expect(captureApiRouteError).not.toHaveBeenCalled();
    expect(logExitPreviewFailure).not.toHaveBeenCalled();
  });

  it("still reports and answers 503 for a real upstream failure", async () => {
    vi.mocked(readLpExitPreview).mockRejectedValue(new Error("rpc exploded"));
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(captureApiRouteError).toHaveBeenCalledTimes(1);
  });
});
