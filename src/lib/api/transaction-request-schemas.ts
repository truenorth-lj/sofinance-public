import bs58 from "bs58";
import { parseWallet } from "@sofinance/engine/api-input";
import { z } from "zod";
import { legacyNullBodyMessage } from "./parse-input";

/**
 * Request bodies of the transaction routes. Shapes only: each route still decodes the bytes, checks the size limit and
 * verifies its permit afterwards, in the same order as before, so every refusal keeps its message. Messages come from the
 * `invalidMessage` each route passes to `parseInput` unless a check names its own.
 */

/** Longest base64 transaction a transaction route reads (a v0 transaction is at most 1232 bytes). */
export const TX_BASE64_MAX = 2_500;

/** Base64 transaction text, not yet decoded. */
export const base64Tx = z.string().min(1).max(TX_BASE64_MAX);

/** A `lastValidBlockHeight`: a positive safe integer. */
const blockHeight = z.number().int().positive();

/** A wallet address, checked by `parseWallet` (which throws "Invalid wallet address", as these routes always answered). */
const wallet = z.unknown().transform((value) => parseWallet(value));

/** Top-level error of a body whose first field is `firstField`: `null` keeps its historical message, see {@link legacyNullBodyMessage}. */
const objectError = (firstField: string, otherwise: string) => ({
  error: (issue: { input?: unknown }) => issue.input === null ? legacyNullBodyMessage(firstField) : otherwise,
});

/** `/api/tx-send`: fields are read one at a time (signed, then prepared), each with its own message. */
export const txSendBody = z.object({ signedTransaction: z.unknown().optional(), unsignedTransaction: z.unknown().optional(), sendPermit: z.unknown().optional() });

/** `/api/tx-simulate` and `/api/tx-expiry`: the prepared bytes and the prepare-issued check permit. */
export const permittedTxBody = z.object({ unsignedTransaction: base64Tx, landedPermit: z.string().min(1), lastValidBlockHeight: blockHeight });

/** Non-throwing signature check (`/api/tx-expiry`). */
const isSignature = (value: string) => {
  if (value.length > 90) return false;
  try { return bs58.decode(value).length === 64; } catch { return false; }
};

/** `/api/tx-expiry`, read after the permit check: the wallet-reported signature and the signatures already ruled out. */
export const txExpiryCheckBody = z.object({
  signature: z.string().refine(isSignature).optional(),
  preparedAt: z.number(),
  checked: z.array(z.string().refine(isSignature)).max(200).optional(),
});

/** A signature `/api/tx-landed` already ruled out. A non-base58 string throws the decoder's error, as it always has. */
const isLandedSignature = (item: unknown): item is string => typeof item === "string" && item.length <= 90 && bs58.decode(item).length === 64;

/**
 * `/api/tx-landed`. `checked` items are checked last and in order, after every other field passed, exactly like the
 * condition this replaces, so which error wins for a bad body does not change. The permit is checked by the route.
 */
export const txLandedBody = z.object({
  unsignedTransaction: base64Tx,
  landedPermit: z.unknown().optional(),
  lastValidBlockHeight: blockHeight,
  preparedAt: z.number(),
  checked: z.array(z.unknown()).max(200).optional(),
}).transform(({ checked, ...fields }, context) => {
  if (checked === undefined || checked.every(isLandedSignature)) return { ...fields, checked };
  context.issues.push({ code: "custom", input: checked });
  return z.NEVER;
});

/** `/api/sol-swap-status`: the wallet first (its own message), then the rest. The output mint is parsed by the route. */
export const solSwapStatusBody = z.object({
  wallet,
  signature: z.string().refine((value) => bs58.decode(value).length === 64),
  outputMint: z.string(),
  lastValidBlockHeight: blockHeight,
}, objectError("wallet", "Invalid wallet address"));

/** `/api/sol-swap-prepare`: the wallet first (its own message), then the pool and amount. The pool key is parsed by the route. */
export const solSwapPrepareBody = z.object({
  wallet,
  poolId: z.string(),
  amount: z.string().max(40),
}, objectError("wallet", "Invalid wallet address"));

/** `/api/sign-open-prepare`: the MCP sign token and the browser-created position mint (parsed by the route). */
export const signOpenPrepareBody = z.object({ token: z.string(), nftMint: z.string() }, objectError("token", "Invalid request"));
