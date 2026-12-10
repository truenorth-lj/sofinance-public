import * as z from "zod/mini";

/**
 * Browser-side readers of our own API responses. `zod/mini` keeps the client bundle small. Each field is read leniently,
 * like the `typeof` checks these readers replace: a missing field or one of another type reads as `undefined`, and the
 * caller decides what an absent field means (usually "not sent" or "keep polling").
 */

/** Optional response field: absent, or of a type the schema does not accept, reads as `undefined`. */
export const lenient = <T extends z.ZodMiniType>(schema: T) => z.catch(z.optional(schema), undefined);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * `response.json()` read through `schema` (an object of {@link lenient} fields). A body that is not a JSON object reads as
 * `{}`; a body that is not JSON at all still throws, as `response.json()` did.
 */
export async function readJsonResponse<S extends z.ZodMiniType>(response: Response, schema: S): Promise<z.output<S>> {
  const body: unknown = await response.json();
  return schema.parse(isRecord(body) ? body : {});
}
