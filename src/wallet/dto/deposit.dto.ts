import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, IsPositive, IsUUID } from 'class-validator';

export class DepositDto {
  @ApiProperty({
    example: '123e4567-e89b-12d3-a456-426614174000',
    description: 'UUID of the authenticated user wallet to credit',
  })
  @IsUUID()
  walletId: string;

  @ApiProperty({
    example: 500.0,
    description: 'Positive deposit amount (at most 2 decimal places)',
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;
}