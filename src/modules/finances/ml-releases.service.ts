import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { VentaMl } from '../mercado-libre/entities/venta-ml.entity';
import { FinancialAccount } from './entities/financial-account.entity';
import { FinancialMovement } from './entities/financial-movement.entity';
import { MovementCategory } from './entities/movement-category.entity';
import { CreateMlReleaseDto } from './dto/ml-release.dto';
import { validateAccountUsable, validateNotInFuture } from './account-rules';
import { chileDate, SALES_CATEGORY } from './finance.util';

/** Cuenta sembrada por la migración, donde Mercado Libre deposita */
const ML_ACCOUNT_NAME = 'MercadoPago';

/** Único estado de una venta ML cuyo dinero se va a liberar */
const PAID = 'paid';

/**
 * Lo que debería quedar de una venta ML después de la comisión y el envío.
 * Es una estimación: el envío guardado es el precio de lista.
 */
export const expectedRelease = (
  sale: Pick<VentaMl, 'monto_total' | 'comision_ml' | 'costo_envio'>,
): number =>
  Math.max(
    0,
    sale.monto_total - (sale.comision_ml ?? 0) - (sale.costo_envio ?? 0),
  );

/**
 * Liberación del dinero de las ventas de Mercado Libre. La venta queda "por
 * liberar" hasta que se registra un ingreso con su `venta_ml_id`; si ese
 * ingreso se elimina, vuelve a quedar por liberar.
 */
@Injectable()
export class MlReleasesService {
  constructor(
    @InjectRepository(FinancialAccount)
    private readonly accountRepository: Repository<FinancialAccount>,
    @InjectRepository(VentaMl)
    private readonly mlSaleRepository: Repository<VentaMl>,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Ventas ML pagadas sin liberar. Por defecto, solo desde que parte la cuenta
   * que recibe el dinero; `includeOlder` agrega las anteriores, para las que
   * estaban pendientes cuando se registró el saldo inicial.
   */
  async getPending(includeOlder: boolean) {
    const account = await this.defaultAccount();
    const since = account?.fecha_saldo_inicial ?? null;

    const query = this.mlSaleRepository
      .createQueryBuilder('sale')
      .where('sale.estado = :paid', { paid: PAID })
      .andWhere(
        (qb) =>
          `NOT EXISTS ${qb
            .subQuery()
            .select('1')
            .from(FinancialMovement, 'm')
            .where('m.venta_ml_id = sale.id')
            .getQuery()}`,
      )
      .orderBy('sale.fecha_venta_ml', 'ASC');
    if (since && !includeOlder) {
      query.andWhere('sale.fecha_venta_ml >= :since', { since });
    }

    const sales = (await query.getMany()).map((sale) => ({
      id: sale.id,
      shipmentId: sale.id_envio_ml,
      buyer: sale.comprador_nombre,
      date: chileDate(sale.fecha_venta_ml),
      total: sale.monto_total,
      commission: sale.comision_ml ?? 0,
      shipping: sale.costo_envio ?? 0,
      expected: expectedRelease(sale),
    }));

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Ventas por liberar obtenidas.',
      data: {
        accountId: account?.id ?? null,
        since,
        totalExpected: sales.reduce((total, s) => total + s.expected, 0),
        sales,
      },
    };
  }

  async create(dto: CreateMlReleaseDto, userId: number) {
    validateNotInFuture(dto.fecha, 'de la liberación');
    const movement = await this.dataSource.transaction(async (manager) => {
      // Bloquea la venta: dos liberaciones simultáneas no pasan las dos
      const sale = await manager.findOne(VentaMl, {
        where: { id: dto.venta_ml_id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!sale) throw new NotFoundException('Venta ML no encontrada');
      if (sale.estado !== PAID) {
        throw new BadRequestException(
          'Solo se puede liberar el dinero de una venta pagada.',
        );
      }

      const released = await manager.findOne(FinancialMovement, {
        where: { venta_ml_id: sale.id },
      });
      if (released) {
        throw new ConflictException(
          `El dinero de esta venta ya se liberó el ${released.fecha}.`,
        );
      }

      const saleDate = chileDate(sale.fecha_venta_ml);
      if (dto.fecha < saleDate) {
        throw new BadRequestException(
          `La liberación no puede ser anterior a la venta (${saleDate}).`,
        );
      }

      const account = await manager.findOne(FinancialAccount, {
        where: { id: dto.cuenta_id },
      });
      if (!account) throw new NotFoundException('Cuenta no encontrada');
      validateAccountUsable(account, dto.fecha);

      const movement = new FinancialMovement();
      movement.tipo = 'ingreso';
      movement.cuenta = account;
      movement.cuenta_destino = null;
      movement.categoria = await manager.findOne(MovementCategory, {
        where: { nombre: SALES_CATEGORY, tipo: 'ingreso' },
      });
      movement.fecha = dto.fecha;
      movement.monto = dto.monto;
      movement.descripcion = `Liberación venta ML ${sale.id_envio_ml}`;
      movement.usuario = userId;
      movement.venta_ml_id = sale.id;
      return manager.save(movement);
    });

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Liberación registrada.',
      data: { id: movement.id },
    };
  }

  /** Cuenta MercadoPago o, si ya no se llama así, la primera billetera */
  private async defaultAccount(): Promise<FinancialAccount | null> {
    const accounts = await this.accountRepository.find({
      where: { activa: true },
      order: { id: 'ASC' },
    });
    return (
      accounts.find((a) => a.nombre === ML_ACCOUNT_NAME) ??
      accounts.find((a) => a.tipo === 'billetera') ??
      null
    );
  }
}
