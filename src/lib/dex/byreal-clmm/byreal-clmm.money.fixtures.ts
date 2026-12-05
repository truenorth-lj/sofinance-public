/**
 * Test-only fake Solana chain for Byreal money ops. The pool account is the recorded public
 * SPCX/SPCXx account (`packages/engine/src/protocols/byreal/fixtures/spcx-pool.b64`). The pool
 * mints are synthetic Token-2022 accounts with the pool's decimals, matching mainnet. USDC stays
 * classic SPL. Rent and mint checks decode offline.
 * Wallets, the fee wallet, the held position and the blockhash are synthetic. Nothing here
 * touches the network or holds a secret.
 *
 * `simulateTransaction` plays ATA creates and the Byreal instructions: open creates an empty
 * personal position plus its Token-2022 NFT; increase / decrease move the encoded liquidity
 * and the encoded max / min amounts; close removes the position, the NFT mint and the NFT
 * account and refunds their rent. The open range sits above the pool price, so the deposit
 * is token0 only and Jupiter is never called.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AccountLayout, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { Keypair, PublicKey, SystemProgram, type AccountInfo, type VersionedTransaction } from "@solana/web3.js";
import { BYREAL_ALLOWLISTED_POOLS, BYREAL_AMM_CONFIG_DISCRIMINATOR, BYREAL_CLMM_PROGRAM_ID, BYREAL_IX, BYREAL_PERSONAL_POSITION_LEN, BYREAL_POOL_ACCOUNT_LEN, BYREAL_POSITION_DISCRIMINATOR } from "@sofinance/engine/protocols/byreal/constants";
import { decodeByrealPool } from "@sofinance/engine/protocols/byreal/layout";
import { byrealBitmapExtensionPda, byrealPersonalPositionPda, byrealTickArrayPda, byrealTickArrayStartIndex } from "@sofinance/engine/protocols/byreal/pda";

const SPEC = BYREAL_ALLOWLISTED_POOLS[0];
export const POOL = SPEC.poolAddress;
export const SPCX = SPEC.mintA;
export const SPCXX = SPEC.mintB;
const seeded = (byte: number) => Keypair.fromSeed(new Uint8Array(32).fill(byte)).publicKey.toBase58();
export const OWNER = seeded(51);
export const FEE_WALLET = seeded(52);
export const NEW_POSITION_MINT = seeded(53);
export const HELD_MINT = seeded(54);
export const STRANGER = seeded(55);
export const BLOCKHASH = seeded(56);
export const OWNER_LAMPORTS = 2_000_000_000n;
export const OWNER_SPCX_RAW = 1_000_000_000_000n;
export const DEPOSIT_RAW = "1000000";
/** Entirely above the live tick (46057): the position holds SPCX only, so a deposit of SPCX is not swapped. */
export const HELD_RANGE = { tickLower: 46_100, tickUpper: 46_200 } as const;
export const HELD_LIQUIDITY = 50_000_000_000n;
export const HELD_FEES = { a: 1_500n, b: 9_000n } as const;
export const rentFor = (size: number) => (128 + size) * 5_080;
const SLOT = 390_000_000;
const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";

const POOL_BYTES = Buffer.from(readFileSync(fileURLToPath(new URL("../../../../packages/engine/src/protocols/byreal/fixtures/spcx-pool.b64", import.meta.url)), "utf8").trim(), "base64");
const POOL_STATE = decodeByrealPool(POOL_BYTES);

type Account = AccountInfo<Buffer>;
const account = (owner: string, data: Buffer, lamports = 1_000_000): Account => ({ owner: new PublicKey(owner), data, lamports, executable: false, rentEpoch: 0 });

export const ata = (mint: string, owner: string, program = TOKEN_PROGRAM_ID) => getAssociatedTokenAddressSync(new PublicKey(mint), new PublicKey(owner), true, program).toBase58();

function mintAccount(decimals: number, program = TOKEN_2022_PROGRAM_ID): Account {
  const data = Buffer.alloc(82);
  data[44] = decimals;
  data[45] = 1;
  return account(program.toBase58(), data, rentFor(82));
}

export function tokenAccount(mint: string, owner: string, amount: bigint, program = TOKEN_PROGRAM_ID, size = 165): Account {
  const data = Buffer.alloc(size);
  AccountLayout.encode({
    mint: new PublicKey(mint), owner: new PublicKey(owner), amount, delegateOption: 0, delegate: PublicKey.default, state: 1,
    isNativeOption: 0, isNative: 0n, delegatedAmount: 0n, closeAuthorityOption: 0, closeAuthority: PublicKey.default,
  }, data);
  return account(program.toBase58(), data, rentFor(size));
}

function writeU128(data: Buffer, value: bigint, offset: number) {
  data.writeBigUInt64LE(value & ((1n << 64n) - 1n), offset);
  data.writeBigUInt64LE(value >> 64n, offset + 8);
}

