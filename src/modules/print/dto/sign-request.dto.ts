import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class SignRequestDto {
  @ApiProperty({
    description: 'Texto que entrega QZ Tray para firmar.',
    example: '{"call":"print","params":{},"timestamp":0}',
  })
  @IsString()
  @IsNotEmpty({ message: 'El texto a firmar es obligatorio.' })
  @MaxLength(1000, { message: 'El texto a firmar es demasiado largo.' })
  request: string;
}
