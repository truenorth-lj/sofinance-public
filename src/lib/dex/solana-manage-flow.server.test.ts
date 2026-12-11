import { describe, expect, it, vi } from "vitest";
import { AccountLayout, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair, PublicKey, SystemProgram, type Connection } from "@solana/web3.js";

vi.mock("server-only", () => ({}));

const { assertSimulatedLiquidityGrew, simulateAddDeposit, simulateClaimedFees, simulatedTokenAmount } = await import("./solana-manage-flow.server");
const { cuLimit } = await import("./solana-step.server");

function tokenData(amount: bigint) {
  const data = Buffer.alloc(AccountLayout.span);
  AccountLayout.encode({
    mint: Keypair.generate().publicKey, owner: Keypair.generate().publicKey, amount, delegateOption: 0, delegate: PublicKey.default, state: 1,
    isNativeOption: 0, isNative: 0n, delegatedAmount: 0n, closeAuthorityOption: 0, closeAuthority: PublicKey.default,
  }, data);
  return data;
}

const simulatedAccount = (data: Buffer | null) => (data ? { lamports: 1, data: [data.toString("base64"), "base64"] } : null);
type SimulateTransaction = (transaction: unknown, config: unknown) => Promise<unknown>;
const BLOCKHASH = Keypair.generate().publicKey.toBase58();
const transfer = (from: PublicKey) => SystemProgram.transfer({ fromPubkey: from, toPubkey: Keypair.generate().publicKey, lamports: 1 });

describe("shared Solana add and compound steps", () => {
  it("reads a simulated token amount, and a missing account as 0", () => {
    const address = Keypair.generate().publicKey;
    expect(simulatedTokenAmount(tokenData(42n), address, TOKEN_PROGRAM_ID.toBase58())).toBe(42n);
    expect(simulatedTokenAmount(null, address, TOKEN_PROGRAM_ID.toBase58())).toBe(0n);
  });

  it("refuses a simulation that left the position missing, unreadable or without more liquidity", () => {
    const liquidityOf = (data: Buffer) => (data.length === 8 ? data.readBigUInt64LE(0) : null);
    const liquidity = (value: bigint) => { const data = Buffer.alloc(8); data.writeBigUInt64LE(value); return data; };
    const message = "The add simulation added no liquidity to the position, so nothing was sent.";
    expect(() => assertSimulatedLiquidityGrew(liquidity(11n), 10n, liquidityOf, "add")).not.toThrow();
    expect(() => assertSimulatedLiquidityGrew(liquidity(10n), 10n, liquidityOf, "add")).toThrow(message);
    expect(() => assertSimulatedLiquidityGrew(Buffer.alloc(3), 10n, liquidityOf, "add")).toThrow(message);
    expect(() => assertSimulatedLiquidityGrew(null, 10n, liquidityOf, "compound")).toThrow("The compound simulation added no liquidity");
  });

  it("measures the claimed fees as each simulated pool-token balance minus its balance before", async () => {
    const wallet = Keypair.generate().publicKey;
    const a = { address: Keypair.generate().publicKey, program: TOKEN_PROGRAM_ID.toBase58(), balance: 5n };
    const b = { address: Keypair.generate().publicKey, program: TOKEN_PROGRAM_ID.toBase58(), balance: 7n };
    const simulateTransaction = vi.fn<SimulateTransaction>(async () => ({ context: { slot: 1 }, value: { err: null, logs: [], accounts: [simulatedAccount(tokenData(15n)), simulatedAccount(tokenData(7n))] } }));
    const fees = await simulateClaimedFees({ connection: { simulateTransaction } as unknown as Connection, wallet, blockhash: BLOCKHASH, instructions: [transfer(wallet)], slot: 1, a, b });
    expect(fees).toEqual({ a: 10n, b: 0n });
    expect(simulateTransaction.mock.calls[0]![1]).toMatchObject({ accounts: { addresses: [a.address.toBase58(), b.address.toBase58()] } });
  });

  it("puts the pool-token account creates right after the compute limit and simulates that transaction", async () => {
    const wallet = Keypair.generate().publicKey;
    const limit = cuLimit(1_000);
    const deposit = transfer(wallet);
    const create = transfer(wallet);
    const simulateTransaction = vi.fn<SimulateTransaction>(async () => ({ context: { slot: 1 }, value: { err: null, logs: [], accounts: [], unitsConsumed: 10 } }));
    const { built } = await simulateAddDeposit({
      dex: "test", connection: { simulateTransaction } as unknown as Connection, wallet, blockhash: BLOCKHASH, creates: [create],
      compileDeposit: async () => ({ instructions: [limit, deposit], tables: [] }), accounts: [wallet], slot: 1,
    });
    expect(built.instructions).toEqual([limit, create, deposit]);
    expect(simulateTransaction).toHaveBeenCalledTimes(1);
    expect(simulateTransaction.mock.calls[0]![0]).toBe(built.transaction);
  });
});
