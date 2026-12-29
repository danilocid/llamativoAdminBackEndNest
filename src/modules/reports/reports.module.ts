import { Module } from '@nestjs/common';
import { ReportsService } from './reports.service';
import { ReportsController } from './reports.controller';
import { Sales } from '../sales/entities/sales.entity';
import { Purchases } from '../purchases/entities/purchases.entity';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReportDataType } from './entities/report-data-type.entity';
import { ReportData } from './entities/report-data.entity';
import { Reception } from '../receptions/entities/reception.entity';
import { Inventory } from '../inventory/entities/inventory.entity';
import { FinancesModule } from '../finances/finances.module';
import { GoogleLoggingService } from 'src/common/services/google-logging.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Sales,
      Purchases,
      Reception,
      Inventory,
      ReportDataType,
      ReportData,
    ]),
    FinancesModule,
  ],
  controllers: [ReportsController],
  providers: [ReportsService, GoogleLoggingService],
})
export class ReportsModule {}
