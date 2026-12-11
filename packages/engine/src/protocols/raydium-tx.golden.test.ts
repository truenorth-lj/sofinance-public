// Readable goldens for Raydium CLMM, in the same format as the shared DEX contract's venue goldens
// (src/lib/dex/<venue>/__goldens__). They render the committed byte goldens (open-atomic and compound-size snapshots),
// so a refactor first trips the byte test, and this file shows which instruction, account or amount moved.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AddressLookupTableAccount, PublicKey, VersionedTransaction } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import openCompactFixture from "../fixtures/open-size-compact-route.json";
import compoundFixture from "../fixtures/compound-size-route.json";
import { goldenDocument, renderTransactionGolden } from "../test-support/tx-golden";

type TableFixture = { tables: { key: string; length: number; entries: unknown[][] }[] };

/** The base64 packet a committed snapshot holds (same lookup as raydium.golden.test.ts). */
function committedPacket(file: string, name: string): string {
  const source = readFileSync(join(__dirname, "raydium", "flows", "__snapshots__", file), "utf8");
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = source.match(new RegExp("exports\\[`" + escaped + " 1`\\] = `\"([A-Za-z0-9+/=]+)\"`;"));
  if (!match) throw new Error(`missing snapshot ${name} in ${file}`);
  return match[1]!;
}

function lookupTables(fixture: TableFixture): AddressLookupTableAccount[] {
  return fixture.tables.map((table) => new AddressLookupTableAccount({ key: new PublicKey(table.key), state: {
    deactivationSlot: 2n ** 64n - 1n, lastExtendedSlot: 0, lastExtendedSlotStartIndex: 0,
    addresses: Array.from({ length: table.length }, (_, index) => new PublicKey(
      (table.entries.find((entry) => entry[0] === index)?.[1] as string | undefined) ?? PublicKey.default.toBase58())),
  } }));
}

describe("Raydium CLMM readable transaction goldens", () => {
  it("open: the committed compact sequential open packet", async () => {
    const packet = committedPacket("open-atomic.test.ts.snap", "prepares the compact captured sequential transaction first");
    const tx = VersionedTransaction.deserialize(Buffer.from(packet, "base64"));
    const golden = renderTransactionGolden(tx, { labels: { [openCompactFixture.payer]: "owner" }, lookupTables: lookupTables(openCompactFixture) });
    await expect(goldenDocument("raydium-clmm open (open-atomic.test.ts.snap)", [golden])).toMatchFileSnapshot("__goldens__/raydium-clmm/open.golden.txt");
  });

  it("compound: the committed atomic compound packet", async () => {
    const packet = committedPacket("compound-size.test.ts.snap",
      "atomic compound packet limit > reproduces the 1268-byte rejected packet and fits both isolated account initializations without changing financial instructions");
    const tx = VersionedTransaction.deserialize(Buffer.from(packet, "base64"));
    const golden = renderTransactionGolden(tx, { labels: { [compoundFixture.payer]: "owner" }, lookupTables: lookupTables(compoundFixture) });
    await expect(goldenDocument("raydium-clmm compound (compound-size.test.ts.snap)", [golden])).toMatchFileSnapshot("__goldens__/raydium-clmm/compound.golden.txt");
  });
});
