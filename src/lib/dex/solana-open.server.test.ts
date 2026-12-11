import { describe, expect, it, vi } from "vitest";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair } from "@solana/web3.js";
import { SLIPPAGE_BPS, USDC_MINT } from "@sofinance/engine/ids";

vi.mock("server-only", () => ({}));

const { assertDepositInput, createMissingPoolAtas, inputProgramFor, poolTokenAtas } = await import("./solana-open.server");

const MINT_A = Keypair.generate().publicKey.toBase58();
const MINT_B = Keypair.generate().publicKey.toBase58();
const POOL = { poolId: Keypair.generate().publicKey.toBase58(), mintA: MINT_A, mintB: MINT_B, tokenProgramA: TOKEN_PROGRAM_ID.toBase58(), tokenProgramB: TOKEN_2022_PROGRAM_ID.toBase58() };
const COPY = { unsupportedToken: "Venue token message.", slippageSubject: "Venue deposits" };

describe("shared Solana open steps", () => {
  it("accepts a pool token or a shared extra input at the fixed slippage, and keeps the venue's copy", () => {
    expect(() => assertDepositInput({ token: MINT_B, amountRaw: "1" }, SLIPPAGE_BPS, POOL, COPY)).not.toThrow();
    expect(() => assertDepositInput({ token: USDC_MINT, amountRaw: "1" }, SLIPPAGE_BPS, POOL, COPY)).not.toThrow();
    expect(() => assertDepositInput({ token: Keypair.generate().publicKey.toBase58(), amountRaw: "1" }, SLIPPAGE_BPS, POOL, COPY)).toThrow("Venue token message.");
    expect(() => assertDepositInput({ token: MINT_A, amountRaw: "0" }, SLIPPAGE_BPS, POOL, COPY)).toThrow("above zero");
    expect(() => assertDepositInput({ token: MINT_A, amountRaw: "1.5" }, SLIPPAGE_BPS, POOL, COPY)).toThrow("whole number");
    expect(() => assertDepositInput({ token: MINT_A, amountRaw: "1" }, SLIPPAGE_BPS + 1, POOL, COPY))
      .toThrow(`Venue deposits use a fixed ${SLIPPAGE_BPS / 100}% slippage limit; send slippageBps ${SLIPPAGE_BPS}.`);
  });

  it("reads the input's token program from the pool side, SPL Token otherwise", () => {
    expect(inputProgramFor(POOL, MINT_A)).toBe(POOL.tokenProgramA);
    expect(inputProgramFor(POOL, MINT_B)).toBe(POOL.tokenProgramB);
    expect(inputProgramFor(POOL, USDC_MINT)).toBe(TOKEN_PROGRAM_ID.toBase58());
  });

  it("derives the same accounts for an on-curve wallet whichever off-curve choice the venue keeps", () => {
    const wallet = Keypair.generate().publicKey;
    expect(poolTokenAtas(POOL, wallet, true)).toEqual(poolTokenAtas(POOL, wallet, false));
  });

  it("creates only the missing pool-token accounts, A before B", () => {
    const wallet = Keypair.generate().publicKey;
    const atas = poolTokenAtas(POOL, wallet, true);
    const created = (ataAExists: boolean, ataBExists: boolean) =>
      createMissingPoolAtas(wallet, POOL, { ...atas, ataAExists, ataBExists }).map((ix) => ix.keys[1]!.pubkey.toBase58());
    expect(created(false, false)).toEqual([atas.ataA.toBase58(), atas.ataB.toBase58()]);
    expect(created(true, false)).toEqual([atas.ataB.toBase58()]);
    expect(created(true, true)).toEqual([]);
  });
});
