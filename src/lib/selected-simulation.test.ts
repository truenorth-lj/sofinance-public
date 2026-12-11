import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import { PersonalPositionLayout } from "@raydium-io/raydium-sdk-v2";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Connection, Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction,
  type AccountInfo } from "@solana/web3.js";

vi.mock("server-only", () => ({}));
import { JUPITER_PROGRAM_ID } from "@sofinance/engine/swap/instructions";
import { simulateAndVerifySelectedTransaction } from "./selected-simulation";
import type { SelectedPositionState } from "@sofinance/engine/protocols/raydium/flows/selected-state";

function info(data: Buffer, owner = TOKEN_PROGRAM_ID): AccountInfo<Buffer> {
  return { data, owner, executable: false, lamports: 2_039_280, rentEpoch: 0 };
}

function tokenData(mint: PublicKey, wallet: PublicKey, amount: bigint) {
  const data = Buffer.alloc(165);
  mint.toBuffer().copy(data, 0);
  wallet.toBuffer().copy(data, 32);
  data.writeBigUInt64LE(amount, 64);
  data.writeUInt8(1, 108);
  return data;
}

function simulatedToken(mint: PublicKey, wallet: PublicKey, amount: bigint) {
  return { owner: TOKEN_PROGRAM_ID.toBase58(), data: [tokenData(mint, wallet, amount).toString("base64"), "base64"],
    lamports: 2_039_280, executable: false, rentEpoch: 0 };
}

