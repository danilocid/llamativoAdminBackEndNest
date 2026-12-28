import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FinancialAccount } from './entities/financial-account.entity';
import { MovementCategory } from './entities/movement-category.entity';
import { FinancialMovement } from './entities/financial-movement.entity';
import { PaymentMethodAccount } from './entities/payment-method-account.entity';
import { PaymentMethod } from '../common/entities/payment_method.entity';
import { VentaMl } from '../mercado-libre/entities/venta-ml.entity';
import { Sales } from '../sales/entities/sales.entity';
import { CreditSale } from './entities/credit-sale.entity';
import { ReceivablesService } from './receivables.service';
import { MlReleasesService } from './ml-releases.service';
import { FinancesController } from './finances.controller';
import { FinancesService } from './finances.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      FinancialAccount,
      MovementCategory,
      FinancialMovement,
      PaymentMethodAccount,
      PaymentMethod,
      VentaMl,
      Sales,
      CreditSale,
    ]),
  ],
  controllers: [FinancesController],
  providers: [FinancesService, MlReleasesService, ReceivablesService],
  exports: [FinancesService],
})
export class FinancesModule {}
