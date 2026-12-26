import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, IsPositive, IsUUID } from 'class-validator';

export class TransferDto {
  @ApiProperty({
    example: '123e4567-e89b-12d3-a456-426614174000',
    description: 'UUID of the sender wallet (must belong to the authenticated user)',
  })
  @IsUUID()
  sourceWalletId: string;

  @ApiProperty({
    example: '987e6543-e21b-12d3-a456-426614174000',
    description: 'UUID of the recipient wallet',
  })
  @IsUUID()
  recipientWalletId: string;

  @ApiProperty({
    example: 125.5,
    description: 'Positive transfer amount (at most 2 decimal places)',
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;
}