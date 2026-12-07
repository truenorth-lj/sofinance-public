import { markPositionClosed } from "@/lib/portfolio/update-position-tracking";
import { NO_STORE_HEADERS } from "@/lib/http/no-store";
import { z } from "zod";
import "server-only";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  positionMint: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  wallet: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
});

/** Best-effort freeze after a confirmed full withdraw or close. Does not wait on the write. */
export async function POST(request: Request) {
  try {
    const { positionMint, wallet } = requestSchema.parse(await request.json());
    markPositionClosed(positionMint, new Date(), wallet);
    return Response.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch {
    return Response.json({ error: "Invalid request" }, { status: 400, headers: NO_STORE_HEADERS });
  }
}
