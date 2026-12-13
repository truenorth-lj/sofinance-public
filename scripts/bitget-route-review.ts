/**
 * Read-only review of one Bitget Wallet Instruction Mode order for USDC -> NVDAx: the programs, signers and writable
 * accounts it uses, Bitget's own fee, and whether SoFinance could execute it (bitgetRouteBlockers).
 * Creates a Bitget order id (it expires by itself after 120 s); signs nothing and sends nothing on chain.
 *
 *   set -a; . ./.env.bitget; set +a                                    # BGW_API_KEY, BGW_API_SECRET (never echoed)
 *   node --import tsx scripts/bitget-route-review.ts [wallet] [usdc]   # default: a fresh unfunded address, 100 USDC
 *
 * With a funded public address as [wallet], the unsigned transaction is also simulated (sigVerify off) and every
 * writable token account's balance change is printed. Uses SOLANA_RPC_URL or the public mainnet RPC.
 */
import { getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Connection, Keypair, PublicKey, VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import { configureEngine } from "@sofinance/engine/host";
import { USDC_MINT } from "@sofinance/engine/ids";
import { DEFAULT_SWAP_FEE_BPS, computeSwapFee } from "@sofinance/engine/swap/fee";
import { bitgetQuote, bitgetSwapOrderPayload, BITGET_SOLANA_CHAIN } from "@sofinance/engine/swap/quote-source/bitget/client";
import { bitgetPartnerFeeFields, bitgetSwapBody, readBitgetOrder } from "@sofinance/engine/swap/quote-source/bitget/order";
import { bitgetOrderRoute } from "@sofinance/engine/swap/quote-source/bitget/route";
import { bitgetRouteBlockers } from "@sofinance/engine/swap/quote-source/bitget/execution";
import { readSwapQuoteSourceConfig } from "@sofinance/engine/swap/quote-source/config";

configureEngine({ env: () => process.env });

const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const feeWalletRaw = process.env.SOFINANCE_FEE_WALLET?.trim();
if (!feeWalletRaw) throw new Error("SOFINANCE_FEE_WALLET is required (main address Bitget has whitelisted)");
const FEE_WALLET = new PublicKey(feeWalletRaw);
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const { bitget: credentials } = readSwapQuoteSourceConfig();
  if (!credentials) throw new Error("BGW_API_KEY / BGW_API_SECRET not set");
  const wallet = new PublicKey(process.argv[2] ?? Keypair.generate().publicKey);
  const amount = BigInt(Math.round(Number(process.argv[3] ?? "100") * 1_000_000));
  const feeAmount = computeSwapFee(amount, DEFAULT_SWAP_FEE_BPS);
  const partnerFee = bitgetPartnerFeeFields({ bps: DEFAULT_SWAP_FEE_BPS, wallet: FEE_WALLET.toBase58() });
  const options = { credentials, timeoutMs: 10_000 };
  const quote = await bitgetQuote({ fromChain: BITGET_SOLANA_CHAIN, toChain: BITGET_SOLANA_CHAIN, fromContract: USDC_MINT, toContract: NVDAX,
    fromAmount: amount.toString(), amountUnit: "wei", ...partnerFee }, options);
  await sleep(1_500);
  const minOut = quote.toAmount * 9_900n / 10_000n;
  const receivedAt = Date.now();
  const payload = await bitgetSwapOrderPayload(bitgetSwapBody({ wallet: wallet.toBase58(), inputMint: USDC_MINT, outputMint: NVDAX, inAmount: amount,
    market: quote.market ?? "bgwaggregator", minOut, feeBps: DEFAULT_SWAP_FEE_BPS, feeWallet: FEE_WALLET.toBase58() }), options);
  const order = readBitgetOrder(payload, receivedAt);
  const inputAccount = getAssociatedTokenAddressSync(new PublicKey(USDC_MINT), wallet, true, TOKEN_PROGRAM_ID).toBase58();
  const outputAccount = getAssociatedTokenAddressSync(new PublicKey(NVDAX), wallet, true, TOKEN_2022_PROGRAM_ID).toBase58();
  const route = bitgetOrderRoute(order, {
    wallet: wallet.toBase58(), inputMint: USDC_MINT, outputMint: NVDAX, inAmount: amount, inputAccount, outputAccount, minOutAtLeast: minOut,
    partnerFee: { feeRate: partnerFee.feeRate, recipient: FEE_WALLET.toBase58(), bps: DEFAULT_SWAP_FEE_BPS, amount: feeAmount },
  });
  const role = (key: string) => key === wallet.toBase58() ? "wallet" : key === inputAccount ? "wallet USDC" : key === outputAccount ? "wallet NVDAx" : "";

  console.log(`order ${order.id} market ${order.market} out ${order.outAmount} min ${order.minAmount} expires in ${Math.round((order.expiresAt - Date.now()) / 1000)} s`);
  console.log(`Bitget own fee: ${order.providerFee ? `${order.providerFee.bps} bps in ${order.providerFee.mint}` : "not reported"}; priceImpact ${order.priceImpact}`);
  console.log("programs:", [...new Set(order.instructions.map(ix => ix.programId))].join(", "));
  console.log("lookup tables:", order.lookupTables.join(", "));
  const touched = new Map(route.swapInstruction.accounts.filter(account => account.isSigner || account.isWritable).map(key => [key.pubkey, key]));
  for (const key of touched.values()) {
    console.log(`  ${key.isSigner ? "S" : " "}${key.isWritable ? "W" : " "} ${key.pubkey} ${role(key.pubkey)}`);
  }
  console.log("execution blockers:", bitgetRouteBlockers(route, { recipient: FEE_WALLET.toBase58(), feeBps: DEFAULT_SWAP_FEE_BPS, feeAmount }).join(", ") || "none");
  if (!process.argv[2]) return;

  const data = (payload as { data: { calldata: string } }).data;
  const transaction = VersionedTransaction.deserialize(bs58.decode(data.calldata));
  console.log(`unsigned v${transaction.message.version} tx: ${transaction.message.header.numRequiredSignatures} signer(s), fee payer ${transaction.message.staticAccountKeys[0]!.toBase58()}`);
  const connection = new Connection(process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com", "confirmed");
  const writable = [...new Set(route.swapInstruction.accounts.filter(key => key.isWritable).map(key => key.pubkey))];
  const tokenAmount = (raw: Buffer | null | undefined) => raw && raw.length >= 165 ? raw.readBigUInt64LE(64) : null;
  const before = await connection.getMultipleAccountsInfo(writable.map(key => new PublicKey(key)));
  const simulation = await connection.simulateTransaction(transaction, { sigVerify: false, replaceRecentBlockhash: true,
    accounts: { encoding: "base64", addresses: writable } });
  console.log(`simulation err ${JSON.stringify(simulation.value.err)} units ${simulation.value.unitsConsumed}`);
  writable.forEach((key, index) => {
    const after = simulation.value.accounts?.[index];
    const pre = tokenAmount(before[index]?.data);
    const post = tokenAmount(after ? Buffer.from(after.data[0]!, "base64") : null);
    if (pre !== post) console.log(`  ${key} ${role(key)} token ${pre ?? "-"} -> ${post ?? "-"}`);
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "review failed");
  process.exitCode = 1;
});
