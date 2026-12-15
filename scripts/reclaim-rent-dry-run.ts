/**
 * Read-only dry run of Reclaim rent for one wallet: scans it, builds and simulates the batch for every item the dialog
 * would tick by default (or --all), and prints the account table and the transaction sizes. Nothing is signed or sent;
 * the unsigned transactions are only simulated with sigVerify off.
 *
 *   pnpm reclaim-rent:dry-run -- --wallet=<address> [--rpc=<url>] [--all]
 */
import { Connection } from "@solana/web3.js";
import { buildReclaimBatch } from "../src/lib/reclaim-rent/build.server";
import { isSweep, totalRentLamports } from "../src/lib/reclaim-rent/model";
import { scanReclaimable } from "../src/lib/reclaim-rent/scan.server";

const arg = (name: string) => process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3);
const wallet = arg("wallet") ?? "";
if (!wallet) throw new Error("Pass --wallet=<address>");
const connection = new Connection(arg("rpc") ?? "https://api.mainnet-beta.solana.com", "confirmed");
const sol = (lamports: number) => (lamports / 1e9).toFixed(6);

async function main() {
  const scan = await scanReclaimable(connection, wallet);
  console.log(`wallet ${wallet.slice(0, 6)}…  reclaimable items: ${scan.items.length}  left alone: ${scan.kept.length}  incomplete: ${scan.incomplete}`);
  for (const item of scan.items) {
    const what = item.kind === "close-position" ? `${item.dex} position` : `${item.kind} mint ${item.mint.slice(0, 6)}`;
    const amount = isSweep(item) ? ` balance ${item.amount}` : "";
    console.log(`  ${item.id.slice(0, 6)}  ${what.padEnd(34)}${amount.padEnd(18)} rent ${sol(item.rentLamports)} SOL  default ${item.defaultSelected ? "ticked" : "unticked"}`);
  }
  const kept = new Map<string, number>();
  scan.kept.forEach((entry) => kept.set(entry.reason, (kept.get(entry.reason) ?? 0) + 1));
  console.log("left alone by reason:", Object.fromEntries(kept));

  const ids = scan.items.filter((item) => process.argv.includes("--all") || item.defaultSelected).map((item) => item.id);
  const prepared = await buildReclaimBatch(connection, wallet, ids);
  console.log(`selected ${ids.length} accounts, rent ${sol(totalRentLamports(scan.items.filter((item) => ids.includes(item.id))))} SOL`);
  console.log(`transactions: ${prepared.transactions.length}  failed: ${prepared.failed.length}  gone: ${prepared.gone.length}`);
  prepared.transactions.forEach(({ summary }, index) => console.log(`  tx ${index + 1}: ${summary.items.length} accounts, ${summary.sizeBytes} bytes, fee ${summary.feeLamports} lamports, units ${summary.unitsConsumed ?? "n/a"}, simulated ok (not signed)`));
}
main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
