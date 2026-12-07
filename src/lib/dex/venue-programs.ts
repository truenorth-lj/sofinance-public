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

const CLOSE_INSTRUCTION_NAMES: Record<string, readonly string[]> = {
  [VENUE_PROGRAM_IDS["raydium-clmm"]]: ["close_position"],
  [VENUE_PROGRAM_IDS["meteora-dlmm"]]: ["close_position2"],
  [VENUE_PROGRAM_IDS["orca-whirlpool"]]: ["close_position_with_token_extensions"],
  [VENUE_PROGRAM_IDS["byreal-clmm"]]: ["close_position"],
};

const TOKEN_PROGRAMS = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
]);
const BURN_TAGS = new Set([8, 15]);

function anchorDiscriminator(name: string): Buffer {
  return createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
}

const CLOSE_DISCRIMINATORS = new Map<string, Buffer[]>(
  Object.entries(CLOSE_INSTRUCTION_NAMES).map(([programId, names]) => [programId, names.map(anchorDiscriminator)]),
);

export function programIdForVenue(venue: string): string | null {
  return venue in VENUE_PROGRAM_IDS ? VENUE_PROGRAM_IDS[venue as TrackedVenue] : null;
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

/** True when this transaction closes or burns `positionMint` on a registry venue. */
export function transactionClosesPosition(tx: TransactionLike, positionMint: string): boolean {
  const groups = tx.transaction.message.instructions.map((instruction, index) => [
    instruction,
    ...(tx.meta?.innerInstructions?.find((group) => group.index === index)?.instructions ?? []),
  ]);
  for (const instruction of groups.flat()) {
    const accounts = (instruction.accounts ?? []).map(asString);
    if (!accounts.includes(positionMint)) continue;
    const programId = asString(instruction.programId);
    const data = instructionData(instruction);
    if (!data) continue;
    const discriminators = CLOSE_DISCRIMINATORS.get(programId);
    if (discriminators?.some((discriminator) => data.subarray(0, 8).equals(discriminator))) return true;
    if (TOKEN_PROGRAMS.has(programId) && accounts[1] === positionMint && BURN_TAGS.has(data[0] ?? -1)) return true;
  }
  return false;
}
