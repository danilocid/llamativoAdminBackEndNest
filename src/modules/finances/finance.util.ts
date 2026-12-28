import { FinancialAccount } from './entities/financial-account.entity';
import {
  CategoryType,
  MovementCategory,
} from './entities/movement-category.entity';
import { MovementType } from './entities/financial-movement.entity';

/** Fechas de finanzas: siempre YYYY-MM-DD, sin hora ni zona horaria */
export const DATE_FORMAT = /^\d{4}-\d{2}-\d{2}$/;
export const DATE_FORMAT_MESSAGE = 'La fecha debe tener el formato YYYY-MM-DD';

/** Categoría de los cobros automáticos de ventas (sembrada por la migración) */
export const SALES_CATEGORY = 'Ventas';

/** Día en Chile de una fecha con hora, como YYYY-MM-DD */
export const chileDate = (date: Date): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);

/** Primer y último día del mes como YYYY-MM-DD */
export const monthRange = (
  month: number,
  year: number,
): { start: string; end: string } => {
  const mm = String(month).padStart(2, '0');
  const lastDay = new Date(year, month, 0).getDate();
  return {
    start: `${year}-${mm}-01`,
    end: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
};

/**
 * Suma de movimientos agrupada, tal como la devuelve la consulta del
 * servicio (mysql2 entrega SUM y COUNT como texto).
 * `before_period` = 1 si los movimientos son anteriores al inicio del período.
 */
export interface AggregatedMovementRow {
  account_id: number | string;
  destination_account_id: number | string | null;
  category_id: number | string | null;
  type: MovementType;
  before_period: number | string;
  total: number | string;
  count: number | string;
}

export interface AccountSummary {
  id: number;
  name: string;
  type: string;
  active: boolean;
  /** Saldo al comienzo del período */
  openingBalance: number;
  income: number;
  expenses: number;
  transfersIn: number;
  transfersOut: number;
  /** Saldo al cierre del período */
  closingBalance: number;
}

export interface CategorySummary {
  id: number | null;
  name: string;
  type: CategoryType;
  total: number;
  count: number;
}

const sameId = (a: number | string | null, b: number) =>
  a !== null && Number(a) === b;

/**
 * Saldos de cada cuenta en un período que termina en `end`.
 *
 * Una cuenta cuyo saldo inicial es posterior a `end` todavía no existía en
 * el período y queda fuera. Las transferencias mueven dinero entre cuentas
 * sin cambiar el total.
 */
export function summarizeAccounts(
  accounts: FinancialAccount[],
  rows: AggregatedMovementRow[],
  end: string,
): AccountSummary[] {
  return accounts
    .filter((account) => account.fecha_saldo_inicial <= end)
    .map((account) => {
      const summary: AccountSummary = {
        id: account.id,
        name: account.nombre,
        type: account.tipo,
        active: Boolean(account.activa),
        openingBalance: Number(account.saldo_inicial),
        income: 0,
        expenses: 0,
        transfersIn: 0,
        transfersOut: 0,
        closingBalance: 0,
      };

      for (const row of rows) {
        const total = Number(row.total);
        const isSource = sameId(row.account_id, account.id);
        const isDestination =
          row.type === 'transferencia' &&
          sameId(row.destination_account_id, account.id);
        if (!isSource && !isDestination) continue;

        // Efecto de la fila sobre esta cuenta
        let effect = 0;
        if (row.type === 'ingreso') effect = total;
        else if (row.type === 'egreso') effect = -total;
        else effect = (isDestination ? total : 0) - (isSource ? total : 0);

        if (Number(row.before_period) === 1) {
          summary.openingBalance += effect;
          continue;
        }

        if (row.type === 'ingreso') summary.income += total;
        else if (row.type === 'egreso') summary.expenses += total;
        else {
          if (isDestination) summary.transfersIn += total;
          if (isSource) summary.transfersOut += total;
        }
      }

      summary.closingBalance =
        summary.openingBalance +
        summary.income -
        summary.expenses +
        summary.transfersIn -
        summary.transfersOut;

      return summary;
    });
}

/** Ingresos y egresos del período agrupados por categoría */
export function summarizeCategories(
  categories: MovementCategory[],
  rows: AggregatedMovementRow[],
): CategorySummary[] {
  const byKey = new Map<string, CategorySummary>();

  for (const row of rows) {
    if (Number(row.before_period) === 1 || row.type === 'transferencia') {
      continue;
    }

    const id = row.category_id === null ? null : Number(row.category_id);
    const key = `${row.type}-${id ?? 'none'}`;
    let summary = byKey.get(key);
    if (!summary) {
      const category = categories.find((c) => c.id === id);
      summary = {
        id,
        name: category?.nombre ?? 'Sin categoría',
        type: row.type,
        total: 0,
        count: 0,
      };
      byKey.set(key, summary);
    }
    summary.total += Number(row.total);
    summary.count += Number(row.count);
  }

  // Ingresos primero y, dentro de cada tipo, de mayor a menor monto
  return [...byKey.values()].sort((a, b) =>
    a.type === b.type ? b.total - a.total : a.type === 'ingreso' ? -1 : 1,
  );
}
