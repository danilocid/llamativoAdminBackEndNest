import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import {
  MOVEMENT_TYPES,
  MovementType,
} from '../entities/financial-movement.entity';
import { DATE_FORMAT, DATE_FORMAT_MESSAGE } from '../finance.util';

/** Cuerpo para crear o editar un movimiento (campos = columnas de la tabla) */
export class SaveMovementDto {
  @ApiProperty({ enum: MOVEMENT_TYPES, example: 'egreso' })
  @IsIn(MOVEMENT_TYPES)
  tipo: MovementType;

  @ApiProperty({
    description: 'Cuenta de origen (o la cuenta del ingreso/egreso)',
    example: 1,
  })
  @IsInt()
  cuenta_id: number;

  @ApiProperty({
    description: 'Solo para transferencias',
    required: false,
    example: 2,
  })
  @IsOptional()
  @IsInt()
  cuenta_destino_id?: number | null;

  @ApiProperty({
    description: 'Solo para ingresos y egresos',
    required: false,
    example: 9,
  })
  @IsOptional()
  @IsInt()
  categoria_id?: number | null;

  @ApiProperty({ example: '2027-01-15' })
  @IsDateString({ strict: true })
  @Matches(DATE_FORMAT, { message: DATE_FORMAT_MESSAGE })
  fecha: string;

  @ApiProperty({ description: 'Monto positivo en CLP', example: 350000 })
  @IsInt()
  @Min(1)
  monto: number;

  @ApiProperty({ required: false, example: 'Arriendo bodega enero' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  descripcion?: string | null;
}

/** Filtros del listado de movimientos */
export class GetMovementsDto {
  @ApiProperty({ required: false, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiProperty({
    required: false,
    description: 'Movimientos que entran o salen de esta cuenta',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  account?: number;

  @ApiProperty({ required: false, enum: MOVEMENT_TYPES })
  @IsOptional()
  @IsIn(MOVEMENT_TYPES)
  type?: MovementType;

  @ApiProperty({ required: false })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  category?: number;

  @ApiProperty({ required: false, example: '2027-01-01' })
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(DATE_FORMAT, { message: DATE_FORMAT_MESSAGE })
  from?: string;

  @ApiProperty({ required: false, example: '2027-01-31' })
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(DATE_FORMAT, { message: DATE_FORMAT_MESSAGE })
  to?: string;

  @ApiProperty({ required: false, description: 'Texto en la descripción' })
  @IsOptional()
  @IsString()
  param?: string;
}
