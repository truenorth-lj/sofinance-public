/**
 * Readable transaction goldens for the shared DEX contract. Each Solana DEX that sets `fixtures.goldens` gets one text
 * file per operation (open, add, compound, withdraw, claim) in `<dex>/__goldens__/`, in the same format for every venue
 * (`@sofinance/engine/test-support/tx-golden`). A refactor of a venue's builders must leave these files unchanged.
 */
import { getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PublicKey, type AddressLookupTableAccount } from "@solana/web3.js";
import { NATIVE_SOL_MINT, USDC_MINT, USDT_MINT } from "@sofinance/engine/ids";
import { goldenDocument, renderTransactionGolden, type GoldenLabels } from "@sofinance/engine/test-support/tx-golden";
import type { StepResult } from "../adapter";
import type { StepCheckOptions } from "./checks";

export type GoldenOp = "open" | "add" | "compound" | "withdraw-full" | "withdraw-partial" | "claim";

const WELL_KNOWN_MINTS: GoldenLabels = { [NATIVE_SOL_MINT]: "wSOL", [USDC_MINT]: "USDC", [USDT_MINT]: "USDT" };

/** Venue labels plus the owner, the fee wallet and both wallets' token accounts for every mint the steps touch. */
export function goldenLabels(input: {
  owner: string;
  feeWallet?: string;
  mintPrograms?: StepCheckOptions["mintPrograms"];
  labels?: GoldenLabels;
}): GoldenLabels {
  const labels: Record<string, string> = { ...WELL_KNOWN_MINTS, ...input.labels, [input.owner]: "owner" };
  if (input.feeWallet) labels[input.feeWallet] = "fee wallet";
  const wallets = [[input.owner, "owner"], ...(input.feeWallet ? [[input.feeWallet, "fee wallet"]] : [])] as const;
  for (const [mint, program] of Object.entries(input.mintPrograms ?? {})) {
    const programId = program === "token-2022" ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
    const mintName = labels[mint] ?? mint.slice(0, 6);
    for (const [wallet, walletName] of wallets) {
      const ata = getAssociatedTokenAddressSync(new PublicKey(mint), new PublicKey(wallet), true, programId).toBase58();
      labels[ata] ??= `${walletName} ATA ${mintName}`;
    }
  }
  return labels;
}

/**
 * Swap quotes the operation requested (path and query, sorted; credentials dropped). The `amount` and
 * `platformFeeBps` here are the fee base and rate of each swap leg, so a fee change shows up even where the replayed
 * route encodes the amounts in venue-specific bytes.
 */
function requestLines(requests: readonly string[], labels: GoldenLabels): string[] {
  const lines = requests.map((request) => {
    const url = new URL(request);
    const params = [...url.searchParams.entries()].filter(([name]) => !/key|token$/i.test(name)).sort(([left], [right]) => left.localeCompare(right))
      .map(([name, value]) => `${name}=${labels[value] ?? value}`);
    return `  ${url.host}${url.pathname}${params.length ? " " + params.join(" ") : ""}`;
  });
  return lines.length ? ["swap / price requests:", ...lines] : ["swap / price requests: none"];
}

/** One golden file: a header per step (label, progress, token accounts it creates) followed by its transaction. */
export function stepsGolden(
  dexId: string,
  op: GoldenOp,
  steps: readonly StepResult[],
  options: { labels: GoldenLabels; lookupTables?: readonly AddressLookupTableAccount[]; header?: readonly string[]; requests?: readonly string[] },
): string {
  const sections = steps.map((step) => {
    const lines = [`## step ${step.step}/${step.of} "${step.label}" done=${step.done}`];
    for (const account of step.createsTokenAccounts ?? []) {
      lines.push(`creates token account: ${options.labels[account.mint] ?? account.mint} rentLamports=${account.rentLamports}`);
    }
    if (step.prepared.kind === "solana-tx") {
      lines.push(renderTransactionGolden(step.prepared.transaction, { labels: options.labels, lookupTables: options.lookupTables }));
    } else {
      lines.push(`prepared: ${step.prepared.kind}`);
    }
    return lines.join("\n");
  });
  const header = [...(options.header ?? []), ...requestLines(options.requests ?? [], options.labels)];
  return goldenDocument(`${dexId} ${op}`, [header.join("\n"), ...sections]);
}
