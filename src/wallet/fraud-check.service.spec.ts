import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ForbiddenException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { User, UserStatus } from '../users/user.entity.js';
import { Wallet } from './wallet.entity.js';
import { Transaction } from './transaction.entity.js';
import { WalletService } from './wallet.service.js';
import { FraudCheckService } from './fraud-check.service.js';

describe('FraudCheckService & WalletService read flows (SQLite)', () => {
  let module: TestingModule;
  let dataSource: DataSource;
  let walletService: WalletService;
  let senderUserId: string;
  let senderWallet: Wallet;
  let recipientWallet: Wallet;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({
          type: 'better-sqlite3',
          database: ':memory:',
          entities: [User, Wallet, Transaction],
          synchronize: true,
        }),
        TypeOrmModule.forFeature([Wallet, Transaction, User]),
      ],
      providers: [WalletService, FraudCheckService],
    }).compile();

    dataSource = module.get(DataSource);
    walletService = module.get(WalletService);
  });

  afterAll(async () => {
    if (module) {
      await module.close();
    }
  });

  beforeEach(async () => {
    await dataSource.getRepository(Transaction).clear();
    await dataSource.getRepository(Wallet).clear();
    await dataSource.getRepository(User).clear();

    const [sender, recipient] = await dataSource.getRepository(User).save([
      {
        email: 'sender-fraud@fintech.com',
        passwordHash: 'hashed',
        status: UserStatus.ACTIVE,
      },
      {
        email: 'recipient-fraud@fintech.com',
        passwordHash: 'hashed',
        status: UserStatus.ACTIVE,
      },
    ]);

    senderUserId = sender.id;
    [senderWallet, recipientWallet] = await dataSource
      .getRepository(Wallet)
      .save([
        { balance: 500, currency: 'USD', isLocked: false, userId: sender.id },
        {
          balance: 100,
          currency: 'USD',
          isLocked: false,
          userId: recipient.id,
        },
      ]);
  });

  it('returns wallet details and paginated transactions newest-first', async () => {
    await walletService.deposit(
      { walletId: senderWallet.id, amount: 25 },
      senderUserId,
    );
    await walletService.transfer(
      {
        sourceWalletId: senderWallet.id,
        recipientWalletId: recipientWallet.id,
        amount: 50,
      },
      senderUserId,
    );

    const wallet = await walletService.getWallet(senderUserId);
    expect(wallet.id).toBe(senderWallet.id);
    expect(Number(wallet.balance)).toBe(475);

    const page = await walletService.getTransactions(senderUserId, {
      limit: 1,
      offset: 0,
    });
    expect(page.total).toBe(2);
    expect(page.transactions).toHaveLength(1);
    expect(page.transactions[0].walletId).toBe(senderWallet.id);
  });

  it('blocks a transfer exceeding FRAUD_MAX_TRANSFER_AMOUNT and rolls back', async () => {
    process.env.FRAUD_MAX_TRANSFER_AMOUNT = '100';
    try {
      await expect(
        walletService.transfer(
          {
            sourceWalletId: senderWallet.id,
            recipientWalletId: recipientWallet.id,
            amount: 150,
          },
          senderUserId,
        ),
      ).rejects.toThrow(ForbiddenException);
    } finally {
      delete process.env.FRAUD_MAX_TRANSFER_AMOUNT;
    }

    const wallet = await walletService.getWallet(senderUserId);
    expect(Number(wallet.balance)).toBe(500);
    expect(await dataSource.getRepository(Transaction).count()).toBe(0);
  });

  it('blocks transfers exceeding FRAUD_MAX_TRANSFERS_PER_MINUTE', async () => {
    process.env.FRAUD_MAX_TRANSFERS_PER_MINUTE = '2';
    try {
      await walletService.transfer(
        {
          sourceWalletId: senderWallet.id,
          recipientWalletId: recipientWallet.id,
          amount: 10,
        },
        senderUserId,
      );
      await walletService.transfer(
        {
          sourceWalletId: senderWallet.id,
          recipientWalletId: recipientWallet.id,
          amount: 10,
        },
        senderUserId,
      );

      await expect(
        walletService.transfer(
          {
            sourceWalletId: senderWallet.id,
            recipientWalletId: recipientWallet.id,
            amount: 10,
          },
          senderUserId,
        ),
      ).rejects.toThrow(ForbiddenException);
    } finally {
      delete process.env.FRAUD_MAX_TRANSFERS_PER_MINUTE;
    }

    const wallet = await walletService.getWallet(senderUserId);
    expect(Number(wallet.balance)).toBe(480);
  });

  it('blocks transfers exceeding FRAUD_MAX_DAILY_TRANSFER_VOLUME', async () => {
    process.env.FRAUD_MAX_DAILY_TRANSFER_VOLUME = '150';
    try {
      await walletService.transfer(
        {
          sourceWalletId: senderWallet.id,
          recipientWalletId: recipientWallet.id,
          amount: 100,
        },
        senderUserId,
      );

      await expect(
        walletService.transfer(
          {
            sourceWalletId: senderWallet.id,
            recipientWalletId: recipientWallet.id,
            amount: 60,
          },
          senderUserId,
        ),
      ).rejects.toThrow(ForbiddenException);
    } finally {
      delete process.env.FRAUD_MAX_DAILY_TRANSFER_VOLUME;
    }

    const wallet = await walletService.getWallet(senderUserId);
    expect(Number(wallet.balance)).toBe(400);
  });
});
