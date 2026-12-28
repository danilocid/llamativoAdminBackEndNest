import { ApiProperty } from '@nestjs/swagger';
import { IsInt, ValidateIf } from 'class-validator';

export class SetPaymentMethodAccountDto {
  @ApiProperty({
    description: 'Cuenta que recibe el dinero; null para no generar cobros',
    nullable: true,
    example: 1,
  })
  @ValidateIf((dto: SetPaymentMethodAccountDto) => dto.cuenta_id !== null)
  @IsInt()
  cuenta_id: number | null;
}
