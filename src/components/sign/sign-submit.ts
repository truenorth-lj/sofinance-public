import { VersionedTransaction } from "@solana/web3.js";
import { safeLocalStorage } from "@/lib/safe-storage";
import { addMintSignature, preserveExtraSignatures } from "@/lib/open-signatures";
import { plainTxError, sendAndTrack, TxNotSentError, TxRunError, type TxWallet } from "@/lib/tx-pipeline";
import { createEphemeralMint, type EphemeralMint } from "@/lib/ephemeral-mint";
import type { PendingSignPayload } from "@/lib/pending-sign-token";
import { openAttemptFromSummary, type OpenAttempt } from "@/lib/open-attempt";
import type { OpenPositionSummary } from "@sofinance/engine/open-types";
import { captureGrowthEvent } from "@/lib/analytics/client";
import { openFailureProperties } from "@/lib/analytics/errors";
import { GROWTH_EVENTS } from "@/lib/analytics/events";
import { prepareSignOpen } from "@/lib/sign-page/sign-token-client";
import {
  signFlow, signOpenEventProperties, signOpenSummary, signSendBlockHeight, signSuccessTitle,
  type SignLoadStatus, type SignStepStatus,
} from "@/lib/sign-page/sign-page-model";

/** What one sign-and-submit run reads (this render's values) and the state it writes back. */
type SignSubmitContext = {
  payload: PendingSignPayload;
  wallet: string;
  txWallet: TxWallet;
  signToken: string;
  /** The wallet:token identity this run started under; `identityRef` holds the current one. */
  identity: string;
  identityRef: { readonly current: string };
  trackOpen: (attempt: OpenAttempt) => void;
  setSignStatus: (status: SignStepStatus) => void;
  setLoadStatus: (status: SignLoadStatus) => void;
  setError: (error: string) => void;
  setUncertain: (uncertain: string) => void;
  setSignature: (signature: string) => void;
  redirectToPortfolio: () => void;
};

/**
 * Signs and submits the token's transaction: (open without nftMint) re-prepare with a browser-created mint →
 * payer and authorization checks → the shared pipeline send (wallet signs first, the mint co-signs) → track.
 */
export async function submitSignPayload(context: SignSubmitContext): Promise<void> {
  const { payload, wallet, txWallet, signToken, identity, identityRef } = context;
  const { setSignStatus, setLoadStatus, setError, setUncertain, setSignature } = context;
  let openAttempt: OpenAttempt | null = null;
  let mint: EphemeralMint | undefined;

  setSignStatus("signing");
  setError("");
  setUncertain("");
  const openProperties = payload.kind === "open-position"
    ? signOpenEventProperties(signOpenSummary(payload), wallet)
    : {};
  if (payload.kind === "open-position") captureGrowthEvent(GROWTH_EVENTS.openStarted, openProperties);

  try {
    let prepared: { unsignedTransaction: string; permit: unknown; summary: unknown; sendPermit?: string } = {
      unsignedTransaction: payload.unsignedTransaction,
      permit: payload.submitArgs.permit,
      summary: payload.submitArgs.summary,
      sendPermit: (payload as { sendPermit?: string }).sendPermit,
    };
    if (payload.kind === "open-position" && payload.openRequest) {
      // MCP open without nftMint: the mint is created here, the server re-prepares with
      // its public key, the wallet signs first and the mint signs the returned tx.
      mint = createEphemeralMint();
      const data = await prepareSignOpen(signToken, mint.publicKey.toBase58());
      if (identityRef.current !== identity || !data.unsignedTransaction || !data.permit || !data.summary ||
        data.summary.wallet !== wallet || data.summary.nftMint !== mint.publicKey.toBase58()) {
        throw new TxNotSentError("Prepared open-position transaction is incomplete. Nothing was sent.");
      }
      prepared = { unsignedTransaction: data.unsignedTransaction, permit: data.permit, summary: data.summary, sendPermit: data.sendPermit };
    }
    const bytes = Uint8Array.from(atob(prepared.unsignedTransaction), (c) => c.charCodeAt(0));
    const unsigned = VersionedTransaction.deserialize(bytes);

    if (unsigned.message.staticAccountKeys[0]?.toBase58() !== wallet) {
      throw new Error("Transaction payer mismatch");
    }

    // Shared pipeline send stage: the wallet sends; a new position mint co-signs after the wallet.
    const lastValidBlockHeight = signSendBlockHeight(payload.submitArgs.lastValidBlockHeight, prepared.summary);
    if (payload.kind === "open-position") {
      const summary = prepared.summary as OpenPositionSummary;
      if (identityRef.current !== identity) throw new TxNotSentError("Wallet or signing authorization changed. Nothing was sent.");
      if (summary.wallet !== wallet || summary.blockhash !== unsigned.message.recentBlockhash ||
        unsigned.message.staticAccountKeys[1]?.toBase58() !== summary.nftMint) throw new TxNotSentError("Open-position authorization mismatch. Nothing was sent.");
    }
    const flow = signFlow(payload.kind);
    const result = await sendAndTrack({
      flow, wallet: txWallet,
      successTitle: signSuccessTitle(flow),
      storage: safeLocalStorage(),
      prepared: {
        // No check permit here (agent tokens carry no prepare-time block height): after a wallet error the
        // on-chain lookup answers "unknown" at once instead of polling against an unbounded height.
        transaction: unsigned, lastValidBlockHeight,
        sendPermit: prepared.sendPermit,
        positionMint: payload.kind === "open-position" ? (prepared.summary as OpenPositionSummary).nftMint : undefined,
        cosign: payload.kind === "open-position"
          ? (walletSigned) => mint ? addMintSignature(walletSigned, mint) : preserveExtraSignatures(unsigned, walletSigned)
          : undefined,
        dispose: () => mint?.dispose(),
      },
      scope: `sign:${signToken}`,
      onStage: (stage) => {
        if (identityRef.current !== identity) return;
        if (stage === "checking") setSignStatus("checking");
        else if (stage === "confirming") setSignStatus("submitting");
      },
    });
    const txSignature = result.signature;
    if (payload.kind === "open-position") {
      openAttempt = openAttemptFromSummary(txSignature, prepared.summary as OpenPositionSummary);
      context.trackOpen(openAttempt);
    }
    setSignature(txSignature);
    setUncertain(result.uncertain ?? "");
    setSignStatus("success");
    // An uncertain send stays on this page so the explorer link and the "could not confirm" note remain visible.
    if (!result.uncertain) setTimeout(() => { context.redirectToPortfolio(); }, 5000);
  } catch (caught) {
    mint?.dispose();
    if (payload.kind === "open-position" && !openAttempt && !(caught instanceof TxRunError && caught.kind === "rejected")) {
      captureGrowthEvent(GROWTH_EVENTS.openFailed, {
        ...openProperties,
        ...openFailureProperties(caught),
      });
    }
    setSignStatus("idle");
    setLoadStatus("error");
    setError(caught instanceof TxRunError ? caught.message : plainTxError(caught));
  }
}
