import { Test, TestingModule } from '@nestjs/testing';
import { ProductsService } from './products.service';
import { Repository } from 'typeorm';
import { Products } from './entities/products.entity';
import { Notification } from '../notifications/entities/notification.entity';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotificationsService } from '../notifications/notifications.service';
import { MercadoLibreService } from '../mercado-libre/mercado-libre.service';
import { SincronizacionVentasMlService } from '../mercado-libre/sincronizacion-ventas-ml.service';
import { GoogleLoggingService } from 'src/common/services/google-logging.service';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { WoocommerceService } from '../woocommerce/woocommerce.service';
import { Sales } from '../sales/entities/sales.entity';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';

describe('ProductsService', () => {
  let service: ProductsService;
  let _productsRepository: Repository<Products>;
  let _notificationRepository: Repository<Notification>;
  let _notificationsService: NotificationsService;
  let _mercadoLibreService: MercadoLibreService;
  let _woocomerceService: WoocommerceService;
  let _googleLoggingService: GoogleLoggingService;

  const mockProduct: Products = {
    id: 1,
    cod_interno: 'PROD001',
    cod_barras: '1234567890123',
    descripcion: 'Producto de prueba',
    costo_neto: 1000,
    costo_imp: 190,
    venta_neto: 1500,
    venta_imp: 285,
    stock: 10,
    stock_critico: 5,
    activo: true,
    publicado: false,
    enlace_ml: null,
    id_ml: null,
    id_variante_ml: null,
    publicado_ps: false,
    enlace_ps: null,
    id_ps: null,
    deprecado: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    last_cont: new Date(),
  };

  // Helper para clonar un producto y asegurar el tipo
  function cloneProduct(overrides: Partial<Products> = {}): Products {
    return { ...mockProduct, ...overrides };
  }

  const mockProductsRepository: any = {
    find: jest.fn(async (): Promise<Products[]> => []),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    createQueryBuilder: jest.fn(() => ({
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      getManyAndCount: jest
        .fn()
        .mockImplementation(async () => [[cloneProduct()], 1]),
    })),
  };

  const mockNotificationRepository: any = {
    save: jest.fn(),
  };

  // proyectarLlegadaBoleta() hace dos consultas con el mismo query builder:
  // Primero MAX(documento) y despues el agregado de boletas del ultimo año
  // (MIN/MAX/COUNT de fecha). El mock distingue cual resolvio segun la
  // columna que se selecciona en el primer select
  let ventasMaxDocumento: any[] = [{ lastDocument: 342 }];
  let ventasVentana: any[] = [];

  const mockSalesRepository: any = {
    createQueryBuilder: jest.fn(() => {
      const seleccion: string[] = [];
      const qb: any = {};
      qb.select = jest.fn((expresion: string) => {
        seleccion.push(expresion);
        return qb;
      });
      qb.addSelect = jest.fn((expresion: string) => {
        seleccion.push(expresion);
        return qb;
      });
      qb.where = jest.fn().mockReturnValue(qb);
      qb.andWhere = jest.fn().mockReturnValue(qb);
      qb.getRawMany = jest.fn(async () =>
        seleccion.some((expresion) => expresion.includes('documento'))
          ? ventasMaxDocumento
          : ventasVentana,
      );
      return qb;
    }),
  };

  const mockNotificationsService: any = {
    deleteAllNotifications: jest.fn().mockImplementation(async () => undefined),
    deleteReadedNotifications: jest
      .fn()
      .mockImplementation(async () => undefined),
  };

  const mockSincronizacionVentasMlService: any = {
    syncSales: jest.fn().mockImplementation(async () => ({ nuevas: 0 })),
  };

  const mockMercadoLibreService: any = {
    listProducts: jest.fn().mockImplementation(async () => undefined),
  };

  const mockGoogleLoggingService: any = {
    log: jest.fn().mockImplementation(async () => undefined),
  };

  const mockWoocommerceService: any = {
    syncForNotifications: jest
      .fn()
      .mockImplementation(async () => ({ processedPages: 1 })),
    revisarStocksDesdeBaseDeDatos: jest.fn().mockImplementation(async () => ({
      productosBD: 0,
      productosWoo: 0,
      stockActualizado: 0,
      sinGestionDeStock: 0,
      publicacionesFaltantes: 0,
    })),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProductsService,
        {
          provide: getRepositoryToken(Products),
          useValue: mockProductsRepository as any,
        },
        {
          provide: getRepositoryToken(Notification),
          useValue: mockNotificationRepository,
        },
        {
          provide: getRepositoryToken(Sales),
          useValue: mockSalesRepository,
        },
        {
          provide: NotificationsService,
          useValue: mockNotificationsService,
        },
        {
          provide: MercadoLibreService,
          useValue: mockMercadoLibreService,
        },
        {
          provide: SincronizacionVentasMlService,
          useValue: mockSincronizacionVentasMlService,
        },
        {
          provide: GoogleLoggingService,
          useValue: mockGoogleLoggingService,
        },
        {
          provide: WoocommerceService,
          useValue: mockWoocommerceService,
        },
      ],
    }).compile();

    service = module.get<ProductsService>(ProductsService);
    _productsRepository = module.get<Repository<Products>>(
      getRepositoryToken(Products),
    );
    _notificationRepository = module.get<Repository<Notification>>(
      getRepositoryToken(Notification),
    );
    _notificationsService =
      module.get<NotificationsService>(NotificationsService);
    _mercadoLibreService = module.get<MercadoLibreService>(MercadoLibreService);
    _woocomerceService = module.get<WoocommerceService>(WoocommerceService);
    _googleLoggingService =
      module.get<GoogleLoggingService>(GoogleLoggingService);

    // Estado base de la proyeccion de boleta para cada prueba
    ventasMaxDocumento = [{ lastDocument: 342 }];
    ventasVentana = [];
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getAllProducts', () => {
    it('should return paginated products', async () => {
      const getProductsDto = {
        page: 1,
        sort: 'ASC' as const,
        order: 'id',
        stock: 'false',
        active: 'false',
        includeDeprecated: 'false',
        param: '',
        all: 'false',
      };

      const result = await service.getAllProducts(getProductsDto);

      expect(result.serverResponseCode).toBe(200);
      expect(result.data.products).toEqual([mockProduct]);
      expect(result.data.count).toBe(1);
      expect(mockGoogleLoggingService.log).toHaveBeenCalled();
    });

    it('ignora un order fuera de la lista blanca (no llega al SQL)', async () => {
      const qb = {
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        getManyAndCount: jest
          .fn()
          .mockImplementation(async () => [[mockProduct], 1]),
      };
      mockProductsRepository.createQueryBuilder.mockReturnValue(qb);

      await service.getAllProducts({
        page: 1,
        sort: 'ASC',
        order: 'id, (SELECT SLEEP(5))',
      } as any);
      expect(qb.orderBy).not.toHaveBeenCalled();

      await service.getAllProducts({
        page: 1,
        sort: 'desc' as any,
        order: 'descripcion',
      } as any);
      expect(qb.orderBy).toHaveBeenCalledWith('product.descripcion', 'DESC');
    });

    it('should filter by stock when stock is true', async () => {
      const mockQueryBuilder = {
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        getManyAndCount: jest
          .fn()
          .mockImplementation(async () => [[mockProduct], 1]),
      };

      mockProductsRepository.createQueryBuilder.mockReturnValue(
        mockQueryBuilder,
      );

      const getProductsDto = {
        page: 1,
        sort: 'ASC' as const,
        order: 'id',
        stock: 'true',
        active: 'false',
        includeDeprecated: 'false',
        param: '',
        all: 'false',
      };

      await service.getAllProducts(getProductsDto);

      expect(mockQueryBuilder.andWhere).toHaveBeenCalled();
    });

    it('should exclude deprecated products by default', async () => {
      const mockQueryBuilder = {
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        getManyAndCount: jest
          .fn()
          .mockImplementation(async () => [[mockProduct], 1]),
      };

      mockProductsRepository.createQueryBuilder.mockReturnValue(
        mockQueryBuilder,
      );

      const getProductsDto = {
        page: 1,
        sort: 'ASC' as const,
        order: 'id',
        stock: 'false',
        active: 'false',
        includeDeprecated: 'false',
        param: '',
        all: 'false',
      };

      await service.getAllProducts(getProductsDto);

      expect(mockQueryBuilder.andWhere).toHaveBeenCalled();
    });
  });

  describe('getOneProduct', () => {
    it('should return a product by id', async () => {
      mockProductsRepository.findOne.mockResolvedValue(mockProduct);

      const result = await service.getOneProduct(1);

      expect(result.serverResponseCode).toBe(200);
      expect(result.data).toEqual(mockProduct);
      expect(mockProductsRepository.findOne).toHaveBeenCalledWith({
        where: { id: 1 },
      });
    });

    it('should throw NotFoundException when product does not exist', async () => {
      mockProductsRepository.findOne.mockResolvedValue(null);
      mockProductsRepository.find.mockResolvedValue([] as Products[]);

      await expect(service.getOneProduct(999)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('createProduct', () => {
    const createProductDto: CreateProductDto = {
      cod_interno: 'PROD002',
      cod_barras: undefined,
      descripcion: 'Nuevo producto',
      costo_neto: 2000,
      costo_imp: 380,
      venta_neto: 3000,
      venta_imp: 570,
      stock_critico: 3,
      publicado: false,
      enlace_ml: undefined,
      id_ml: undefined,
      id_variante_ml: undefined,
      publicado_ps: false,
      id_ps: undefined,
      enlace_ps: undefined,
      deprecado: false,
    };

    it('should create a product without barcode', async () => {
      mockProductsRepository.findOne.mockResolvedValue(null);
      mockProductsRepository.find.mockResolvedValue([] as Products[]);
      const newProduct = { ...mockProduct, id: 2, cod_barras: '' };
      mockProductsRepository.create.mockReturnValue(newProduct);
      mockProductsRepository.save.mockResolvedValue({
        ...newProduct,
        cod_barras: '50002',
      });

      const result = await service.createProduct(createProductDto);

      expect(result.serverResponseCode).toBe(201);
      expect(mockProductsRepository.create).toHaveBeenCalledWith(
        createProductDto,
      );
      expect(mockProductsRepository.save).toHaveBeenCalled();
      expect(mockGoogleLoggingService.log).toHaveBeenCalled();
    });

    it('should create a product with barcode', async () => {
      mockProductsRepository.findOne.mockResolvedValue(null);
      const createDtoWithBarcode = {
        ...createProductDto,
        cod_barras: '9876543210123',
      };
      const newProduct = {
        ...mockProduct,
        id: 3,
        cod_barras: '9876543210123',
      };
      mockProductsRepository.create.mockReturnValue(newProduct);
      mockProductsRepository.save.mockResolvedValue(newProduct);

      const result = await service.createProduct(createDtoWithBarcode);

      expect(result.serverResponseCode).toBe(201);
      expect(mockProductsRepository.save).toHaveBeenCalledTimes(1);
    });

    it('should return error when product already exists', async () => {
      mockProductsRepository.findOne.mockResolvedValue(mockProduct);
      mockProductsRepository.find.mockResolvedValue([
        mockProduct,
      ] as Products[]);

      await expect(service.createProduct(createProductDto)).rejects.toThrow(
        new BadRequestException(
          'Ya existe un producto con ese código interno o código de barras.',
        ),
      );
    });
  });

  describe('updateProduct', () => {
    const updateProductDto: UpdateProductDto = {
      id: 1,
      cod_interno: 'PROD001',
      cod_barras: undefined,
      descripcion: 'Producto actualizado',
      costo_neto: 1200,
      costo_imp: 228,
      venta_neto: 1800,
      venta_imp: 342,
      stock_critico: 5,
      activo: true,
      publicado: false,
      enlace_ml: undefined,
      id_ml: undefined,
      id_variante_ml: undefined,
      publicado_ps: false,
      id_ps: undefined,
      enlace_ps: undefined,
      deprecado: false,
      updatedAt: undefined,
    };

    it('should update a product', async () => {
      mockProductsRepository.findOne
        .mockResolvedValueOnce(mockProduct)
        .mockResolvedValueOnce(null);
      mockProductsRepository.update.mockResolvedValue({ affected: 1 });

      const result = await service.updateProduct(updateProductDto);

      expect(result.serverResponseCode).toBe(200);
      expect(mockProductsRepository.update).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          id: 1,
          updatedAt: expect.any(Date),
        }),
      );
      expect(mockGoogleLoggingService.log).toHaveBeenCalled();
    });

    it('should throw NotFoundException when product does not exist', async () => {
      mockProductsRepository.findOne.mockResolvedValue(null);

      await expect(service.updateProduct(updateProductDto)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should return error when updating to existing product code', async () => {
      const existingProduct = { ...mockProduct, id: 2 };
      mockProductsRepository.findOne.mockResolvedValueOnce(mockProduct);
      mockProductsRepository.find.mockResolvedValueOnce([
        cloneProduct(existingProduct),
      ]);

      await expect(service.updateProduct(updateProductDto)).rejects.toThrow(
        new BadRequestException(
          'Ya existe un producto con ese código interno o código de barras.',
        ),
      );
    });

    it('should generate barcode when empty', async () => {
      const updateDtoWithoutBarcode = {
        ...updateProductDto,
        cod_barras: '',
      };

      mockProductsRepository.findOne.mockResolvedValueOnce(mockProduct);
      mockProductsRepository.update.mockResolvedValue({ affected: 1 });

      await service.updateProduct(updateDtoWithoutBarcode);

      expect(mockProductsRepository.update).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          cod_barras: '50001',
        }),
      );
    });

    it('should set empty strings to null for marketplace fields', async () => {
      const updateDtoWithEmptyFields = {
        ...updateProductDto,
        enlace_ml: '',
        id_ml: '',
        id_variante_ml: '',
        enlace_ps: '',
        id_ps: '',
      };

      mockProductsRepository.findOne.mockResolvedValueOnce(mockProduct);
      mockProductsRepository.update.mockResolvedValue({ affected: 1 });

      await service.updateProduct(updateDtoWithEmptyFields);

      expect(mockProductsRepository.update).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          enlace_ml: null,
          id_ml: null,
          id_variante_ml: null,
          enlace_ps: null,
          id_ps: null,
        }),
      );
    });
  });

  describe('setInactive', () => {
    it('si la revisión de Mercado Libre falla, igual revisa los stocks de WooCommerce', async () => {
      mockProductsRepository.find.mockResolvedValue([]);
      mockMercadoLibreService.listProducts.mockRejectedValueOnce(
        new Error('ML caído'),
      );

      const result = await service.setInactive(false, true);

      expect(result.serverResponseCode).toBe(200);
      expect(
        mockWoocommerceService.revisarStocksDesdeBaseDeDatos,
      ).toHaveBeenCalled();
      expect(mockSincronizacionVentasMlService.syncSales).toHaveBeenCalled();
      expect(mockGoogleLoggingService.log).toHaveBeenCalledWith(
        'Error revisando los productos de Mercado Libre al validar artículos inactivos',
        { error: 'ML caído' },
        'WARNING',
        'setInactive',
        'products',
      );
    });

    it('should set products with stock 0 to inactive', async () => {
      const productsWithoutStock = [
        { ...mockProduct, stock: 0, activo: true },
        { ...mockProduct, id: 2, stock: 0, activo: true },
      ];

      mockProductsRepository.find.mockResolvedValue(
        productsWithoutStock.map((p) => cloneProduct(p)),
      );
      mockProductsRepository.save.mockResolvedValue(
        productsWithoutStock.map((p) => cloneProduct(p)),
      );
      mockNotificationRepository.save.mockResolvedValue({});

      const result = await service.setInactive(false);

      expect(result.serverResponseCode).toBe(200);
      expect(
        mockNotificationsService.deleteReadedNotifications,
      ).toHaveBeenCalled();
      expect(mockMercadoLibreService.listProducts).toHaveBeenCalled();
      // update() acotado: solo `activo`, y solo si el stock sigue en 0
      const [criterio, cambios] = mockProductsRepository.update.mock.calls[0];
      expect(criterio.id.value).toEqual([1, 2]);
      expect(criterio.stock).toBe(0);
      expect(cambios).toEqual({ activo: false });
      expect(mockProductsRepository.save).not.toHaveBeenCalled();
      expect(mockGoogleLoggingService.log).toHaveBeenCalled();
    });

    it('debe revisar los stocks hacia WooCommerce dentro del job', async () => {
      mockProductsRepository.find.mockResolvedValue([] as Products[]);

      await service.setInactive(false);

      expect(
        _woocomerceService.revisarStocksDesdeBaseDeDatos,
      ).toHaveBeenCalledTimes(1);
    });

    it('should delete all notifications when clearNotifications is true', async () => {
      mockProductsRepository.find.mockResolvedValue([] as Products[]);

      await service.setInactive(true);

      expect(
        mockNotificationsService.deleteAllNotifications,
      ).toHaveBeenCalled();
    });

    it('should return 200 when no inactive products found', async () => {
      mockProductsRepository.find.mockResolvedValue([] as Products[]);

      const result = await service.setInactive(false);

      expect(result.serverResponseCode).toBe(200);
      expect(result.serverResponseMessage).toBe(
        'Productos inactivos procesados',
      );
      expect(mockProductsRepository.save).not.toHaveBeenCalled();
      expect(mockProductsRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('createNotificationNoPublicado', () => {
    it('debe ejecutar la sincronizacion de WooCommerce antes de crear la notificación', async () => {
      jest
        .spyOn(service, 'setProductsAsActive')
        .mockResolvedValue({ serverResponseCode: 200 } as any);
      mockProductsRepository.find.mockResolvedValueOnce([
        cloneProduct(),
      ] as Products[]);
      mockNotificationRepository.save.mockResolvedValue({});

      const result = await service.createNotificationNoPublicado();

      expect(_woocomerceService.syncForNotifications).toHaveBeenCalled();
      expect(mockNotificationRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Producto no publicado' }),
      );
      expect(result.serverResponseCode).toBe(200);
    });
  });

  describe('getInventoryResume', () => {
    it('should calculate inventory resume correctly', async () => {
      const products = [
        {
          ...mockProduct,
          stock: 10,
          costo_neto: 1000,
          costo_imp: 190,
          venta_neto: 1500,
          venta_imp: 285,
        },
        {
          ...mockProduct,
          id: 2,
          stock: 5,
          costo_neto: 2000,
          costo_imp: 380,
          venta_neto: 3000,
          venta_imp: 570,
        },
      ];

      mockProductsRepository.find.mockResolvedValue(
        products.map((p) => cloneProduct(p)) as Products[],
      );

      const result = await service.getInventoryResume();

      expect(result.serverResponseCode).toBe(200);
      expect(result.data.totalUnits).toBe(15);
      expect(result.data.totalCost).toBe(10 * 1190 + 5 * 2380);
      expect(result.data.totalSale).toBe(10 * 1785 + 5 * 3570);
      expect(result.data.totalProfit).toBe(10 * 595 + 5 * 1190);
      expect(mockGoogleLoggingService.log).toHaveBeenCalled();
    });

    it('should exclude deprecated products from inventory', async () => {
      mockProductsRepository.find.mockResolvedValue([] as Products[]);

      const _result = await service.getInventoryResume();

      expect(mockProductsRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ deprecado: false }),
        }),
      );
    });

    // ─── Proyeccion de la boleta 1000 ────────────────────────────────────────

    const queryBuilders = () =>
      mockSalesRepository.createQueryBuilder.mock.results.map(
        (r: any) => r.value,
      );

    it('incluye la proyeccion de boleta en la respuesta', async () => {
      mockProductsRepository.find.mockResolvedValue([] as Products[]);

      const result = await service.getInventoryResume();

      expect(result.data.boleta).toBeDefined();
      expect(result.data.boleta.target).toBe(1000);
    });

    it('calcula dias restantes como el promedio por las boletas faltantes', async () => {
      mockProductsRepository.find.mockResolvedValue([] as Products[]);
      // 3 boletas en el ultimo año: de la primera a la ultima pasan 20 dias
      ventasVentana = [
        { primera: '2026-01-01', ultima: '2026-01-21', total: 3 },
      ];

      const result = await service.getInventoryResume();
      const boleta = result.data.boleta;

      // 1000 - 342 = 658 boletas faltantes
      expect(boleta.current).toBe(342);
      expect(boleta.remaining).toBe(658);
      // (21 ene - 1 ene) = 20 dias, en 2 saltos => 10 dias por boleta
      expect(boleta.avgDaysBetween).toBeCloseTo(10, 5);
      expect(boleta.daysRemaining).toBeCloseTo(6580, 5);

      const esperada = Date.now() + 6580 * 86400000;
      expect(
        Math.abs(new Date(boleta.estimatedDate!).getTime() - esperada),
      ).toBeLessThan(1000);
    });

    it('marca alcanzada la boleta cuando ya llego al objetivo', async () => {
      mockProductsRepository.find.mockResolvedValue([] as Products[]);
      ventasMaxDocumento = [{ lastDocument: 1000 }];

      const result = await service.getInventoryResume();
      const boleta = result.data.boleta;

      expect(boleta.current).toBe(1000);
      expect(boleta.remaining).toBe(0);
      expect(boleta.reached).toBe(true);
      expect(boleta.daysRemaining).toBe(0);
      // Se estima para hoy, porque no hay nada que esperar
      expect(boleta.estimatedDate).not.toBeNull();
    });

    it('no estima fecha cuando no hay suficientes boletas para promediar', async () => {
      mockProductsRepository.find.mockResolvedValue([] as Products[]);
      ventasVentana = [
        { primera: '2026-01-01', ultima: '2026-01-01', total: 1 },
      ];

      const result = await service.getInventoryResume();
      const boleta = result.data.boleta;

      expect(boleta.reached).toBe(false);
      expect(boleta.avgDaysBetween).toBeNull();
      expect(boleta.daysRemaining).toBeNull();
      expect(boleta.estimatedDate).toBeNull();
    });

    it('no estima fecha cuando no se emitio ninguna boleta', async () => {
      mockProductsRepository.find.mockResolvedValue([] as Products[]);
      ventasMaxDocumento = [];
      ventasVentana = [];

      const result = await service.getInventoryResume();
      const boleta = result.data.boleta;

      expect(boleta.current).toBe(0);
      expect(boleta.remaining).toBe(1000);
      expect(boleta.estimatedDate).toBeNull();
    });

    it('filtra las boletas electronicas del ultimo año con agregados SQL', async () => {
      mockProductsRepository.find.mockResolvedValue([] as Products[]);

      await service.getInventoryResume();

      const [consultaMax, consultaVentana] = queryBuilders();

      // 39 es el id del tipo de documento de boleta electronica
      expect(consultaMax.where).toHaveBeenCalledWith(
        'sales.tipo_documento = :tipo',
        { tipo: 39 },
      );
      expect(consultaVentana.where).toHaveBeenCalledWith(
        'sales.tipo_documento = :tipo',
        { tipo: 39 },
      );
      // La ventana es de 365 dias hacia atras
      expect(consultaVentana.andWhere).toHaveBeenCalledTimes(1);
      const [clause, params] = consultaVentana.andWhere.mock.calls[0];
      expect(clause).toBe('sales.fecha >= :desde');
      expect(
        Math.abs(params.desde.getTime() - (Date.now() - 365 * 86400000)),
      ).toBeLessThan(5000);
      // Trae primera, ultima y total en una sola fila (sin LIMIT de muestra)
      expect(consultaVentana.select).toHaveBeenCalledWith(
        'MIN(sales.fecha)',
        'primera',
      );
      expect(consultaVentana.addSelect).toHaveBeenCalledWith(
        'MAX(sales.fecha)',
        'ultima',
      );
      expect(consultaVentana.addSelect).toHaveBeenCalledWith(
        'COUNT(*)',
        'total',
      );
      expect(consultaVentana.limit).toBeUndefined();
      // La primera consulta trae el maximo, no las fechas
      expect(consultaMax.select).toHaveBeenCalledWith(
        'MAX(sales.documento)',
        'lastDocument',
      );
    });

    it('no estima fecha si las boletas emitidas quedan fuera del ultimo año', async () => {
      mockProductsRepository.find.mockResolvedValue([] as Products[]);
      // El historial tiene boletas (500 emitidas), pero dentro de la ventana
      // de 365 dias no cayo ninguna
      ventasMaxDocumento = [{ lastDocument: 500 }];
      ventasVentana = [];

      const result = await service.getInventoryResume();
      const boleta = result.data.boleta;

      expect(boleta.current).toBe(500);
      expect(boleta.reached).toBe(false);
      expect(boleta.avgDaysBetween).toBeNull();
      expect(boleta.daysRemaining).toBeNull();
      expect(boleta.estimatedDate).toBeNull();
    });
  });

  describe('setProductsAsActive', () => {
    it('should set products as active when they have stock', async () => {
      const inactiveProducts = [
        { ...mockProduct, stock: 10, activo: false },
        { ...mockProduct, id: 2, stock: 5, activo: false },
      ];

      mockProductsRepository.save.mockResolvedValue(
        inactiveProducts.map((p) => cloneProduct(p)),
      );
      mockNotificationRepository.save.mockResolvedValue({});

      const result = await service.setProductsAsActive(inactiveProducts);

      expect(result.serverResponseCode).toBe(200);
      const [criterio, cambios] = mockProductsRepository.update.mock.calls[0];
      expect(criterio.id.value).toEqual([1, 2]);
      expect(cambios).toEqual({ activo: true });
      expect(mockGoogleLoggingService.log).toHaveBeenCalled();
    });

    it('should return message when no products to activate', async () => {
      const result = await service.setProductsAsActive([]);

      expect(result.serverResponseCode).toBe(200);
      expect(result.serverResponseMessage).toBe(
        'No hay productos para activar.',
      );
    });

    it('should not activate products without stock', async () => {
      const products = [
        { ...mockProduct, stock: 0, activo: false },
        { ...mockProduct, id: 2, stock: 10, activo: false },
      ];

      mockProductsRepository.save.mockResolvedValue([
        cloneProduct(products[1]),
      ]);

      await service.setProductsAsActive(products);

      const [criterio] = mockProductsRepository.update.mock.calls[0];
      expect(criterio.id.value).toEqual([2]);
    });

    it('should not activate deprecated products', async () => {
      const products = [
        { ...mockProduct, stock: 10, activo: false, deprecado: true },
        { ...mockProduct, id: 2, stock: 10, activo: false, deprecado: false },
      ];

      mockProductsRepository.save.mockResolvedValue([
        cloneProduct(products[1]),
      ]);

      await service.setProductsAsActive(products);

      const [criterio] = mockProductsRepository.update.mock.calls[0];
      expect(criterio.id.value).toEqual([2]);
    });
  });
});
