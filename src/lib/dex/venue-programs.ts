import { createHash } from "node:crypto";
import bs58 from "bs58";

/**
 * Registry venue → on-chain program. These ids are the same pubkeys the venue
 * modules build with. A row's `venue` and `program_id` must match.
 */
export const VENUE_PROGRAM_IDS = {
  "raydium-clmm": "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK",
  "meteora-dlmm": "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo",
  "orca-whirlpool": "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",
  "byreal-clmm": "REALQqNEomY6cQGZJUGwywTBD2UmDT32rZcNnfxQ5N2",
} as const;

export type TrackedVenue = keyof typeof VENUE_PROGRAM_IDS;

/**
 * Close instructions, with the account index that is this position and the index of its authority.
 * A mint or position account anywhere else in the instruction does not count.
 * Raydium `ClmmInstrument.closePositionInstruction`: nft owner, position NFT mint, NFT account, personal position.
 * Byreal `byrealClosePositionInstruction`: owner, NFT mint, NFT account, personal position.
 * Orca `close_position_with_token_extensions` and legacy `ClosePosition`: authority, receiver, position, position mint.
 * Meteora `close_position2`: position, sender, rent receiver. Legacy `close_position`: position, pair, two bin arrays, sender.
 */
const CLOSE_LAYOUTS: Record<string, readonly { name: string; positionIndex: number; authorityIndex: number }[]> = {
  [VENUE_PROGRAM_IDS["raydium-clmm"]]: [{ name: "close_position", positionIndex: 1, authorityIndex: 0 }],
  [VENUE_PROGRAM_IDS["byreal-clmm"]]: [{ name: "close_position", positionIndex: 1, authorityIndex: 0 }],
  [VENUE_PROGRAM_IDS["orca-whirlpool"]]: [
    { name: "close_position_with_token_extensions", positionIndex: 3, authorityIndex: 0 },
    { name: "close_position", positionIndex: 3, authorityIndex: 0 },
  ],
  [VENUE_PROGRAM_IDS["meteora-dlmm"]]: [
    { name: "close_position2", positionIndex: 0, authorityIndex: 1 },
    { name: "close_position", positionIndex: 0, authorityIndex: 4 },
  ],
};

const TOKEN_PROGRAMS = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
]);
const BURN_TAGS = new Set([8, 15]);

function anchorDiscriminator(name: string): Buffer {
  return createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
}

type CompiledClose = { discriminator: Buffer; positionIndex: number; authorityIndex: number };

const COMPILED_CLOSES = new Map<string, CompiledClose[]>(
  Object.entries(CLOSE_LAYOUTS).map(([programId, layouts]) => [programId, layouts.map((layout) => ({
    discriminator: anchorDiscriminator(layout.name),
    positionIndex: layout.positionIndex,
    authorityIndex: layout.authorityIndex,
  }))]),
);

const VENUE_PROGRAM_SET = new Set<string>(Object.values(VENUE_PROGRAM_IDS));

export function programIdForVenue(venue: string): string | null {
  return venue in VENUE_PROGRAM_IDS ? VENUE_PROGRAM_IDS[venue as TrackedVenue] : null;
}

export function isVenueProgram(programId: string): boolean {
  return VENUE_PROGRAM_SET.has(programId);
}

type InstructionLike = {
  programId: { toBase58?: () => string } | string;
  /** Absent on a fully parsed instruction; those cannot be matched by discriminator. */
  data?: string | Uint8Array;
  accounts?: readonly ({ toBase58?: () => string } | string)[];
};

type TransactionLike = {
  transaction: { message: { instructions: readonly InstructionLike[] } };
  meta?: { innerInstructions?: readonly { index: number; instructions: readonly InstructionLike[] }[] | null } | null;
};

function asString(value: { toBase58?: () => string } | string): string {
  return typeof value === "string" ? value : value.toBase58?.() ?? "";
}

function instructionData(instruction: InstructionLike): Buffer | null {
  if (instruction.data === undefined) return null;
  return typeof instruction.data === "string" ? Buffer.from(bs58.decode(instruction.data)) : Buffer.from(instruction.data);
}

function eachInstruction(tx: TransactionLike): InstructionLike[] {
  return tx.transaction.message.instructions.flatMap((instruction, index) => [
    instruction,
    ...(tx.meta?.innerInstructions?.find((group) => group.index === index)?.instructions ?? []),
  ]);
}

/** Venue close whose program, discriminator, and fixed position index all match. A burn is not a venue close. */
function matchedClose(instruction: InstructionLike, positionMint: string): CompiledClose | null {
  const layouts = COMPILED_CLOSES.get(asString(instruction.programId));
  const data = instructionData(instruction);
  if (!layouts || !data || data.length < 8) return null;
  const accounts = (instruction.accounts ?? []).map(asString);
  const head = data.subarray(0, 8);
  return layouts.find((layout) => head.equals(layout.discriminator)
    && accounts[layout.positionIndex] === positionMint
    && Boolean(accounts[layout.authorityIndex])) ?? null;
}