function readU128(data: Buffer, offset: number) {
  return data.readBigUInt64LE(offset) + (data.readBigUInt64LE(offset + 8) << 64n);
}

/** Personal position: bump, nft mint, pool, ticks, liquidity, then fee-owed slots. Rewards stay zero. */
export function positionAccount(pool: string, mint: string, lower: number, upper: number, liquidity = 0n, fees = { a: 0n, b: 0n }): Account {
  const data = Buffer.alloc(BYREAL_PERSONAL_POSITION_LEN);
  Buffer.from(BYREAL_POSITION_DISCRIMINATOR).copy(data, 0);
  new PublicKey(mint).toBuffer().copy(data, 9);
  new PublicKey(pool).toBuffer().copy(data, 41);
  data.writeInt32LE(lower, 73);
  data.writeInt32LE(upper, 77);
  writeU128(data, liquidity, 81);
  data.writeBigUInt64LE(fees.a, 129);
  data.writeBigUInt64LE(fees.b, 137);
  return account(BYREAL_CLMM_PROGRAM_ID, data, rentFor(BYREAL_PERSONAL_POSITION_LEN));
}

/** Position NFT mint with the metadata extension (`with_metadata` true): 460 bytes on byreal.app. */
const nftMint = () => {
  const data = Buffer.alloc(460);
  data[44] = 0;
  data[45] = 1;
  return account(TOKEN_2022_PROGRAM_ID.toBase58(), data, rentFor(460));
};

function ammConfigAccount(): Account {
  const data = Buffer.alloc(8 + 1 + 2 + 32 + 4 + 4 + 2 + 4);
  Buffer.from(BYREAL_AMM_CONFIG_DISCRIMINATOR).copy(data, 0);
  let o = 8 + 1 + 2 + 32;
  data.writeUInt32LE(200_000, o); o += 4;
  data.writeUInt32LE(50, o); o += 4;
  data.writeUInt16LE(1, o); o += 2;
  data.writeUInt32LE(0, o);
  return account(BYREAL_CLMM_PROGRAM_ID, data, rentFor(data.length));
}

const encoded = (info: Account | null | undefined) => info
  ? { data: [info.data.toString("base64"), "base64"] as [string, string], owner: info.owner.toBase58(), lamports: info.lamports, executable: false, rentEpoch: 0 }
  : null;

function installPosition(accounts: Map<string, Account>, mint: string, holder: string, liquidity: bigint, fees: { a: bigint; b: bigint }) {
  accounts.set(byrealPersonalPositionPda(new PublicKey(mint)).toBase58(), positionAccount(POOL, mint, HELD_RANGE.tickLower, HELD_RANGE.tickUpper, liquidity, fees));
  accounts.set(mint, nftMint());
  accounts.set(ata(mint, holder, TOKEN_2022_PROGRAM_ID), tokenAccount(mint, holder, 1n, TOKEN_2022_PROGRAM_ID, 165));
}

export type ByrealFakeChain = ReturnType<typeof createByrealFakeChain>;

