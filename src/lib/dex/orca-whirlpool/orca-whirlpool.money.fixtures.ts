/**
 * Test-only fake Solana chain for the Orca Whirlpool money ops, built from the recorded public mainnet capture
 * `packages/engine/src/fixtures/orca-positions-cbbtc-wbtc.json` (cbBTC/WBTC whirlpool 4v8u, tick spacing 1, current tick
 * 16; tick arrays 0 and -88 exist, 88 does not). Wallets, the fee wallet, the held position and the blockhash are
 * synthetic keys; nothing here touches the network or holds a secret. This file must not import the contract harness.
 *
 * `simulateTransaction` plays the programs a step uses: idempotent ATA creates, the Jupiter replay swap (debits the input
 * ATA by its `inAmount`, credits the output ATA with the minimum out), and the Orca instructions
 * (`open_position_with_token_extensions` creates the position, its Token-2022 NFT mint and NFT account; increase /
 * decrease move liquidity and the encoded max / min amounts; `collect_fees_v2` pays fee_owed; close removes all three
 * accounts and refunds their rent). Native SOL wraps are played too: a System transfer moves lamports, SPL `SyncNative`
 * sets a wSOL account's amount to its lamports above rent, and SPL `CloseAccount` refunds an emptied-or-native account.
 * Jupiter is answered by `orcaJupiterReplay` (quote + swap-instructions).
 */
