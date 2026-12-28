import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { Sales } from '../sales/entities/sales.entity';
import { CreditSale } from './entities/credit-sale.entity';
import { FinancialAccount } from './entities/financial-account.entity';
import { FinancialMovement } from './entities/financial-movement.entity';
import { MovementCategory } from './entities/movement-category.entity';
import { PaymentMethodAccount } from './entities/payment-method-account.entity';
import { ReceivablesService } from './receivables.service';
import { getSalePayment, removeSaleCollection } from './sale-collection';

describe('ReceivablesService', () => {
  const account = {
    id: 1,
    nombre: 'BancoEstado',
    activa: true,
    fecha_saldo_inicial: '2026-12-01',
  } as FinancialAccount;
  const sale = {
    id: 560,
    monto_neto: 20000,
    monto_imp: 3800,
    documento: 700,
    tipo_documento: { id: 1, tipo: 'Boleta' },
    medio_pago: { id: 4, medio_de_pago: 'Transferencia' },
    cliente: { nombre: 'Juana' },
    fecha: new Date('2026-12-26T15:00:00Z'),
  } as unknown as Sales;

  let credit: CreditSale | null;
  let income: Partial<FinancialMovement> | null;
  let currentAccount: FinancialAccount | null;

  const manager = {
    findOne: jest.fn(async (entity: unknown, _options?: unknown) => {
      switch (entity) {
        case CreditSale:
          return credit;
        case FinancialMovement:
          return income;
        case Sales:
          return sale;
        case FinancialAccount:
          return currentAccount;
        case MovementCategory:
          return { id: 20, nombre: 'Ventas', tipo: 'ingreso' };
        default:
          return null;
      }
    }),
    save: jest.fn(async (m: FinancialMovement) => Object.assign(m, { id: 9 })),
    delete: jest.fn(),
  };
  const query: Record<string, jest.Mock> = {
    getMany: jest.fn(async () => [sale]),
  };
  for (const method of ['innerJoin', 'leftJoinAndSelect', 'where', 'orderBy']) {
    query[method] = jest.fn(() => query);
  }

  const service = new ReceivablesService(
    { createQueryBuilder: () => query } as unknown as Repository<Sales>,
    {
      find: async () => [{ medio_pago_id: 4, cuenta: account }],
    } as unknown as Repository<PaymentMethodAccount>,
    {
      transaction: (cb: (m: typeof manager) => unknown) => cb(manager),
    } as unknown as DataSource,
  );
  const dto = { cuenta_id: 1, fecha: '2027-01-02' };

  // En Chile todavía es 2 de enero (22:00), aunque en UTC ya es 3
  beforeAll(() => {
    jest.useFakeTimers({ now: new Date('2027-01-03T01:00:00Z') });
  });
  afterAll(() => {
    jest.useRealTimers();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    credit = { venta_id: 560 };
    income = null;
    currentAccount = account;
  });

  it('lista las ventas pendientes con su total y la cuenta propuesta', async () => {
    const { data } = await service.getPending();
    expect(data).toEqual({
      total: 23800,
      sales: [
        {
          id: 560,
          client: 'Juana',
          document: 'Boleta 700',
          date: '2026-12-26',
          total: 23800,
          accountId: 1,
        },
      ],
    });
  });

  it('registra el pago por el total de la venta', async () => {
    await service.pay(560, dto, 4);

    expect(manager.findOne).toHaveBeenCalledWith(CreditSale, {
      where: { venta_id: 560 },
      lock: { mode: 'pessimistic_write' },
    });
    expect(manager.save).toHaveBeenCalledWith(
      expect.objectContaining({
        tipo: 'ingreso',
        monto: 23800,
        fecha: '2027-01-02',
        cuenta: account,
        descripcion: 'Venta #560 (Boleta 700)',
        usuario: 4,
        venta_id: 560,
      }),
    );
  });

  it.each([
    [
      'una venta que no quedó pendiente',
      () => (credit = null),
      dto,
      NotFoundException,
    ],
    [
      'una venta ya pagada',
      () => (income = { fecha: '2026-12-30' }),
      dto,
      ConflictException,
    ],
    [
      'una fecha anterior a la venta',
      () => null,
      { ...dto, fecha: '2026-12-25' },
      BadRequestException,
    ],
    [
      'una fecha futura',
      () => null,
      { ...dto, fecha: '2027-01-03' },
      BadRequestException,
    ],
    [
      'una cuenta desactivada',
      () => (currentAccount = { ...account, activa: false }),
      dto,
      BadRequestException,
    ],
  ])('rechaza %s', async (_, prepare, body, error) => {
    prepare();
    await expect(service.pay(560, body, 1)).rejects.toBeInstanceOf(error);
    expect(manager.save).not.toHaveBeenCalled();
  });

  describe('estado de pago de una venta', () => {
    const status = () => getSalePayment(manager as any, 560);

    it('pendiente, pagada o desconocida', async () => {
      expect(await status()).toMatchObject({ status: 'pending' });

      income = { fecha: '2027-01-02', cuenta: account };
      expect(await status()).toEqual({
        status: 'paid',
        date: '2027-01-02',
        account: 'BancoEstado',
      });

      income = null;
      credit = null;
      expect(await status()).toBeNull();
    });

    it('sin las tablas de finanzas no rompe el detalle de la venta', async () => {
      manager.findOne.mockRejectedValueOnce({ errno: 1146 });
      expect(await status()).toBeNull();
    });
  });

  it('al vincular con Mercado Libre se quita también el pendiente', async () => {
    manager.delete
      .mockResolvedValueOnce({ affected: 0 })
      .mockResolvedValueOnce({ affected: 1 });
    expect(await removeSaleCollection(manager as any, 560)).toBe(true);
    expect(manager.delete).toHaveBeenCalledWith(CreditSale, { venta_id: 560 });
  });
});
