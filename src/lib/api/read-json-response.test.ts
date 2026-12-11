import { describe, expect, it } from "vitest";
import * as z from "zod/mini";
import { lenient, readJsonResponse } from "./read-json-response";

const schema = z.object({ status: lenient(z.string()), checked: lenient(z.array(z.unknown())) });
const read = (body: string) => readJsonResponse(new Response(body), schema);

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

  it("still throws for a body that is not JSON", async () => {
    await expect(read("<html>")).rejects.toThrow(SyntaxError);
  });
});
