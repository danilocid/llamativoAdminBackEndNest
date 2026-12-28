import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Sales } from '../sales/entities/sales.entity';
import { CreditSale } from './entities/credit-sale.entity';
import { FinancialAccount } from './entities/financial-account.entity';
import { FinancialMovement } from './entities/financial-movement.entity';
import { PaymentMethodAccount } from './entities/payment-method-account.entity';
import { PayReceivableDto } from './dto/receivable.dto';
import { validateAccountUsable, validateNotInFuture } from './account-rules';
import { chileDate } from './finance.util';
import { saveSaleIncome } from './sale-collection';

/**
 * Ventas directas pendientes de pago. Se pagan una sola vez y por el total: al
 * registrar el pago se crea el ingreso con su `venta_id`; si ese ingreso se
 * elimina, la venta vuelve a quedar por cobrar.
 */
@Injectable()
export class ReceivablesService {
  constructor(
    @InjectRepository(Sales)
    private readonly saleRepository: Repository<Sales>,
    @InjectRepository(PaymentMethodAccount)
    private readonly paymentMethodAccountRepository: Repository<PaymentMethodAccount>,
    private readonly dataSource: DataSource,
  ) {}

  async getPending() {
    const [sales, assignments] = await Promise.all([
      this.saleRepository
        .createQueryBuilder('sale')
        .innerJoin(CreditSale, 'credit', 'credit.venta_id = sale.id')
        .leftJoinAndSelect('sale.cliente', 'client')
        .leftJoinAndSelect('sale.tipo_documento', 'documentType')
        .leftJoinAndSelect('sale.medio_pago', 'paymentMethod')
        .where(
          (qb) =>
            `NOT EXISTS ${qb
              .subQuery()
              .select('1')
              .from(FinancialMovement, 'm')
              .where('m.venta_id = sale.id')
              .getQuery()}`,
        )
        .orderBy('sale.fecha', 'ASC')
        .getMany(),
      this.paymentMethodAccountRepository.find({ relations: ['cuenta'] }),
    ]);

    const data = sales.map((sale) => ({
      id: sale.id,
      client: sale.cliente?.nombre ?? '',
      document: `${sale.tipo_documento?.tipo ?? ''} ${sale.documento}`.trim(),
      date: chileDate(sale.fecha),
      total: sale.monto_neto + sale.monto_imp,
      // Cuenta que se propone: la de su medio de pago, si tiene una
      accountId:
        assignments.find((a) => a.medio_pago_id === sale.medio_pago?.id)?.cuenta
          .id ?? null,
    }));

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Ventas por cobrar obtenidas.',
      data: {
        total: data.reduce((sum, sale) => sum + sale.total, 0),
        sales: data,
      },
    };
  }

  async pay(saleId: number, dto: PayReceivableDto, userId: number) {
    validateNotInFuture(dto.fecha, 'del pago');
    const movement = await this.dataSource.transaction(async (manager) => {
      // Bloquea la fila: dos pagos simultáneos no pasan los dos
      const credit = await manager.findOne(CreditSale, {
        where: { venta_id: saleId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!credit) {
        throw new NotFoundException('La venta no está pendiente de pago.');
      }

      const paid = await manager.findOne(FinancialMovement, {
        where: { venta_id: saleId },
      });
      if (paid) {
        throw new ConflictException(
          `La venta #${saleId} ya se pagó el ${paid.fecha}.`,
        );
      }

      const sale = await manager.findOne(Sales, {
        where: { id: saleId },
        relations: ['tipo_documento'],
      });
      if (!sale) throw new NotFoundException('Venta no encontrada.');

      const saleDate = chileDate(sale.fecha);
      if (dto.fecha < saleDate) {
        throw new BadRequestException(
          `El pago no puede ser anterior a la venta (${saleDate}).`,
        );
      }

      const account = await manager.findOne(FinancialAccount, {
        where: { id: dto.cuenta_id },
      });
      if (!account) throw new NotFoundException('Cuenta no encontrada');
      validateAccountUsable(account, dto.fecha);

      return saveSaleIncome(manager, sale, account, dto.fecha, userId);
    });

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Pago registrado.',
      data: { id: movement.id },
    };
  }
}
