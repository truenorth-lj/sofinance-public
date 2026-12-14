/**
 * Railway pre-deploy entry. The dashboard command on service `web` is the source of truth:
 * `node scripts/railway-predeploy.mjs`. Railway does not read a root railway.json for this repo.
 *
 * Only the web image contains `scripts/rwa-migrate.ts`. The cron image copies this file and nothing
 * else from the migrator, so a pre-deploy command there logs a skip and exits 0. The cron service
 * does not set one. Paths are resolved from this file, not the process working directory, so a
 * different cwd cannot turn a web deploy into a silent skip.
 *
 * A non-zero exit fails the deployment. Railway does not route traffic to it, and the previous
 * deployment keeps serving. The migrator is idempotent (pending count 0 is success) and keeps the
 * ledger and role guards in `scripts/rwa-migrate.ts`.
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const migrate = join(root, "scripts", "rwa-migrate.ts");

if (!existsSync(migrate)) {
  console.log("rwa-migrate: skipped (this image does not carry migrations)");
  process.exit(0);
}

console.log("rwa-migrate: applying pending migrations");
const child = spawnSync(process.execPath, [
  "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
  "--import", "tsx",
  migrate,
  "migrate",
], { cwd: root, stdio: "inherit" });
process.exit(child.status === null ? 1 : child.status);
