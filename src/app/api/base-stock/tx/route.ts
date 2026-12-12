import { matchListedPoolKey, prepareAddLiquidityTx, type AddLiquidityRequest } from "@/lib/base-stock/add-liquidity";
import { stockLpBlocked, US_STOCK_LP_MESSAGE } from "@/lib/base-stock/geoblock";
import { isStockHoursPool, STOCK_HOURS_HOOK } from "@/lib/base-stock/stock-hours-hook";
import { NO_STORE_HEADERS } from "@/lib/http/no-store";
import { requestCountry } from "@/lib/request-origin/country";

export const dynamic = "force-dynamic";

type Body = Partial<AddLiquidityRequest> & {
  tokenAddress?: string;
  quoteAddress?: string;
  feeTierPct?: number | null;
};

export async function POST(request: Request) {
  if (stockLpBlocked(requestCountry(request.headers)?.country)) {
    return Response.json({ error: US_STOCK_LP_MESSAGE }, { status: 403, headers: NO_STORE_HEADERS });
  }
  let body: Body;
  try {
    body = await request.json() as Body;
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400, headers: NO_STORE_HEADERS });
  }
  try {
    const poolId = String(body.poolId ?? "");
    const chainId = Number(body.chainId ?? (isStockHoursPool(poolId) ? STOCK_HOURS_HOOK.chainId : 8453));
    if (chainId === 8453) {
      return Response.json(
        { error: "Base mainnet transactions are not built. Use the Stock Hours Hook pool on Base Sepolia." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    const listed = !isStockHoursPool(poolId) && body.currency0 === undefined
      ? matchListedPoolKey({
        poolId,
        tokenAddress: String(body.tokenAddress ?? ""),
        quoteAddress: String(body.quoteAddress ?? ""),
        feeTierPct: typeof body.feeTierPct === "number" ? body.feeTierPct : null,
        hooks: body.hooks,
      })
      : null;
    if (!isStockHoursPool(poolId) && body.currency0 === undefined && !listed) {
      return Response.json(
        { error: "This indexed pool does not include its pool key, so no transaction is shown." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    const tx = await prepareAddLiquidityTx({
      chainId,
      poolId,
      recipient: String(body.recipient ?? ""),
      amount0: String(body.amount0 ?? ""),
      amount1: String(body.amount1 ?? ""),
      tickLower: body.tickLower,
      tickUpper: body.tickUpper,
      priceLower: body.priceLower,
      priceUpper: body.priceUpper,
      sqrtPriceX96: body.sqrtPriceX96,
      slippageBps: body.slippageBps,
      deadline: body.deadline,
      currency0: body.currency0 ?? listed?.currency0,
      currency1: body.currency1 ?? listed?.currency1,
      fee: body.fee ?? listed?.fee,
      tickSpacing: body.tickSpacing ?? listed?.tickSpacing,
      hooks: body.hooks ?? listed?.hooks,
    });
    return Response.json(tx, { headers: NO_STORE_HEADERS });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not prepare the transaction.";
    return Response.json({ error: message }, { status: 400, headers: NO_STORE_HEADERS });
  }
}
