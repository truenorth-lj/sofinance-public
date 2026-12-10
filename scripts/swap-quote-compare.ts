/**
 * Read-only Jupiter vs Bitget Wallet quote comparison through the engine's quote-source adapters.
 * No wallet, no transaction, no order: quote endpoints only. Prints amounts and bps, never keys.
 *
 *   set -a; . ./.env.bitget; set +a   # BGW_API_KEY, BGW_API_SECRET (values never echoed)
 *   E2E_KEYLESS_JUPITER=1 node --import tsx scripts/swap-quote-compare.ts   # or with JUPITER_API_KEY
 */
import { configureEngine } from "@sofinance/engine/host";
import { USDC_MINT } from "@sofinance/engine/ids";
import { JUPITER_MAX_ACCOUNTS } from "@sofinance/engine/jupiter-route-retry";
import { DEFAULT_SWAP_FEE_BPS } from "@sofinance/engine/swap/fee";
import {
  createBitgetQuoteProvider, createJupiterQuoteProvider, readSwapQuoteSourceConfig, selectSwapQuote,
} from "@sofinance/engine/swap/quote-source/index";

configureEngine({ env: () => process.env });

const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const CASES = [
  { label: "USDC -> NVDAx $1k", inputMint: USDC_MINT, outputMint: NVDAX, amount: 1_000_000_000n },
  { label: "USDC -> NVDAx $5k", inputMint: USDC_MINT, outputMint: NVDAX, amount: 5_000_000_000n },
  { label: "USDC -> NVDAx $25k", inputMint: USDC_MINT, outputMint: NVDAX, amount: 25_000_000_000n },
  { label: "NVDAx -> USDC 5", inputMint: NVDAX, outputMint: USDC_MINT, amount: 500_000_000n },
  { label: "NVDAx -> USDC 25", inputMint: NVDAX, outputMint: USDC_MINT, amount: 2_500_000_000n },
  { label: "NVDAx -> USDC 125", inputMint: NVDAX, outputMint: USDC_MINT, amount: 12_500_000_000n },
];
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const config = readSwapQuoteSourceConfig();
  if (!config.bitget) throw new Error("BGW_API_KEY / BGW_API_SECRET not set");
  const jupiter = createJupiterQuoteProvider({ constraints: { maxAccounts: JUPITER_MAX_ACCOUNTS.wide }, previewCache: false });
  const bitget = createBitgetQuoteProvider(config.bitget, { timeoutMs: config.bitgetTimeoutMs });
  console.log(`fee ${DEFAULT_SWAP_FEE_BPS} bps on both sides; Bitget feeRate=0 (its own ~3 bps platform fee is inside its output)`);
  console.log("case | jupiter out | bitget out | bitget vs jupiter (bps) | best | bitget market / failure");
  for (const item of CASES) {
    const selection = await selectSwapQuote({ ...item, feeBps: DEFAULT_SWAP_FEE_BPS }, { source: "best", jupiter, bitget });
    console.log([item.label, selection.jupiter.outAmount, selection.bitget?.outAmount ?? "-", selection.bitgetVsJupiterBps ?? "-",
      selection.selected.provider, selection.bitget?.market ?? selection.bitgetFailure].join(" | "));
    await sleep(2_500);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "comparison failed");
  process.exitCode = 1;
});
