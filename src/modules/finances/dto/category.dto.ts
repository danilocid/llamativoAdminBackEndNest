import { ApiProperty, PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  CATEGORY_TYPES,
  CategoryType,
} from '../entities/movement-category.entity';

export class CreateCategoryDto {
  @ApiProperty({ example: 'Arriendo' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  nombre: string;

  @ApiProperty({ enum: CATEGORY_TYPES, example: 'egreso' })
  @IsIn(CATEGORY_TYPES)
  tipo: CategoryType;

  @ApiProperty({ required: false, default: true })
  @IsOptional()
  @IsBoolean()
  activa?: boolean;
}

export class UpdateCategoryDto extends PartialType(CreateCategoryDto) {}