export function createByrealFakeChain(options: { autoLand?: boolean } = {}) {
  if (POOL_BYTES.length !== BYREAL_POOL_ACCOUNT_LEN) throw new Error("recorded Byreal pool account has the wrong length");
  const accounts = new Map<string, Account>();
  accounts.set(POOL, account(BYREAL_CLMM_PROGRAM_ID, Buffer.from(POOL_BYTES), rentFor(POOL_BYTES.length)));
  accounts.set(POOL_STATE.ammConfig, ammConfigAccount());
  accounts.set(byrealBitmapExtensionPda(new PublicKey(POOL)).toBase58(), account(BYREAL_CLMM_PROGRAM_ID, Buffer.alloc(8), rentFor(8)));
  for (const tick of [HELD_RANGE.tickLower, HELD_RANGE.tickUpper]) {
    const start = byrealTickArrayStartIndex(tick, POOL_STATE.tickSpacing);
    accounts.set(byrealTickArrayPda(new PublicKey(POOL), start).toBase58(), account(BYREAL_CLMM_PROGRAM_ID, Buffer.alloc(384), rentFor(384)));
  }
  accounts.set(SPCX, mintAccount(POOL_STATE.decimals0));
  accounts.set(SPCXX, mintAccount(POOL_STATE.decimals1));
  accounts.set(OWNER, account(SystemProgram.programId.toBase58(), Buffer.alloc(0), Number(OWNER_LAMPORTS)));
  accounts.set(STRANGER, account(SystemProgram.programId.toBase58(), Buffer.alloc(0), Number(OWNER_LAMPORTS)));
  accounts.set(ata(SPCX, OWNER, TOKEN_2022_PROGRAM_ID), tokenAccount(SPCX, OWNER, OWNER_SPCX_RAW, TOKEN_2022_PROGRAM_ID));
  accounts.set(ata(SPCX, FEE_WALLET, TOKEN_2022_PROGRAM_ID), tokenAccount(SPCX, FEE_WALLET, 0n, TOKEN_2022_PROGRAM_ID));
  accounts.set(ata(SPCXX, FEE_WALLET, TOKEN_2022_PROGRAM_ID), tokenAccount(SPCXX, FEE_WALLET, 0n, TOKEN_2022_PROGRAM_ID));
  installPosition(accounts, HELD_MINT, OWNER, HELD_LIQUIDITY, HELD_FEES);

  const simulations: string[] = [];
  const get = (key: PublicKey) => accounts.get(key.toBase58()) ?? null;
  const credit = (map: Map<string, Account>, address: string, delta: bigint) => {
    if (delta === 0n) return;
    const info = map.get(address);
    if (!info) throw new Error(`token account ${address} does not exist`);
    const decoded = AccountLayout.decode(info.data);
    if (decoded.amount + delta < 0n) throw new Error(`token account ${address} would go negative`);
    const data = Buffer.from(info.data);
    AccountLayout.encode({ ...decoded, amount: decoded.amount + delta }, data);
    map.set(address, { ...info, data });
  };
  const lamports = (map: Map<string, Account>, address: string, delta: number) => {
    const info = map.get(address);
    if (!info) throw new Error(`account ${address} does not exist`);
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
      } else if (program === BYREAL_CLMM_PROGRAM_ID) {
        const tag = data.subarray(0, 8);
        const is = (d: Uint8Array) => tag.equals(Buffer.from(d));
        if (is(BYREAL_IX.openPositionWithToken22Nft)) {
          if (data[56] !== 1) throw new Error("open must set with_metadata");
          simulations.push("open_position_with_token22_nft");
          const [owner, mint, nftAccount, position] = [at(1), at(2), at(3), at(8)];
          if (next.has(position)) throw new Error("position already exists");
          const created = positionAccount(at(4), mint, data.readInt32LE(8), data.readInt32LE(12));
          const minted = nftMint();
          const nft = tokenAccount(mint, owner, 1n, TOKEN_2022_PROGRAM_ID);
          next.set(position, created);
          next.set(mint, minted);
          next.set(nftAccount, nft);
          lamports(next, payer, -(created.lamports + minted.lamports + nft.lamports));
        } else if (is(BYREAL_IX.increaseLiquidityV2) || is(BYREAL_IX.decreaseLiquidityV2)) {
          const increase = is(BYREAL_IX.increaseLiquidityV2);
          simulations.push(increase ? "increase_liquidity_v2" : "decrease_liquidity_v2");
          const position = at(increase ? 4 : 2);
          const info = next.get(position);
          if (!info) throw new Error("position does not exist");
          const delta = readU128(data, 8);
          const current = readU128(info.data, 81);
          if (!increase && delta > current) throw new Error("decrease exceeds liquidity");
          const out = Buffer.from(info.data);
          writeU128(out, increase ? current + delta : current - delta, 81);
          if (!increase) {
            out.writeBigUInt64LE(0n, 129);
            out.writeBigUInt64LE(0n, 137);
          }
          next.set(position, { ...info, data: out });
          const [a, b] = [data.readBigUInt64LE(24), data.readBigUInt64LE(32)];
          const tokenA = at(increase ? 7 : 9);
          const tokenB = at(increase ? 8 : 10);
          credit(next, tokenA, increase ? -a : a);
          credit(next, tokenB, increase ? -b : b);
        } else if (is(BYREAL_IX.closePosition)) {
          simulations.push("close_position");
          const [receiver, mint, nftAccount, position] = [at(0), at(1), at(2), at(3)];
          const info = next.get(position);
          if (!info) throw new Error("position does not exist");
          if (readU128(info.data, 81) !== 0n || info.data.readBigUInt64LE(129) !== 0n || info.data.readBigUInt64LE(137) !== 0n) throw new Error("ClosePositionNotEmpty");
          const refund = [position, mint, nftAccount].reduce((sum, key) => sum + (next.get(key)?.lamports ?? 0), 0);
          for (const key of [position, mint, nftAccount]) next.delete(key);
          lamports(next, receiver, refund);
        } else {
          throw new Error(`unexpected Byreal instruction ${tag.toString("hex")}`);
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
    async getLatestBlockhash() { return { blockhash: BLOCKHASH, lastValidBlockHeight: 1_000 }; },
    async getAddressLookupTable() { return { context: { slot: SLOT }, value: null }; },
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
      if (options.autoLand && simulations.slice(before).includes("open_position_with_token22_nft")) {
        accounts.clear();
        for (const [key, value] of next) accounts.set(key, value);
      }
      const addresses = config?.accounts?.addresses ?? [];
      return { context: { slot: SLOT }, value: { err: null, logs: [], unitsConsumed: 80_000, accounts: addresses.map((address) => encoded(next.get(address))) } };
    },
  };

  return { connection, simulations, get: (address: string) => accounts.get(address) ?? null };
}
