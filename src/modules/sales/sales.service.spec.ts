import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SalesService } from './sales.service';
import { Sales } from './entities/sales.entity';
import { SalesDetails } from './entities/sales-details.entity';
import { SalesExtraCosts } from './entities/sales-extra-costs.entity';
import { SalesExtraCostDetails } from './entities/sales-extra-cost-details.entity';
import { Entities } from '../entities/entities/entities.entity';
import { DocumentType } from '../common/entities/document_type.entity';
import { PaymentMethod } from '../common/entities/payment_method.entity';
import { Products } from '../products/entities/products.entity';
import { ProductMovementDetail } from '../products-movements/entities/product_movement_detail.entity';
import { ProductMovementType } from '../products-movements/entities/product_movement_type.entity';
import { PaymentMethodAccount } from '../finances/entities/payment-method-account.entity';
import { CreditSale } from '../finances/entities/credit-sale.entity';
import { MovementCategory } from '../finances/entities/movement-category.entity';
import { FinancialMovement } from '../finances/entities/financial-movement.entity';
import { CreateSaleDto } from './dto/create-sale.dto';
import { descontarStock } from '../../common/utils/stock.util';

jest.mock('../../common/utils/stock.util', () => ({
  descontarStock: jest.fn(),
}));

const mockDescontarStock = descontarStock as jest.MockedFunction<
  typeof descontarStock
>;

