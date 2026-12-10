// Pins the 400 responses of the transaction routes for malformed request bodies, so moving their input checks to
// zod schemas (src/lib/api/request-schemas) cannot change a status, error code or message the UI and MCP rely on.
// Every case is refused before any RPC, permit store, token store or upstream call.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@sofinance/engine/rpc", () => ({ rpcConnection: vi.fn(() => { throw new Error("no RPC in input tests"); }) }));
vi.mock("@sofinance/engine/config/server-env", async (original) => ({
  ...await original<typeof import("@sofinance/engine/config/server-env")>(), getSigningSecrets: () => ["test-signing-secret-not-a-real-key"],
}));

import { buildTransaction, testKeypair, toBase64 } from "@/lib/test-support/send-fixtures";
import { resetTxSendRateLimit } from "@/lib/tx-send/rate-limit";
import { POST as txSend } from "./tx-send/route";
import { POST as txLanded } from "./tx-landed/route";
import { POST as txSimulate } from "./tx-simulate/route";
import { POST as txExpiry } from "./tx-expiry/route";
import { POST as solSwapStatus } from "./sol-swap-status/route";
import { POST as solSwapPrepare } from "./sol-swap-prepare/route";
import { POST as signOpenPrepare } from "./sign-open-prepare/route";

const TX = toBase64(buildTransaction({ payer: testKeypair(91), signWith: [] }));
const WALLET = testKeypair(92).publicKey.toBase58();
const SIGNATURE = "5".repeat(88);
const LONG = "A".repeat(2_501);

/** Raw request bodies every route must refuse the same way: not JSON, and JSON that is not an object. */
const SHAPES: readonly [string, string][] = [["invalid JSON", "{not json"], ["null", "null"], ["array", "[]"], ["string", "\"text\""], ["number", "1"], ["empty object", "{}"]];

async function refusals(post: (request: Request) => Promise<Response>, cases: readonly [string, unknown][]) {
  const rows: string[] = [];
  for (const [name, body] of [...SHAPES, ...cases.map(([label, value]) => [label, JSON.stringify(value)] as const)]) {
    resetTxSendRateLimit();
    const response = await post(new Request("http://localhost/api/test", {
      method: "POST", headers: { "Content-Type": "application/json", "x-real-ip": "203.0.113.50" }, body: body as string,
    }));
    rows.push(`${name}: ${response.status} ${JSON.stringify(await response.json())}`);
  }
  return rows;
}

beforeEach(() => resetTxSendRateLimit());

