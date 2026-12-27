import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { APP_GUARD } from '@nestjs/core';
import pg from 'pg';
import { AuthModule } from './auth/auth.module.js';
import { WalletModule } from './wallet/wallet.module.js';
import { User } from './users/user.entity.js';
import { Wallet } from './wallet/wallet.entity.js';
import { Transaction } from './wallet/transaction.entity.js';
import { RateLimitGuard } from './common/rate-limit.guard.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        driver: pg,
        url: configService.get<string>('DATABASE_URL'),
        entities: [User, Wallet, Transaction],
        synchronize: true,
        ssl: {
          rejectUnauthorized: false, // Required for cloud providers like Neon
        },
      }),
    }),
    AuthModule,
    WalletModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: RateLimitGuard,
    }
  ],
})
export class AppModule {}