it.each([[false, false], [true, false], [false, true], [true, true]])("checks debit, assets and intermediates with snapshot=%s, intermediate=%s", async (useStateSnapshot, withIntermediate) => {
  const wallet = Keypair.generate().publicKey;
  const nftMint = Keypair.generate().publicKey;
  const pool = Keypair.generate().publicKey;
  const inputMint = Keypair.generate().publicKey;
  const mintA = Keypair.generate().publicKey;
  const mintB = Keypair.generate().publicKey;
  const positionAccount = Keypair.generate().publicKey;
  const nftAta = getAssociatedTokenAddressSync(nftMint, wallet);
  const ataA = getAssociatedTokenAddressSync(mintA, wallet);
  const ataB = getAssociatedTokenAddressSync(mintB, wallet);
  const inputAta = getAssociatedTokenAddressSync(inputMint, wallet);
  const intermediateAta = Keypair.generate().publicKey;
  const intermediateMint = Keypair.generate().publicKey;
  const before = new Map([
    [nftAta.toBase58(), info(tokenData(nftMint, wallet, 1n))],
    [ataA.toBase58(), info(tokenData(mintA, wallet, 10n))],
    [ataB.toBase58(), info(tokenData(mintB, wallet, 5n))],
    [inputAta.toBase58(), info(tokenData(inputMint, wallet, 1_000n))],
  ]);
  if (withIntermediate) before.set(intermediateAta.toBase58(), info(tokenData(intermediateMint, wallet, 9_000_000n)));
  const positionData = Buffer.alloc(PersonalPositionLayout.span);
  createHash("sha256").update("account:PersonalPositionState").digest().copy(positionData, 0, 0, 8);
  nftMint.toBuffer().copy(positionData, PersonalPositionLayout.offsetOf("nftMint"));
  pool.toBuffer().copy(positionData, PersonalPositionLayout.offsetOf("poolId"));
  positionData.writeInt32LE(-100, PersonalPositionLayout.offsetOf("tickLower"));
  positionData.writeInt32LE(100, PersonalPositionLayout.offsetOf("tickUpper"));
  positionData.writeBigUInt64LE(15n, PersonalPositionLayout.offsetOf("liquidity"));
  const accountResults = (afterA: bigint) => [
    { owner: "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK", data: [positionData.toString("base64"), "base64"], lamports: 0, executable: false, rentEpoch: 0 },
    simulatedToken(nftMint, wallet, 1n), simulatedToken(mintA, wallet, afterA),
    simulatedToken(mintB, wallet, 5n), simulatedToken(inputMint, wallet, 0n),
    ...(withIntermediate ? [simulatedToken(intermediateMint, wallet, 9_000_000n)] : []),
    { owner: SystemProgram.programId.toBase58(), data: ["", "base64"], lamports: 99_000_000,
      executable: false, rentEpoch: 0 },
  ];
  const connection = {
    getMultipleAccountsInfoAndContext: vi.fn().mockImplementation(async (keys: PublicKey[]) => ({ context: { slot: 1 }, value: keys.map((key) => before.get(key.toBase58()) || null) })),
    getBalance: vi.fn().mockResolvedValue(100_000_000),
    simulateTransaction: vi.fn().mockResolvedValue({ value: { err: null, accounts: accountResults(10n), unitsConsumed: 100_000 } }),
  } as unknown as Connection;
  const state = { wallet: wallet.toBase58(), positionMint: nftMint.toBase58(), poolId: pool.toBase58(),
    positionAccount: positionAccount.toBase58(), programId: "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK",
    nftAta: nftAta.toBase58(), nftProgram: TOKEN_PROGRAM_ID.toBase58(),
    mintA: mintA.toBase58(), mintB: mintB.toBase58(), ataA: ataA.toBase58(), ataB: ataB.toBase58(),
    programA: TOKEN_PROGRAM_ID.toBase58(), programB: TOKEN_PROGRAM_ID.toBase58(),
    inputMint: inputMint.toBase58(), inputKind: "token", inputAccount: inputAta.toBase58(),
    inputTokenProgram: TOKEN_PROGRAM_ID.toBase58(), tickLower: -100, tickUpper: 100,
    liquidity: "10", slot: 42, ownsNft: true, wsolBalance: "0", solLamports: 100_000_000,
    balances: { input: "1000", a: "10", b: "5" },
  } as SelectedPositionState;
  const transaction = new VersionedTransaction(new TransactionMessage({
    payerKey: wallet, recentBlockhash: Keypair.generate().publicKey.toBase58(), instructions: withIntermediate ? [new TransactionInstruction({ programId: JUPITER_PROGRAM_ID, keys: [{ pubkey: intermediateAta, isWritable: true, isSigner: false }] })] : [],
  }).compileToV0Message());
  const input = { connection, transaction, wallet, state, requested: 1_000n, expectedLiquidity: 5n, sigVerify: false, useStateSnapshot };
  const success = await simulateAndVerifySelectedTransaction(input);
  expect(success.spentInput).toBe("1000");
  expect(success.endingLiquidity).toBe("15");
  expect(connection.simulateTransaction).toHaveBeenCalledWith(transaction, expect.objectContaining({ minContextSlot: 42 }));
  if (useStateSnapshot) {
    if (!withIntermediate) expect(connection.getMultipleAccountsInfoAndContext).not.toHaveBeenCalled();
    expect(connection.getBalance).not.toHaveBeenCalled();
  }

  if (withIntermediate) {
    expect(connection.simulateTransaction).toHaveBeenCalledWith(transaction, expect.objectContaining({ accounts: { encoding: "base64", addresses: expect.arrayContaining([intermediateAta.toBase58()]) } }));
    for (const amount of [8_999_999n, null]) {
      const results = accountResults(10n);
      results[results.length - 2] = amount === null ? null as never : simulatedToken(intermediateMint, wallet, amount);
      vi.mocked(connection.simulateTransaction).mockResolvedValueOnce({ value: { err: null, accounts: results } } as never);
      await expect(simulateAndVerifySelectedTransaction(input)).rejects.toThrow(intermediateAta.toBase58());
    }
  }
  vi.mocked(connection.simulateTransaction).mockResolvedValueOnce({ value: { err: null, accounts: accountResults(9n), unitsConsumed: 100_000 } } as never);
  await expect(simulateAndVerifySelectedTransaction(input)).rejects.toThrow(/original pool asset/i);
  // These synthetic simulation readbacks are independent of the SDK builder.
  // They must be rejected on both the direct snapshot and account-read paths.
  const excessiveDebit = accountResults(10n); excessiveDebit.at(-1)!.lamports = 89_999_999;
  vi.mocked(connection.simulateTransaction).mockResolvedValueOnce({ value: { err: null, accounts: excessiveDebit } } as never);
  await expect(simulateAndVerifySelectedTransaction(input)).rejects.toThrow(/SOL expenditure/);
  const lowReserve = accountResults(10n); lowReserve.at(-1)!.lamports = 9_999_999;
  state.solLamports = 10_500_000; vi.mocked(connection.getBalance).mockResolvedValueOnce(10_500_000);
  vi.mocked(connection.simulateTransaction).mockResolvedValueOnce({ value: { err: null, accounts: lowReserve } } as never);
  await expect(simulateAndVerifySelectedTransaction(input)).rejects.toThrow(/remaining balance/);
  state.solLamports = 100_000_000;
  const nftMissing = accountResults(10n); nftMissing[1] = simulatedToken(nftMint, wallet, 0n);
  vi.mocked(connection.simulateTransaction).mockResolvedValueOnce({ value: { err: null, accounts: nftMissing } } as never);
  await expect(simulateAndVerifySelectedTransaction(input)).rejects.toThrow(/NFT left wallet/);
  await expect(simulateAndVerifySelectedTransaction({ ...input, expectedLiquidity: 6n })).rejects.toThrow(/liquidity increment mismatch/);

});
