import { Module } from '@nestjs/common';
import { PrintController } from './print.controller';
import { PrintService } from './print.service';

/** Firma de solicitudes de QZ Tray (impresión directa de etiquetas). */
@Module({
  controllers: [PrintController],
  providers: [PrintService],
})
export class PrintModule {}
