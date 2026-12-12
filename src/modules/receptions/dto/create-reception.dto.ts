import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export class ProductReceptionDto {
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
  @IsInt({ message: 'Las unidades deben ser un número entero' })
  @Min(1, { message: 'Las unidades deben ser al menos 1' })
  unidades: number;
}

export class CreateReceptionDto {
  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  rut: string;

  @ApiProperty()
  @IsNotEmpty()
  @IsNumber()
  totalUnidades: number;

  @ApiProperty()
  @IsNotEmpty()
  @IsNumber()
  totalCostoNeto: number;

  @ApiProperty()
  @IsNotEmpty()
  @IsNumber()
  totalCostoImp: number;

  @ApiProperty({ type: [ProductReceptionDto] })
  @IsArray()
  @ArrayNotEmpty({ message: 'La recepción debe tener al menos un producto' })
  @ValidateNested({ each: true })
  @Type(() => ProductReceptionDto)
  products: ProductReceptionDto[];

  @ApiProperty()
  @IsNumber()
  @IsNotEmpty()
  documento: number;

  @ApiProperty()
  @IsNumber()
  @IsNotEmpty()
  tipoDocumento: number;

  @ApiProperty()
  @IsNumber()
  @IsNotEmpty()
  medioDePagoId: number;
}
