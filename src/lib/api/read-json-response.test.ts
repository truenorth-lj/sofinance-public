import { describe, expect, it } from "vitest";
import * as z from "zod/mini";
import { ApiJsonError } from "./read-api-json";
import { lenient, readJsonResponse } from "./read-json-response";

const schema = z.object({ status: lenient(z.string()), checked: lenient(z.array(z.unknown())) });
const read = (body: string, status = 200) => readJsonResponse(new Response(body, { status }), schema);

describe("readJsonResponse", () => {
  it("returns the fields of a well-formed body", async () => {
    expect(await read(JSON.stringify({ status: "landed", checked: ["a", 1], extra: true }))).toEqual({ status: "landed", checked: ["a", 1] });
  });

  it("reads a missing field, or one of another type, as undefined", async () => {
    expect(await read(JSON.stringify({ status: 7, checked: "x" }))).toEqual({ status: undefined, checked: undefined });
    expect(await read("{}")).toEqual({ status: undefined, checked: undefined });
  });

  it("reads a body that is not a JSON object as {}", async () => {
    for (const body of ["null", "[]", "\"text\"", "1"]) expect(await read(body), body).toEqual({ status: undefined, checked: undefined });
  });

  it("throws a structured error, not a JSON SyntaxError, for a body that is not JSON", async () => {
    const error = await read("<html>", 502).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiJsonError);
    expect(error).not.toBeInstanceOf(SyntaxError);
    expect(error).toMatchObject({ status: 502, sent: false });
  });
});
