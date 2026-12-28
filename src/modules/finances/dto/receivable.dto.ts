import { ApiProperty } from '@nestjs/swagger';
import { IsDateString, IsInt, Matches } from 'class-validator';
import { DATE_FORMAT, DATE_FORMAT_MESSAGE } from '../finance.util';

/** Pago de una venta pendiente: siempre por el total de la venta */
export class PayReceivableDto {
  @ApiProperty({ description: 'Cuenta que recibe el pago', example: 1 })
  @IsInt()
  cuenta_id: number;

  @ApiProperty({ example: '2027-01-15' })
  @IsDateString({ strict: true })
  @Matches(DATE_FORMAT, { message: DATE_FORMAT_MESSAGE })
  fecha: string;
}
