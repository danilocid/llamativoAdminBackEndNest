import { ApiProperty, PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  ACCOUNT_TYPES,
  AccountType,
} from '../entities/financial-account.entity';
import { DATE_FORMAT, DATE_FORMAT_MESSAGE } from '../finance.util';

export class CreateAccountDto {
  @ApiProperty({ example: 'BancoEstado' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  nombre: string;

  @ApiProperty({ enum: ACCOUNT_TYPES, example: 'banco' })
  @IsIn(ACCOUNT_TYPES)
  tipo: AccountType;

  @ApiProperty({
    description: 'Saldo al comienzo de fecha_saldo_inicial (CLP)',
    example: 0,
  })
  @IsInt()
  saldo_inicial: number;

  @ApiProperty({ example: '2027-01-01' })
  @IsDateString({ strict: true })
  @Matches(DATE_FORMAT, { message: DATE_FORMAT_MESSAGE })
  fecha_saldo_inicial: string;

  @ApiProperty({ required: false, default: true })
  @IsOptional()
  @IsBoolean()
  activa?: boolean;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  observaciones?: string | null;
}

export class UpdateAccountDto extends PartialType(CreateAccountDto) {}
