import { BadRequestException, ConflictException } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { VentaMl } from '../mercado-libre/entities/venta-ml.entity';
import { FinancialAccount } from './entities/financial-account.entity';
import { FinancialMovement } from './entities/financial-movement.entity';
import { MovementCategory } from './entities/movement-category.entity';
import { CreateMlReleaseDto } from './dto/ml-release.dto';
import { expectedRelease, MlReleasesService } from './ml-releases.service';

describe('MlReleasesService', () => {
  const mercadoPago = {
    id: 2,
    nombre: 'MercadoPago',
    tipo: 'billetera',
    activa: true,
    fecha_saldo_inicial: '2026-12-01',
  } as FinancialAccount;
  const bank = {
    ...mercadoPago,
    id: 1,
    nombre: 'BancoEstado',
    tipo: 'banco',
  } as FinancialAccount;

  const sale = (changes: Partial<VentaMl> = {}) =>
    ({
      id: 29,
      id_envio_ml: 'SIM-0001',
      estado: 'paid',
      comprador_nombre: 'Cliente',
      monto_total: 23990,
      comision_ml: 4078,
      costo_envio: 3400,
      fecha_venta_ml: new Date('2026-12-21T15:00:00Z'),
      ...changes,
    }) as VentaMl;

  let currentSale: VentaMl | null;
  let currentAccount: FinancialAccount | null;
  let release: Partial<FinancialMovement> | null;

  const manager = {
    findOne: jest.fn(async (entity: unknown, _options?: unknown) => {
      switch (entity) {
        case VentaMl:
          return currentSale;
        case FinancialAccount:
          return currentAccount;
        case FinancialMovement:
          return release;
        case MovementCategory:
          return { id: 20, nombre: 'Ventas', tipo: 'ingreso' };
        default:
          return null;
      }
    }),
    save: jest.fn(async (movement: FinancialMovement) =>
      Object.assign(movement, { id: 7 }),
    ),
  };
  const query = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    getMany: jest.fn(async () => [
      sale(),
      sale({ id: 30, comision_ml: null, costo_envio: null }),
    ]),
  };
  const accountRepository = { find: jest.fn() };

  const service = new MlReleasesService(
    accountRepository as unknown as Repository<FinancialAccount>,
    {
      createQueryBuilder: () => query,
    } as unknown as Repository<VentaMl>,
    {
      transaction: (cb: (m: typeof manager) => unknown) => cb(manager),
    } as unknown as DataSource,
  );

  const dto = (
    changes: Partial<CreateMlReleaseDto> = {},
  ): CreateMlReleaseDto => ({
    venta_ml_id: 29,
    cuenta_id: 2,
    fecha: '2026-12-28',
    monto: 16512,
    ...changes,
  });

  // En Chile todavía es 28 de diciembre (22:00), aunque en UTC ya es 29
  beforeAll(() => {
    jest.useFakeTimers({ now: new Date('2026-12-29T01:00:00Z') });
  });
  afterAll(() => {
    jest.useRealTimers();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    currentSale = sale();
    currentAccount = mercadoPago;
    release = null;
    accountRepository.find.mockResolvedValue([bank, mercadoPago]);
  });

  it('descuenta comisión y envío, sin bajar de cero', () => {
    expect(expectedRelease(sale())).toBe(16512);
    expect(expectedRelease(sale({ monto_total: 5000 }))).toBe(0);
  });

  it('lista lo pendiente desde el inicio de la cuenta MercadoPago', async () => {
    const { data } = await service.getPending(false);

    expect(data).toMatchObject({
      accountId: 2,
      since: '2026-12-01',
      totalExpected: 16512 + 23990,
    });
    expect(data.sales[0]).toMatchObject({
      shipmentId: 'SIM-0001',
      date: '2026-12-21',
      expected: 16512,
    });
    expect(query.andWhere).toHaveBeenCalledWith(
      'sale.fecha_venta_ml >= :since',
      { since: '2026-12-01' },
    );
  });

  it('puede incluir las ventas anteriores a la cuenta', async () => {
    await service.getPending(true);
    expect(query.andWhere).not.toHaveBeenCalledWith(
      'sale.fecha_venta_ml >= :since',
      expect.anything(),
    );
  });

  it('usa la primera billetera si no hay cuenta MercadoPago', async () => {
    accountRepository.find.mockResolvedValue([
      bank,
      { ...mercadoPago, id: 9, nombre: 'MP local' },
    ]);
    expect((await service.getPending(false)).data.accountId).toBe(9);
  });

  it('registra el ingreso por lo recibido y bloquea la venta', async () => {
    await service.create(dto({ monto: 16000 }), 4);

    expect(manager.findOne).toHaveBeenCalledWith(VentaMl, {
      where: { id: 29 },
      lock: { mode: 'pessimistic_write' },
    });
    expect(manager.save).toHaveBeenCalledWith(
      expect.objectContaining({
        tipo: 'ingreso',
        monto: 16000,
        fecha: '2026-12-28',
        cuenta: mercadoPago,
        descripcion: 'Liberación venta ML SIM-0001',
        usuario: 4,
        venta_ml_id: 29,
      }),
    );
  });

  it('no libera dos veces la misma venta', async () => {
    release = { id: 7, fecha: '2026-12-28' };
    await expect(service.create(dto(), 1)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(manager.save).not.toHaveBeenCalled();
  });

  it.each([
    [
      'venta cancelada',
      () => (currentSale = sale({ estado: 'cancelled' })),
      {},
    ],
    ['fecha anterior a la venta', () => null, { fecha: '2026-12-20' }],
    ['fecha futura', () => null, { fecha: '2026-12-29' }],
    [
      'cuenta desactivada',
      () => (currentAccount = { ...mercadoPago, activa: false }),
      {},
    ],
  ])('rechaza: %s', async (_, prepare, changes) => {
    prepare();
    await expect(service.create(dto(changes), 1)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(manager.save).not.toHaveBeenCalled();
  });
});
