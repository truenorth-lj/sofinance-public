import { createHash } from "node:crypto";
import { ASSOCIATED_TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { ORCA_WHIRLPOOL_PROGRAM_ID } from "./constants";
import {
  MEMO_PROGRAM_ID, ORCA_IX_DISCRIMINATOR, ORCA_POSITION_METADATA_UPDATE_AUTH, orcaClosePositionWithTokenExtensionsInstruction,
  orcaCollectFeesV2Instruction, orcaDecreaseLiquidityV2Instruction, orcaIncreaseLiquidityV2Instruction,
  orcaOpenPositionWithTokenExtensionsInstruction, orcaPositionPda, orcaPositionTokenAccount, orcaUpdateFeesAndRewardsInstruction,
  type OrcaModifyLiquidityAccounts,
} from "./instructions";
import { orcaPositionAddress } from "./position";

const key = (byte: number) => Keypair.fromSeed(new Uint8Array(32).fill(byte)).publicKey;
const anchor = (name: string) => [...createHash("sha256").update(`global:${name}`).digest().subarray(0, 8)];
const flags = (ix: { keys: { pubkey: PublicKey; isSigner: boolean; isWritable: boolean }[] }) =>
  ix.keys.map((k) => `${k.pubkey.toBase58()}:${k.isSigner ? "s" : "-"}${k.isWritable ? "w" : "-"}`);
const at = (pubkey: PublicKey, signer: boolean, writable: boolean) => `${pubkey.toBase58()}:${signer ? "s" : "-"}${writable ? "w" : "-"}`;

const owner = key(1);
const positionMint = key(2);
const whirlpool = key(3);
const accounts: OrcaModifyLiquidityAccounts = {
  whirlpool, tokenProgramA: TOKEN_PROGRAM_ID, tokenProgramB: TOKEN_2022_PROGRAM_ID, positionAuthority: owner,
  position: orcaPositionPda(positionMint), positionTokenAccount: orcaPositionTokenAccount(positionMint, owner),
  tokenMintA: key(4), tokenMintB: key(5), tokenOwnerAccountA: key(6), tokenOwnerAccountB: key(7), tokenVaultA: key(8),
  tokenVaultB: key(9), tickArrayLower: key(10), tickArrayUpper: key(11),
};

describe("Orca Whirlpool instruction builders", () => {
  it("uses the Anchor discriminator of each instruction", () => {
    expect([...ORCA_IX_DISCRIMINATOR.openPositionWithTokenExtensions]).toEqual(anchor("open_position_with_token_extensions"));
    expect([...ORCA_IX_DISCRIMINATOR.increaseLiquidityV2]).toEqual(anchor("increase_liquidity_v2"));
    expect([...ORCA_IX_DISCRIMINATOR.decreaseLiquidityV2]).toEqual(anchor("decrease_liquidity_v2"));
    expect([...ORCA_IX_DISCRIMINATOR.updateFeesAndRewards]).toEqual(anchor("update_fees_and_rewards"));
    expect([...ORCA_IX_DISCRIMINATOR.collectFeesV2]).toEqual(anchor("collect_fees_v2"));
    expect([...ORCA_IX_DISCRIMINATOR.closePositionWithTokenExtensions]).toEqual(anchor("close_position_with_token_extensions"));
  });

  it("derives the position PDA and the Token-2022 NFT account the read path uses", () => {
    expect(orcaPositionPda(positionMint).toBase58()).toBe(orcaPositionAddress(positionMint.toBase58()));
    expect(orcaPositionTokenAccount(positionMint, owner).toBase58())
      .toBe(getAssociatedTokenAddressSync(positionMint, owner, true, TOKEN_2022_PROGRAM_ID).toBase58());
  });

  it("builds open_position_with_token_extensions with the mint as a signer and no metadata", () => {
    const ix = orcaOpenPositionWithTokenExtensionsInstruction({ funder: owner, owner, positionMint, whirlpool, tickLowerIndex: -88, tickUpperIndex: 176 });
    expect(ix.programId.toBase58()).toBe(ORCA_WHIRLPOOL_PROGRAM_ID);
    expect(flags(ix)).toEqual([
      at(owner, true, true), at(owner, false, false), at(orcaPositionPda(positionMint), false, true), at(positionMint, true, true),
      at(orcaPositionTokenAccount(positionMint, owner), false, true), at(whirlpool, false, false), at(TOKEN_2022_PROGRAM_ID, false, false),
      at(SystemProgram.programId, false, false), at(ASSOCIATED_TOKEN_PROGRAM_ID, false, false), at(ORCA_POSITION_METADATA_UPDATE_AUTH, false, false),
    ]);
    expect(ix.data.length).toBe(8 + 4 + 4 + 1);
    expect(ix.data.readInt32LE(8)).toBe(-88);
    expect(ix.data.readInt32LE(12)).toBe(176);
    expect(ix.data[16]).toBe(0);
  });

  it("builds increase / decrease liquidity v2 with u128 liquidity, u64 limits and no remaining accounts", () => {
    const liquidity = (1n << 70n) + 5n;
    const inc = orcaIncreaseLiquidityV2Instruction(accounts, { liquidity, tokenMaxA: 7n, tokenMaxB: 9n });
    const dec = orcaDecreaseLiquidityV2Instruction(accounts, { liquidity, tokenMinA: 1n, tokenMinB: 2n });
    const expected = [
      at(whirlpool, false, true), at(TOKEN_PROGRAM_ID, false, false), at(TOKEN_2022_PROGRAM_ID, false, false), at(MEMO_PROGRAM_ID, false, false),
      at(owner, true, false), at(accounts.position, false, true), at(accounts.positionTokenAccount, false, false),
      at(key(4), false, false), at(key(5), false, false), at(key(6), false, true), at(key(7), false, true),
      at(key(8), false, true), at(key(9), false, true), at(key(10), false, true), at(key(11), false, true),
    ];
    expect(flags(inc)).toEqual(expected);
    expect(flags(dec)).toEqual(expected);
    for (const [ix, a, b] of [[inc, 7n, 9n], [dec, 1n, 2n]] as const) {
      expect(ix.data.length).toBe(8 + 16 + 8 + 8 + 1);
      expect(ix.data.readBigUInt64LE(8) + (ix.data.readBigUInt64LE(16) << 64n)).toBe(liquidity);
      expect(ix.data.readBigUInt64LE(24)).toBe(a);
      expect(ix.data.readBigUInt64LE(32)).toBe(b);
      expect(ix.data[40]).toBe(0);
    }
    expect(inc.data.subarray(0, 8)).toEqual(Buffer.from(ORCA_IX_DISCRIMINATOR.increaseLiquidityV2));
    expect(dec.data.subarray(0, 8)).toEqual(Buffer.from(ORCA_IX_DISCRIMINATOR.decreaseLiquidityV2));
  });

  it("refuses zero liquidity and out-of-range integers", () => {
    expect(() => orcaIncreaseLiquidityV2Instruction(accounts, { liquidity: 0n, tokenMaxA: 1n, tokenMaxB: 1n })).toThrow(/above zero/);
    expect(() => orcaIncreaseLiquidityV2Instruction(accounts, { liquidity: 1n, tokenMaxA: 1n << 64n, tokenMaxB: 1n })).toThrow(/u64/);
    expect(() => orcaDecreaseLiquidityV2Instruction(accounts, { liquidity: 1n << 128n, tokenMinA: 0n, tokenMinB: 0n })).toThrow(/u128/);
    expect(() => orcaOpenPositionWithTokenExtensionsInstruction({ funder: owner, owner, positionMint, whirlpool, tickLowerIndex: 0.5, tickUpperIndex: 1 })).toThrow(/i32/);
  });

  it("builds update_fees_and_rewards and collect_fees_v2 in the program's account order", () => {
    const update = orcaUpdateFeesAndRewardsInstruction({ whirlpool, position: accounts.position, tickArrayLower: key(10), tickArrayUpper: key(11) });
    expect(flags(update)).toEqual([at(whirlpool, false, true), at(accounts.position, false, true), at(key(10), false, false), at(key(11), false, false)]);
    expect(update.data).toEqual(Buffer.from(ORCA_IX_DISCRIMINATOR.updateFeesAndRewards));
    const { tickArrayLower: _l, tickArrayUpper: _u, ...collectAccounts } = accounts;
    const collect = orcaCollectFeesV2Instruction(collectAccounts);
    expect(flags(collect)).toEqual([
      at(whirlpool, false, false), at(owner, true, false), at(accounts.position, false, true), at(accounts.positionTokenAccount, false, false),
      at(key(4), false, false), at(key(5), false, false), at(key(6), false, true), at(key(8), false, true), at(key(7), false, true),
      at(key(9), false, true), at(TOKEN_PROGRAM_ID, false, false), at(TOKEN_2022_PROGRAM_ID, false, false), at(MEMO_PROGRAM_ID, false, false),
    ]);
    expect(collect.data).toEqual(Buffer.concat([Buffer.from(ORCA_IX_DISCRIMINATOR.collectFeesV2), Buffer.from([0])]));
  });

  it("builds close_position_with_token_extensions with the rent going to the receiver", () => {
    const close = orcaClosePositionWithTokenExtensionsInstruction({ positionAuthority: owner, receiver: owner, positionMint });
    expect(flags(close)).toEqual([
      at(owner, true, false), at(owner, false, true), at(orcaPositionPda(positionMint), false, true), at(positionMint, false, true),
      at(orcaPositionTokenAccount(positionMint, owner), false, true), at(TOKEN_2022_PROGRAM_ID, false, false),
    ]);
    expect(close.data).toEqual(Buffer.from(ORCA_IX_DISCRIMINATOR.closePositionWithTokenExtensions));
  });
});
