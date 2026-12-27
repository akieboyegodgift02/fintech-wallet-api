import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { RateLimit } from '../common/rate-limit.guard.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { DepositDto } from './dto/deposit.dto.js';
import { GetTransactionsQueryDto } from './dto/get-transactions-query.dto.js';
import { TransferDto } from './dto/transfer.dto.js';
import { WalletService } from './wallet.service.js';

@ApiTags('Wallet')
@ApiBearerAuth('JWT-auth')
@Controller('wallet')
@UseGuards(JwtAuthGuard) // Protects all routes in this controller
export class WalletController {
  constructor(private readonly walletService: WalletService) {}

  @Get()
  @ApiOperation({ summary: 'Get the authenticated user wallet and balance' })
  @ApiResponse({ status: 200, description: 'Returns wallet details and current balance.' })
  @ApiResponse({ status: 401, description: 'Missing or invalid JWT token.' })
  @ApiResponse({ status: 404, description: 'Wallet not found.' })
  async getWallet(@Req() req) {
    return this.walletService.getWallet(req.user.userId);
  }

  @Get('transactions')
  @ApiOperation({
    summary: 'List paginated ledger transactions for the authenticated user wallet',
  })
  @ApiResponse({ status: 200, description: 'Returns correlated ledger entries ordered newest-first.' })
  @ApiResponse({ status: 401, description: 'Missing or invalid JWT token.' })
  @ApiResponse({ status: 404, description: 'Wallet not found.' })
  async getTransactions(
    @Query() query: GetTransactionsQueryDto,
    @Req() req,
  ) {
    return this.walletService.getTransactions(req.user.userId, query);
  }

  @Post('deposit')
  @ApiOperation({
    summary: 'Deposit funds into a wallet (simulated for demo purposes)',
  })
  @ApiResponse({ status: 200, description: 'Deposit credited and ledger entry recorded.' })
  @ApiResponse({ status: 400, description: 'Invalid amount or wallet is locked.' })
  @ApiResponse({ status: 401, description: 'Missing or invalid JWT token.' })
  @ApiResponse({ status: 404, description: 'Wallet not found or not owned by user.' })
  @HttpCode(HttpStatus.OK)
  async deposit(@Body() depositDto: DepositDto, @Req() req) {
    return this.walletService.deposit(depositDto, req.user.userId);
  }

  @RateLimit({ limit: 5, ttl: 60000 }) // Max five transfer attempts per minute
  @Post('transfer')
  @ApiOperation({
    summary: 'Transfer funds between two wallets atomically with fraud screening',
  })
  @ApiResponse({ status: 200, description: 'Transfer succeeded; debit and credit ledger rows written.' })
  @ApiResponse({ status: 400, description: 'Invalid amount, insufficient funds, currency mismatch, or locked wallet.' })
  @ApiResponse({ status: 401, description: 'Missing or invalid JWT token.' })
  @ApiResponse({ status: 403, description: 'Blocked by rule-based fraud screening.' })
  @ApiResponse({ status: 404, description: 'Source or recipient wallet not found.' })
  @ApiResponse({ status: 429, description: 'Rate limit exceeded (max 5 attempts/min).' })
  @HttpCode(HttpStatus.OK)
  async transfer(@Body() transferDto: TransferDto, @Req() req) {
    return this.walletService.transfer(transferDto, req.user.userId);
  }
}