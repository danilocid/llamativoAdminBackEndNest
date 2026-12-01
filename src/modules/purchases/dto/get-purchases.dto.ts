import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty } from 'class-validator';

export class GetPurchasesDto {
  // month and year are required

  @ApiProperty({
    description: 'Mes',
    example: 3,
  })
  @IsNotEmpty()
  month: number;

  @ApiProperty({
    description: 'Año',
    example: 2025,
  })
  @IsNotEmpty()
  year: number;
}
