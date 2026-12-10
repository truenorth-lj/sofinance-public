"use client";
import "@/lib/engine-host";

import { InkShell, InkCard } from "@/components/ink";
import { PageHeader } from "@/components/page-header";
import { SiteHeader } from "@/components/site-header";
import { useSignPage } from "@/components/sign/use-sign-page";
import { SignStatusLine } from "@/components/sign/sign-status-line";
import { SignPayloadDetails } from "@/components/sign/sign-payload-details";
import { SignActions } from "@/components/sign/sign-actions";
import { SignVerification } from "@/components/sign/sign-verification";

export default function SignPage() {
  const { wallet, connected, restoring, restoreStalled, connect, disconnect, payload, open, view, handleSign, returnToApp } = useSignPage();
  const { status } = view;

  return (
    <InkShell>
      <SiteHeader wallet={wallet} connected={connected} restoring={restoring} restoreStalled={restoreStalled} onConnect={connect} onDisconnect={disconnect} />

      <div className="mx-auto max-w-3xl">
      <PageHeader title="Sign transaction" subline="Review and sign the prepared transaction" />

      <InkCard className="mt-3">
        <div className="space-y-6">
          <SignStatusLine status={status} message={view.statusMessage} />

          {payload && status !== "loading" && <SignPayloadDetails payload={payload} kindLabel={view.kindLabel} />}

          <SignActions
            status={status}
            showConnect={view.showConnect}
            showSign={view.showSign}
            isBusy={view.isBusy}
            restoring={restoring}
            onConnect={connect}
            onSign={handleSign}
            onDisconnect={disconnect}
          />

          <SignVerification
            isOpen={payload?.kind === "open-position"}
            openPending={open.pending}
            openError={open.error}
            verificationSignature={view.verificationSignature}
          />
        </div>
      </InkCard>

      <div className="mt-6 text-center">
        <button
          onClick={returnToApp}
          className="text-sm text-smoke underline hover:text-cream/80"
        >
          Return to app
        </button>
      </div>
      </div>
    </InkShell>
  );
}
