import { describe, expect, it } from "vitest";
import { reclaimMaxNetworkFeeSol } from "./network-fee";

describe("reclaimMaxNetworkFeeSol", () => {
  it("is the base fee of one signature plus the capped priority fee the builder adds", () => {
    expect(reclaimMaxNetworkFeeSol()).toBe("0.000055");
  });
});
