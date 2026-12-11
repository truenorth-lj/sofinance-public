"use client";

import { InkShell } from "@/components/ink";
import { PageHeader } from "@/components/page-header";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { useWalletConnection } from "@/components/wallet-connection";
import Link from "next/link";
import { AiConnectStepsCard } from "@/components/ai-management/ai-connect-steps-card";
import { AiHowItWorksCard } from "@/components/ai-management/ai-how-it-works-card";
import { AiMcpConfigCard } from "@/components/ai-management/ai-mcp-config-card";
import { AiWalletConnectedCard } from "@/components/ai-management/ai-wallet-connected-card";

export default function AIManagementPage() {
  const { address: wallet, connected, restoring, restoreStalled, connect, disconnect } = useWalletConnection();

  return (
    <InkShell maxWidth="5xl">
      <SiteHeader wallet={wallet} connected={connected} restoring={restoring} restoreStalled={restoreStalled} onConnect={connect} onDisconnect={disconnect} />

      <main id="main">
      <PageHeader
        title="Manage positions with AI"
        subline="Connect your wallet to get started with AI-powered position management via MCP"
      />
      <p className="mt-3 px-1 text-sm leading-6 text-smoke">
        <Link href="/mcp" className="text-cream underline underline-offset-2">CoinGecko RWA MCP</Link>
        {" "}
        is the public intro: CoinGecko and GeckoTerminal pool discovery, range picks from historical fee data, and open, add, reduce and close, signed in Phantom.
      </p>

      {!connected ? (
        <AiConnectStepsCard connect={connect} restoring={restoring} />
      ) : (
        <div className="mt-3 space-y-3">
          <AiWalletConnectedCard wallet={wallet} />

          <AiMcpConfigCard wallet={wallet} />

          <AiHowItWorksCard />
        </div>
      )}
      </main>
      <SiteFooter variant="app" />
    </InkShell>
  );
}
