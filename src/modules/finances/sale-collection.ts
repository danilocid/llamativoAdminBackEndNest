import { Logger } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Sales } from '../sales/entities/sales.entity';
import { CreditSale } from './entities/credit-sale.entity';
import { FinancialAccount } from './entities/financial-account.entity';
import { FinancialMovement } from './entities/financial-movement.entity';
import { MovementCategory } from './entities/movement-category.entity';
import { PaymentMethodAccount } from './entities/payment-method-account.entity';
import { chileDate, SALES_CATEGORY } from './finance.util';

const logger = new Logger('SaleCollection');

/**
 * ER_NO_SUCH_TABLE y ER_BAD_FIELD_ERROR: no se pudo aplicar una migración de
 * finanzas. La app arranca igual, así que se sigue vendiendo sin cobros.
 */
const MISSING_SCHEMA = [1146, 1054];

/**
 * Registra el ingreso de una venta directa en la cuenta de su medio de pago,
 * dentro de la transacción de la venta: se guardan las dos cosas o ninguna.
 *
 * No genera cobro (devuelve null) si el medio de pago no tiene cuenta, si la
 * cuenta está desactivada o si parte después de la fecha de la venta: la
 * configuración de finanzas nunca debe impedir vender.
 *
 * Las ventas de Mercado Libre no pasan por acá: su pago se libera después y
 * por menos del total.
 */
export async function registerSaleCollection(
  manager: EntityManager,
  sale: Sales,
): Promise<FinancialMovement | null> {
  if (sale.monto_neto + sale.monto_imp <= 0) return null;

  const assignment = await ignoringMissingSchema(() =>
    manager.findOne(PaymentMethodAccount, {
      where: { medio_pago_id: sale.medio_pago.id },
      relations: ['cuenta'],
    }),
  );
  const account = assignment?.cuenta;
  const date = chileDate(sale.fecha);
  if (!account?.activa || date < account.fecha_saldo_inicial) return null;

  return saveSaleIncome(manager, sale, account, date, sale.usuario);
}

/** Guarda el ingreso por el total de una venta directa */
export async function saveSaleIncome(
  manager: EntityManager,
  sale: Sales,
  account: FinancialAccount,
  date: string,
  userId: number,
): Promise<FinancialMovement> {
  const movement = new FinancialMovement();
  movement.tipo = 'ingreso';
  movement.cuenta = account;
  movement.cuenta_destino = null;
  movement.categoria = await manager.findOne(MovementCategory, {
    where: { nombre: SALES_CATEGORY, tipo: 'ingreso' },
  });
  movement.fecha = date;
  movement.monto = sale.monto_neto + sale.monto_imp;
  movement.descripcion = `Venta #${sale.id} (${sale.tipo_documento.tipo} ${sale.documento})`;
  movement.usuario = userId;
  movement.venta_id = sale.id;
  return manager.save(movement);
}

/**
 * Deja la venta pendiente de pago, dentro de su transacción. A diferencia del
 * cobro automático, si falla no se guarda la venta: quien vende pidió
 * expresamente dejarla pendiente y no debe perderse ese dato.
 */
export async function markSaleAsPending(
  manager: EntityManager,
  saleId: number,
): Promise<void> {
  await manager.insert(CreditSale, { venta_id: saleId });
}

export interface SalePayment {
  status: 'pending' | 'paid';
  /** Fecha (YYYY-MM-DD) y cuenta del pago; null si está pendiente */
  date: string | null;
  account: string | null;
}

/** Estado de pago de una venta; null si Finanzas no lo sabe */
export async function getSalePayment(
  manager: EntityManager,
  saleId: number,
): Promise<SalePayment | null> {
  return ignoringMissingSchema(async () => {
    const income = await manager.findOne(FinancialMovement, {
      where: { venta_id: saleId },
      relations: ['cuenta'],
    });
    if (income) {
      return {
        status: 'paid' as const,
        date: income.fecha,
        account: income.cuenta.nombre,
      };
    }
    const credit = await manager.findOne(CreditSale, {
      where: { venta_id: saleId },
    });
    return credit
      ? { status: 'pending' as const, date: null, account: null }
      : null;
  });
}

/**
 * Quita el cobro o el pendiente de pago de una venta directa que resultó ser
 * de Mercado Libre. Devuelve true si tenía alguno.
 */
export async function removeSaleCollection(
  manager: EntityManager,
  saleId: number,
): Promise<boolean> {
  const income = await ignoringMissingSchema(() =>
    manager.delete(FinancialMovement, { venta_id: saleId }),
  );
  const credit = await ignoringMissingSchema(() =>
    manager.delete(CreditSale, { venta_id: saleId }),
  );
  return Boolean(income?.affected || credit?.affected);
}

/** Ejecuta la consulta; null si faltan las tablas o columnas de finanzas */
async function ignoringMissingSchema<T>(
  query: () => Promise<T>,
): Promise<T | null> {
  try {
    return await query();
  } catch (error: unknown) {
    const errno = (error as { errno?: number })?.errno;
    if (!errno || !MISSING_SCHEMA.includes(errno)) throw error;
    logger.warn('Faltan tablas o columnas de finanzas: revisar migraciones.');
    return null;
  }
}
