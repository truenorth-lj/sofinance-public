import { describe, expect, it } from "vitest";
import { decodeAbiString, readOnchainSymbols } from "./erc20-symbol";

const NVDA = "0xb20000000000000000000078ee7ce2fe4908108c";
const NVDA_SYMBOL = "0x000000000000000000000000000000000000000000000000000000000000002000000000000000000000000000000000000000000000000000000000000000054e5644416300000000000000000000000000000000000000000000000000000000";

describe("erc20 symbol", () => {
  it("decodes an ABI string", () => {
    expect(decodeAbiString(NVDA_SYMBOL)).toBe("NVDAc");
    expect(decodeAbiString(`0x${Buffer.from("NVDAc").toString("hex").padEnd(64, "0")}`)).toBe("NVDAc");
    expect(decodeAbiString("0x")).toBeNull();
  });

  it("reads a batch and reports when every endpoint fails", async () => {
    const fetcher = (async () => new Response(JSON.stringify([{ id: 0, result: NVDA_SYMBOL }]), { status: 200 })) as typeof fetch;
    const read = await readOnchainSymbols([NVDA], fetcher, ["https://rpc.test/base"]);
    expect(read.checked).toBe(true);
    expect(read.symbols.get(NVDA)).toBe("NVDAc");
    const down = await readOnchainSymbols([NVDA], (async () => { throw new Error("down"); }) as typeof fetch, ["https://rpc.test/base"]);
    expect(down.checked).toBe(false);
  });
});
