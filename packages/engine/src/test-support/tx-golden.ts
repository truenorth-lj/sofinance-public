/**
 * Readable transaction goldens: one text block per prepared Solana transaction, listing every instruction with its
 * program, decoded amounts where the layout is standard, the raw data (hex) and every account meta (writable, signer,
 * pubkey, label). Venue tests write it with toMatchFileSnapshot, so a refactor that changes a single instruction byte,
 * account, flag or fee amount shows up as a reviewable text diff. Test-only: nothing in production imports it.
 *
 * Signature bytes are left out on purpose (only which signers have signed): the instruction bytes and account metas are
 * what a refactor must keep, and the message itself is pinned in full by the per-instruction data and metas.
 */
import { Message, MessageV0, VersionedTransaction, type AddressLookupTableAccount, type TransactionInstruction } from "@solana/web3.js";

export type GoldenLabels = Readonly<Record<string, string>>;

const COMPUTE_BUDGET = "ComputeBudget111111111111111111111111111111";
const SYSTEM = "11111111111111111111111111111111";
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const JUPITER = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";

/** Programs every venue touches; venue-specific accounts come from the caller's labels. */
export const KNOWN_PROGRAM_LABELS: GoldenLabels = Object.freeze({
  [COMPUTE_BUDGET]: "ComputeBudget",
  [SYSTEM]: "System",
  [TOKEN]: "Token",
  [TOKEN_2022]: "Token-2022",
  [ATA]: "AssociatedToken",
  [JUPITER]: "Jupiter v6",
  MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr: "Memo",
  CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: "Raydium CLMM",
  whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: "Orca Whirlpool",
  LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo: "Meteora DLMM",
  REALQqNEomY6cQGZJUGwywTBD2UmDT32rZcNnfxQ5N2: "Byreal CLMM",
  SysvarRent111111111111111111111111111111111: "Sysvar Rent",
  Sysvar1nstructions1111111111111111111111111: "Sysvar Instructions",
});

type Meta = { pubkey: string; isSigner: boolean; isWritable: boolean };
type Ix = { program: string; data: Buffer; keys: Meta[] };

const u16 = (data: Buffer, at: number) => data.readUInt16LE(at);
const u32 = (data: Buffer, at: number) => data.readUInt32LE(at);
const u64 = (data: Buffer, at: number) => data.readBigUInt64LE(at).toString();

const SYSTEM_KINDS = ["createAccount", "assign", "transfer", "createAccountWithSeed", "advanceNonce", "withdrawNonce", "initializeNonce",
  "authorizeNonce", "allocate", "allocateWithSeed", "assignWithSeed", "transferWithSeed"];
const TOKEN_KINDS: Record<number, string> = { 1: "initializeAccount", 3: "transfer", 4: "approve", 7: "mintTo", 8: "burn", 9: "closeAccount",
  12: "transferChecked", 16: "initializeAccount2", 17: "syncNative", 18: "initializeAccount3" };

/** Standard layouts only (compute budget, system, SPL token, ATA, Jupiter route tail); venue programs print raw data. */
function decodeIx(ix: Ix): string {
  const { program, data } = ix;
  try {
    if (program === COMPUTE_BUDGET) {
      if (data[0] === 2) return "setComputeUnitLimit units=" + u32(data, 1);
      if (data[0] === 3) return "setComputeUnitPrice microLamports=" + u64(data, 1);
      return "computeBudget#" + data[0];
    }
    if (program === SYSTEM && data.length >= 4) {
      const kind = SYSTEM_KINDS[u32(data, 0)] ?? "system#" + u32(data, 0);
      if (kind === "transfer") return "transfer lamports=" + u64(data, 4);
      if (kind === "createAccount") return "createAccount lamports=" + u64(data, 4) + " space=" + u64(data, 12);
      return kind;
    }
    if (program === TOKEN || program === TOKEN_2022) {
      const kind = TOKEN_KINDS[data[0]!] ?? "token#" + data[0];
      if (kind === "transfer" || kind === "approve" || kind === "mintTo" || kind === "burn") return kind + " amount=" + u64(data, 1);
      if (kind === "transferChecked") return "transferChecked amount=" + u64(data, 1) + " decimals=" + data[9];
      return kind;
    }
    if (program === ATA) return data.length === 0 || data[0] === 0 ? "create" : data[0] === 1 ? "createIdempotent" : "ata#" + data[0];
    // Every Jupiter v6 route variant ends with in_amount u64, quoted_out_amount u64, slippage_bps u16, platform_fee_bps u8.
    if (program === JUPITER && data.length >= 8 + 19) {
      const tail = data.length - 19;
      return "route in=" + u64(data, tail) + " quotedOut=" + u64(data, tail + 8) + " slippageBps=" + u16(data, tail + 16) + " platformFeeBps=" + data[tail + 18];
    }
  } catch {
    return "(undecodable)";
  }
  return "";
}

function labelOf(pubkey: string, labels: GoldenLabels): string {
  return labels[pubkey] ?? KNOWN_PROGRAM_LABELS[pubkey] ?? "";
}

function renderIx(ix: Ix, index: number, labels: GoldenLabels): string[] {
  const decoded = decodeIx(ix);
  const lines = ["  [" + index + "] " + (labelOf(ix.program, labels) || ix.program) + (decoded ? "  " + decoded : "")];
  lines.push("      program " + ix.program);
  lines.push("      data    " + (ix.data.length ? ix.data.toString("hex") : "(empty)"));
  ix.keys.forEach((key, at) => {
    const flags = (key.isWritable ? "W" : "r") + (key.isSigner ? "S" : "-");
    const label = labelOf(key.pubkey, labels);
    lines.push("      " + String(at).padStart(2) + " " + flags + " " + key.pubkey + (label ? "  " + label : ""));
  });
  return lines;
}

