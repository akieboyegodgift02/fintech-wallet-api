import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Wallet } from './wallet.entity.js';
import { Transaction } from './transaction.entity.js';
import { WalletService } from './wallet.service.js';
import { WalletController } from './wallet.controller.js';
import { FraudCheckService } from './fraud-check.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Wallet, Transaction])],
  controllers: [WalletController],
  providers: [WalletService, FraudCheckService],
  exports: [WalletService, FraudCheckService, TypeOrmModule],
})
export class WalletModule {}