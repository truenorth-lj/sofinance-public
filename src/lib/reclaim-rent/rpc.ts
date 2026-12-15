import type { AccountInfo, Connection, PublicKey } from "@solana/web3.js";

const MULTIPLE_ACCOUNTS_BATCH = 100;

/** `getMultipleAccountsInfo` in the RPC's batch size, results in key order (null for an account that does not exist). */
export async function multipleAccounts(connection: Connection, keys: readonly PublicKey[]): Promise<(AccountInfo<Buffer> | null)[]> {
  const out: (AccountInfo<Buffer> | null)[] = [];
  for (let index = 0; index < keys.length; index += MULTIPLE_ACCOUNTS_BATCH) {
    out.push(...await connection.getMultipleAccountsInfo(keys.slice(index, index + MULTIPLE_ACCOUNTS_BATCH), "confirmed"));
  }
  return out;
}
