import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export class CreateSaleProductDto {
  @ApiProperty({
    description: 'id del producto',
    example: 1,
  })
  @IsInt({ message: 'El id del producto debe ser un número entero' })
  @Min(1, { message: 'El id del producto no es válido' })
  articulo: number;

  @ApiProperty({
    description: 'cantidad de productos',
    example: 1,
  })
  @IsInt({ message: 'La cantidad debe ser un número entero' })
  @Min(1, { message: 'La cantidad debe ser al menos 1' })
  cantidad: number;

  @ApiProperty({
    description: 'precio neto del producto',
    example: 1000,
  })
  @IsNumber({}, { message: 'El precio neto debe ser un número' })
  @Min(0, { message: 'El precio neto no puede ser negativo' })
  precio_neto: number;

  @ApiProperty({
    description: 'precio impuesto del producto',
    example: 190,
  })
  @IsNumber({}, { message: 'El impuesto del precio debe ser un número' })
  @Min(0, { message: 'El impuesto del precio no puede ser negativo' })
  precio_imp: number;

  @ApiProperty({
    description: 'costo neto del producto',
    example: 500,
  })
  @IsNumber({}, { message: 'El costo neto debe ser un número' })
  @Min(0, { message: 'El costo neto no puede ser negativo' })
  costo_neto: number;

  @ApiProperty({
    description: 'costo impuesto del producto',
    example: 95,
  })
  @IsNumber({}, { message: 'El impuesto del costo debe ser un número' })
  @Min(0, { message: 'El impuesto del costo no puede ser negativo' })
  costo_imp: number;
}

export class CreateSaleExtraCostDto {
  @ApiProperty({
    description: 'id del costo extra',
    example: 1,
  })
  @IsInt({ message: 'El id del costo extra debe ser un número entero' })
  id: number;

  //valor del costo extra
  @ApiProperty({
    description: 'valor del costo extra',
    example: 1000,
  })
  @IsNumber({}, { message: 'El valor del costo extra debe ser un número' })
  value: number;
}
export class CreateSaleDto {
  @ApiProperty({
    description: 'id del tipo de documento',
    example: 1,
  })
  @IsNumber(
    {},
    {
      message: 'El tipo de documento es obligatorio',
    },
  )
  tipo_documento: number;

  @ApiProperty({
    description: 'número de documento',
    example: 12345678,
  })
  @IsNumber(
    {},
    {
      message: 'El número de documento es obligatorio',
    },
  )
  documento: number;

  @ApiProperty({
    description: 'id del cliente',
    example: '1111111-1',
  })
  @IsString({
    message: 'El cliente es obligatorio',
  })
  cliente: string;

  @ApiProperty({
    description: 'id del medio de pago',
    example: 1,
  })
  @IsNumber(
    {},
    {
      message: 'El medio de pago es obligatorio',
    },
  )
  medio_pago: number;

  @ApiProperty({
    description: 'true si el cliente pagará después: no se registra el cobro',
    required: false,
    default: false,
  })
  @IsOptional()
  @IsBoolean({ message: 'pendiente_pago debe ser verdadero o falso' })
  pendiente_pago?: boolean;

  @ApiProperty({
    description: 'monto neto de la venta',
    example: 1000,
  })
  @IsNumber(
    {},
    {
      message: 'El monto neto es obligatorio',
    },
  )
  monto_neto: number;

  @ApiProperty({
    description: 'monto impuesto de la venta',
    example: 190,
  })
  @IsNumber(
    {},
    {
      message: 'El monto impuesto es obligatorio',
    },
  )
  monto_imp: number;

  @ApiProperty({
    description: 'costo neto de la venta',
    example: 500,
  })
  @IsNumber(
    {},
    {
      message: 'El costo neto es obligatorio',
    },
  )
  costo_neto: number;

  @ApiProperty({
    description: 'costo impuesto de la venta',
    example: 95,
  })
  @IsNumber(
    {},
    {
      message: 'El costo impuesto es obligatorio',
    },
  )
  costo_imp: number;

  @ApiProperty({
    description: 'productos de la venta',
    type: [CreateSaleProductDto],
  })
  @IsArray()
  @ArrayNotEmpty({ message: 'La venta debe tener al menos un producto' })
  @ValidateNested({ each: true })
  @Type(() => CreateSaleProductDto)
  productos: CreateSaleProductDto[];

  @ApiProperty({
    description: 'costos extra de la venta',
    type: [CreateSaleExtraCostDto],
  })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateSaleExtraCostDto)
  extraCosts: CreateSaleExtraCostDto[];
}