describe('SalesService', () => {
  let service: SalesService;

  const producto = (overrides: Partial<Products> = {}) =>
    ({
      id: 1,
      descripcion: 'Delantal',
      stock: 10,
      deprecado: false,
      ...overrides,
    }) as Products;

  // Datos de referencia que devuelve el manager según la entidad consultada
  let productosPorId: Record<number, Products>;
  let ventaExistente: Sales | null;
  let cuentaDelMedioPago: any;

  const manager = {
    findOne: jest.fn(async (entidad: unknown, opciones: any) => {
      switch (entidad) {
        case Entities:
          return { rut: '11111111-1' };
        case DocumentType:
          return { id: 1, tipo: 'Boleta' };
        case PaymentMethod:
          return { id: 1 };
        case Sales:
          return ventaExistente;
        case PaymentMethodAccount:
          return cuentaDelMedioPago && { cuenta: cuentaDelMedioPago };
        case MovementCategory:
          return { id: 20, nombre: 'Ventas', tipo: 'ingreso' };
        case SalesExtraCosts:
          return { id: opciones.where.id };
        case ProductMovementType:
          return { id: 2, tipo_movimiento: 'venta' };
        case Products:
          return productosPorId[opciones.where.id] ?? null;
        default:
          return null;
      }
    }),
    save: jest.fn(async (entidad: any) => {
      if (entidad instanceof Sales) entidad.id = 50;
      return entidad;
    }),
    insert: jest.fn(),
  };

  const mockDataSource = {
    transaction: jest.fn((cb: (m: typeof manager) => unknown) => cb(manager)),
  };

  const dto = (overrides: Partial<CreateSaleDto> = {}): CreateSaleDto => ({
    tipo_documento: 1,
    documento: 1234,
    cliente: '11111111-1',
    medio_pago: 1,
    monto_neto: 20000,
    monto_imp: 3800,
    costo_neto: 10000,
    costo_imp: 1900,
    productos: [
      {
        articulo: 1,
        cantidad: 2,
        precio_neto: 10000,
        precio_imp: 1900,
        costo_neto: 5000,
        costo_imp: 950,
      },
    ],
    extraCosts: [],
    ...overrides,
  });

  const guardadosDe = (clase: new () => unknown) =>
    manager.save.mock.calls
      .map(([entidad]) => entidad)
      .filter((entidad) => entidad instanceof clase);

  beforeEach(async () => {
    jest.clearAllMocks();
    productosPorId = { 1: producto() };
    ventaExistente = null;
    cuentaDelMedioPago = null;
    mockDescontarStock.mockResolvedValue(true);

    const repositorio = {};
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SalesService,
        ...[
          Sales,
          SalesDetails,
          Entities,
          DocumentType,
          PaymentMethod,
          Products,
          ProductMovementDetail,
          ProductMovementType,
          SalesExtraCosts,
          SalesExtraCostDetails,
        ].map((entidad) => ({
          provide: getRepositoryToken(entidad),
          useValue: repositorio,
        })),
        { provide: DataSource, useValue: mockDataSource },
      ],
    }).compile();

    service = module.get(SalesService);
  });

  describe('createSale', () => {
    it('guarda la venta, su detalle y el movimiento, y descuenta el stock de forma atómica', async () => {
      const venta = await service.createSale(dto());

      expect(mockDataSource.transaction).toHaveBeenCalledTimes(1);
      expect(venta).toEqual({
        serverResponseCode: 201,
        serverResponseMessage: 'Venta creada.',
        data: { id: 50, collectionAccount: null },
      });
      expect(mockDescontarStock).toHaveBeenCalledWith(manager, 1, 2);
      expect(guardadosDe(SalesDetails)).toHaveLength(1);
      const [movimiento] = guardadosDe(ProductMovementDetail) as any[];
      expect(movimiento.cantidad).toBe(2);
      expect(movimiento.id_movimiento).toBe(50);
    });

    it('descuenta el stock una vez por cada línea', async () => {
      productosPorId[2] = producto({ id: 2, descripcion: 'Polera' });
      const base = dto().productos[0];

      await service.createSale(
        dto({
          productos: [
            { ...base, articulo: 1, cantidad: 1 },
            { ...base, articulo: 2, cantidad: 3 },
          ],
        }),
      );

      expect(mockDescontarStock).toHaveBeenCalledTimes(2);
      expect(mockDescontarStock).toHaveBeenNthCalledWith(1, manager, 1, 1);
      expect(mockDescontarStock).toHaveBeenNthCalledWith(2, manager, 2, 3);
    });

    it('lanza BadRequestException (400) cuando no alcanza el stock', async () => {
      mockDescontarStock.mockResolvedValue(false);

      await expect(service.createSale(dto())).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.createSale(dto())).rejects.toThrow(
        /Stock insuficiente para "Delantal"/,
      );
      // El error ocurre dentro de la transacción, que revierte lo ya guardado
      expect(guardadosDe(SalesDetails)).toHaveLength(0);
    });

    it('lanza NotFoundException (404) sin guardar nada cuando el producto no existe', async () => {
      productosPorId = {};

      await expect(service.createSale(dto())).rejects.toThrow(
        new NotFoundException('Producto 1 no encontrado.'),
      );
      expect(manager.save).not.toHaveBeenCalled();
      expect(mockDescontarStock).not.toHaveBeenCalled();
    });

    it('lanza BadRequestException (400) sin guardar nada cuando el producto está deprecado', async () => {
      productosPorId = { 1: producto({ deprecado: true }) };

      await expect(service.createSale(dto())).rejects.toThrow(
        BadRequestException,
      );
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('rechaza una venta con el mismo documento', async () => {
      ventaExistente = { id: 7 } as Sales;

      await expect(service.createSale(dto())).rejects.toThrow(
        new ConflictException('Venta ya existe.'),
      );
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('si el índice único rechaza la venta (carrera), responde 409', async () => {
      const duplicado = Object.assign(new Error('Duplicate entry'), {
        code: 'ER_DUP_ENTRY',
      });
      mockDataSource.transaction.mockImplementationOnce(async () => {
        throw duplicado;
      });

      await expect(service.createSale(dto())).rejects.toThrow(
        new ConflictException('Venta ya existe.'),
      );
    });

    it('registra la venta con el usuario que la crea', async () => {
      await service.createSale(dto(), 4);

      const [venta] = guardadosDe(Sales) as any[];
      expect(venta.usuario).toBe(4);
    });

    it('guarda los costos extra de la venta', async () => {
      await service.createSale(dto({ extraCosts: [{ id: 3, value: 1500 }] }));

      const [costo] = guardadosDe(SalesExtraCostDetails) as any[];
      expect(costo.monto).toBe(1500);
      expect(costo.costo_extra).toEqual({ id: 3 });
    });
  });

  describe('CreateSaleDto', () => {
    const errores = async (body: unknown) => {
      const instancia = plainToInstance(CreateSaleDto, body);
      const resultado = await validate(instancia, {
        whitelist: true,
        forbidNonWhitelisted: true,
      });
      return JSON.stringify(resultado);
    };

    it('acepta una venta válida', async () => {
      expect(await errores(dto())).toBe('[]');
    });

    it('rechaza una cantidad negativa o cero', async () => {
      const base = dto().productos[0];
      expect(
        await errores(dto({ productos: [{ ...base, cantidad: -5 }] })),
      ).toContain('La cantidad debe ser al menos 1');
      expect(
        await errores(dto({ productos: [{ ...base, cantidad: 0 }] })),
      ).toContain('La cantidad debe ser al menos 1');
    });

    it('rechaza una cantidad con decimales', async () => {
      const base = dto().productos[0];
      expect(
        await errores(dto({ productos: [{ ...base, cantidad: 1.5 }] })),
      ).toContain('La cantidad debe ser un número entero');
    });

    it('rechaza precios negativos', async () => {
      const base = dto().productos[0];
      expect(
        await errores(dto({ productos: [{ ...base, precio_neto: -100 }] })),
      ).toContain('El precio neto no puede ser negativo');
    });

    it('rechaza una venta sin productos', async () => {
      expect(await errores(dto({ productos: [] }))).toContain(
        'La venta debe tener al menos un producto',
      );
    });
  });

  describe('cobro automático en Finanzas', () => {
    const efectivo = (cambios = {}) => ({
      id: 3,
      nombre: 'Efectivo',
      activa: true,
      fecha_saldo_inicial: '2020-01-01',
      ...cambios,
    });

    it('registra el ingreso por el total en la cuenta del medio de pago', async () => {
      cuentaDelMedioPago = efectivo();

      const res = await service.createSale(dto(), 4);

      expect(res.data).toEqual({ id: 50, collectionAccount: 'Efectivo' });
      expect(guardadosDe(FinancialMovement)).toEqual([
        expect.objectContaining({
          tipo: 'ingreso',
          monto: 23800,
          cuenta: cuentaDelMedioPago,
          categoria: expect.objectContaining({ nombre: 'Ventas' }),
          descripcion: 'Venta #50 (Boleta 1234)',
          usuario: 4,
          venta_id: 50,
        }),
      ]);
    });

    it('pendiente de pago: guarda la venta sin cobro y la deja por cobrar', async () => {
      cuentaDelMedioPago = efectivo();

      const res = await service.createSale(dto({ pendiente_pago: true }));

      expect(res.data).toEqual({ id: 50, collectionAccount: null });
      expect(guardadosDe(FinancialMovement)).toHaveLength(0);
      expect(manager.insert).toHaveBeenCalledWith(CreditSale, {
        venta_id: 50,
      });
    });

    it('usa el día de Chile aunque en UTC ya sea el siguiente', async () => {
      cuentaDelMedioPago = efectivo();
      jest
        .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
        .setSystemTime(new Date('2026-12-22T01:16:00Z'));
      try {
        await service.createSale(dto());
      } finally {
        jest.useRealTimers();
      }
      const [cobro] = guardadosDe(FinancialMovement) as FinancialMovement[];
      expect(cobro.fecha).toBe('2026-12-21');
    });

    it.each([
      ['el medio de pago no tiene cuenta', null],
      ['la cuenta está desactivada', efectivo({ activa: false })],
      [
        'la cuenta parte después de la venta',
        efectivo({ fecha_saldo_inicial: '2999-01-01' }),
      ],
    ])('guarda la venta sin cobro si %s', async (_, cuenta) => {
      cuentaDelMedioPago = cuenta;

      const res = await service.createSale(dto());

      expect(res.data).toEqual({ id: 50, collectionAccount: null });
      expect(guardadosDe(FinancialMovement)).toHaveLength(0);
    });
  });
});
