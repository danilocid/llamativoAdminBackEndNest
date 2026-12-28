import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { FinancesService } from './finances.service';
import { FinancialAccount } from './entities/financial-account.entity';
import { MovementCategory } from './entities/movement-category.entity';
import { FinancialMovement } from './entities/financial-movement.entity';
import { PaymentMethodAccount } from './entities/payment-method-account.entity';
import { CreditSale } from './entities/credit-sale.entity';
import { PaymentMethod } from '../common/entities/payment_method.entity';
import { SaveMovementDto } from './dto/movement.dto';

describe('FinancesService', () => {
  let service: FinancesService;

  const accounts: Record<number, Partial<FinancialAccount>> = {
    1: {
      id: 1,
      nombre: 'BancoEstado',
      activa: true,
      fecha_saldo_inicial: '2027-01-01',
    },
    2: {
      id: 2,
      nombre: 'MercadoPago',
      activa: true,
      fecha_saldo_inicial: '2027-01-01',
    },
    3: {
      id: 3,
      nombre: 'Cuenta vieja',
      activa: false,
      fecha_saldo_inicial: '2026-01-01',
    },
  };
  const categories: Record<number, Partial<MovementCategory>> = {
    10: { id: 10, nombre: 'Arriendo', tipo: 'egreso' },
    11: { id: 11, nombre: 'Intereses', tipo: 'ingreso' },
    12: { id: 12, nombre: 'Ventas', tipo: 'ingreso' },
  };

  const accountRepository = {
    findOne: jest.fn(async ({ where }) => accounts[where.id] ?? null),
  };
  const categoryRepository = {
    findOne: jest.fn(async ({ where }) => categories[where.id] ?? null),
  };
  const movementRepository = {
    create: jest.fn((values) => values),
    save: jest.fn(async (values) => ({ id: 99, ...values })),
    remove: jest.fn(),
  };

  const paymentMethodRepository = {
    find: jest.fn(async () => [
      { id: 1, medio_de_pago: 'Efectivo' },
      { id: 2, medio_de_pago: 'Débito' },
    ]),
    findOne: jest.fn(async ({ where }) =>
      where.id === 1 ? { id: 1, medio_de_pago: 'Efectivo' } : null,
    ),
  };
  const creditSaleRepository = {
    find: jest.fn(async (): Promise<CreditSale[]> => []),
  };
  const paymentMethodAccountRepository = {
    find: jest.fn(async () => [{ medio_pago_id: 1, cuenta: accounts[2] }]),
    count: jest.fn(async () => 0),
    save: jest.fn(async (values) => values),
    delete: jest.fn(async () => ({ affected: 1 })),
  };

  const dto = (changes: Partial<SaveMovementDto> = {}): SaveMovementDto => ({
    tipo: 'egreso',
    cuenta_id: 1,
    fecha: '2027-01-15',
    monto: 350000,
    categoria_id: 10,
    descripcion: '  Arriendo enero ',
    ...changes,
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FinancesService,
        {
          provide: getRepositoryToken(FinancialAccount),
          useValue: accountRepository,
        },
        {
          provide: getRepositoryToken(MovementCategory),
          useValue: categoryRepository,
        },
        {
          provide: getRepositoryToken(FinancialMovement),
          useValue: movementRepository,
        },
        {
          provide: getRepositoryToken(PaymentMethod),
          useValue: paymentMethodRepository,
        },
        {
          provide: getRepositoryToken(CreditSale),
          useValue: creditSaleRepository,
        },
        {
          provide: getRepositoryToken(PaymentMethodAccount),
          useValue: paymentMethodAccountRepository,
        },
      ],
    }).compile();
    service = module.get(FinancesService);
  });

  it('registra un egreso con su categoría y el usuario', async () => {
    const res = await service.createMovement(dto(), 7);

    expect(res.data).toMatchObject({
      tipo: 'egreso',
      monto: 350000,
      fecha: '2027-01-15',
      descripcion: 'Arriendo enero',
      usuario: 7,
      cuenta: accounts[1],
      categoria: categories[10],
      cuenta_destino: null,
    });
  });

  it('registra una transferencia entre dos cuentas', async () => {
    const res = await service.createMovement(
      dto({ tipo: 'transferencia', cuenta_destino_id: 2, categoria_id: null }),
      1,
    );
    expect(res.data).toMatchObject({
      cuenta: accounts[1],
      cuenta_destino: accounts[2],
    });
  });

  it.each([
    [
      'transferencia sin destino',
      { tipo: 'transferencia', categoria_id: null },
    ],
    [
      'transferencia a la misma cuenta',
      { tipo: 'transferencia', cuenta_destino_id: 1, categoria_id: null },
    ],
    [
      'transferencia con categoría',
      { tipo: 'transferencia', cuenta_destino_id: 2 },
    ],
    ['egreso con cuenta de destino', { cuenta_destino_id: 2 }],
    ['categoría de otro tipo', { tipo: 'ingreso' }],
    ['fecha anterior al saldo inicial', { fecha: '2026-12-31' }],
    ['cuenta desactivada', { cuenta_id: 3 }],
  ] as Array<[string, Partial<SaveMovementDto>]>)(
    'rechaza: %s',
    async (_, changes) => {
      await expect(
        service.createMovement(dto(changes), 1),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(movementRepository.save).not.toHaveBeenCalled();
    },
  );

  it('permite corregir un movimiento existente de una cuenta desactivada', async () => {
    const current = {
      id: 5,
      cuenta: accounts[3],
      cuenta_destino: null,
      categoria: null,
    };
    jest
      .spyOn(service as any, 'findMovement')
      .mockResolvedValue(current as FinancialMovement);

    const res = await service.updateMovement(
      5,
      dto({ cuenta_id: 3, fecha: '2026-06-01' }),
      1,
    );
    expect(res.data).toMatchObject({
      id: 5,
      cuenta: accounts[3],
      monto: 350000,
    });
  });

  describe('cobros automáticos de ventas', () => {
    const collection = {
      id: 8,
      tipo: 'ingreso',
      monto: 4000,
      venta_id: 549,
      cuenta: accounts[1],
      cuenta_destino: null,
      categoria: categories[12],
    } as FinancialMovement;
    const collectionDto = (changes: Partial<SaveMovementDto> = {}) =>
      dto({ tipo: 'ingreso', monto: 4000, categoria_id: 12, ...changes });

    // Los movimientos de prueba son del 15 de enero de 2027
    beforeAll(() => {
      jest.useFakeTimers({ now: new Date('2027-01-20T15:00:00Z') });
    });
    afterAll(() => {
      jest.useRealTimers();
    });

    beforeEach(() => {
      jest
        .spyOn(service as any, 'findMovement')
        .mockResolvedValue({ ...collection });
    });

    it('no permite cambiar el monto ni el tipo, ni eliminarlo', async () => {
      await expect(
        service.updateMovement(8, collectionDto({ monto: 5000 }), 1),
      ).rejects.toThrow('venta #549');
      await expect(
        service.updateMovement(
          8,
          collectionDto({ tipo: 'egreso', categoria_id: 10 }),
          1,
        ),
      ).rejects.toThrow('venta #549');
      await expect(service.deleteMovement(8)).rejects.toThrow('venta #549');
      expect(movementRepository.save).not.toHaveBeenCalled();
    });

    it('no permite mover el pago a una fecha futura', async () => {
      await expect(
        service.updateMovement(8, collectionDto({ fecha: '2999-01-01' }), 1),
      ).rejects.toThrow('no puede ser futura');
      expect(movementRepository.save).not.toHaveBeenCalled();
    });

    it('sí elimina el pago de una venta a crédito', async () => {
      creditSaleRepository.find.mockResolvedValueOnce([{ venta_id: 549 }]);
      await service.deleteMovement(8);
      expect(movementRepository.remove).toHaveBeenCalled();
    });

    it('permite corregir la cuenta y conserva la venta', async () => {
      const res = await service.updateMovement(
        8,
        collectionDto({ cuenta_id: 2 }),
        1,
      );
      expect(res.data).toMatchObject({ cuenta: accounts[2], venta_id: 549 });
    });

    it('la liberación de una venta ML corrige su monto, pero no su tipo', async () => {
      jest.spyOn(service as any, 'findMovement').mockResolvedValue({
        ...collection,
        venta_id: null,
        venta_ml_id: 29,
      });
      const res = await service.updateMovement(
        8,
        collectionDto({ monto: 3900 }),
        1,
      );
      expect(res.data).toMatchObject({ monto: 3900, venta_ml_id: 29 });

      await expect(
        service.updateMovement(8, collectionDto({ fecha: '2027-01-21' }), 1),
      ).rejects.toThrow('La fecha de la liberación no puede ser futura.');

      await expect(
        service.updateMovement(
          8,
          collectionDto({ tipo: 'egreso', categoria_id: 10 }),
          1,
        ),
      ).rejects.toThrow('Mercado Libre');
    });

    it('lista los medios de pago con su cuenta', async () => {
      const res = await service.getPaymentMethods();
      expect(res.data).toEqual([
        { id: 1, name: 'Efectivo', accountId: 2 },
        { id: 2, name: 'Débito', accountId: null },
      ]);
    });

    it('asigna y quita la cuenta de un medio de pago', async () => {
      await service.setPaymentMethodAccount(1, { cuenta_id: 1 });
      expect(paymentMethodAccountRepository.save).toHaveBeenCalledWith({
        medio_pago_id: 1,
        cuenta: accounts[1],
      });

      await service.setPaymentMethodAccount(1, { cuenta_id: null });
      expect(paymentMethodAccountRepository.delete).toHaveBeenCalledWith({
        medio_pago_id: 1,
      });
    });

    it('no asigna una cuenta desactivada', async () => {
      await expect(
        service.setPaymentMethodAccount(1, { cuenta_id: 3 }),
      ).rejects.toThrow('desactivada');
    });

    it('no desactiva una cuenta que recibe cobros', async () => {
      paymentMethodAccountRepository.count.mockResolvedValueOnce(1);
      await expect(service.updateAccount(1, { activa: false })).rejects.toThrow(
        'Medios de pago',
      );
    });

    it('no renombra la categoría de los cobros automáticos', async () => {
      await expect(
        service.updateCategory(12, { nombre: 'Ventas local' }),
      ).rejects.toThrow('cobros automáticos');
    });
  });
});
