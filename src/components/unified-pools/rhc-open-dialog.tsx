"use client";

import { useEvmWalletConnection } from "../evm-wallet-connection";
import { OpenPositionChrome } from "../open-position/open-position-chrome";
import { RhcUniv4OpenPanel, type RhcPoolView } from "../rhc-univ4-open-panel";
import { RhcWrongNetworkPrompt } from "./rhc-wrong-network-prompt";
import { OPEN_COPY } from "@/lib/open-copy";
import { useLocale } from "@/i18n/locale-context";

/**
 * Robinhood Chain open flow as a dialog over the pool list (`/pools`). It uses the nav's EVM wallet
 * (`useEvmWalletConnection`); with none connected it shows the shared form and a Connect wallet button, which connects the same shared
 * session the nav shows. While that wallet is on another network the dialog shows a switch prompt instead of the open
 * panel. Every step is simulated before MetaMask asks to sign (`RhcUniv4OpenPanel`). No Solana content here.
 * Chrome matches Raydium's Create position sheet (`OpenPositionChrome`).
 */
export function RhcOpenDialog({ pool, signingEnabled, onClose, onOpened }: {
  pool: RhcPoolView; signingEnabled: boolean; onClose: () => void; onOpened?: (positionId: string) => void;
}) {
  const copy = OPEN_COPY[useLocale()].rhc;
  const evm = useEvmWalletConnection();
  return <OpenPositionChrome
    labelledBy="rhc-open-title"
    subtitle={pool.token0?.symbol && pool.token1?.symbol ? `${pool.token0.symbol}/${pool.token1.symbol} · ${copy.subtitle}` : copy.subtitle}
    explainer={copy.explainer}
    closeAriaLabel={copy.closeAria}
    onClose={onClose}
  >
    {evm.status === "restoring" ? <p className="mt-4 text-xs text-smoke" role="status">{copy.checkingWallet}</p>
      : evm.wrongNetwork ? <RhcWrongNetworkPrompt purpose="open this position" /> : <RhcUniv4OpenPanel pool={pool} signingEnabled={signingEnabled} initialWallet={evm.wallet} connectWallet={evm.connect}
      autoConnect={false} showPositions={false} onOpened={onOpened} />}
  </OpenPositionChrome>;
}