/**
 * Owner of a venue close, or the burn authority, when this transaction closes `positionMint`.
 * The position mint or Meteora position account must sit at that instruction's fixed index.
 * An SPL burn's mint is the second account and its authority is the third.
 */
export function transactionCloseAuthority(tx: TransactionLike, positionMint: string): string | null {
  for (const instruction of eachInstruction(tx)) {
    const close = matchedClose(instruction, positionMint);
    if (close) {
      const authority = (instruction.accounts ?? []).map(asString)[close.authorityIndex];
      if (authority) return authority;
      continue;
    }
    const accounts = (instruction.accounts ?? []).map(asString);
    const data = instructionData(instruction);
    if (!data) continue;
    if (TOKEN_PROGRAMS.has(asString(instruction.programId)) && accounts[1] === positionMint && BURN_TAGS.has(data[0] ?? -1) && accounts[2]) {
      return accounts[2];
    }
  }
  return null;
}

/** True when a registry venue's close instruction, or an NFT burn, targets `positionMint` at its fixed account index. */
export function transactionClosesPosition(tx: TransactionLike, positionMint: string): boolean {
  for (const instruction of eachInstruction(tx)) {
    if (matchedClose(instruction, positionMint)) return true;
    const accounts = (instruction.accounts ?? []).map(asString);
    const data = instructionData(instruction);
    if (!data) continue;
    if (TOKEN_PROGRAMS.has(asString(instruction.programId)) && accounts[1] === positionMint && BURN_TAGS.has(data[0] ?? -1)) return true;
  }
  return false;
}

/**
 * Liquidity still in a position account, or null when these bytes are not that program's position.
 * Offsets match the venue decoders (locked by venue-programs.test.ts): Raydium and Byreal personal
 * position at byte 81, Orca at 72, Meteora as the sum of bin shares. A missing account is closed;
 * this only answers an account that is still on chain.
 */
const PERSONAL_POSITION_DISC = "466f967ee60f1975";
const ORCA_POSITION_DISC = "aabc8fe47a40f7d0";
const METEORA_POSITION_DISC = "75b0d4c7f5b485b6";
const PERSONAL_POSITION_LEN = 281;
const PERSONAL_LIQUIDITY_AT = 81;
const ORCA_POSITION_LEN = 216;
const ORCA_LIQUIDITY_AT = 72;
const METEORA_BASE_LEN = 8120;
const METEORA_BASE_BINS = 70;
const METEORA_MAX_BINS = 1400;
const METEORA_SHARES_AT = 72;
const METEORA_LOWER_BIN_AT = 7912;
const METEORA_UPPER_BIN_AT = 7916;
const METEORA_EXTRA_BIN_LEN = 112;

function hasDiscriminator(data: Uint8Array, hex: string): boolean {
  return data.length >= 8 && Buffer.from(data.subarray(0, 8)).toString("hex") === hex;
}

function readU128(data: Uint8Array, offset: number): bigint | null {
  if (offset + 16 > data.length) return null;
  const view = new DataView(data.buffer, data.byteOffset + offset, 16);
  return view.getBigUint64(0, true) + (view.getBigUint64(8, true) << 64n);
}

function personalPositionLiquidity(data: Uint8Array): bigint | null {
  if (data.length !== PERSONAL_POSITION_LEN || !hasDiscriminator(data, PERSONAL_POSITION_DISC)) return null;
  return readU128(data, PERSONAL_LIQUIDITY_AT);
}

function orcaPositionLiquidity(data: Uint8Array): bigint | null {
  if (data.length !== ORCA_POSITION_LEN || !hasDiscriminator(data, ORCA_POSITION_DISC)) return null;
  return readU128(data, ORCA_LIQUIDITY_AT);
}

function meteoraPositionLiquidity(data: Uint8Array): bigint | null {
  if (data.length < METEORA_BASE_LEN || !hasDiscriminator(data, METEORA_POSITION_DISC)) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const width = view.getInt32(METEORA_UPPER_BIN_AT, true) - view.getInt32(METEORA_LOWER_BIN_AT, true) + 1;
  if (width < 1 || width > METEORA_MAX_BINS) return null;
  if (data.length < METEORA_BASE_LEN + Math.max(0, width - METEORA_BASE_BINS) * METEORA_EXTRA_BIN_LEN) return null;
  let total = 0n;
  for (let bin = 0; bin < width; bin += 1) {
    const at = bin < METEORA_BASE_BINS
      ? METEORA_SHARES_AT + 16 * bin
      : METEORA_BASE_LEN + (bin - METEORA_BASE_BINS) * METEORA_EXTRA_BIN_LEN;
    const share = readU128(data, at);
    if (share === null) return null;
    total += share;
  }
  return total;
}

const POSITION_LIQUIDITY: Record<string, (data: Uint8Array) => bigint | null> = {
  [VENUE_PROGRAM_IDS["raydium-clmm"]]: personalPositionLiquidity,
  [VENUE_PROGRAM_IDS["byreal-clmm"]]: personalPositionLiquidity,
  [VENUE_PROGRAM_IDS["orca-whirlpool"]]: orcaPositionLiquidity,
  [VENUE_PROGRAM_IDS["meteora-dlmm"]]: meteoraPositionLiquidity,
};

