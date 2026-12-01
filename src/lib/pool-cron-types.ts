/** A pool cron feed's publish statistics: its scan counts (protocol-specific names) and the pools published. */
export type PoolCronDiscoveryResult = Readonly<Record<string, number>> & { readonly published: number };
