import { Keypair, PublicKey, type Connection } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { BYREAL_CLMM_PROGRAM_ID } from "@sofinance/engine/protocols/byreal/constants";
import { METEORA_DLMM_PROGRAM_ID } from "@sofinance/engine/protocols/meteora/constants";
import { METEORA_POSITION_BASE_LEN, METEORA_POSITION_V2_DISCRIMINATOR } from "@sofinance/engine/protocols/meteora/position";
import { ORCA_WHIRLPOOL_PROGRAM_ID } from "@sofinance/engine/protocols/orca/constants";
import { ORCA_POSITION_ACCOUNT_LEN, ORCA_POSITION_DISCRIMINATOR } from "@sofinance/engine/protocols/orca/position";
import type { ReclaimPositionItem } from "@/lib/reclaim-rent/model";
import { meteoraPositionEmptiness } from "./meteora-dlmm/reclaim.server";
import { orcaPositionEmptiness } from "./orca-whirlpool/reclaim.server";
import { CLMM_PERSONAL_POSITION_LEN, clmmPositionEmptiness, findEmptyClmmPositions } from "./reclaim-clmm";
import { reclaimPositionItem } from "./reclaim-position-item";
import type { ReclaimNft } from "./reclaim-types";
import { createDexRegistry } from "./registry";
import { dexRegistry } from "./registry-instance";

vi.mock("server-only", () => ({}));

const wallet = Keypair.generate().publicKey;
const address = () => Keypair.generate().publicKey;

describe("position emptiness", () => {
  it("reads a Raydium or Byreal personal position: only liquidity, fees owed and rewards owed make it non-empty", () => {
    const data = Buffer.alloc(CLMM_PERSONAL_POSITION_LEN), nft = address(), pool = address();
    nft.toBuffer().copy(data, 9); pool.toBuffer().copy(data, 41);
    expect(clmmPositionEmptiness(data)).toEqual({ nftMint: nft.toBase58(), poolId: pool.toBase58(), empty: true });
    for (const offset of [81, 89, 129, 137, 145 + 16, 145 + 24 + 16, 145 + 48 + 16]) {
      const touched = Buffer.from(data); touched.writeUInt8(1, offset);
      expect(clmmPositionEmptiness(touched)?.empty, "offset " + offset).toBe(false);
    }
    expect(clmmPositionEmptiness(Buffer.alloc(100))).toBeNull();
  });

  it("reads an Orca position the same way", () => {
    const data = Buffer.alloc(ORCA_POSITION_ACCOUNT_LEN);
    Buffer.from(ORCA_POSITION_DISCRIMINATOR, "hex").copy(data);
    expect(orcaPositionEmptiness(data)).toEqual({ empty: true });
    for (const offset of [72, 112, 136, 160, 184, 208]) {
      const touched = Buffer.from(data); touched.writeUInt8(1, offset);
      expect(orcaPositionEmptiness(touched)?.empty, "offset " + offset).toBe(false);
    }
    expect(orcaPositionEmptiness(Buffer.alloc(ORCA_POSITION_ACCOUNT_LEN))).toBeNull();
  });

  it("reads a Meteora position: shares, pending fees and pending rewards all count", () => {
    const data = Buffer.alloc(METEORA_POSITION_BASE_LEN);
    Buffer.from(METEORA_POSITION_V2_DISCRIMINATOR, "hex").copy(data);
    data.writeInt32LE(0, 7912); data.writeInt32LE(69, 7916);
    expect(meteoraPositionEmptiness(data)).toEqual({ empty: true });
    for (const offset of [72, 72 + 16 * 69, 4552 + 32, 4552 + 48 * 69 + 40, 1192 + 32, 1192 + 48 * 69 + 40]) {
      const touched = Buffer.from(data); touched.writeUInt8(1, offset);
      expect(meteoraPositionEmptiness(touched)?.empty, "offset " + offset).toBe(false);
    }
    expect(meteoraPositionEmptiness(Buffer.alloc(METEORA_POSITION_BASE_LEN + 112))).toBeNull();
  });
});