import { AccountLayout, getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { NATIVE_SOL_MINT } from "@sofinance/engine/ids";
import { Keypair, PublicKey, SystemProgram, type AccountInfo, type VersionedTransaction } from "@solana/web3.js";
import capture from "../../../../packages/engine/src/fixtures/orca-positions-cbbtc-wbtc.json";
import { ORCA_WHIRLPOOL_PROGRAM_ID } from "@sofinance/engine/protocols/orca/constants";
import { ORCA_IX_DISCRIMINATOR, orcaPositionPda } from "@sofinance/engine/protocols/orca/instructions";
import { decodeWhirlpool, orcaTickArrayAddress, orcaTickArrayStartIndex } from "@sofinance/engine/protocols/orca/accounts";
import { decodeWhirlpoolFeeGrowth, ORCA_POSITION_DISCRIMINATOR, readOrcaTickFeeGrowth } from "@sofinance/engine/protocols/orca/position";
import { JUPITER_API_HOST } from "@sofinance/engine/jupiter/urls";

export const POOL = "4v8ufj8Hj7UvFgtofQJAtzUud5xomwZfEqfCTHZ4wM72";
export const CBBTC = "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij";
export const WBTC = "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh";
const seeded = (byte: number) => Keypair.fromSeed(new Uint8Array(32).fill(byte)).publicKey.toBase58();
export const OWNER = seeded(41);
/** Synthetic fee wallet (not the real one); its cbBTC and WBTC ATAs exist, as the fee policy assumes. */
export const FEE_WALLET = seeded(42);
/** Fresh position NFT mint the browser would create for an open. */
export const NEW_POSITION_MINT = seeded(43);
/** NFT mint of OWNER's existing position (ticks 6–26, liquidity HELD_LIQUIDITY, fee owed HELD_FEES). */
export const HELD_MINT = seeded(44);
export const STRANGER = seeded(45);
const BLOCKHASH = seeded(46);
const OWNER_LAMPORTS = 2_000_000_000n;
export const OWNER_CBBTC_RAW = 10_000_000n;
export const DEPOSIT_RAW = "1000000";
const HELD_RANGE = { tickLower: 6, tickUpper: 26 } as const;
export const HELD_LIQUIDITY = 50_000_000_000n;
export const HELD_FEES = { a: 1_500n, b: 9_000n } as const;
/** Mainnet rent rate: (128 + size) × 6,960 lamports. */
/** Mainnet rent rate since the 2026 change (Rent sysvar lamportsPerByte 5080, checked 2026-11-30). */
export const rentFor = (size: number) => (128 + size) * 5_080;
/** What the real Whirlpool program funds a Position PDA with (above rentFor(216)); seen in mainnet simulation 2026-11-30. */
export const FUNDED_POSITION_LAMPORTS = 3_953_280;
const SLOT = capture.capture.slot;
/**
 * Fee growth inside a range at the capture (Orca `fee_growth_inside`, mod 2^128). A position whose checkpoint is this
 * value has accrued nothing since (only `fee_owed` counts), so reads stay exact without inventing history.
 */
const recorded = capture.accounts as Record<string, { data: string } | null>;
const POOL_STATE = decodeWhirlpool(Buffer.from(recorded[POOL]!.data, "base64"));
const GROWTH = decodeWhirlpoolFeeGrowth(Buffer.from(recorded[POOL]!.data, "base64"));
const MOD = 1n << 128n;
function tickGrowth(tick: number) {
  const address = orcaTickArrayAddress(POOL, orcaTickArrayStartIndex(tick, POOL_STATE.tickSpacing));
  return readOrcaTickFeeGrowth(Buffer.from(recorded[address]!.data, "base64"), POOL_STATE.tickSpacing, tick);
}
function growthInside(lower: number, upper: number) {
  const [lo, hi] = [tickGrowth(lower), tickGrowth(upper)];
  const current = POOL_STATE.tickCurrentIndex;
  const inside = (global: bigint, lowerOutside: bigint, upperOutside: bigint) => {
    const below = current >= lower ? lowerOutside : (global - lowerOutside + MOD) % MOD;
    const above = current < upper ? upperOutside : (global - upperOutside + MOD) % MOD;
    return (((global - below - above) % MOD) + MOD) % MOD;
  };
  return { a: inside(GROWTH.feeGrowthGlobalA, lo.feeGrowthOutsideA, hi.feeGrowthOutsideA), b: inside(GROWTH.feeGrowthGlobalB, lo.feeGrowthOutsideB, hi.feeGrowthOutsideB) };
}
const writeU128 = (data: Buffer, value: bigint, offset: number) => {
  data.writeBigUInt64LE(value & ((1n << 64n) - 1n), offset);
  data.writeBigUInt64LE(value >> 64n, offset + 8);
};
const JUPITER_PROGRAM = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const SWAP_TAG = "e517cb977ae3ad2a";

type Account = AccountInfo<Buffer>;
const account = (owner: string, data: Buffer, lamports = 1_000_000): Account => ({ owner: new PublicKey(owner), data, lamports, executable: false, rentEpoch: 0 });

export const ata = (mint: string, owner: string, program = TOKEN_PROGRAM_ID) => getAssociatedTokenAddressSync(new PublicKey(mint), new PublicKey(owner), true, program).toBase58();

function mintAccount(decimals: number): Account {
  const data = Buffer.alloc(82);
  data[44] = decimals;
  data[45] = 1;
  return account(TOKEN_PROGRAM_ID.toBase58(), data, rentFor(82));
}

/** A token account (SPL 165 bytes, or Token-2022 `size` bytes with the AccountType byte). */
function tokenAccount(mint: string, owner: string, amount: bigint, program = TOKEN_PROGRAM_ID, size = 165): Account {
  const data = Buffer.alloc(size);
  AccountLayout.encode({
    mint: new PublicKey(mint), owner: new PublicKey(owner), amount, delegateOption: 0, delegate: PublicKey.default, state: 1,
    isNativeOption: 0, isNative: 0n, delegatedAmount: 0n, closeAuthorityOption: 0, closeAuthority: PublicKey.default,
  }, data);
  if (size > 165) data[165] = 2;
  return account(program.toBase58(), data, rentFor(size));
}

/** A Position account in `pool` for the NFT `mint` over [lower, upper] holding `liquidity` and `fees` owed. */
function positionAccount(pool: string, mint: string, lower: number, upper: number, liquidity = 0n, fees = { a: 0n, b: 0n }): Account {
  const data = Buffer.alloc(216);
  Buffer.from(ORCA_POSITION_DISCRIMINATOR, "hex").copy(data, 0);
  new PublicKey(pool).toBuffer().copy(data, 8);
  new PublicKey(mint).toBuffer().copy(data, 40);
  data.writeBigUInt64LE(liquidity & ((1n << 64n) - 1n), 72);
  data.writeBigUInt64LE(liquidity >> 64n, 80);
  data.writeInt32LE(lower, 88);
  data.writeInt32LE(upper, 92);
  const growth = growthInside(lower, upper);
  writeU128(data, growth.a, 96);
  writeU128(data, growth.b, 120);
  data.writeBigUInt64LE(fees.a, 112);
  data.writeBigUInt64LE(fees.b, 136);
  return account(ORCA_WHIRLPOOL_PROGRAM_ID, data, FUNDED_POSITION_LAMPORTS);
}

/** The Token-2022 position NFT mint (MintCloseAuthority only: 202 bytes). */
const nftMint = () => {
  const data = Buffer.alloc(202);
  data[44] = 0;
  data[45] = 1;
  data[165] = 1;
  return account(TOKEN_2022_PROGRAM_ID.toBase58(), data, rentFor(202));
};

const encoded = (info: Account | null | undefined) => info
  ? { data: [info.data.toString("base64"), "base64"], owner: info.owner.toBase58(), lamports: info.lamports, executable: false, rentEpoch: 0 }
  : null;

/** Hands `mint`'s NFT (and its Position) to `holder`. */
function installPosition(accounts: Map<string, Account>, mint: string, holder: string, liquidity: bigint, fees: { a: bigint; b: bigint }) {
  accounts.set(orcaPositionPda(new PublicKey(mint)).toBase58(), positionAccount(POOL, mint, HELD_RANGE.tickLower, HELD_RANGE.tickUpper, liquidity, fees));
  accounts.set(mint, nftMint());
  accounts.set(ata(mint, holder, TOKEN_2022_PROGRAM_ID), tokenAccount(mint, holder, 1n, TOKEN_2022_PROGRAM_ID, 165));
}

export type OrcaFakeChain = ReturnType<typeof createOrcaFakeChain>;

/** `autoLand`: a simulated open setup lands right away (the contract suite walks step 2 straight after 1). */
export function createOrcaFakeChain(options: {
  autoLand?: boolean;
  /**
   * Test-only: an increase that draws more of the wallet's token A than the instruction's encoded maximum, the way a wrong
   * build would spend the wallet's own balance. Compound must refuse it from its own simulation.
   */
  overdrawIncreaseA?: bigint;
} = {}) {
  const accounts = new Map<string, Account>();
  for (const [address, recorded] of Object.entries(capture.accounts as Record<string, { owner: string; data: string } | null>)) {
    if (recorded) accounts.set(address, account(recorded.owner, Buffer.from(recorded.data, "base64")));
  }
  accounts.set(CBBTC, mintAccount(8));
  accounts.set(WBTC, mintAccount(8));
  accounts.set(OWNER, account(SystemProgram.programId.toBase58(), Buffer.alloc(0), Number(OWNER_LAMPORTS)));
  accounts.set(STRANGER, account(SystemProgram.programId.toBase58(), Buffer.alloc(0), Number(OWNER_LAMPORTS)));
  accounts.set(ata(CBBTC, OWNER), tokenAccount(CBBTC, OWNER, OWNER_CBBTC_RAW));
  accounts.set(ata(CBBTC, FEE_WALLET), tokenAccount(CBBTC, FEE_WALLET, 0n));
  accounts.set(ata(WBTC, FEE_WALLET), tokenAccount(WBTC, FEE_WALLET, 0n));
  // The wSOL mint and the fee wallet's pre-created wSOL account (the input-mint fee account of a native SOL deposit).
  accounts.set(NATIVE_SOL_MINT, mintAccount(9));
  accounts.set(ata(NATIVE_SOL_MINT, FEE_WALLET), tokenAccount(NATIVE_SOL_MINT, FEE_WALLET, 0n));
  installPosition(accounts, HELD_MINT, OWNER, HELD_LIQUIDITY, HELD_FEES);

  const simulations: string[] = [];
  const get = (key: PublicKey) => accounts.get(key.toBase58()) ?? null;
  const amount = (map: Map<string, Account>, address: string) => (map.has(address) ? AccountLayout.decode(map.get(address)!.data).amount : 0n);
  const credit = (map: Map<string, Account>, address: string, delta: bigint) => {
    const info = map.get(address);
    if (!info) throw new Error(`token account ${address} does not exist`);
    const decoded = AccountLayout.decode(info.data);
    if (decoded.amount + delta < 0n) throw new Error(`token account ${address} would go negative`);
    const data = Buffer.from(info.data);
    AccountLayout.encode({ ...decoded, amount: decoded.amount + delta }, data);
    map.set(address, { ...info, data });
  };
  const lamports = (map: Map<string, Account>, address: string, delta: number) => {
    const info = map.get(address)!;
    map.set(address, { ...info, lamports: info.lamports + delta });
  };

  function execute(tx: VersionedTransaction): Map<string, Account> {
    const next = new Map(accounts);
    const keys = tx.message.staticAccountKeys.map((key) => key.toBase58());
    const payer = keys[0]!;
    lamports(next, payer, -5_000 * tx.message.header.numRequiredSignatures);
    for (const ix of tx.message.compiledInstructions) {
      const program = keys[ix.programIdIndex]!;
      const data = Buffer.from(ix.data);
      const at = (index: number) => keys[ix.accountKeyIndexes[index]!]!;
      if (program === ATA_PROGRAM) {
        const [address, owner, mint, tokenProgram] = [at(1), at(2), at(3), at(5)];
        if (next.has(address)) continue;
        const created = tokenAccount(mint, owner, 0n, new PublicKey(tokenProgram));
        next.set(address, created);
        lamports(next, payer, -created.lamports);
      } else if (program === SystemProgram.programId.toBase58() && data.length >= 12 && data.readUInt32LE(0) === 2) {
        const amount = Number(data.readBigUInt64LE(4));
        lamports(next, at(0), -amount);
        lamports(next, at(1), amount);
      } else if (program === TOKEN_PROGRAM_ID.toBase58() && data[0] === 17) {
        // SyncNative: a wSOL account's amount follows its lamports above rent.
        const info = next.get(at(0))!;
        const decoded = AccountLayout.decode(info.data);
        const out = Buffer.from(info.data);
        AccountLayout.encode({ ...decoded, amount: BigInt(info.lamports - rentFor(165)) }, out);
        next.set(at(0), { ...info, data: out });
      } else if (program === TOKEN_PROGRAM_ID.toBase58() && data[0] === 9) {
        // CloseAccount: only an empty account or a wSOL one (its SOL comes back); lamports go to the destination.
        const info = next.get(at(0))!;
        const decoded = AccountLayout.decode(info.data);
        if (decoded.amount !== 0n && decoded.mint.toBase58() !== NATIVE_SOL_MINT) throw new Error("NonNativeHasBalance");
        next.delete(at(0));
        lamports(next, at(1), info.lamports);
      } else if (program === JUPITER_PROGRAM && data.subarray(0, 8).toString("hex") === SWAP_TAG) {
        simulations.push("jupiter_swap");
        credit(next, at(1), -data.readBigUInt64LE(8));
        credit(next, at(2), data.readBigUInt64LE(16));
      } else if (program === ORCA_WHIRLPOOL_PROGRAM_ID) {
        const tag = data.subarray(0, 8);
        const is = (d: Uint8Array) => tag.equals(Buffer.from(d));
        if (is(ORCA_IX_DISCRIMINATOR.openPositionWithTokenExtensions)) {
          simulations.push("open_position_with_token_extensions");
          const [position, mint, nftAccount, pool, owner] = [at(2), at(3), at(4), at(5), at(1)];
          if (next.has(position)) throw new Error("position already exists");
          next.set(position, positionAccount(pool, mint, data.readInt32LE(8), data.readInt32LE(12)));
          next.set(mint, nftMint());
          next.set(nftAccount, tokenAccount(mint, owner, 1n, TOKEN_2022_PROGRAM_ID, 170));
          lamports(next, payer, -(FUNDED_POSITION_LAMPORTS + rentFor(202) + rentFor(170)));
        } else if (is(ORCA_IX_DISCRIMINATOR.increaseLiquidityV2) || is(ORCA_IX_DISCRIMINATOR.decreaseLiquidityV2)) {
          const increase = is(ORCA_IX_DISCRIMINATOR.increaseLiquidityV2);
          simulations.push(increase ? "increase_liquidity_v2" : "decrease_liquidity_v2");
          const position = at(5);
          const info = next.get(position);
          if (!info) throw new Error("position does not exist");
          const delta = data.readBigUInt64LE(8) + (data.readBigUInt64LE(16) << 64n);
          const current = info.data.readBigUInt64LE(72) + (info.data.readBigUInt64LE(80) << 64n);
          if (!increase && delta > current) throw new Error("decrease exceeds liquidity");
          const updated = increase ? current + delta : current - delta;
          const out = Buffer.from(info.data);
          out.writeBigUInt64LE(updated & ((1n << 64n) - 1n), 72);
          out.writeBigUInt64LE(updated >> 64n, 80);
          next.set(position, { ...info, data: out });
          // Increase draws the encoded maximums from the owner's accounts; decrease pays the encoded minimums.
          const [a, b] = [data.readBigUInt64LE(24), data.readBigUInt64LE(32)];
          credit(next, at(9), increase ? -(a + (options.overdrawIncreaseA ?? 0n)) : a);
          credit(next, at(10), increase ? -b : b);
        } else if (is(ORCA_IX_DISCRIMINATOR.updateFeesAndRewards)) {
          simulations.push("update_fees_and_rewards");
        } else if (is(ORCA_IX_DISCRIMINATOR.collectFeesV2)) {
          simulations.push("collect_fees_v2");
          const position = at(2);
          const info = next.get(position)!;
          const out = Buffer.from(info.data);
          credit(next, at(6), out.readBigUInt64LE(112));
          credit(next, at(8), out.readBigUInt64LE(136));
          out.writeBigUInt64LE(0n, 112);
          out.writeBigUInt64LE(0n, 136);
          next.set(position, { ...info, data: out });
        } else if (is(ORCA_IX_DISCRIMINATOR.closePositionWithTokenExtensions)) {
          simulations.push("close_position_with_token_extensions");
          const [receiver, position, mint, nftAccount] = [at(1), at(2), at(3), at(4)];
          const info = next.get(position)!;
          if (info.data.readBigUInt64LE(72) !== 0n || info.data.readBigUInt64LE(80) !== 0n) throw new Error("ClosePositionNotEmpty");
          if (info.data.readBigUInt64LE(112) !== 0n || info.data.readBigUInt64LE(136) !== 0n) throw new Error("ClosePositionNotEmpty");
          const refund = [position, mint, nftAccount].reduce((sum, key) => sum + (next.get(key)?.lamports ?? 0), 0);
          for (const key of [position, mint, nftAccount]) next.delete(key);
          lamports(next, receiver, refund);
        } else {
          throw new Error(`unexpected Orca instruction ${tag.toString("hex")}`);
        }
      }
    }
    return next;
  }

  const connection = {
    async getMultipleAccountsInfoAndContext(keys: PublicKey[]) { return { context: { slot: SLOT }, value: keys.map(get) }; },
    async getMultipleAccountsInfo(keys: PublicKey[]) { return keys.map(get); },
    async getAccountInfo(key: PublicKey) { return get(key); },
    async getAccountInfoAndContext(key: PublicKey) { return { context: { slot: SLOT }, value: get(key) }; },
    async getMinimumBalanceForRentExemption(size: number) { return rentFor(size); },
    async getSignaturesForAddress() { return []; },
    async getParsedTransaction() { return null; },
    async getLatestBlockhash() { return { blockhash: BLOCKHASH, lastValidBlockHeight: 1_000 }; },
    async getAddressLookupTable() { return { context: { slot: SLOT }, value: null }; },
    /** The wallet's token accounts under one program (what position listing uses). */
    async getTokenAccountsByOwner(wallet: PublicKey, filter: { programId: PublicKey }) {
      return {
        context: { slot: SLOT },
        value: [...accounts.entries()]
          .filter(([, info]) => info.owner.equals(filter.programId) && info.data.length >= 165 && new PublicKey(info.data.subarray(32, 64)).equals(wallet))
          .map(([address, info]) => ({ pubkey: new PublicKey(address), account: info })),
      };
    },
    async simulateTransaction(tx: VersionedTransaction, config?: { accounts?: { addresses: string[] } }) {
      const before = simulations.length;
      let next: Map<string, Account>;
      try {
        next = execute(tx);
      } catch (error) {
        return { context: { slot: SLOT }, value: { err: { InstructionError: [0, { Custom: 1 }] }, logs: [String(error)], unitsConsumed: 0, accounts: null } };
      }
      if (options.autoLand && simulations.slice(before).includes("open_position_with_token_extensions")) {
        accounts.clear();
        for (const [key, value] of next) accounts.set(key, value);
      }
      const addresses = config?.accounts?.addresses ?? [];
      return { context: { slot: SLOT }, value: { err: null, logs: [], unitsConsumed: 120_000, accounts: addresses.map((address) => encoded(next.get(address))) } };
    },
  };

  return {
    connection,
    simulations,
    get: (address: string) => accounts.get(address) ?? null,
    set(address: string, info: Account | null) {
      if (info) accounts.set(address, info); else accounts.delete(address);
    },
    amount: (address: string) => amount(accounts, address),
    /** Lands what the transaction would do (the wallet signed and sent it). */
    land(tx: VersionedTransaction) {
      const next = execute(tx);
      accounts.clear();
      for (const [key, value] of next) accounts.set(key, value);
    },
    /** Gives the stranger a position of its own (NFT in the stranger's wallet). */
    installStrangerPosition(mint: string) { installPosition(accounts, mint, STRANGER, 1_000n, { a: 0n, b: 0n }); },
  };
}

/**
 * Jupiter replay: an ExactIn quote at 1 out per 1 in (cbBTC and WBTC both 8 dp), 0.5% slippage, the platform fee Jupiter
 * reports for `platformFeeBps`, and a swap instruction (input ATA, output ATA, fee account) whose data carries the in
 * amount and the minimum out (what the fake chain moves).
 */
export function orcaJupiterReplay(url: string, init?: RequestInit): Response | undefined {
  const parsed = new URL(url);
  if (parsed.host !== JUPITER_API_HOST) return undefined;
  if (parsed.pathname.endsWith("/quote")) {
    const params = parsed.searchParams;
    const inAmount = BigInt(params.get("amount")!);
    const bps = Number(params.get("platformFeeBps") ?? 0);
    const fee = (inAmount * BigInt(bps)) / 10_000n;
    const out = inAmount - fee;
    return Response.json({
      inputMint: params.get("inputMint"), outputMint: params.get("outputMint"), inAmount: inAmount.toString(), outAmount: out.toString(),
      otherAmountThreshold: ((out * 9_950n) / 10_000n).toString(), swapMode: "ExactIn", slippageBps: Number(params.get("slippageBps")),
      platformFee: bps ? { amount: fee.toString(), feeBps: bps } : null, priceImpactPct: "0.0001",
      routePlan: [{ percent: 100, swapInfo: { ammKey: POOL, label: "Whirlpool", inputMint: params.get("inputMint"), outputMint: params.get("outputMint"), inAmount: inAmount.toString(), outAmount: out.toString() } }],
      contextSlot: SLOT, timeTaken: 0.01,
    });
  }
  if (parsed.pathname.endsWith("/swap-instructions")) {
    const body = JSON.parse(String(init?.body)) as { userPublicKey: string; feeAccount?: string; quoteResponse: { inputMint: string; outputMint: string; inAmount: string; otherAmountThreshold: string } };
    const user = body.userPublicKey;
    const data = Buffer.alloc(24);
    Buffer.from(SWAP_TAG, "hex").copy(data, 0);
    data.writeBigUInt64LE(BigInt(body.quoteResponse.inAmount), 8);
    data.writeBigUInt64LE(BigInt(body.quoteResponse.otherAmountThreshold), 16);
    return Response.json({
      computeBudgetInstructions: [], setupInstructions: [], cleanupInstruction: null, otherInstructions: [], addressLookupTableAddresses: [],
      swapInstruction: {
        programId: JUPITER_PROGRAM,
        accounts: [
          { pubkey: user, isSigner: true, isWritable: true },
          { pubkey: ata(body.quoteResponse.inputMint, user), isSigner: false, isWritable: true },
          { pubkey: ata(body.quoteResponse.outputMint, user), isSigner: false, isWritable: true },
          ...(body.feeAccount ? [{ pubkey: body.feeAccount, isSigner: false, isWritable: true }] : []),
        ],
        data: data.toString("base64"),
      },
      prioritizationFeeLamports: 0,
    });
  }
  return undefined;
}
