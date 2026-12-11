import type { z } from "zod";

/**
 * Checks `value` against `schema` and returns the typed result, or throws a plain `Error` with the first issue's message:
 * a check's own `error` text when it has one, `invalidMessage` for everything else. A check that throws (a base58 decode,
 * `parseWallet`) propagates unchanged. Routes that answer through `apiError` therefore keep their exact 400 bodies.
 */
export function parseInput<S extends z.ZodType>(schema: S, value: unknown, invalidMessage: string): z.output<S> {
  const result = schema.safeParse(value, { error: () => invalidMessage });
  if (result.success) return result.data;
  throw new Error(result.error.issues[0]?.message ?? invalidMessage);
}

/** `request.json()` checked by {@link parseInput}. A body that is not JSON throws the parser's own `SyntaxError`, as before. */
export async function parseJsonBody<S extends z.ZodType>(request: Request, schema: S, invalidMessage: string): Promise<z.output<S>> {
  return parseInput(schema, await request.json(), invalidMessage);
}

/**
 * The message a few routes have always answered a JSON `null` body with (it was a property read on `null`). Kept so this
 * refactor changes no response; replacing it with the route's usual message is a separate, visible change.
 */
export const legacyNullBodyMessage = (firstField: string) => `Cannot read properties of null (reading '${firstField}')`;
