import { BadRequestException } from '@nestjs/common';
import { FinancialAccount } from './entities/financial-account.entity';
import { chileDate } from './finance.util';

/**
 * Rechaza una fecha posterior a hoy (día de Chile) en el dinero recibido por
 * una venta: el pago de una directa o la liberación de una de Mercado Libre.
 */
export function validateNotInFuture(
  date: string,
  subject: 'del pago' | 'de la liberación',
): void {
  if (date > chileDate(new Date())) {
    throw new BadRequestException(`La fecha ${subject} no puede ser futura.`);
  }
}

/**
 * Rechaza un movimiento en una cuenta desactivada o anterior a su saldo
 * inicial. `currentAccountId`: cuenta que ya tenía el movimiento al editarlo,
 * que se acepta aunque esté desactivada.
 */
export function validateAccountUsable(
  account: FinancialAccount,
  date: string,
  currentAccountId?: number,
): void {
  if (!account.activa && account.id !== currentAccountId) {
    throw new BadRequestException(
      `La cuenta "${account.nombre}" está desactivada.`,
    );
  }
  if (date < account.fecha_saldo_inicial) {
    throw new BadRequestException(
      `La cuenta "${account.nombre}" parte el ${account.fecha_saldo_inicial}: el movimiento no puede ser anterior.`,
    );
  }
}
