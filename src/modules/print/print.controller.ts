import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { PrintService } from './print.service';
import { SignRequestDto } from './dto/sign-request.dto';

@Controller('print')
@ApiTags('Print')
@ApiBearerAuth('jwt')
@UseGuards(JwtAuthGuard)
export class PrintController {
  constructor(private readonly printService: PrintService) {}

  /** Certificado público para QZ Tray */
  @Get('certificate')
  getCertificate() {
    return this.printService.getCertificate();
  }

  /** Firma una solicitud de QZ Tray */
  @Post('sign')
  @HttpCode(200)
  @ApiBody({
    type: SignRequestDto,
    examples: {
      firma: {
        description: 'Texto que entrega QZ Tray para firmar',
        value: { request: '{"call":"print","params":{},"timestamp":0}' },
      },
    },
  })
  sign(@Body() body: SignRequestDto) {
    return this.printService.sign(body.request);
  }
}
