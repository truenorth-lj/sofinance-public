import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair, type PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { packReclaimBatches, reclaimInstructions as build } from "./instructions";
import type { ReclaimEmptyTokenItem, ReclaimItem, ReclaimSweepItem } from "./model";

const wallet = Keypair.generate().publicKey;
const address = () => Keypair.generate().publicKey.toBase58();
const mintA = address(), destinationA = address();
const closes = (id: string) => [{ address: id, lamports: 2_039_280, required: true }];
const empty = (patch: Partial<ReclaimEmptyTokenItem> = {}): ReclaimEmptyTokenItem => { const id = address();
  return { kind: "close-empty", id, address: id, mint: mintA, program: TOKEN_PROGRAM_ID.toBase58(), decimals: 6, isAta: true, defaultSelected: true, closes: closes(id), rentLamports: 2_039_280, ...patch }; };
const sweep = (patch: Partial<ReclaimSweepItem> = {}): ReclaimSweepItem => { const id = address();
  return { kind: "sweep-and-close", id, address: id, mint: mintA, program: TOKEN_2022_PROGRAM_ID.toBase58(), decimals: 8, defaultSelected: true, closes: closes(id), rentLamports: 3_078_480,
    amount: "2431", destination: destinationA, createDestination: false, ...patch }; };

const noPositions = () => { throw new Error("no positions in this test"); };
const reclaimInstructions = (wallet: PublicKey, items: readonly ReclaimItem[]) => build(wallet, items, noPositions);
const closeAccountTag = 9, transferCheckedTag = 12;

describe("reclaimInstructions", () => {
  it("closes an empty account into the wallet, with the wallet as authority", () => {
    const item = empty();
    const [close, ...rest] = reclaimInstructions(wallet, [item]);
    expect(rest).toEqual([]);
    expect(close!.programId.toBase58()).toBe(TOKEN_PROGRAM_ID.toBase58());
    expect(close!.data[0]).toBe(closeAccountTag);
    expect(close!.keys.map((key) => key.pubkey.toBase58())).toEqual([item.address, wallet.toBase58(), wallet.toBase58()]);
    expect(close!.keys[2]!.isSigner).toBe(true);
  });

  it("moves a temporary account's whole balance to the main account before closing it, on the account's token program", () => {
    const item = sweep();
    const [transfer, close, ...rest] = reclaimInstructions(wallet, [item]);
    expect(rest).toEqual([]);
    expect(transfer!.programId.toBase58()).toBe(TOKEN_2022_PROGRAM_ID.toBase58());
    expect(transfer!.data[0]).toBe(transferCheckedTag);
    expect(transfer!.data.readBigUInt64LE(1)).toBe(2431n);
    expect(transfer!.data[9]).toBe(8);
    expect(transfer!.keys.map((key) => key.pubkey.toBase58())).toEqual([item.address, mintA, destinationA, wallet.toBase58()]);
    expect(close!.data[0]).toBe(closeAccountTag);
    expect(close!.keys[0]!.pubkey.toBase58()).toBe(item.address);
    expect(close!.keys[1]!.pubkey.toBase58()).toBe(wallet.toBase58());
  });

  it("creates a missing main account idempotently, once for several sweeps into it", () => {
    const instructions = reclaimInstructions(wallet, [sweep({ createDestination: true }), sweep({ createDestination: true })]);
    const creates = instructions.filter((instruction) => instruction.programId.equals(ASSOCIATED_TOKEN_PROGRAM_ID));
    expect(creates).toHaveLength(1);
    expect(creates[0]!.data.toString("hex")).toBe("01");
    expect(creates[0]!.keys[0]!.pubkey.toBase58()).toBe(wallet.toBase58());
    expect(instructions.indexOf(creates[0]!)).toBe(0);
    expect(instructions).toHaveLength(1 + 2 * 2);
  });

  it("does not create a main account that already exists", () => {
    expect(reclaimInstructions(wallet, [sweep()]).some((instruction) => instruction.programId.equals(ASSOCIATED_TOKEN_PROGRAM_ID))).toBe(false);
  });
});

describe("packReclaimBatches", () => {
  const items: ReclaimItem[] = Array.from({ length: 5 }, () => empty());
  it("fills each transaction before starting the next, in order", () => {
    const { groups, unfit } = packReclaimBatches(items, (group) => group.length <= 2);
    expect(groups.map((group) => group.length)).toEqual([2, 2, 1]);
    expect(groups.flat()).toEqual(items);
    expect(unfit).toEqual([]);
  });
  it("uses one transaction when everything fits", () => {
    expect(packReclaimBatches(items, () => true).groups).toHaveLength(1);
  });
  it("returns an item that cannot fit alone instead of dropping it silently", () => {
    const big = items[2]!;
    const { groups, unfit } = packReclaimBatches(items, (group) => !group.includes(big) && group.length <= 3);
    expect(unfit).toEqual([big]);
    expect(groups.flat()).toEqual(items.filter((item) => item !== big));
  });
  it("returns no groups for no items", () => {
    expect(packReclaimBatches([], () => true)).toEqual({ groups: [], unfit: [] });
  });
});
