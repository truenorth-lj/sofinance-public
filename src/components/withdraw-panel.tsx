"use client";
import "@/lib/engine-host";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { VersionedTransaction } from "@solana/web3.js";
import { useWalletConnection } from "./wallet-connection";
import { NATIVE_SOL_MINT } from "@sofinance/engine/ids";
import { WRAPPED_SOL_BALANCE_LABEL } from "@/lib/position-label";
import { formatAmount } from "@sofinance/engine/amount";
import { notifyPositionHistoryChange } from "@/lib/position-history-refresh";
import { createJupiterRelayStore, postWithJupiterRelay } from "@/lib/jupiter/browser-relay";
import type { WithdrawPrepared, WithdrawSummary, WithdrawRequest } from "@sofinance/engine/withdraw/types";
import { assertWithdrawHistory, readWithdrawHistory, writeWithdrawHistory, withdrawCheckpointKey, WithdrawHistoryError, WITHDRAW_HISTORY_ERROR, type WithdrawHistory, type WithdrawCheckpoint as Checkpoint } from "@/lib/withdraw-checkpoint";
import { CANCEL_CHECK_PENDING_COPY, CHECKING_SOLANA_COPY, sendAndTrack, solscanTxUrl, TxRunError, useCancelCheckPending } from "@/lib/tx-pipeline";
import { WITHDRAW_OUTPUTS, type WithdrawOutput } from "@/lib/unified-positions/model";
import { shortAddress } from "@/lib/format/address";
import { safeLocalStorage } from "@/lib/safe-storage";
import { conversionFeeLine } from "@/lib/solana-fee-copy";

export const WITHDRAW_EXPIRED_MESSAGE = "This withdrawal expired before Solana included it, so nothing moved. Tap Try again to sign a fresh one.";

const REQUEST_TIMEOUT_MS=45_000;
const RELAYED_PATHS=new Set(["withdraw-quote","withdraw-prepare"]);
const withdrawJupiterStore=createJupiterRelayStore();
type WithdrawRun = { lifetime: object; controller: AbortController };
class WithdrawCancelled extends Error {}

/** PR10: one console line when a withdraw run stops after a transaction was sent, so a partly finished withdraw is visible in logs. */
export function warnWithdrawInterrupted(positionMint:string,signatures:readonly string[]){
 // eslint-disable-next-line no-console -- deliberate marker for a partly finished withdraw
 console.warn("[withdraw-interrupted]",JSON.stringify({positionMint,signatures,at:Date.now()}));
}

/** PR10: plain words next to Resume for a saved (interrupted) withdraw, by the stage that was sent last. */
export function interruptedWithdrawMessage(stage:"atomic"|"withdraw"|"swap"):string{
 if(stage==="withdraw")return "A withdrawal was interrupted after step 1 of 2: your tokens were withdrawn but not converted yet. Resume to finish the conversion.";
 if(stage==="swap")return "A withdrawal was interrupted while step 2 of 2 (the conversion) was confirming. Resume to check it on Solana before anything is sent again.";
 return "A withdrawal was interrupted after it was sent. Resume to check it on Solana before anything is sent again.";
}

