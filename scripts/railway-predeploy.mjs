/**
 * Railway pre-deploy entry (`railway.json` `deploy.preDeployCommand`).
 *
 * The root config is read by every service built from this repo that has no config-file path
 * (`web` and `rwa-refresh-cron`) until config-as-code stops being read on 2027-01-01. Only the web
 * image contains `scripts/rwa-migrate.ts`. The cron image copies this file and nothing else from
 * the migrator, so it logs a skip and exits 0. Paths are resolved from this file, not the process
 * working directory, so a different cwd cannot turn a web deploy into a silent skip.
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
