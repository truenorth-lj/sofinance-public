import { ASSOCIATED_TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { NATIVE_SOL_MINT, USDC_MINT } from "@sofinance/engine/ids";
import { DirectFeeWalletInstructionError, type SwapFeeConfig } from "@sofinance/engine/swap/fee";

vi.mock("server-only", () => ({}));

const native = await import("./native-sol-input");
const { assertSwapOnlyFeeRule, DirectSolTransferError } = await import("./solana-step.server");
const { assertMeteoraFeeRule, MeteoraSystemTransferError } = await import("@/lib/dex/meteora-dlmm/fee-rule");

const OWNER = Keypair.generate().publicKey;
const FEE_WALLET = Keypair.generate().publicKey;
const WSOL = new PublicKey(NATIVE_SOL_MINT);
const ownWsol = getAssociatedTokenAddressSync(WSOL, OWNER, false, TOKEN_PROGRAM_ID);
const config: SwapFeeConfig = { wallet: FEE_WALLET, bps: 10 };
const wrapOf = (lamports: bigint) => native.nativeSolDepositInstructions(OWNER, lamports, 0n).prefix;
/** SPL Token instruction tag (first data byte): 9 = CloseAccount, 17 = SyncNative. */
const tag = (ix: TransactionInstruction) => ix.data[0];

describe("native SOL deposit input (shared by Meteora, Orca and the Raydium Add shape)", () => {
  it("wraps the whole amount into the owner's own wSOL ATA: create idempotent, transfer, sync native", () => {
    const { prefix, suffix } = native.nativeSolDepositInstructions(OWNER, 250_000_000n, 0n);
    expect(prefix.map((ix) => ix.programId.toBase58())).toEqual([ASSOCIATED_TOKEN_PROGRAM_ID.toBase58(), SystemProgram.programId.toBase58(), TOKEN_PROGRAM_ID.toBase58()]);
    // ATA create idempotent (instruction 1), payer = owner, account = owner's wSOL ATA, mint = wSOL.
    expect(prefix[0]!.data[0]).toBe(1);
    expect(prefix[0]!.keys[1]!.pubkey.equals(ownWsol)).toBe(true);
    expect(prefix[0]!.keys[2]!.pubkey.equals(OWNER)).toBe(true);
    expect(prefix[0]!.keys[3]!.pubkey.equals(WSOL)).toBe(true);
    // System transfer of exactly the deposit, owner -> owner's wSOL ATA.
    expect(prefix[1]!.data.readUInt32LE(0)).toBe(2);
    expect(prefix[1]!.data.readBigUInt64LE(4)).toBe(250_000_000n);
    expect(prefix[1]!.keys.map((k) => k.pubkey.toBase58())).toEqual([OWNER.toBase58(), ownWsol.toBase58()]);
    expect(tag(prefix[2]!)).toBe(17);
    expect(prefix[2]!.keys[0]!.pubkey.equals(ownWsol)).toBe(true);
    // Close the wSOL ATA back to the owner afterwards: remainder and rent come back as SOL.
    expect(suffix).toHaveLength(1);
    expect(tag(suffix[0]!)).toBe(9);
    expect(suffix[0]!.keys.map((k) => k.pubkey.toBase58())).toEqual([ownWsol.toBase58(), OWNER.toBase58(), OWNER.toBase58()]);
    expect(native.nativeSolAta(OWNER).equals(ownWsol)).toBe(true);
  });

  it("never closes (unwraps) a wSOL account the wallet already held", () => {
    expect(native.nativeSolDepositInstructions(OWNER, 1n, 5n).suffix).toEqual([]);
  });

  it("refuses a zero amount instead of building an empty wrap", () => {
    expect(() => native.nativeSolDepositInstructions(OWNER, 0n, 0n)).toThrow(/above zero/);
  });

  it("recognises only the signer's own wrap transfer", () => {
    expect(native.isOwnSolWrapTransfer(wrapOf(1n)[1]!)).toBe(true);
    expect(native.isOwnSolWrapTransfer(SystemProgram.transfer({ fromPubkey: OWNER, toPubkey: FEE_WALLET, lamports: 1 }))).toBe(false);
    expect(native.isOwnSolWrapTransfer(SystemProgram.transfer({ fromPubkey: OWNER, toPubkey: Keypair.generate().publicKey, lamports: 1 }))).toBe(false);
    // Into someone else's wSOL ATA (the fee wallet's included) is not a wrap.
    const feeWsol = getAssociatedTokenAddressSync(WSOL, FEE_WALLET, false, TOKEN_PROGRAM_ID);
    expect(native.isOwnSolWrapTransfer(SystemProgram.transfer({ fromPubkey: OWNER, toPubkey: feeWsol, lamports: 1 }))).toBe(false);
    // Not a transfer at all.
    expect(native.isOwnSolWrapTransfer(wrapOf(1n)[2]!)).toBe(false);
    const unsigned = new TransactionInstruction({ programId: SystemProgram.programId, keys: [{ pubkey: OWNER, isSigner: false, isWritable: true }, { pubkey: ownWsol, isSigner: false, isWritable: true }], data: wrapOf(1n)[1]!.data });
    expect(native.isOwnSolWrapTransfer(unsigned)).toBe(false);
  });

  it.each([
    ["shared step rule", (ixs: TransactionInstruction[]) => assertSwapOnlyFeeRule(ixs, config), DirectSolTransferError],
    ["Meteora rule", (ixs: TransactionInstruction[]) => assertMeteoraFeeRule(ixs, config), MeteoraSystemTransferError],
  ] as const)("%s: allows the own wrap, still refuses any other SOL transfer and anything touching the fee wallet", (_name, rule, bare) => {
    const { prefix, suffix } = native.nativeSolDepositInstructions(OWNER, 10n, 0n);
    expect(() => rule([...prefix, ...suffix])).not.toThrow();
    expect(() => rule([...prefix, SystemProgram.transfer({ fromPubkey: OWNER, toPubkey: Keypair.generate().publicKey, lamports: 1 })])).toThrow(bare);
    expect(() => rule([SystemProgram.transfer({ fromPubkey: OWNER, toPubkey: FEE_WALLET, lamports: 1 })])).toThrow(DirectFeeWalletInstructionError);
    const feeWsol = getAssociatedTokenAddressSync(WSOL, FEE_WALLET, false, TOKEN_PROGRAM_ID);
    expect(() => rule([SystemProgram.transfer({ fromPubkey: OWNER, toPubkey: feeWsol, lamports: 1 })])).toThrow();
  });

  it("adds the deposit to the SOL a native input needs; a token input needs none", () => {
    expect(native.nativeSolSpend(NATIVE_SOL_MINT, 7n)).toBe(7n);
    expect(native.nativeSolSpend(USDC_MINT, 7n)).toBe(0n);
  });

  it("checks native SOL against wallet SOL (deposit + step need) and tokens against the token account", () => {
    const base = { inputMint: NATIVE_SOL_MINT, amount: 500_000_000n, tokenBalance: 0n, solNeedLamports: 20_000_000n };
    expect(() => native.assertDepositInputBalance({ ...base, walletLamports: 520_000_000n })).not.toThrow();
    expect(() => native.assertDepositInputBalance({ ...base, walletLamports: 510_000_000n })).toThrow(
      "Not enough SOL: this deposit uses 0.5000 SOL plus about 0.0200 SOL for network fees, token accounts and the reserve, and your wallet has 0.5100 SOL. Lower the amount or add about 0.0100 SOL.");
    // wSOL already in the wallet does not count as the native input's SOL.
    expect(() => native.assertDepositInputBalance({ ...base, tokenBalance: 10n ** 12n, walletLamports: 0n })).toThrow(/Not enough SOL/);
    const token = { inputMint: USDC_MINT, amount: 5n, walletLamports: 0n, solNeedLamports: 0n };
    expect(() => native.assertDepositInputBalance({ ...token, tokenBalance: 5n })).not.toThrow();
    expect(() => native.assertDepositInputBalance({ ...token, tokenBalance: 4n })).toThrow(/holds 4 raw units/);
  });

  it("after simulation, a native deposit may not spend wSOL the wallet held; a token deposit may spend up to its amount", () => {
    const check = (inputMint: string, before: bigint, after: bigint) => () => native.assertSimulatedInputSpend({ inputMint, amount: 10n, before, after, what: "add" });
    expect(check(NATIVE_SOL_MINT, 3n, 3n)).not.toThrow();
    expect(check(NATIVE_SOL_MINT, 3n, 2n)).toThrow("The add simulation spends more of your token than requested, so nothing was sent.");
    expect(check(USDC_MINT, 10n, 0n)).not.toThrow();
    expect(check(USDC_MINT, 11n, 0n)).toThrow(/spends more/);
  });
});

