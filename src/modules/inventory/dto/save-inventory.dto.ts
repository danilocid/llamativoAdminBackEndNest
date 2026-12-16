import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
export class ProductInventoryDto {
  @ApiProperty()
  @IsInt({ message: 'El id del producto debe ser un número entero' })
  @Min(1, { message: 'El id del producto no es válido' })
  id: number;

  @ApiProperty()
  @IsNumber({}, { message: 'El costo neto debe ser un número' })
  @Min(0, { message: 'El costo neto no puede ser negativo' })
  costo_neto: number;

  @ApiProperty()
  @IsNumber({}, { message: 'El impuesto del costo debe ser un número' })
  @Min(0, { message: 'El impuesto del costo no puede ser negativo' })
  costo_imp: number;

  @ApiProperty()
  @IsInt({ message: 'Las entradas deben ser un número entero' })
  @Min(0, { message: 'Las entradas no pueden ser negativas' })
  entradas: number;

  @ApiProperty()
  @IsInt({ message: 'Las salidas deben ser un número entero' })
  @Min(0, { message: 'Las salidas no pueden ser negativas' })
  salidas: number;

  // Solo informativo: el backend no lo usa
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  descripcion?: string;
}
export class SaveInventoryDto {
  // Informativo: el backend recalcula los totales desde el detalle
  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  costo_neto?: number;

  // Informativo: el backend recalcula los totales desde el detalle
  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  costo_imp?: number;

  // Informativo: el backend recalcula los totales desde el detalle
  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  entradas?: number;

  // Informativo: el backend recalcula los totales desde el detalle
  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  salidas?: number;

  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  obs: string;

  @ApiProperty()
  @IsNotEmpty()
  @IsNumber()
  tipo_movimiento: number;

  @ApiProperty({ type: [ProductInventoryDto] })
  @IsArray()
  @ArrayNotEmpty({ message: 'El ajuste debe tener al menos un producto' })
  @ValidateNested({ each: true })
  @Type(() => ProductInventoryDto)
  articulos: ProductInventoryDto[];
}
