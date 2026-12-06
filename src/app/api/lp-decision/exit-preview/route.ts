import "@/lib/engine-host";
import { logExitPreviewFailure } from "@sofinance/engine/jupiter";
import { PositionAccountInvalidError, POSITION_NOT_FOUND_CODE, POSITION_NOT_FOUND_MESSAGE } from "@sofinance/engine/lp-exit-errors";
import { readLpExitPreview } from "@/lib/dex";
import { CLIENT_CLOSED_REQUEST_STATUS, isClientAbortError } from "@/lib/client-abort";
import { publicErrorCode, sanitizePublicError } from "@/lib/public-error";
import { captureApiRouteError } from "@/lib/sentry/capture";
import { RPC_UNAVAILABLE_MESSAGE } from "@sofinance/engine/rpc/errors";
export const dynamic="force-dynamic";
export async function GET(request:Request){
 const url=new URL(request.url),positionId=url.searchParams.get("positionId")??"",nftAccount=url.searchParams.get("nftAccount")??undefined,convertRent=url.searchParams.get("convertRent")!=="0";
 if(!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(positionId)||(nftAccount&&!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(nftAccount)))return Response.json({error:"Invalid position/NFT account"},{status:400});
 try{return Response.json(await readLpExitPreview("raydium-clmm",positionId,nftAccount,convertRent,fetch,request.signal),{headers:{"Cache-Control":"no-store"}});}
 catch(e){
  if(isClientAbortError(e))return new Response(null,{status:CLIENT_CLOSED_REQUEST_STATUS});
  logExitPreviewFailure(e);
  if(e instanceof PositionAccountInvalidError){
   return Response.json({status:"unavailable",netRecoveryUSDC:null,executable:false,sent:false,error:POSITION_NOT_FOUND_MESSAGE,errorCode:POSITION_NOT_FOUND_CODE},{status:404,headers:{"Cache-Control":"no-store"}});
  }
  captureApiRouteError(e,{request,status:503,fallback:RPC_UNAVAILABLE_MESSAGE});
  const error=sanitizePublicError(e,RPC_UNAVAILABLE_MESSAGE);
  const errorCode=publicErrorCode(e);
  return Response.json({status:"unavailable",netRecoveryUSDC:null,executable:false,sent:false,error,...(errorCode?{errorCode}:{})},{status:503,headers:{"Cache-Control":"no-store"}});
 }
}
