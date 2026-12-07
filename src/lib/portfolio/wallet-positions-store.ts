import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import { eq, and, isNotNull } from "drizzle-orm";
import * as schema from "../../db/schema";
import type postgres from "postgres";

const { walletPositions } = schema;

export type WalletPositionRecord = {
  wallet: string;
  positionMint: string;
  venue: string;
  poolId: string;
  openedAt: string | null;
  closedAt: string | null;
  lifetimeFeesUsd: number | null;
  lifetimeFeesRaw: { mintA: string; amountA: string; mintB: string; amountB: string } | null;
  firstSeenAt: string;
  updatedAt: string;
};

export type UpsertWalletPositionInput = {
  wallet: string;
  positionMint: string;
  venue: string;
  poolId: string;
  openedAt?: string | null;
  closedAt?: string | null;
  lifetimeFeesUsd?: number | null;
  lifetimeFeesRaw?: { mintA: string; amountA: string; mintB: string; amountB: string } | null;
};

export class WalletPositionsStore {
  private readonly orm;

  constructor(public readonly db: postgres.Sql) {
    this.orm = drizzle(db, { schema });
  }

  /**
   * Upsert a wallet position record. Updates only provided fields.
   * Used for:
   * - Recording when a position is first discovered (sets wallet, venue, pool, optionally openedAt)
   * - Recording when a position is closed (sets closedAt, lifetimeFeesUsd, lifetimeFeesRaw)
   */
  async upsert(input: UpsertWalletPositionInput): Promise<void> {
    const now = new Date().toISOString();
    await this.orm
      .insert(walletPositions)
      .values({
        wallet: input.wallet,
        positionMint: input.positionMint,
        venue: input.venue,
        poolId: input.poolId,
        openedAt: input.openedAt,
        closedAt: input.closedAt,
        lifetimeFeesUsd: input.lifetimeFeesUsd,
        lifetimeFeesRaw: input.lifetimeFeesRaw,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [walletPositions.wallet, walletPositions.positionMint],
        set: {
          ...(input.openedAt !== undefined ? { openedAt: input.openedAt } : {}),
          ...(input.closedAt !== undefined ? { closedAt: input.closedAt } : {}),
          ...(input.lifetimeFeesUsd !== undefined ? { lifetimeFeesUsd: input.lifetimeFeesUsd } : {}),
          ...(input.lifetimeFeesRaw !== undefined ? { lifetimeFeesRaw: input.lifetimeFeesRaw } : {}),
          updatedAt: now,
        },
      });
  }

  /**
   * Get all closed positions for a wallet (where closedAt is not null).
   */
  async getClosedPositions(wallet: string): Promise<WalletPositionRecord[]> {
    const rows = await this.orm
      .select()
      .from(walletPositions)
      .where(and(eq(walletPositions.wallet, wallet), isNotNull(walletPositions.closedAt)))
      .execute();

    return rows.map((row) => ({
      wallet: row.wallet,
      positionMint: row.positionMint,
      venue: row.venue,
      poolId: row.poolId,
      openedAt: row.openedAt,
      closedAt: row.closedAt,
      lifetimeFeesUsd: row.lifetimeFeesUsd ? Number(row.lifetimeFeesUsd) : null,
      lifetimeFeesRaw: row.lifetimeFeesRaw,
      firstSeenAt: row.firstSeenAt,
      updatedAt: row.updatedAt,
    }));
  }

  /**
   * Get all positions (open and closed) for a wallet.
   */
  async getAllPositions(wallet: string): Promise<WalletPositionRecord[]> {
    const rows = await this.orm
      .select()
      .from(walletPositions)
      .where(eq(walletPositions.wallet, wallet))
      .execute();

    return rows.map((row) => ({
      wallet: row.wallet,
      positionMint: row.positionMint,
      venue: row.venue,
      poolId: row.poolId,
      openedAt: row.openedAt,
      closedAt: row.closedAt,
      lifetimeFeesUsd: row.lifetimeFeesUsd ? Number(row.lifetimeFeesUsd) : null,
      lifetimeFeesRaw: row.lifetimeFeesRaw,
      firstSeenAt: row.firstSeenAt,
      updatedAt: row.updatedAt,
    }));
  }
}
