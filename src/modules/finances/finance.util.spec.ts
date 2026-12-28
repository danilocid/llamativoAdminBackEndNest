import {
  AggregatedMovementRow,
  monthRange,
  summarizeAccounts,
  summarizeCategories,
} from './finance.util';
import { FinancialAccount } from './entities/financial-account.entity';
import { MovementCategory } from './entities/movement-category.entity';

const account = (
  id: number,
  nombre: string,
  saldo_inicial = 0,
  fecha_saldo_inicial = '2027-01-01',
  activa = true,
) =>
  ({
    id,
    nombre,
    tipo: 'banco',
    saldo_inicial,
    fecha_saldo_inicial,
    activa,
  }) as FinancialAccount;

const row = (
  r: Partial<AggregatedMovementRow> &
    Pick<AggregatedMovementRow, 'type' | 'total'>,
): AggregatedMovementRow => ({
  account_id: 1,
  destination_account_id: null,
  category_id: null,
  before_period: 0,
  count: 1,
  ...r,
});

describe('finance.util', () => {
  describe('monthRange', () => {
    it('devuelve el primer y último día, con febrero bisiesto', () => {
      expect(monthRange(2, 2028)).toEqual({
        start: '2028-02-01',
        end: '2028-02-29',
      });
      expect(monthRange(12, 2027)).toEqual({
        start: '2027-12-01',
        end: '2027-12-31',
      });
    });
  });

  describe('summarizeAccounts', () => {
    const accounts = [
      account(1, 'BancoEstado', 100_000),
      account(2, 'MercadoPago', 50_000),
    ];

    it('arrastra los movimientos previos al saldo inicial del mes', () => {
      const [bank] = summarizeAccounts(
        accounts,
        [
          row({ type: 'ingreso', total: '20000', before_period: '1' }),
          row({ type: 'egreso', total: '5000', before_period: '1' }),
          row({ type: 'ingreso', total: '30000' }),
          row({ type: 'egreso', total: '10000' }),
        ],
        '2027-02-28',
      );

      expect(bank.openingBalance).toBe(115_000);
      expect(bank.income).toBe(30_000);
      expect(bank.expenses).toBe(10_000);
      expect(bank.closingBalance).toBe(135_000);
    });

    it('una transferencia sale de una cuenta y entra en la otra sin cambiar el total', () => {
      const [bank, wallet] = summarizeAccounts(
        accounts,
        [
          row({
            type: 'transferencia',
            account_id: 2,
            destination_account_id: 1,
            total: 40000,
          }),
        ],
        '2027-01-31',
      );

      expect(wallet.transfersOut).toBe(40_000);
      expect(wallet.closingBalance).toBe(10_000);
      expect(bank.transfersIn).toBe(40_000);
      expect(bank.closingBalance).toBe(140_000);
      expect(bank.closingBalance + wallet.closingBalance).toBe(150_000);
    });

    it('deja fuera las cuentas que parten después del período', () => {
      const summary = summarizeAccounts(
        [...accounts, account(3, 'Inversión', 1_000_000, '2027-03-01')],
        [],
        '2027-02-28',
      );
      expect(summary.map((a) => a.name)).toEqual([
        'BancoEstado',
        'MercadoPago',
      ]);
    });
  });

  describe('summarizeCategories', () => {
    const categories = [
      { id: 1, nombre: 'Ventas', tipo: 'ingreso' },
      { id: 2, nombre: 'Arriendo', tipo: 'egreso' },
      { id: 3, nombre: 'Sueldos', tipo: 'egreso' },
    ] as MovementCategory[];

    it('agrupa el mes por categoría, ignora lo previo y las transferencias', () => {
      const summary = summarizeCategories(categories, [
        row({ type: 'egreso', category_id: 2, total: '300000' }),
        row({ type: 'egreso', category_id: 3, total: '500000', count: '2' }),
        row({ type: 'egreso', category_id: 3, account_id: 2, total: '100000' }),
        row({ type: 'ingreso', category_id: 1, total: '900000' }),
        row({ type: 'ingreso', total: '1000' }),
        row({ type: 'egreso', category_id: 2, total: '999', before_period: 1 }),
        row({
          type: 'transferencia',
          destination_account_id: 2,
          total: '5000',
        }),
      ]);

      expect(summary).toEqual([
        { id: 1, name: 'Ventas', type: 'ingreso', total: 900_000, count: 1 },
        {
          id: null,
          name: 'Sin categoría',
          type: 'ingreso',
          total: 1_000,
          count: 1,
        },
        { id: 3, name: 'Sueldos', type: 'egreso', total: 600_000, count: 3 },
        { id: 2, name: 'Arriendo', type: 'egreso', total: 300_000, count: 1 },
      ]);
    });
  });
});