/**
 * Fee legs: token or SOL transfers into a fee-wallet account, and any other instruction that names a fee-wallet account
 * (e.g. a Jupiter route's platform fee account). Fee-wallet accounts are the ones whose label contains "fee wallet".
 */
function feeLines(ixs: readonly Ix[], labels: GoldenLabels): string[] {
  const isFee = (pubkey: string) => /fee wallet/i.test(labelOf(pubkey, labels));
  const lines: string[] = [];
  ixs.forEach((ix, index) => {
    const decoded = decodeIx(ix);
    const program = labelOf(ix.program, labels) || ix.program;
    const isTransfer = (ix.program === TOKEN || ix.program === TOKEN_2022 || ix.program === SYSTEM) && /^transfer/.test(decoded);
    if (isTransfer) {
      const destination = ix.keys[decoded.startsWith("transferChecked") ? 2 : 1];
      if (destination && isFee(destination.pubkey)) lines.push("  [" + index + "] " + program + " " + decoded + " -> " + labelOf(destination.pubkey, labels));
      return;
    }
    const named = ix.keys.filter((key) => isFee(key.pubkey)).map((key) => labelOf(key.pubkey, labels));
    if (named.length) lines.push("  [" + index + "] " + program + (decoded ? " " + decoded : "") + " names " + [...new Set(named)].join(", "));
  });
  return lines.length ? ["fees:", ...lines] : ["fees: no fee-wallet account in this transaction"];
}

/** A list of instructions (no message), e.g. a builder's output. */
export function renderInstructionsGolden(instructions: readonly TransactionInstruction[], labels: GoldenLabels = {}): string {
  const ixs = instructions.map((ix) => ({ program: ix.programId.toBase58(), data: Buffer.from(ix.data),
    keys: ix.keys.map((key) => ({ pubkey: key.pubkey.toBase58(), isSigner: key.isSigner, isWritable: key.isWritable })) }));
  return [...ixs.flatMap((ix, index) => renderIx(ix, index, labels)), ...feeLines(ixs, labels)].join("\n");
}

function accountKeys(message: Message | MessageV0, tables: readonly AddressLookupTableAccount[]): string[] {
  if (!(message instanceof MessageV0) || message.addressTableLookups.length === 0) return message.staticAccountKeys.map((key) => key.toBase58());
  const writable: string[] = [];
  const readonly: string[] = [];
  for (const lookup of message.addressTableLookups) {
    const table = tables.find((candidate) => candidate.key.equals(lookup.accountKey));
    const at = (index: number) => table?.state.addresses[index]?.toBase58() ?? "lookup:" + lookup.accountKey.toBase58() + "[" + index + "]";
    writable.push(...lookup.writableIndexes.map(at));
    readonly.push(...lookup.readonlyIndexes.map(at));
  }
  return [...message.staticAccountKeys.map((key) => key.toBase58()), ...writable, ...readonly];
}

/** One prepared transaction (base64 or decoded). Lookup-table entries resolve when the tables are given. */
export function renderTransactionGolden(
  transaction: string | VersionedTransaction,
  options: { labels?: GoldenLabels; lookupTables?: readonly AddressLookupTableAccount[] } = {},
): string {
  const labels = options.labels ?? {};
  const tx = typeof transaction === "string" ? VersionedTransaction.deserialize(Buffer.from(transaction, "base64")) : transaction;
  const message = tx.message;
  if (!(message instanceof Message) && !(message instanceof MessageV0)) throw new Error("tx-golden renders legacy and v0 messages only");
  const keys = accountKeys(message, options.lookupTables ?? []);
  const header = message.header;
  const signerKeys = keys.slice(0, header.numRequiredSignatures);
  const signed = signerKeys.filter((_key, index) => tx.signatures[index]?.some((byte) => byte !== 0));
  const name = (key: string) => labelOf(key, labels) || key;
  const lines = [
    "message " + (message.version === "legacy" ? "legacy" : "v" + message.version) + "  bytes=" + tx.serialize().length,
    "  payer     " + name(keys[0]!),
    "  blockhash " + message.recentBlockhash,
    "  signers   " + signerKeys.map(name).join(", ") + "  (signed: " + (signed.length ? signed.map(name).join(", ") : "none") + ")",
  ];
  if (message instanceof MessageV0) {
    for (const lookup of message.addressTableLookups) {
      lines.push("  lookup    " + lookup.accountKey.toBase58() + "  writable=[" + lookup.writableIndexes.join(",") + "] readonly=[" + lookup.readonlyIndexes.join(",") + "]");
    }
  }
  const ixs: Ix[] = message.compiledInstructions.map((ix) => ({
    program: keys[ix.programIdIndex]!,
    data: Buffer.from(ix.data),
    keys: ix.accountKeyIndexes.map((index) => ({ pubkey: keys[index]!, isSigner: message.isAccountSigner(index), isWritable: message.isAccountWritable(index) })),
  }));
  lines.push("instructions (" + ixs.length + "):");
  ixs.forEach((ix, index) => lines.push(...renderIx(ix, index, labels)));
  lines.push(...feeLines(ixs, labels));
  return lines.join("\n");
}

/** Header every golden file starts with, so a reader knows how it was made and how to update it. */
export function goldenDocument(title: string, sections: readonly string[]): string {
  return [
    "# " + title,
    "# Generated by the test that owns this file. A diff here means instructions, accounts, flags or amounts changed;",
    "# update with vitest -u only when the change is intended.",
    "",
    ...sections.flatMap((section) => [section, ""]),
  ].join("\n");
}