export function positionAccountLiquidity(programId: string, data: Uint8Array): bigint | null {
  return POSITION_LIQUIDITY[programId]?.(data) ?? null;
}

type RawInstruction = {
  programIdIndex?: number;
  programId?: unknown;
  accountKeyIndexes?: unknown;
  accounts?: unknown;
  data?: unknown;
};

function keyText(value: unknown): string {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return "";
  const record = value as { toBase58?: () => string; pubkey?: unknown };
  if (typeof record.toBase58 === "function") return record.toBase58();
  return record.pubkey ? keyText(record.pubkey) : "";
}

function instructionBytes(data: unknown): Uint8Array | undefined {
  if (typeof data === "string") {
    try { return bs58.decode(data); } catch { return undefined; }
  }
  if (data instanceof Uint8Array) return data;
  if (Array.isArray(data) && data.every((item) => typeof item === "number")) return Uint8Array.from(data);
  return undefined;
}

function asInstruction(raw: RawInstruction, keys: readonly string[]): InstructionLike {
  const programId = raw.programId !== undefined ? keyText(raw.programId) : keys[raw.programIdIndex ?? -1] ?? "";
  const indexed = Array.isArray(raw.accountKeyIndexes) ? raw.accountKeyIndexes.filter((item): item is number => typeof item === "number") : [];
  const accounts = indexed.length
    ? indexed.map((index) => keys[index] ?? "")
    : Array.isArray(raw.accounts)
      ? raw.accounts.map((item) => typeof item === "number" ? keys[item] ?? "" : keyText(item))
      : [];
  const data = instructionBytes(raw.data);
  return data ? { programId, accounts, data } : { programId, accounts };
}

/** A confirmed successful transaction, normalized enough to check the signer, the program, and a close. */
export type ObservedTransaction = {
  blockTime: number;
  signers: readonly string[];
  accountKeys: readonly string[];
  instructions: readonly { programId: string; accounts: readonly string[] }[];
  closesPosition: (positionMint: string) => boolean;
  /** Close or burn authority, and only when that account also signed. */
  closeAuthority: (positionMint: string) => string | null;
};

/** Null unless the transaction succeeded and carries a block time. Close checks read it at finalized. */
export function observeTransaction(raw: unknown): ObservedTransaction | null {
  if (!raw || typeof raw !== "object") return null;
  const tx = raw as {
    blockTime?: unknown;
    meta?: {
      err?: unknown;
      loadedAddresses?: { writable?: unknown[]; readonly?: unknown[] } | null;
      innerInstructions?: { index?: number; instructions?: unknown[] }[] | null;
    } | null;
    transaction?: { message?: Record<string, unknown> };
  };
  if (!tx.meta || tx.meta.err) return null;
  if (typeof tx.blockTime !== "number" || !Number.isInteger(tx.blockTime) || tx.blockTime < 0) return null;
  const message = tx.transaction?.message;
  if (!message) return null;
  const signerCount = (message.header as { numRequiredSignatures?: number } | undefined)?.numRequiredSignatures;
  if (typeof signerCount !== "number" || signerCount < 1) return null;
  const staticKeys = (Array.isArray(message.staticAccountKeys) ? message.staticAccountKeys
    : Array.isArray(message.accountKeys) ? message.accountKeys : []).map(keyText);
  const loaded = [...(tx.meta.loadedAddresses?.writable ?? []), ...(tx.meta.loadedAddresses?.readonly ?? [])].map(keyText);
  const accountKeys = [...staticKeys, ...loaded];
  const signers = staticKeys.slice(0, signerCount);
  if (signers.length < signerCount || signers.some((key) => !key)) return null;
  const outerRaw = (Array.isArray(message.compiledInstructions) ? message.compiledInstructions
    : Array.isArray(message.instructions) ? message.instructions : []) as RawInstruction[];
  const outer = outerRaw.map((instruction) => asInstruction(instruction, accountKeys));
  const innerGroups = (tx.meta.innerInstructions ?? []).map((group) => ({
    index: group.index ?? -1,
    instructions: (group.instructions ?? []).map((instruction) => asInstruction(instruction as RawInstruction, accountKeys)),
  }));
  const like: TransactionLike = {
    transaction: { message: { instructions: outer } },
    meta: { innerInstructions: innerGroups },
  };
  const instructions = [...outer, ...innerGroups.flatMap((group) => group.instructions)].map((instruction) => ({
    programId: asString(instruction.programId),
    accounts: (instruction.accounts ?? []).map(asString),
  }));
  return {
    blockTime: tx.blockTime, signers, accountKeys, instructions,
    closesPosition: (positionMint) => transactionClosesPosition(like, positionMint),
    closeAuthority: (positionMint) => {
      const authority = transactionCloseAuthority(like, positionMint);
      return authority && signers.includes(authority) ? authority : null;
    },
  };
}