describe("findEmptyClmmPositions", () => {
  const program = new PublicKey(BYREAL_CLMM_PROGRAM_ID);
  const nft = (): ReclaimNft => ({ mint: address().toBase58(), account: address().toBase58(), program: address().toBase58(), accountLamports: 2_039_280, mintLamports: 1_461_600 });
  const positionAddress = (mint: string) => PublicKey.findProgramAddressSync([Buffer.from("position"), new PublicKey(mint).toBuffer()], program)[0];
  const state = (mint: string, patch: (data: Buffer) => void = () => {}) => {
    const data = Buffer.alloc(CLMM_PERSONAL_POSITION_LEN);
    new PublicKey(mint).toBuffer().copy(data, 9); patch(data);
    return { owner: program, lamports: 4_000_000, data, executable: false };
  };
  const connectionOf = (byAddress: Map<string, unknown>) => ({ getMultipleAccountsInfo: async (keys: PublicKey[]) => keys.map((key) => byAddress.get(key.toBase58()) ?? null) }) as unknown as Connection;

  it("lists only the positions this program owns, that record the NFT, and that hold nothing", async () => {
    const [empty, busy, foreign, other] = [nft(), nft(), nft(), nft()];
    const accounts = new Map<string, unknown>([
      [positionAddress(empty.mint).toBase58(), state(empty.mint)],
      [positionAddress(busy.mint).toBase58(), state(busy.mint, (data) => data.writeUInt8(1, 81))],
      [positionAddress(foreign.mint).toBase58(), { ...state(foreign.mint), owner: address() }],
      [positionAddress(other.mint).toBase58(), state(empty.mint)],
    ]);
    const items = await findEmptyClmmPositions({ connection: connectionOf(accounts), wallet, nfts: [empty, busy, foreign, other] }, "byreal-clmm", program);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "close-position", dex: "byreal-clmm", nftMint: empty.mint, nftAccount: empty.account, defaultSelected: true });
    expect(items[0]!.rentLamports).toBe(4_000_000 + 2_039_280);
    expect(items[0]!.closes.map((close) => close.required)).toEqual([true, true, false]);
  });
});

describe("reclaimPositionItem", () => {
  it("counts the position account and the NFT's token account, but not the NFT mint", () => {
    const item = reclaimPositionItem({ dex: "orca-whirlpool", position: address(), lamports: 1_000, nft: { mint: address().toBase58(), account: address().toBase58(), program: address().toBase58(), accountLamports: 2_000, mintLamports: 5_000 } });
    expect(item.rentLamports).toBe(3_000);
    expect(reclaimPositionItem({ dex: "meteora-dlmm", position: address(), lamports: 7_000 }).closes).toHaveLength(1);
  });
});

describe("the DEX registry's Reclaim rent capability", () => {
  const item = (patch: Partial<ReclaimPositionItem>): ReclaimPositionItem => ({ kind: "close-position", id: address().toBase58(), dex: "orca-whirlpool", positionAddress: address().toBase58(),
    defaultSelected: true, closes: [], rentLamports: 0, ...patch });
  const nftFields = { nftMint: address().toBase58(), nftAccount: address().toBase58(), nftProgram: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", poolId: address().toBase58() };

  it("builds each venue's close instruction against that venue's program, signed by the wallet", async () => {
    const byreal = await dexRegistry.closeEmptyPosition(wallet, item({ dex: "byreal-clmm", ...nftFields }));
    expect(byreal.programId.toBase58()).toBe(BYREAL_CLMM_PROGRAM_ID);
    expect((await dexRegistry.closeEmptyPosition(wallet, item({ dex: "orca-whirlpool", ...nftFields }))).programId.toBase58()).toBe(ORCA_WHIRLPOOL_PROGRAM_ID);
    expect((await dexRegistry.closeEmptyPosition(wallet, item({ dex: "meteora-dlmm" }))).programId.toBase58()).toBe(METEORA_DLMM_PROGRAM_ID);
    const raydium = await dexRegistry.closeEmptyPosition(wallet, item({ dex: "raydium-clmm", ...nftFields }));
    for (const instruction of [byreal, raydium]) expect(instruction.keys.some((key) => key.isSigner && key.pubkey.equals(wallet))).toBe(true);
  });

  it("refuses an incomplete item instead of guessing accounts", async () => {
    await expect(dexRegistry.closeEmptyPosition(wallet, item({ dex: "orca-whirlpool" }))).rejects.toThrow(/missing nftMint/);
  });

  it("rejects a venue without the capability", async () => {
    await expect(dexRegistry.closeEmptyPosition(wallet, item({ dex: "uniswap-v4-rhc" }))).rejects.toThrow();
  });

  it("lists every venue's empty positions, and a venue that fails only marks the result incomplete", async () => {
    const [first, second] = [item({ dex: "orca-whirlpool" }), item({ dex: "meteora-dlmm" })];
    const base = dexRegistry.descriptorFor("orca-whirlpool")!;
    const registry = createDexRegistry([
      { descriptor: base, emptyPositions: { findEmpty: async () => ({ items: [first], incomplete: false }), closeInstruction: async () => { throw new Error("unused"); } } },
      { descriptor: dexRegistry.descriptorFor("meteora-dlmm")!, emptyPositions: { findEmpty: async () => ({ items: [second], incomplete: false }), closeInstruction: async () => { throw new Error("unused"); } } },
      { descriptor: dexRegistry.descriptorFor("byreal-clmm")!, emptyPositions: { findEmpty: async () => { throw new Error("rpc down"); }, closeInstruction: async () => { throw new Error("unused"); } } },
    ]);
    const input = { connection: {} as Connection, wallet, nfts: [] };
    expect(await registry.findEmptyPositions(input)).toEqual({ items: [first, second], incomplete: true });
  });
});