// The run owns both the fetch deadline and cancellation listener through body parsing.
async function post<T>(run: WithdrawRun, path: string, body: unknown): Promise<T> {
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(new DOMException("Request timed out","TimeoutError")),REQUEST_TIMEOUT_MS);
 const cancel=()=>{clearTimeout(timer);controller.abort(run.controller.signal.reason);};
 run.controller.signal.addEventListener("abort",cancel,{once:true});
 try{
  if(run.controller.signal.aborted)cancel();
  const signal=controller.signal;
  let response:Response;
  try{
   signal.throwIfAborted();
   // Withdraw preview/prepare may swap via Jupiter: those quotes come from this browser.
   response=RELAYED_PATHS.has(path)&&body&&typeof body==="object"
    ?await postWithJupiterRelay(`/api/${path}`,body as Record<string,unknown>,{store:withdrawJupiterStore,signal})
    :await fetch(`/api/${path}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",signal});
  }catch{
   if(run.controller.signal.aborted)throw new WithdrawCancelled();
   throw new Error(signal.reason instanceof DOMException && signal.reason.name==="TimeoutError"?"The server took too long to respond. Check your connection and try again.":"Network error. Check your connection and try again.");
  }
  signal.throwIfAborted();
  const value=await response.json().catch(()=>({error:`Server error (${response.status}). Try again in a moment.`}));
  signal.throwIfAborted();
  if(!response.ok)throw new Error(value.error || "Unable to complete withdrawal");
  return value as T;
 }finally{clearTimeout(timer);run.controller.signal.removeEventListener("abort",cancel);}
}
function waitForNextStatus(run:WithdrawRun){
 return new Promise<void>((resolve,reject)=>{
  const signal=run.controller.signal;
  if(signal.aborted){reject(new WithdrawCancelled());return;}
  const cancel=()=>{clearTimeout(timer);reject(new WithdrawCancelled());};
  const timer=setTimeout(()=>{signal.removeEventListener("abort",cancel);resolve();},2000);
  signal.addEventListener("abort",cancel,{once:true});
 });
}
/** `outputs`: the source's `capabilities.withdrawOutputs`; the Receive choices offered are exactly these (default: all). */
export function WithdrawPanel({wallet,positionMint,mintA,mintB,label,onClose,onBusyChange,onConfirmed,outputs=WITHDRAW_OUTPUTS}:{wallet:string;positionMint:string;mintA:string;mintB:string;label:(mint:string)=>string;onClose:()=>void;onBusyChange:(busy:boolean)=>void;onConfirmed:()=>void;outputs?:readonly WithdrawOutput[]}) {
 const connection=useWalletConnection();
 const [percent,setPercent]=useState(100),[target,setTarget]=useState(""),[receive,setReceive]=useState(()=>outputs.includes("usdc")?"usdc":outputs.includes("sol")?NATIVE_SOL_MINT:"original");
 const [preview,setPreview]=useState<WithdrawSummary|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[progress,setProgress]=useState("");
 const [confirmation,setConfirmation]=useState(false),[previewing,setPreviewing]=useState(false);
 // Confirmed signatures of the last completed withdrawal: a lasting Solscan link (the toast can be closed).
 const [completed,setCompleted]=useState<string[]>([]);
 // Browser storage is read after mount (layout effect below, before paint), never during render: the server has no
 // storage, so a render-time read made the server and client HTML differ (hydration warning on the mock page, PR10).
 // Until it is read, nothing can be signed: `historyRef` starts as "unavailable", which every guard refuses.
 const historyRef=useRef<WithdrawHistory>({kind:"unavailable"});
 const [historyRead,setHistoryRead]=useState(false);
 const blockedHistories=useRef(new Map<string,{history:WithdrawHistory;error:string}>());
 const [checkpoint,setCheckpoint]=useState<Checkpoint|null>(null);
 const [historyError,setHistoryError]=useState("");
 // Latch uncertain storage mutations until reload; keep the last verified in-memory checkpoint.
 function guardHistory(){
  if(historyError || blockedHistories.current.has(withdrawCheckpointKey(wallet,positionMint)))throw new WithdrawHistoryError();
  assertWithdrawHistory(wallet,positionMint,historyRef.current);
 }
 function showError(caught:unknown,fallback:string){
  if(caught instanceof WithdrawHistoryError){
   blockedHistories.current.set(withdrawCheckpointKey(wallet,positionMint),{history:historyRef.current,error:caught.message});
   setHistoryError(caught.message);
  }
  setError(caught instanceof Error?caught.message:fallback);
 }
 const confirmationRef=useRef<HTMLDialogElement>(null);
 useEffect(()=>{
  const dialog=confirmationRef.current;
  if(confirmation && dialog && !dialog.open)dialog.showModal();
  if(!confirmation && dialog?.open)dialog.close();
 },[confirmation]);
 const lifetimeRef=useRef<object|null>(null);
 const runningRef=useRef<WithdrawRun|null>(null);
 const currentConnection=useRef(connection);
 const currentOnConfirmed=useRef(onConfirmed);
 // Null until the first read after mount, so that read goes through the same path as an identity change.
 const historyIdentity=useRef<{wallet:string;positionMint:string}|null>(null);
 // Only committed identity changes invalidate a run. Callback/object churn does not.
 useLayoutEffect(()=>{currentConnection.current=connection;currentOnConfirmed.current=onConfirmed;});
 useLayoutEffect(()=>{
  lifetimeRef.current={};
  // Effects may reconnect with retained state (including layout-only Suspense).
  // Reset ephemeral approval/preview, never the durable checkpoint or pending lock.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- Reconcile retained UI before it becomes actionable again.
  setPreview(null);setConfirmation(false);setProgress("");
  if(historyIdentity.current?.wallet!==wallet || historyIdentity.current?.positionMint!==positionMint){
   // A different identity may proceed, but returning to this one is not a reload.
   const key=withdrawCheckpointKey(wallet,positionMint),blocked=blockedHistories.current.get(key);
   const history=blocked?.history ?? readWithdrawHistory(wallet,positionMint);
   if(history.kind==="invalid" || history.kind==="unavailable")blockedHistories.current.set(key,{history,error:WITHDRAW_HISTORY_ERROR});
   historyIdentity.current={wallet,positionMint};historyRef.current=history;
   setCheckpoint(history.kind==="valid"?history.checkpoint:null);
   setHistoryError(blocked?.error ?? (history.kind==="invalid" || history.kind==="unavailable"?WITHDRAW_HISTORY_ERROR:""));
   setError("");setHistoryRead(true);
  }
  return()=>{
   lifetimeRef.current=null;
   // Abort never means unsent: preserve any checkpoint written before broadcast.
   runningRef.current?.controller.abort();
  };
 },[wallet,positionMint,connection.address,connection.connected]);
 function begin():WithdrawRun|null{
  if(runningRef.current || !lifetimeRef.current)return null;
  const run={lifetime:lifetimeRef.current,controller:new AbortController()};
  runningRef.current=run;return run;
 }
 function owns(run:WithdrawRun){return runningRef.current===run && lifetimeRef.current===run.lifetime && !run.controller.signal.aborted;}
 function guardRun(run:WithdrawRun){
  if(!owns(run))throw new WithdrawCancelled();
  guardHistory();
  if(!currentConnection.current.connected || currentConnection.current.address!==wallet)throw new Error("Connect the wallet that owns this position");
 }
 function finish(run:WithdrawRun){
  if(runningRef.current!==run)return;
  runningRef.current=null;
  // Keep the synchronous lock until the real wallet promise settles. Clearing this
  // run's UI even while hidden avoids a permanently busy retained instance.
  setBusy(false);setPreviewing(false);
 }
 useEffect(()=>{onBusyChange(busy || !!checkpoint || !!historyError);return()=>onBusyChange(false);},[busy,checkpoint,historyError,onBusyChange]);
 const request:WithdrawRequest={wallet,positionMint,...(target?{targetUSDC:Number(target)}:{percent}),receive:receive==="usdc"?"usdc":receive==="original"?"original":"token",...(receive!=="usdc" && receive!=="original"?{outputMint:receive}:{})};
 function invalidate(){setPreview(null);setError("");setConfirmation(false);setCompleted([]);}
 const targetInvalid=target!=="" && !(Number.isFinite(Number(target)) && Number(target)>0);
 async function showPreview(){
  if(runningRef.current)return;
  if(targetInvalid){setError("Enter a USDC amount above 0, or clear it to use the slider.");return;}
  const run=begin();if(!run)return;setBusy(true);setPreviewing(true);setError("");setProgress("Calculating preview…");
  try{guardRun(run);const result=await post<WithdrawSummary>(run,"withdraw-quote",request);guardRun(run);setPreview(result);setPercent(result.percentBps/100);setProgress("Review the preview, then tap Withdraw.");}
  catch(caught){if(owns(run)){setProgress("");showError(caught,"Preview failed");}}
  finally{finish(run);}
 }
 function save(run:WithdrawRun,value:Checkpoint|null){
  guardRun(run);
  const verified=writeWithdrawHistory(wallet,positionMint,historyRef.current,value);
  historyRef.current=verified;setCheckpoint(value);
 }
 // A broadcast signature must survive unmount/wallet switch so Resume checks it instead of re-signing.
 function persistSent(run:WithdrawRun,value:Checkpoint){
  try{save(run,value);return;}catch(error){
   if(owns(run) && !(error instanceof WithdrawCancelled) && historyIdentity.current?.wallet===wallet && historyIdentity.current?.positionMint===positionMint)throw error;
  }
  try{
   const verified=writeWithdrawHistory(wallet,positionMint,readWithdrawHistory(wallet,positionMint),value);
   // A retained (Activity/Suspense) instance reconnects without re-reading history.
   if(historyIdentity.current?.wallet===wallet && historyIdentity.current?.positionMint===positionMint){historyRef.current=verified;setCheckpoint(value);}
  }catch{/* reported by the next history read */}
  throw new WithdrawCancelled();
 }
 async function waitFor(run:WithdrawRun,saved:Checkpoint){
  for(let i=0;i<60;i++){
   guardRun(run);
   const result=await post<{status:string}>(run,"withdraw-status",{signature:saved.signature,prepared:saved.prepared});
   guardRun(run);
   if(result.status==="success"){
    notifyPositionHistoryChange(saved.prepared.summary.positionMint,saved.prepared.summary.stage==="swap"?undefined:saved.signature);
    return;
   }
   if(result.status==="failed" || result.status==="expired")save(run,saved.root?{...saved,prepared:saved.root.prepared,signature:saved.root.signature,root:undefined}:null);
   if(result.status==="expired")throw new Error(saved.root?"Conversion expired. Resume to verify the original withdrawal and retry conversion.":WITHDRAW_EXPIRED_MESSAGE);
   if(result.status!=="pending")throw new Error(`Transaction status: ${result.status}. Review it before starting another withdrawal.`);
   setProgress("Waiting for transaction to finalize…");await waitForNextStatus(run);
  }
  throw new Error("Confirmation is taking longer. Resume to check the same transaction.");
 }
 async function signAndSend(run:WithdrawRun,response:WithdrawPrepared&{sendPermit?:string;landedPermit?:string},confirmed:boolean,originalRequest:WithdrawRequest,root?:Checkpoint["root"]){
  guardRun(run);
  // The relay permit is used for this send only; the checkpoint keeps the server's WithdrawPrepared shape.
  const {sendPermit,landedPermit,...prepared}=response;
  setProgress(prepared.summary.stage==="swap"?"Step 2 of 2: approve conversion in your wallet":"Approve withdrawal in your wallet");
  const unsigned=VersionedTransaction.deserialize(Uint8Array.from(atob(prepared.unsignedTransaction),c=>c.charCodeAt(0)));
  // Shared pipeline send stage: the wallet sends (or signs and we relay once). The
  // checkpoint is saved right after send, keyed by the returned signature.
  const isSwap=prepared.summary.stage==="swap";
  try{
   const {signature}=await sendAndTrack({flow:"withdraw",wallet:{address:wallet,signTransaction:currentConnection.current.signTransaction,signAndSendTransaction:currentConnection.current.signAndSendTransaction},
    successTitle:isSwap?"Conversion confirmed":"Withdrawal confirmed",storage:safeLocalStorage(),
    prepared:{transaction:unsigned,lastValidBlockHeight:prepared.summary.lastValidBlockHeight,positionMint:prepared.summary.positionMint,sendPermit,landedPermit},
    scope:prepared.summary.positionMint,
    // Inline text follows the pipeline: "checking Solana" after a wallet error, then submitting.
    onStage:(stage)=>{try{guardRun(run);}catch{return;}if(stage==="checking")setProgress(CHECKING_SOLANA_COPY);},
    isCurrent:()=>{try{guardRun(run);return true;}catch{return false;}}});
   const saved:Checkpoint={prepared,signature,request:originalRequest,confirmHighImpact:confirmed,root};
   persistSent(run,saved);setProgress("Submitting withdrawal…");
   return saved;
  }catch(error){
   // Storage changed elsewhere while signing: report that in its own words and write nothing.
   if(error instanceof TxRunError && error.kind!=="unknown")guardHistory();
   // Nothing was sent on step 2: keep the first-stage checkpoint so Resume re-prepares conversion.
   if(root && error instanceof TxRunError && error.kind!=="unknown")save(run,{prepared:root.prepared,signature:root.signature,request:originalRequest,confirmHighImpact:confirmed});
   throw error;
  }
 }
 async function run(confirmed=false){
  const run=begin();if(!run)return;setBusy(true);setError("");setConfirmation(false);setCompleted([]);
  const signatures:string[]=[];
  const track=(signature:string|undefined)=>{if(signature && !signatures.includes(signature))signatures.push(signature);};
  try{
   guardRun(run);
   const resuming=!!checkpoint;
   let saved=checkpoint;
   track(saved?.root?.signature);track(saved?.signature);
   if(!saved){const prepared=await post<WithdrawPrepared>(run,"withdraw-prepare",{...request,confirmHighImpact:confirmed});saved=await signAndSend(run,prepared,confirmed,request);track(saved.signature);}
   if(resuming && saved.prepared.summary.stage==="swap" && saved.root){
    const result=await post<{status:string}>(run,"withdraw-status",{signature:saved.signature,prepared:saved.prepared});
    guardRun(run);
    if(result.status==="success"){
     notifyPositionHistoryChange(saved.prepared.summary.positionMint,undefined);
     save(run,null);setProgress("Withdrawal complete");setPreview(null);setCompleted([...signatures]);currentOnConfirmed.current();return;
    }
    if(result.status==="failed" || result.status==="expired"){
     const restored={...saved,prepared:saved.root.prepared,signature:saved.root.signature,root:undefined};
     const failedStep=signatures.indexOf(saved.signature);if(failedStep>=0)signatures.splice(failedStep,1);
     save(run,restored);
     notifyPositionHistoryChange(restored.prepared.summary.positionMint,restored.signature);
     saved=restored;
    }else if(result.status==="pending"){
     await waitFor(run,saved);
    }else{
     throw new Error(`Transaction status: ${result.status}. Review it before starting another withdrawal.`);
    }
   }else{
    await waitFor(run,saved);
   }
   if(saved.prepared.summary.stage==="withdraw"){
    guardRun(run);
    setProgress("Step 1 of 2 complete. Preparing conversion…");
    const nextRequest={...saved.request,stage:"swap",previous:saved.prepared,tx1Signature:saved.signature,confirmHighImpact:confirmed || saved.confirmHighImpact};
    const nextPreview=await post<WithdrawSummary>(run,"withdraw-quote",nextRequest);
    guardRun(run);setPreview(nextPreview);
    if(nextPreview.requiresSecondConfirmation && !nextRequest.confirmHighImpact){setConfirmation(true);setProgress("Confirm the conversion price impact to continue");return;}
    const prepared=await post<WithdrawPrepared>(run,"withdraw-prepare",nextRequest);
    saved=await signAndSend(run,prepared,confirmed || saved.confirmHighImpact,saved.request,{prepared:saved.prepared,signature:saved.signature});
    track(saved.signature);
    await waitFor(run,saved);
   }
   save(run,null);setProgress("Withdrawal complete");setPreview(null);setCompleted([...signatures]);currentOnConfirmed.current();
  }catch(caught){
   // PR10 marker: the run stopped (unmount, wallet switch, cancel) after something was sent; the checkpoint keeps it for Resume.
   if((!owns(run) || caught instanceof WithdrawCancelled) && signatures.length)warnWithdrawInterrupted(positionMint,signatures);
   if(owns(run)){setProgress("");showError(caught,"Withdrawal failed");}
  }
  finally{finish(run);}
 }
 const disabled=busy || !!checkpoint || !!historyError || !historyRead;
 // A cancelled withdrawal of this position is still being checked on-chain: no second one yet.
 const cancelPending=useCancelCheckPending("withdraw",positionMint);
 return <section aria-label="Withdraw from position" className="mt-4 rounded-3xl border border-white/20 bg-char p-5 text-cream">
  <div className="flex justify-between"><h2>Withdraw from position</h2><button disabled={disabled} onClick={onClose}>Close</button></div>
  <label className="mt-4 block">Withdraw {percent}%<input type="range" min="1" max="100" step="1" value={percent} disabled={disabled} onChange={e=>{setPercent(Number(e.target.value));setTarget("");invalidate();}} className="block w-full" /></label>
  <details className="mt-3" open={target !== "" || undefined}><summary className="cursor-pointer text-sm">Set a USDC target</summary>
  <label className="mt-3 block">Target USDC estimate<input aria-label="Target USDC estimate" type="number" min="0" value={target} disabled={disabled} onChange={e=>{setTarget(e.target.value);invalidate();}} className="ml-3 rounded bg-canvas p-2 max-sm:text-base" /></label></details>
  <label className="mt-3 block">Receive<select value={receive} disabled={disabled} onChange={e=>{setReceive(e.target.value);invalidate();}} className="ml-3 rounded bg-canvas p-2 max-sm:text-base">
   {outputs.includes("usdc") && <option value="usdc">USDC</option>}{outputs.includes("sol") && <option value={NATIVE_SOL_MINT}>SOL</option>}
   {outputs.includes("pool-tokens") && <>
   {[...new Set([mintA,mintB])].filter(m=>m!==NATIVE_SOL_MINT).map(m=><option key={m} value={m}>{label(m)}</option>)}
   <option value="original">Original tokens</option>
   </>}
  </select></label>
  <p className="mt-3 text-sm">Withdrawing 100% closes your position and returns its account deposit in SOL.</p>
  {preview && <div className="mt-4 text-sm">
   {preview.outputs.map(o=><p key={o.mint}>Minimum received: {formatAmount(o.minimum,o.decimals)} {o.mint===NATIVE_SOL_MINT && preview.receive==="token"?WRAPPED_SOL_BALANCE_LABEL:label(o.mint)}</p>)}
   <p>Price impact: {(preview.priceImpactBps/100).toFixed(2)}% · Slippage: {(preview.slippageBps/100).toFixed(2)}%</p>
   <p>{conversionFeeLine(preview.protocolFee.bps)}</p>
   {preview.protocolFee.legs.map((fee,i)=>{
    const mint=fee.collectedMint??fee.mint;
    const decimals=preview.assets.find(a=>a.mint===mint)?.decimals??6;
    return <p key={i}>Fee estimate: {formatAmount(fee.collectedAmount??fee.amount,decimals)} {label(mint)}</p>;
   })}
   <p>Account deposit returned: {formatAmount(preview.rentRefundLamports,9)} SOL</p>
   <p>{preview.transactions===2?"Two steps: withdraw tokens, then convert after confirmation.":"One transaction"}</p>
   {preview.warning && <p role="alert" className="mt-2 text-lemon">This conversion may reduce what you receive by more than 2%.</p>}
  </div>}
  {(historyError || error) && <p role="alert" className="mt-3 rounded-2xl border border-lemon/60 bg-lemon/10 p-3 text-sm text-lemon">{historyError || error}</p>}
  <p role="status" aria-live="polite" className="mt-3 text-sm text-smoke">{busy && <LoaderCircle aria-hidden className="mr-2 inline h-4 w-4 animate-spin" />}{!busy && cancelPending ? CANCEL_CHECK_PENDING_COPY : progress}</p>
  {!busy && completed.length>0 && <p data-testid="withdraw-solscan" className="mt-1 flex flex-wrap gap-x-3 text-sm text-cream/80">{completed.map((signature,i)=><a key={signature} href={solscanTxUrl(signature)} target="_blank" rel="noreferrer" className="underline">{completed.length>1?`View step ${i+1} on Solscan`:"View on Solscan"} ({shortAddress(signature)})</a>)}</p>}
  {checkpoint && !busy && <p data-testid="withdraw-interrupted" role="status" className="mt-3 rounded-2xl border border-white/20 bg-white/[0.04] p-3 text-sm text-cream/80">{interruptedWithdrawMessage(checkpoint.prepared.summary.stage)}</p>}
  {checkpoint ? <button disabled={busy || !!historyError || !historyRead} onClick={()=>{if(checkpoint.prepared.summary.requiresSecondConfirmation)setConfirmation(true);else void run();}} className="mt-3 rounded-full bg-lemon px-5 py-3 text-ink">Resume withdrawal</button> : error===WITHDRAW_EXPIRED_MESSAGE ? <button disabled={busy || !!historyError || !historyRead} onClick={()=>void run()} className="mt-3 rounded-full bg-lemon px-5 py-3 text-ink">Try again</button> : <>
   <button type="button" disabled={busy || !!historyError || !historyRead} aria-busy={previewing} onClick={()=>void showPreview()} className="mt-3 rounded-full border px-5 py-3 disabled:opacity-50">{previewing?"Calculating…":"Preview"}</button>
   {/* Without a preview, Withdraw fetches one first so the tap is never silent; a second tap confirms. */}
   <button type="button" disabled={busy || !!historyError || !historyRead || cancelPending} aria-busy={busy && !previewing} onClick={()=>{if(!preview)void showPreview();else if(preview.requiresSecondConfirmation)setConfirmation(true);else void run();}} className="ml-3 rounded-full bg-lemon px-5 py-3 text-ink disabled:opacity-50">{busy && !previewing?"Withdrawing…":"Withdraw"}</button>
  </>}
  <dialog ref={confirmationRef} role="alertdialog" aria-label="Confirm high price impact" onCancel={event=>{event.preventDefault();setConfirmation(false);}} onClose={()=>setConfirmation(false)} className="fixed left-1/2 top-1/2 m-0 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-lemon bg-char p-5 text-cream backdrop:bg-black/70"><p>Price impact exceeds 5%. You may receive substantially less. Continue with this conversion?</p><button disabled={busy || !!historyError || !historyRead} onClick={()=>void run(true)} className="mt-3 rounded bg-lemon p-2 text-ink">Confirm high price impact</button><button onClick={()=>setConfirmation(false)} className="ml-3">Cancel</button></dialog>
 </section>;
}
