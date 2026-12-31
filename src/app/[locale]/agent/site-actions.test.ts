import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("agent desk actions", () => {
  const source = readFileSync("public/agent/site-actions.js", "utf8");

  it("registers only read actions and never signs or builds a transaction", () => {
    expect(source).toContain('effect: "read"');
    expect(source).not.toContain('effect: "write"');
    expect(source).not.toContain('effect: "irreversible"');
    expect(source).not.toMatch(/signTransaction|prepareOpen|submitSigned|ethereum\.request/i);
    expect(source).toContain("/api/pools");
    expect(source).toContain("Fees not guaranteed");
  });
});
