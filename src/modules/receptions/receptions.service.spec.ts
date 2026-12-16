import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ReceptionsService } from './receptions.service';
import { Reception } from './entities/reception.entity';
import { ReceptionDetails } from './entities/reception-details.entity';
import { Entities } from '../entities/entities/entities.entity';
import { DocumentType } from '../common/entities/document_type.entity';
import { Products } from '../products/entities/products.entity';
import { ProductMovementDetail } from '../products-movements/entities/product_movement_detail.entity';
import { ProductMovementType } from '../products-movements/entities/product_movement_type.entity';
import { CreateReceptionDto } from './dto/create-reception.dto';
import { sumarStock } from '../../common/utils/stock.util';

jest.mock('../../common/utils/stock.util', () => ({
  sumarStock: jest.fn(),
}));

const mockSumarStock = sumarStock as jest.MockedFunction<typeof sumarStock>;

describe('ReceptionsService', () => {
  let service: ReceptionsService;
  let productosPorId: Record<number, Partial<Products>>;

  const manager = {
    findOne: jest.fn(async (entidad: unknown, opciones: any) => {
      switch (entidad) {
        case Entities:
          return { rut: '76000000-K' };
        case DocumentType:
          return { id: 2 };
        case ProductMovementType:
          return { id: 3, tipo_movimiento: 'recepcion' };
        case Products:
          return productosPorId[opciones.where.id] ?? null;
        default:
          return null;
      }
    }),
    save: jest.fn(async (entidad: any) => {
      if (entidad instanceof Reception) entidad.id = 80;
      return entidad;
    }),
  };

  const mockDataSource = {
    transaction: jest.fn((cb: (m: typeof manager) => unknown) => cb(manager)),
  };

  const dto = (
    overrides: Partial<CreateReceptionDto> = {},
  ): CreateReceptionDto => ({
    rut: '76000000-K',
    totalUnidades: 5,
    totalCostoNeto: 5000,
    totalCostoImp: 950,
    documento: 999,
    tipoDocumento: 2,
    medioDePagoId: 1,
    products: [{ id: 1, unidades: 5, costo_neto: 1000, costo_imp: 190 }],
    ...overrides,
  });

  const guardadosDe = (clase: new () => unknown) =>
    manager.save.mock.calls
      .map(([entidad]) => entidad)
      .filter((entidad) => entidad instanceof clase);

  beforeEach(async () => {
    jest.clearAllMocks();
    productosPorId = { 1: { id: 1, stock: 3 } };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReceptionsService,
        ...[
          Reception,
          ReceptionDetails,
          Entities,
          DocumentType,
          ProductMovementType,
          Products,
          ProductMovementDetail,
        ].map((entidad) => ({
          provide: getRepositoryToken(entidad),
          useValue: {},
        })),
        { provide: DataSource, useValue: mockDataSource },
      ],
    }).compile();

    service = module.get(ReceptionsService);
  });

  describe('createReception', () => {
    it('guarda la recepción, su detalle y el movimiento, y suma el stock de forma atómica', async () => {
      const result = await service.createReception(dto());

      expect(result).toEqual({
        serverResponseCode: 201,
        serverResponseMessage: 'Recepción creada.',
        data: { id: 80 },
      });
      expect(mockDataSource.transaction).toHaveBeenCalledTimes(1);
      expect(mockSumarStock).toHaveBeenCalledWith(manager, 1, 5);
      expect(guardadosDe(ReceptionDetails)).toHaveLength(1);
      const [movimiento] = guardadosDe(ProductMovementDetail) as any[];
      expect(movimiento.cantidad).toBe(5);
      expect(movimiento.id_movimiento).toBe(80);
    });

    it('lanza NotFoundException (404) sin guardar nada cuando un producto no existe', async () => {
      productosPorId = {};

      await expect(service.createReception(dto())).rejects.toThrow(
        new NotFoundException('Producto 1 no encontrado.'),
      );
      expect(manager.save).not.toHaveBeenCalled();
      expect(mockSumarStock).not.toHaveBeenCalled();
    });
  });

  describe('CreateReceptionDto', () => {
    const errores = async (body: unknown) =>
      JSON.stringify(
        await validate(plainToInstance(CreateReceptionDto, body), {
          whitelist: true,
          forbidNonWhitelisted: true,
        }),
      );

    it('acepta una recepción válida', async () => {
      expect(await errores(dto())).toBe('[]');
    });

    it('rechaza unidades negativas o cero', async () => {
      const base = dto().products[0];
      expect(
        await errores(dto({ products: [{ ...base, unidades: -2 }] })),
      ).toContain('Las unidades deben ser al menos 1');
    });

    it('rechaza una recepción sin productos', async () => {
      expect(await errores(dto({ products: [] }))).toContain(
        'La recepción debe tener al menos un producto',
      );
    });
  });
});
