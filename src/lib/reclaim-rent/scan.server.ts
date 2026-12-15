import "@/lib/engine-host";
import "server-only";

import { getAccountLenForMint, getAssociatedTokenAddressSync, getPausableConfig, getTransferFeeConfig, getTransferHook, TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID, unpackAccount, unpackMint } from "@solana/spl-token";
import { PublicKey, type Connection, type ParsedAccountData, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { dexRegistry } from "@/lib/dex";
import type { ReclaimNft } from "@/lib/dex/reclaim-types";
import { multipleAccounts } from "./rpc";
import { classifyTokenAccount, selectedByDefault, type TokenAccountFacts } from "./classify";
import type { ClosedAccount, KeptAccount, ReclaimItem, ReclaimScan } from "./model";

/** Accounts whose creation is looked up in one scan, and signatures read per account. A longer history is not a harvest account. */
const MAX_ORIGIN_LOOKUPS = 40;
const ORIGIN_HISTORY = 8;
const MAX_KEPT_REPORTED = 200;

type ParsedTokenRow = { pubkey: PublicKey; account: { lamports: number; owner: PublicKey; data: ParsedAccountData | Buffer } };

/** The fields of a jsonParsed token account that the scan reads. */
type ParsedTokenInfo = {
  mint?: string; owner?: string; state?: string; isNative?: boolean; delegate?: string; closeAuthority?: string;
  tokenAmount?: { amount: string; decimals: number };
  extensions?: { extension: string; state?: { withheldAmount?: number | string } }[];
};

function tokenFacts(row: ParsedTokenRow, wallet: PublicKey): Omit<TokenAccountFacts, "seededByWallet" | "mintRules" | "destination"> | null {
  const parsed = (row.account.data as ParsedAccountData).parsed as { type?: string; info?: ParsedTokenInfo } | undefined;
  const info = parsed?.info;
  if (parsed?.type !== "account" || !info?.mint || !info.tokenAmount) return null;
  const mint = new PublicKey(info.mint);
  const ata = getAssociatedTokenAddressSync(mint, wallet, false, row.account.owner);
  const extensions = info.extensions ?? [];
  const withheld = extensions.find((extension) => extension.extension === "transferFeeAmount")?.state?.withheldAmount ?? 0;
  return {
    address: row.pubkey.toBase58(), wallet: wallet.toBase58(), owner: String(info.owner), mint: mint.toBase58(),
    amount: BigInt(info.tokenAmount.amount), decimals: Number(info.tokenAmount.decimals), state: String(info.state),
    isNative: Boolean(info.isNative), delegate: info.delegate ?? null, closeAuthority: info.closeAuthority ?? null,
    extensions: extensions.map((extension) => extension.extension), withheld: BigInt(withheld), isAta: ata.equals(row.pubkey),
  };
}

/** True when the account was created by a `createAccountWithSeed` from this wallet; null when its history is too long to prove. */
async function createdBySeedFromWallet(connection: Connection, wallet: string, address: string): Promise<boolean | null> {
  const history = await connection.getSignaturesForAddress(new PublicKey(address), { limit: ORIGIN_HISTORY }, "finalized");
  if (!history.length || history.length >= ORIGIN_HISTORY) return null;
  const creation = history.at(-1)!;
  const transaction: ParsedTransactionWithMeta | null = await connection.getParsedTransaction(creation.signature, { commitment: "finalized", maxSupportedTransactionVersion: 0 });
  if (!transaction?.meta || transaction.transaction.signatures[0] !== creation.signature || creation.err) return null;
  return transaction.transaction.message.instructions.some((instruction) => "parsed" in instruction && instruction.programId.equals(PublicKey.default) &&
    instruction.parsed?.type === "createAccountWithSeed" && instruction.parsed.info?.newAccount === address && instruction.parsed.info?.base === wallet);
}

async function inChunks<T, R>(values: readonly T[], size: number, run: (value: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let index = 0; index < values.length; index += size) out.push(...await Promise.all(values.slice(index, index + size).map(run)));
  return out;
}

async function tokenItems(connection: Connection, walletKey: PublicKey) {
  const wallet = walletKey.toBase58();
  const inventories = await Promise.all([TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID].map((programId) => connection.getParsedTokenAccountsByOwner(walletKey, { programId }, "confirmed")));
  const rows = inventories.flatMap((inventory) => inventory.value as ParsedTokenRow[]);
  const accounts = rows.flatMap((row) => { const facts = tokenFacts(row, walletKey); return facts ? [{ row, facts }] : []; });
  // Only a temporary account (not the main one) that holds a balance can be swept, and only when its creation proves it is ours.
  const sweepCandidates = accounts.filter(({ facts }) => facts.amount > 0n && !facts.isAta && !facts.isNative && facts.owner === wallet && facts.state === "initialized");
  let incomplete = sweepCandidates.length > MAX_ORIGIN_LOOKUPS;
  const origins = new Map<string, boolean | null>();
  await inChunks(sweepCandidates.slice(0, MAX_ORIGIN_LOOKUPS), 4, async ({ facts }) => {
    try { origins.set(facts.address, await createdBySeedFromWallet(connection, wallet, facts.address)); }
    catch { origins.set(facts.address, null); incomplete = true; }
  });
  const sweepable = sweepCandidates.filter(({ facts }) => origins.get(facts.address) === true);
  const mintKeys = [...new Set(sweepable.map(({ facts }) => facts.mint))].map((mint) => new PublicKey(mint));
  const mintInfos = await multipleAccounts(connection, mintKeys);
  const mintRules = new Map<string, NonNullable<TokenAccountFacts["mintRules"]>>();
  const mintDetails = new Map<string, { len: number; program: PublicKey }>();
  mintKeys.forEach((mint, index) => {
    const info = mintInfos[index];
    if (!info) return;
    try {
      const decoded = unpackMint(mint, info, info.owner), fee = getTransferFeeConfig(decoded), hook = getTransferHook(decoded);
      const feeBps = fee ? Math.max(fee.newerTransferFee.transferFeeBasisPoints, fee.olderTransferFee.transferFeeBasisPoints) : 0;
      mintRules.set(mint.toBase58(), { transferHookProgram: hook?.programId && !hook.programId.equals(PublicKey.default) ? hook.programId.toBase58() : null,
        transferFeeBps: feeBps, paused: Boolean(getPausableConfig(decoded)?.paused) });
      mintDetails.set(mint.toBase58(), { len: getAccountLenForMint(decoded) + (info.owner.equals(TOKEN_2022_PROGRAM_ID) ? 16 : 0), program: info.owner });
    } catch { /* A mint that cannot be read gets no rules and the account stays. */ }
  });
  const destinations = new Map<string, PublicKey>();
  sweepable.forEach(({ facts }) => { const details = mintDetails.get(facts.mint); if (details) destinations.set(facts.mint, getAssociatedTokenAddressSync(new PublicKey(facts.mint), walletKey, false, details.program)); });
  const destinationMints = [...destinations.keys()];
  const destinationInfos = await multipleAccounts(connection, destinationMints.map((mint) => destinations.get(mint)!));
  const destinationFacts = new Map<string, { exists: boolean; usable: boolean }>();
  destinationMints.forEach((mint, index) => {
    const info = destinationInfos[index], address = destinations.get(mint)!;
    if (!info) { destinationFacts.set(mint, { exists: false, usable: true }); return; }
    try {
      const token = unpackAccount(address, info, info.owner);
      destinationFacts.set(mint, { exists: true, usable: token.owner.equals(walletKey) && token.mint.toBase58() === mint && token.isInitialized && !token.isFrozen });
    } catch { destinationFacts.set(mint, { exists: true, usable: false }); }
  });
  const rentFor = new Map<string, number>();
  const items: ReclaimItem[] = [], kept: KeptAccount[] = [];
  for (const { row, facts } of accounts) {
    const full: TokenAccountFacts = { ...facts, seededByWallet: origins.has(facts.address) ? origins.get(facts.address)! : null,
      mintRules: mintRules.get(facts.mint) ?? null, destination: destinationFacts.get(facts.mint) ?? null };
    const verdict = classifyTokenAccount(full);
    if (verdict.action === "keep") { kept.push({ address: facts.address, mint: facts.mint, reason: verdict.reason }); continue; }
    const closes: ClosedAccount[] = [{ address: facts.address, lamports: row.account.lamports, required: true }];
    const base = { id: facts.address, address: facts.address, mint: facts.mint, program: row.account.owner.toBase58(), decimals: facts.decimals,
      closes, rentLamports: row.account.lamports, defaultSelected: selectedByDefault(facts) };
    if (verdict.action === "close-empty") { items.push({ ...base, kind: "close-empty", isAta: facts.isAta }); continue; }
    const destination = destinations.get(facts.mint)!, exists = destinationFacts.get(facts.mint)!.exists;
    if (!exists && !rentFor.has(facts.mint)) rentFor.set(facts.mint, await connection.getMinimumBalanceForRentExemption(mintDetails.get(facts.mint)!.len, "confirmed"));
    items.push({ ...base, kind: "sweep-and-close", amount: facts.amount.toString(), destination: destination.toBase58(), createDestination: !exists,
      ...(!exists ? { destinationRentLamports: rentFor.get(facts.mint)! } : {}) });
  }
  return { items, kept, incomplete, nfts: accounts.filter(({ facts }) => facts.decimals === 0 && facts.amount === 1n && facts.state === "initialized" && facts.owner === wallet) };
}

type NftAccount = Awaited<ReturnType<typeof tokenItems>>["nfts"][number];

/** The wallet's position NFTs with the rent of their token account and mint, which each venue turns into its own empty positions. */
async function nftHoldings(connection: Connection, nfts: readonly NftAccount[]): Promise<ReclaimNft[]> {
  const mintInfos = await multipleAccounts(connection, nfts.map(({ facts }) => new PublicKey(facts.mint)));
  return nfts.map(({ facts, row }, index) => ({ mint: facts.mint, account: facts.address, program: row.account.owner.toBase58(),
    accountLamports: row.account.lamports, mintLamports: mintInfos[index]?.lamports ?? 0 }));
}

/** Everything in `wallet` that Reclaim rent can close right now, and what it left alone. Read-only. */
export async function scanReclaimable(connection: Connection, wallet: string): Promise<ReclaimScan> {
  const walletKey = new PublicKey(wallet);
  const tokens = await tokenItems(connection, walletKey);
  const positions = await dexRegistry.findEmptyPositions({ connection, wallet: walletKey, nfts: await nftHoldings(connection, tokens.nfts) });
  const items = [...tokens.items, ...positions.items];
  if (new Set(items.map((item) => item.id)).size !== items.length) throw new Error("Reclaim scan produced duplicate accounts");
  return { wallet, items, kept: tokens.kept.slice(0, MAX_KEPT_REPORTED), incomplete: tokens.incomplete || positions.incomplete };
}