describe("transaction route input refusals (pinned)", () => {
  it("/api/tx-send", async () => {
    expect(await refusals(txSend, [
      ["signed not a string", { signedTransaction: 1, unsignedTransaction: TX }],
      ["signed empty", { signedTransaction: "", unsignedTransaction: TX }],
      ["signed too long", { signedTransaction: LONG, unsignedTransaction: TX }],
      ["prepared missing", { signedTransaction: TX }],
      ["prepared too long", { signedTransaction: TX, unsignedTransaction: LONG }],
      ["permit missing", { signedTransaction: TX, unsignedTransaction: TX }],
      ["permit not a string", { signedTransaction: TX, unsignedTransaction: TX, sendPermit: 5 }],
    ])).toMatchInlineSnapshot(`
      [
        "invalid JSON: 400 {"error":"Expected property name or '}' in JSON at position 1 (line 1 column 2)","sent":false}",
        "null: 400 {"error":"Invalid signed transaction","sent":false}",
        "array: 400 {"error":"Invalid signed transaction","sent":false}",
        "string: 400 {"error":"Invalid signed transaction","sent":false}",
        "number: 400 {"error":"Invalid signed transaction","sent":false}",
        "empty object: 400 {"error":"Invalid signed transaction","sent":false}",
        "signed not a string: 400 {"error":"Invalid signed transaction","sent":false}",
        "signed empty: 400 {"error":"Invalid signed transaction","sent":false}",
        "signed too long: 400 {"error":"Invalid signed transaction","sent":false}",
        "prepared missing: 400 {"error":"Invalid prepared transaction","sent":false}",
        "prepared too long: 400 {"error":"Invalid prepared transaction","sent":false}",
        "permit missing: 400 {"error":"This transaction was not prepared by SoFinance, so it was not sent","sent":false}",
        "permit not a string: 400 {"error":"This transaction was not prepared by SoFinance, so it was not sent","sent":false}",
      ]
    `);
  });

  it("/api/tx-landed", async () => {
    const valid = { unsignedTransaction: TX, landedPermit: "permit", lastValidBlockHeight: 100, preparedAt: 1 };
    expect(await refusals(txLanded, [
      ["transaction too long", { ...valid, unsignedTransaction: LONG }],
      ["height missing", { ...valid, lastValidBlockHeight: undefined }],
      ["height zero", { ...valid, lastValidBlockHeight: 0 }],
      ["height fractional", { ...valid, lastValidBlockHeight: 1.5 }],
      ["preparedAt not a number", { ...valid, preparedAt: "x" }],
      ["checked not an array", { ...valid, checked: "x" }],
      ["checked too long", { ...valid, checked: Array(201).fill(SIGNATURE) }],
      ["checked not base58", { ...valid, checked: ["0OIl"] }],
      ["checked wrong length", { ...valid, checked: ["11"] }],
      ["permit missing", { ...valid, landedPermit: undefined }],
      ["permit not a string", { ...valid, landedPermit: 7 }],
      ["permit not issued", valid],
    ])).toMatchInlineSnapshot(`
      [
        "invalid JSON: 400 {"error":"Expected property name or '}' in JSON at position 1 (line 1 column 2)"}",
        "null: 400 {"error":"Invalid transaction check input"}",
        "array: 400 {"error":"Invalid transaction check input"}",
        "string: 400 {"error":"Invalid transaction check input"}",
        "number: 400 {"error":"Invalid transaction check input"}",
        "empty object: 400 {"error":"Invalid transaction check input"}",
        "transaction too long: 400 {"error":"Invalid transaction check input"}",
        "height missing: 400 {"error":"Invalid transaction check input"}",
        "height zero: 400 {"error":"Invalid transaction check input"}",
        "height fractional: 400 {"error":"Invalid transaction check input"}",
        "preparedAt not a number: 400 {"error":"Invalid transaction check input"}",
        "checked not an array: 400 {"error":"Invalid transaction check input"}",
        "checked too long: 400 {"error":"Invalid transaction check input"}",
        "checked not base58: 400 {"error":"Non-base58 character"}",
        "checked wrong length: 400 {"error":"Invalid transaction check input"}",
        "permit missing: 400 {"error":"This transaction was not prepared by SoFinance"}",
        "permit not a string: 400 {"error":"This transaction was not prepared by SoFinance"}",
        "permit not issued: 400 {"error":"This transaction was not prepared by SoFinance"}",
      ]
    `);
  });

  it("/api/tx-simulate", async () => {
    const valid = { unsignedTransaction: TX, landedPermit: "permit", lastValidBlockHeight: 100 };
    expect(await refusals(txSimulate, [
      ["transaction not a string", { ...valid, unsignedTransaction: 1 }],
      ["transaction too long", { ...valid, unsignedTransaction: LONG }],
      ["permit missing", { ...valid, landedPermit: undefined }],
      ["permit empty", { ...valid, landedPermit: "" }],
      ["height negative", { ...valid, lastValidBlockHeight: -1 }],
      ["permit not issued", valid],
    ])).toMatchInlineSnapshot(`
      [
        "invalid JSON: 400 {"error":"Expected property name or '}' in JSON at position 1 (line 1 column 2)"}",
        "null: 400 {"error":"Invalid transaction input"}",
        "array: 400 {"error":"Invalid transaction input"}",
        "string: 400 {"error":"Invalid transaction input"}",
        "number: 400 {"error":"Invalid transaction input"}",
        "empty object: 400 {"error":"Invalid transaction input"}",
        "transaction not a string: 400 {"error":"Invalid transaction input"}",
        "transaction too long: 400 {"error":"Invalid transaction input"}",
        "permit missing: 400 {"error":"Invalid transaction input"}",
        "permit empty: 400 {"error":"Invalid transaction input"}",
        "height negative: 400 {"error":"Invalid transaction input"}",
        "permit not issued: 400 {"error":"This transaction was not prepared by SoFinance"}",
      ]
    `);
  });

  it("/api/tx-expiry", async () => {
    const valid = { unsignedTransaction: TX, landedPermit: "permit", lastValidBlockHeight: 100, preparedAt: 1 };
    expect(await refusals(txExpiry, [
      ["permit missing", { ...valid, landedPermit: undefined }],
      ["height zero", { ...valid, lastValidBlockHeight: 0 }],
      ["permit not issued", valid],
    ])).toMatchInlineSnapshot(`
      [
        "invalid JSON: 400 {"error":"Expected property name or '}' in JSON at position 1 (line 1 column 2)"}",
        "null: 400 {"error":"Invalid transaction input"}",
        "array: 400 {"error":"Invalid transaction input"}",
        "string: 400 {"error":"Invalid transaction input"}",
        "number: 400 {"error":"Invalid transaction input"}",
        "empty object: 400 {"error":"Invalid transaction input"}",
        "permit missing: 400 {"error":"Invalid transaction input"}",
        "height zero: 400 {"error":"Invalid transaction input"}",
        "permit not issued: 400 {"error":"This transaction was not prepared by SoFinance"}",
      ]
    `);
  });

  it("/api/sol-swap-status", async () => {
    const valid = { wallet: WALLET, signature: SIGNATURE, outputMint: WALLET, lastValidBlockHeight: 100 };
    expect(await refusals(solSwapStatus, [
      ["wallet missing", { ...valid, wallet: undefined }],
      ["wallet not base58", { ...valid, wallet: "0OIl" }],
      ["signature not a string", { ...valid, signature: 1 }],
      ["signature not base58", { ...valid, signature: "0OIl" }],
      ["signature wrong length", { ...valid, signature: "11" }],
      ["output mint missing", { ...valid, outputMint: undefined }],
      ["output mint not a key", { ...valid, outputMint: "0OIl" }],
      ["height zero", { ...valid, lastValidBlockHeight: 0 }],
      ["height not a number", { ...valid, lastValidBlockHeight: "100" }],
    ])).toMatchInlineSnapshot(`
      [
        "invalid JSON: 400 {"error":"Expected property name or '}' in JSON at position 1 (line 1 column 2)"}",
        "null: 400 {"error":"Cannot read properties of null (reading 'wallet')"}",
        "array: 400 {"error":"Invalid wallet address"}",
        "string: 400 {"error":"Invalid wallet address"}",
        "number: 400 {"error":"Invalid wallet address"}",
        "empty object: 400 {"error":"Invalid wallet address"}",
        "wallet missing: 400 {"error":"Invalid wallet address"}",
        "wallet not base58: 400 {"error":"Invalid wallet address"}",
        "signature not a string: 400 {"error":"Invalid SOL swap status input"}",
        "signature not base58: 400 {"error":"Non-base58 character"}",
        "signature wrong length: 400 {"error":"Invalid SOL swap status input"}",
        "output mint missing: 400 {"error":"Invalid SOL swap status input"}",
        "output mint not a key: 400 {"error":"Non-base58 character"}",
        "height zero: 400 {"error":"Invalid SOL swap status input"}",
        "height not a number: 400 {"error":"Invalid SOL swap status input"}",
      ]
    `);
  });

  it("/api/sol-swap-prepare", async () => {
    const valid = { wallet: WALLET, poolId: WALLET, amount: "1" };
    expect(await refusals(solSwapPrepare, [
      ["wallet missing", { ...valid, wallet: undefined }],
      ["pool missing", { ...valid, poolId: undefined }],
      ["pool not a key", { ...valid, poolId: "0OIl" }],
      ["amount not a string", { ...valid, amount: 1 }],
      ["amount too long", { ...valid, amount: "1".repeat(41) }],
    ])).toMatchInlineSnapshot(`
      [
        "invalid JSON: 400 {"error":"Expected property name or '}' in JSON at position 1 (line 1 column 2)"}",
        "null: 400 {"error":"Cannot read properties of null (reading 'wallet')"}",
        "array: 400 {"error":"Invalid wallet address"}",
        "string: 400 {"error":"Invalid wallet address"}",
        "number: 400 {"error":"Invalid wallet address"}",
        "empty object: 400 {"error":"Invalid wallet address"}",
        "wallet missing: 400 {"error":"Invalid wallet address"}",
        "pool missing: 400 {"error":"Invalid pool or input amount"}",
        "pool not a key: 400 {"error":"Invalid pool or input amount"}",
        "amount not a string: 400 {"error":"Invalid pool or input amount"}",
        "amount too long: 400 {"error":"Invalid pool or input amount"}",
      ]
    `);
  });

  it("/api/sign-open-prepare", async () => {
    expect(await refusals(signOpenPrepare, [
      ["token missing", { nftMint: WALLET }],
      ["mint not a string", { token: "t", nftMint: 1 }],
      ["mint not a key", { token: "t", nftMint: "0OIl" }],
    ])).toMatchInlineSnapshot(`
      [
        "invalid JSON: 400 {"error":"Expected property name or '}' in JSON at position 1 (line 1 column 2)"}",
        "null: 400 {"error":"Cannot read properties of null (reading 'token')"}",
        "array: 400 {"error":"Invalid request"}",
        "string: 400 {"error":"Invalid request"}",
        "number: 400 {"error":"Invalid request"}",
        "empty object: 400 {"error":"Invalid request"}",
        "token missing: 400 {"error":"Invalid request"}",
        "mint not a string: 400 {"error":"Invalid request"}",
        "mint not a key: 400 {"error":"Non-base58 character"}",
      ]
    `);
  });
});
