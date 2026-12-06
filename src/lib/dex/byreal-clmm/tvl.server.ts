import "server-only";

/**
 * A Byreal pool's stored daily TVL (UTC day → USD) from the APR refresh's saved daily rows. The reader is shared with Orca
 * (`@/lib/rwa-stored-tvl`): neither venue publishes a TVL history, so both use what the cron saved once per day.
 */
export { storedPoolTvl as storedByrealTvl } from "@/lib/rwa-stored-tvl";
