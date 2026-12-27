import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import {
  Transaction,
  TransactionDirection,
  TransactionStatus,
  TransactionType,
} from './transaction.entity.js';

const toCents = (value: number | string): number =>
  Math.round(Number(value) * 100);

const readPositiveEnv = (key: string, fallback: number): number => {
  const raw = process.env[key];
  if (!raw) {
    return fallback;
  }

  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export interface FraudCheckContext {
  sourceWalletId: string;
  recipientWalletId: string;
  userId: string;
  amountCents: number;
}

/**
 * Lightweight, rule-based transfer screening designed to run inside the same
 * database transaction while `sourceWallet` holds a pessimistic row lock.
 * Because the source wallet row is locked, concurrent transfers from the same
 * wallet cannot race past the velocity or rolling-volume limits.
 *
 * When a rule triggers, this service emits a structured audit log and rejects
 * the transfer so the transaction rolls back cleanly. Persisting alerts to a
 * dedicated table or queue outside the rolled-back transaction is a planned
 * next step.
 */
@Injectable()
export class FraudCheckService {
  private readonly logger = new Logger(FraudCheckService.name);

  private getConfig() {
    return {
      maxTransferAmountCents: toCents(
        readPositiveEnv('FRAUD_MAX_TRANSFER_AMOUNT', 10000),
      ),
      maxTransfersPerMinute: Math.floor(
        readPositiveEnv('FRAUD_MAX_TRANSFERS_PER_MINUTE', 10),
      ),
      maxDailyVolumeCents: toCents(
        readPositiveEnv('FRAUD_MAX_DAILY_TRANSFER_VOLUME', 25000),
      ),
    };
  }

  private rejectWithAlert(
    code: string,
    message: string,
    context: FraudCheckContext,
    details: Record<string, number>,
  ): never {
    this.logger.warn(
      JSON.stringify({
        event: 'FRAUD_CHECK_BLOCKED',
        code,
        userId: context.userId,
        sourceWalletId: context.sourceWalletId,
        recipientWalletId: context.recipientWalletId,
        amountCents: context.amountCents,
        ...details,
      }),
    );

    throw new ForbiddenException({
      code,
      message,
    });
  }

  async evaluateTransfer(
    manager: EntityManager,
    context: FraudCheckContext,
  ): Promise<void> {
    const {
      maxTransferAmountCents,
      maxTransfersPerMinute,
      maxDailyVolumeCents,
    } = this.getConfig();

    // Rule 1: Single-transaction amount cap
    if (context.amountCents > maxTransferAmountCents) {
      this.rejectWithAlert(
        'FRAUD_AMOUNT_LIMIT_EXCEEDED',
        `Transfer exceeds the single-transaction limit of ${(maxTransferAmountCents / 100).toFixed(2)}`,
        context,
        { limitCents: maxTransferAmountCents },
      );
    }

    const now = Date.now();
    const oneMinuteAgo = new Date(now - 60_000);
    const twentyFourHoursAgo = new Date(now - 24 * 60 * 60_000);

    // Rule 2: Short-window outgoing transfer velocity (last 60 seconds)
    const recentTransferCount = await manager
      .createQueryBuilder(Transaction, 'tx')
      .where('tx.walletId = :walletId', { walletId: context.sourceWalletId })
      .andWhere('tx.type = :type', { type: TransactionType.TRANSFER })
      .andWhere('tx.direction = :direction', {
        direction: TransactionDirection.DEBIT,
      })
      .andWhere('tx.status = :status', { status: TransactionStatus.SUCCESS })
      .andWhere('tx.createdAt >= :since', { since: oneMinuteAgo })
      .getCount();

    if (recentTransferCount >= maxTransfersPerMinute) {
      this.rejectWithAlert(
        'FRAUD_VELOCITY_LIMIT_EXCEEDED',
        `Transfer velocity limit exceeded (max ${maxTransfersPerMinute} outgoing transfers per minute)`,
        context,
        { recentTransferCount, maxTransfersPerMinute },
      );
    }

    // Rule 3: Rolling 24-hour outgoing transfer volume cap
    const volumeRow = await manager
      .createQueryBuilder(Transaction, 'tx')
      .select('COALESCE(SUM(tx.amount), 0)', 'total')
      .where('tx.walletId = :walletId', { walletId: context.sourceWalletId })
      .andWhere('tx.type = :type', { type: TransactionType.TRANSFER })
      .andWhere('tx.direction = :direction', {
        direction: TransactionDirection.DEBIT,
      })
      .andWhere('tx.status = :status', { status: TransactionStatus.SUCCESS })
      .andWhere('tx.createdAt >= :since', { since: twentyFourHoursAgo })
      .getRawOne<{ total: string | number | null }>();

    const dailyVolumeCents = toCents(volumeRow?.total ?? 0);

    if (dailyVolumeCents + context.amountCents > maxDailyVolumeCents) {
      this.rejectWithAlert(
        'FRAUD_DAILY_VOLUME_EXCEEDED',
        `Transfer exceeds the 24-hour outgoing volume limit of ${(maxDailyVolumeCents / 100).toFixed(2)}`,
        context,
        { dailyVolumeCents, limitCents: maxDailyVolumeCents },
      );
    }
  }
}
