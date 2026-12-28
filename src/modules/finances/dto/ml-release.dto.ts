import { ApiProperty } from '@nestjs/swagger';
import { IsDateString, IsInt, Matches, Min } from 'class-validator';
import { DATE_FORMAT, DATE_FORMAT_MESSAGE } from '../finance.util';

/** Dinero de una venta de Mercado Libre que ya se puede usar */
export class CreateMlReleaseDto {
  @ApiProperty({ example: 29 })
  @IsInt()
  venta_ml_id: number;

  @ApiProperty({ description: 'Cuenta que recibe el dinero', example: 2 })
  @IsInt()
  cuenta_id: number;

  @ApiProperty({ example: '2027-01-15' })
  @IsDateString({ strict: true })
  @Matches(DATE_FORMAT, { message: DATE_FORMAT_MESSAGE })
  fecha: string;

  @ApiProperty({
    description: 'Monto recibido, ya descontados los cargos (CLP)',
    example: 16512,
  })
  @IsInt()
  @Min(1)
  monto: number;
}
