import { useLocale } from "@/i18n/locale-context";
import { OPEN_COPY } from "@/lib/open-copy";
import { rhcOpenClient } from "./rhc-open-client";
import type { RhcSent } from "./rhc-open-model";

const { explorerTxUrl } = rhcOpenClient.open;

/** One approve/execute transaction's status with its explorer link (and the position NFT once known). */
export function RhcTxStatus({ sent }: { sent: RhcSent }) {
  const copy = OPEN_COPY[useLocale()].rhc;
  const label = copy.txLabel(sent.kind);
  const status = copy.txStatus(sent.status);
  return <p role="status" className="mt-3 text-sm text-cream/90" data-testid={`tx-${sent.kind}`}>
    {label} {status}:{" "}
    <a href={explorerTxUrl(sent.hash)} target="_blank" rel="noopener noreferrer" className="underline">{sent.hash.slice(0, 10)}…{sent.hash.slice(-6)}</a>
    {sent.positionId ? <span>{copy.positionNft(sent.positionId)}</span> : null}
  </p>;
}
