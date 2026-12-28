import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { HttpService } from '@nestjs/axios';
import { of, throwError } from 'rxjs';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { MercadoLibreService } from './mercado-libre.service';
import { PublicacionMl } from './mercado-libre.types';
import { VentasMlService } from './ventas-ml.service';
import { SincronizacionVentasMlService } from './sincronizacion-ventas-ml.service';
import { MercadoLibreAuthService } from './mercado-libre-auth.service';
import { ProductSyncService } from './product-sync.service';
import { TelegramService } from '../settings/telegram.service';
import { Products } from '../products/entities/products.entity';
import { Notification } from '../notifications/entities/notification.entity';
import { GoogleLoggingService } from '../../common/services/google-logging.service';
import { VentaMl } from './entities/venta-ml.entity';
import { DetalleVentaMl } from './entities/detalle-venta-ml.entity';
import { Sales } from '../sales/entities/sales.entity';
import { SalesDetails } from '../sales/entities/sales-details.entity';
import { SalesExtraCosts } from '../sales/entities/sales-extra-costs.entity';
import { FinancialMovement } from '../finances/entities/financial-movement.entity';
import { SalesExtraCostDetails } from '../sales/entities/sales-extra-cost-details.entity';
import { Entities } from '../entities/entities/entities.entity';
import { DocumentType } from '../common/entities/document_type.entity';
import { PaymentMethod } from '../common/entities/payment_method.entity';
import { ProductMovementDetail } from '../products-movements/entities/product_movement_detail.entity';
import { ProductMovementType } from '../products-movements/entities/product_movement_type.entity';

/** Repositorio mock genérico para entidades no usadas por los tests. */
const createMockRepository = () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findAndCount: jest.fn(),
  save: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
  remove: jest.fn(),
  count: jest.fn(),
  insert: jest.fn(),
  clear: jest.fn(),
  createQueryBuilder: jest.fn(),
});

describe('MercadoLibreService', () => {
  let service: MercadoLibreService;
  let httpService: HttpService;
  let mercadoLibreAuthService: MercadoLibreAuthService;
  let productSyncService: ProductSyncService;
  let _productsRepository: Repository<Products>;
  let notificationRepository: Repository<Notification>;
  let googleLoggingService: GoogleLoggingService;

  const mockHttpService = {
    get: jest.fn(),
    post: jest.fn(),
  };

  const mockAuthService = {
    getAuthToken: jest.fn(),
  };

  const mockProductSyncService = {
    validateAndSyncProduct: jest.fn(),
    validateStockAndPrice: jest.fn(),
    createProductNotification: jest.fn(),
    validarPublicacionesActivas: jest.fn(),
  };

  const mockProductsRepository = {
    find: jest.fn(),
    findOne: jest.fn(),
    save: jest.fn(),
  };

  const mockNotificationRepository = {
    save: jest.fn(),
  };

  const mockGoogleLoggingService = {
    log: jest.fn().mockResolvedValue(undefined),
  };

  const mockTelegramService = {
    sendNotification: jest.fn().mockResolvedValue(true),
  };

  // Se nombra para poder inspeccionar las condiciones del filtro de paquete
  const mockVentaMlRepository = createMockRepository();
  let moduleRef: TestingModule;
  let ventasMlService: VentasMlService;
  let sincronizacionService: SincronizacionVentasMlService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MercadoLibreService,
        VentasMlService,
        SincronizacionVentasMlService,
        { provide: DataSource, useValue: { transaction: jest.fn() } },
        {
          provide: HttpService,
          useValue: mockHttpService,
        },
        {
          provide: MercadoLibreAuthService,
          useValue: mockAuthService,
        },
        {
          provide: ProductSyncService,
          useValue: mockProductSyncService,
        },
        {
          provide: TelegramService,
          useValue: mockTelegramService,
        },
        {
          provide: getRepositoryToken(Products),
          useValue: mockProductsRepository,
        },
        {
          provide: getRepositoryToken(Notification),
          useValue: mockNotificationRepository,
        },
        {
          provide: GoogleLoggingService,
          useValue: mockGoogleLoggingService,
        },
        {
          provide: getRepositoryToken(VentaMl),
          useValue: mockVentaMlRepository,
        },
        {
          provide: getRepositoryToken(DetalleVentaMl),
          useValue: createMockRepository(),
        },
        {
          provide: getRepositoryToken(Sales),
          useValue: createMockRepository(),
        },
        {
          provide: getRepositoryToken(SalesDetails),
          useValue: createMockRepository(),
        },
        {
          provide: getRepositoryToken(SalesExtraCosts),
          useValue: createMockRepository(),
        },
        {
          provide: getRepositoryToken(SalesExtraCostDetails),
          useValue: createMockRepository(),
        },
        {
          provide: getRepositoryToken(Entities),
          useValue: createMockRepository(),
        },
        {
          provide: getRepositoryToken(DocumentType),
          useValue: createMockRepository(),
        },
        {
          provide: getRepositoryToken(PaymentMethod),
          useValue: createMockRepository(),
        },
        {
          provide: getRepositoryToken(ProductMovementDetail),
          useValue: createMockRepository(),
        },
        {
          provide: getRepositoryToken(ProductMovementType),
          useValue: createMockRepository(),
        },
      ],
    }).compile();

    moduleRef = module;
    service = module.get<MercadoLibreService>(MercadoLibreService);
    ventasMlService = module.get(VentasMlService);
    sincronizacionService = module.get(SincronizacionVentasMlService);
    httpService = module.get<HttpService>(HttpService);
    mercadoLibreAuthService = module.get<MercadoLibreAuthService>(
      MercadoLibreAuthService,
    );
    productSyncService = module.get<ProductSyncService>(ProductSyncService);
    _productsRepository = module.get<Repository<Products>>(
      getRepositoryToken(Products),
    );
    notificationRepository = module.get<Repository<Notification>>(
      getRepositoryToken(Notification),
    );
    googleLoggingService =
      module.get<GoogleLoggingService>(GoogleLoggingService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getVentaMlById', () => {
    it('devuelve la venta ML con sus detalles', async () => {
      const venta = { id: 5, detalles: [] as unknown[] };
      mockVentaMlRepository.findOne.mockResolvedValue(venta);

      const result = await ventasMlService.getVentaMlById(5);

      expect(result.serverResponseCode).toBe(200);
      expect(result.data).toBe(venta);
    });

    it('lanza NotFoundException (404) cuando la venta ML no existe', async () => {
      mockVentaMlRepository.findOne.mockResolvedValue(null);

      await expect(ventasMlService.getVentaMlById(999)).rejects.toThrow(
        new NotFoundException('Venta ML no encontrada.'),
      );
    });
  });

  describe('getVentasMl', () => {
    const crearQueryBuilderVentas = () => ({
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getCount: jest.fn().mockResolvedValue(1),
      getMany: jest.fn().mockResolvedValue([]),
    });

    const usarQueryBuilder = () => {
      const qb = crearQueryBuilderVentas();
      mockVentaMlRepository.createQueryBuilder.mockReturnValue(qb);
      return qb;
    };

    it('filtra por numero de paquete con coincidencia parcial', async () => {
      const qb = usarQueryBuilder();

      const result = await ventasMlService.getVentasMl(
        1,
        10,
        undefined,
        undefined,
        ' 123456789 ',
      );

      expect(qb.andWhere).toHaveBeenCalledWith(
        'venta_ml.id_envio_ml LIKE :paquete',
        { paquete: '%123456789%' },
      );
      expect(result.serverResponseCode).toBe(200);
      expect(result.total).toBe(1);
    });

    it('no agrega la condicion de paquete cuando el valor viene vacio', async () => {
      const qb = usarQueryBuilder();

      await ventasMlService.getVentasMl(1, 10, undefined, undefined, '   ');

      expect(qb.andWhere).not.toHaveBeenCalledWith(
        'venta_ml.id_envio_ml LIKE :paquete',
        expect.anything(),
      );
    });

    it('combina el paquete con el resto de filtros y la paginacion', async () => {
      const qb = usarQueryBuilder();

      await ventasMlService.getVentasMl(2, 5, 'paid', 'false', 'ABC');

      expect(qb.andWhere).toHaveBeenCalledWith('venta_ml.estado = :estado', {
        estado: 'paid',
      });
      expect(qb.andWhere).toHaveBeenCalledWith('venta_ml.venta_id IS NULL');
      expect(qb.andWhere).toHaveBeenCalledWith(
        'venta_ml.id_envio_ml LIKE :paquete',
        { paquete: '%ABC%' },
      );
      expect(qb.skip).toHaveBeenCalledWith(5);
      expect(qb.take).toHaveBeenCalledWith(5);
      expect(qb.orderBy).toHaveBeenCalledWith(
        'venta_ml.fecha_venta_ml',
        'DESC',
      );
    });
  });

  describe('getProductListFromML', () => {
    it('should fetch product list from Mercado Libre API', async () => {
      const mockToken = 'mock-token';
      const mockResponse = {
        status: 200,
        data: {
          results: ['MLB123', 'MLB456'],
          paging: {},
        },
      };

      mockAuthService.getAuthToken.mockResolvedValue(mockToken);
      mockHttpService.get.mockReturnValue(of(mockResponse));

      const result = await service.getProductListFromML();

      expect(mercadoLibreAuthService.getAuthToken).toHaveBeenCalled();
      expect(httpService.get).toHaveBeenCalledWith(
        expect.stringContaining('/users/169479376/items/search'),
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: `Bearer ${mockToken}`,
          }),
        }),
      );
      expect(result).toEqual({
        status: 200,
        data: {
          results: ['MLB123', 'MLB456'],
          paging: { total: 2, offset: 0, limit: 2 },
          listadoCompleto: true,
        },
      });
    });

    it('recorre todas las páginas de publicaciones activas', async () => {
      const pagina = (ids: string[]) =>
        of({ status: 200, data: { results: ids, paging: { total: 230 } } });
      const ids = (desde: number, n: number) =>
        Array.from({ length: n }, (_, i) => `MLC${desde + i}`);

      mockAuthService.getAuthToken.mockResolvedValue('mock-token');
      mockHttpService.get
        .mockReturnValueOnce(pagina(ids(0, 100)))
        .mockReturnValueOnce(pagina(ids(100, 100)))
        .mockReturnValueOnce(pagina(ids(200, 30)));

      const result = await service.getProductListFromML();

      expect(httpService.get).toHaveBeenCalledTimes(3);
      expect(mockHttpService.get.mock.calls.map((c) => c[0])).toEqual([
        expect.stringContaining('limit=100&offset=0'),
        expect.stringContaining('limit=100&offset=100'),
        expect.stringContaining('limit=100&offset=200'),
      ]);
      expect(result.data?.results).toHaveLength(230);
      expect(result.data?.listadoCompleto).toBe(true);
    });

    it('corta con error si falla una página intermedia', async () => {
      mockAuthService.getAuthToken.mockResolvedValue('mock-token');
      mockHttpService.get
        .mockReturnValueOnce(
          of({
            status: 200,
            data: { results: ['MLC1'], paging: { total: 150 } },
          }),
        )
        .mockReturnValueOnce(
          of({ status: 500, data: { error: 'internal_error' } }),
        );

      await expect(service.getProductListFromML()).rejects.toThrow(
        'la página con offset 100 respondió 500',
      );
    });

    it('marca el listado como incompleto si supera el offset máximo', async () => {
      const llena = of({
        status: 200,
        data: {
          results: Array.from({ length: 100 }, (_, i) => `MLC${i}`),
          paging: { total: 1500 },
        },
      });
      mockAuthService.getAuthToken.mockResolvedValue('mock-token');
      mockHttpService.get.mockReturnValue(llena);

      const result = await service.getProductListFromML();

      expect(httpService.get).toHaveBeenCalledTimes(10);
      expect(result.data?.listadoCompleto).toBe(false);
    });

    it('should handle API errors gracefully', async () => {
      const mockToken = 'mock-token';
      const error = new Error('API Error');

      mockAuthService.getAuthToken.mockResolvedValue(mockToken);
      mockHttpService.get.mockReturnValue(throwError(() => error));

      await expect(service.getProductListFromML()).rejects.toThrow(
        'Error al listar productos de Mercado Libre: API Error',
      );

      expect(googleLoggingService.log).toHaveBeenCalledWith(
        'Error al listar productos de Mercado Libre',
        expect.objectContaining({ error: 'API Error' }),
        'ERROR',
        expect.any(String),
        'mercado-libre',
      );
    });
  });

  describe('getProductDetailsFromMl', () => {
    it('should fetch product details from Mercado Libre', async () => {
      const mockToken = 'mock-token';
      const productId = 'MLB123';
      const mockResponse = {
        status: 200,
        data: {
          id: productId,
          title: 'Test Product',
          price: 100,
        },
      };

      mockAuthService.getAuthToken.mockResolvedValue(mockToken);
      mockHttpService.get.mockReturnValue(of(mockResponse));

      const result = await service.getProductDetailsFromMl(productId);

      expect(httpService.get).toHaveBeenCalledWith(
        `https://api.mercadolibre.com/items/${productId}?include_attributes=all`,
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: `Bearer ${mockToken}`,
          }),
        }),
      );
      expect(result).toEqual({
        error: undefined,
        status: 200,
        data: mockResponse.data,
      });
    });

    it('should throw error when fetching product details fails', async () => {
      const mockToken = 'mock-token';
      const productId = 'MLB123';
      const error = new Error('Network error');

      mockAuthService.getAuthToken.mockResolvedValue(mockToken);
      mockHttpService.get.mockReturnValue(throwError(() => error));

      await expect(service.getProductDetailsFromMl(productId)).rejects.toThrow(
        'Error al obtener detalles del producto de Mercado Libre',
      );
    });
  });

  describe('listProducts', () => {
    it('should process products without variations', async () => {
      const mockProductList = {
        status: 200,
        data: {
          results: ['MLB123'],
          paging: {},
          seller_id: 123,
        },
      };

      const mockProductDetails = {
        status: 200,
        data: {
          id: 'MLB123',
          title: 'Test Product',
          variations: [] as unknown[],
          sale_terms: [] as unknown[],
          pictures: [] as unknown[],
          shipping: {},
          seller_address: {},
        },
      };

      const mockProduct = {
        id: 1,
        cod_barras: '123',
        descripcion: 'Test Product',
      };

      mockAuthService.getAuthToken.mockResolvedValue('mock-token');
      mockHttpService.get
        .mockReturnValueOnce(of(mockProductList))
        .mockReturnValueOnce(of(mockProductDetails));
      mockProductSyncService.validateAndSyncProduct.mockResolvedValue(
        mockProduct,
      );
      mockProductSyncService.validateStockAndPrice.mockResolvedValue(undefined);

      const result = await service.listProducts();

      expect(productSyncService.validateAndSyncProduct).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ id: 'MLB123' }),
        }),
        expect.objectContaining({ id: 'MLB123' }),
        false,
      );
      expect(productSyncService.validateStockAndPrice).toHaveBeenCalledWith(
        mockProduct,
        expect.any(Object),
      );
      expect(result.data?.details).toHaveLength(1);
    });

    it('should process products with variations', async () => {
      const mockProductList = {
        status: 200,
        data: {
          results: ['MLB123'],
        },
      };

      const mockProductDetails = {
        status: 200,
        data: {
          id: 'MLB123',
          title: 'Test Product',
          variations: [
            { id: 'VAR1', price: 100 },
            { id: 'VAR2', price: 150 },
          ],
          sale_terms: [] as unknown[],
          pictures: [] as unknown[],
          shipping: {},
          seller_address: {},
        },
      };

      const mockProduct = {
        id: 1,
        cod_barras: '123',
        descripcion: 'Test Product',
      };

      mockAuthService.getAuthToken.mockResolvedValue('mock-token');
      mockHttpService.get
        .mockReturnValueOnce(of(mockProductList))
        .mockReturnValueOnce(of(mockProductDetails));
      mockProductSyncService.validateAndSyncProduct.mockResolvedValue(
        mockProduct,
      );
      mockProductSyncService.validateStockAndPrice.mockResolvedValue(undefined);

      const _result = await service.listProducts();

      expect(productSyncService.validateAndSyncProduct).toHaveBeenCalledTimes(
        2,
      );
      expect(productSyncService.validateStockAndPrice).toHaveBeenCalledTimes(2);
    });

    it('should create notification when product not found in DB', async () => {
      const mockProductList = {
        status: 200,
        data: {
          results: ['MLB123'],
        },
      };

      const mockProductDetails = {
        status: 200,
        data: {
          id: 'MLB123',
          title: 'Test Product',
          variations: [] as unknown[],
          sale_terms: [] as unknown[],
          pictures: [] as unknown[],
          shipping: {},
          seller_address: {},
        },
      };

      mockAuthService.getAuthToken.mockResolvedValue('mock-token');
      mockHttpService.get
        .mockReturnValueOnce(of(mockProductList))
        .mockReturnValueOnce(of(mockProductDetails));
      mockProductSyncService.validateAndSyncProduct.mockResolvedValue(null);

      await service.listProducts();

      expect(notificationRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Producto no encontrado',
          description: expect.stringContaining('MLB123'),
        }),
      );
    });

    it('un ítem con error no corta la revisión de los demás', async () => {
      const mockProductList = {
        status: 200,
        data: { results: ['MLB123', 'MLB456'] },
      };
      const detalleOk = {
        status: 200,
        data: { id: 'MLB456', title: 'Otro', variations: [] as unknown[] },
      };

      mockAuthService.getAuthToken.mockResolvedValue('mock-token');
      mockHttpService.get
        .mockReturnValueOnce(of(mockProductList))
        .mockReturnValueOnce(throwError(() => new Error('Processing error')))
        .mockReturnValueOnce(of(detalleOk));
      mockProductSyncService.validateAndSyncProduct.mockResolvedValue({
        id: 1,
      });
      mockProductSyncService.validateStockAndPrice.mockResolvedValue(undefined);

      const result = await service.listProducts();

      // El segundo ítem se revisó igual
      expect(productSyncService.validateAndSyncProduct).toHaveBeenCalledTimes(
        1,
      );
      expect(result.data?.details).toHaveLength(1);
      expect(result.data?.publicacionesConError).toEqual([
        { id: 'MLB123', error: expect.stringContaining('Processing error') },
      ]);
      expect(googleLoggingService.log).toHaveBeenCalledWith(
        'Error al obtener detalles del producto de Mercado Libre',
        expect.objectContaining({
          error: expect.stringContaining('Processing error'),
          product: 'MLB123',
        }),
        'ERROR',
        'listProducts',
        'mercado-libre',
      );
      expect(productSyncService.createProductNotification).toHaveBeenCalledWith(
        'Publicaciones de ML sin revisar',
        expect.stringContaining('MLB123'),
      );
      // La validación inversa corre igual (sin variaciones del ítem fallido)
      expect(
        productSyncService.validarPublicacionesActivas,
      ).toHaveBeenCalledWith(['MLB123', 'MLB456'], { MLB456: [] });
    });

    it('pasa los ids de variante como texto, igual que en la base (ML los entrega como número)', async () => {
      const mockProductList = { status: 200, data: { results: ['MLC1'] } };
      const detalle = {
        status: 200,
        data: {
          id: 'MLC1',
          title: 'Polera',
          variations: [
            { id: 174934329486, price: 1000, available_quantity: 2 },
            { id: 174934329487, price: 1000, available_quantity: 0 },
          ],
        },
      };

      mockAuthService.getAuthToken.mockResolvedValue('mock-token');
      mockHttpService.get
        .mockReturnValueOnce(of(mockProductList))
        .mockReturnValueOnce(of(detalle));
      mockProductSyncService.validateAndSyncProduct.mockResolvedValue({
        id: 1,
      });
      mockProductSyncService.validateStockAndPrice.mockResolvedValue(undefined);

      await service.listProducts();

      expect(
        productSyncService.validarPublicacionesActivas,
      ).toHaveBeenCalledWith(['MLC1'], {
        MLC1: ['174934329486', '174934329487'],
      });
    });

    it('should return response when no products found', async () => {
      const mockProductList = {
        status: 200,
        data: {
          results: [] as unknown[],
        },
      };

      mockAuthService.getAuthToken.mockResolvedValue('mock-token');
      mockHttpService.get.mockReturnValueOnce(of(mockProductList));

      const result = await service.listProducts();

      expect(result.data?.results).toEqual([]);
      expect(productSyncService.validateAndSyncProduct).not.toHaveBeenCalled();
    });

    it('should validate that published products have an active listing', async () => {
      const mockProductList = {
        status: 200,
        data: { results: ['MLB123'] },
      };

      const mockProductDetails = {
        status: 200,
        data: {
          id: 'MLB123',
          title: 'Test Product',
          variations: [{ id: 'VAR1' }, { id: 'VAR2' }],
          sale_terms: [] as unknown[],
          pictures: [] as unknown[],
          shipping: {},
          seller_address: {},
        },
      };

      mockAuthService.getAuthToken.mockResolvedValue('mock-token');
      mockHttpService.get
        .mockReturnValueOnce(of(mockProductList))
        .mockReturnValueOnce(of(mockProductDetails));
      mockProductSyncService.validateAndSyncProduct.mockResolvedValue({
        id: 1,
      });
      mockProductSyncService.validateStockAndPrice.mockResolvedValue(undefined);
      mockProductSyncService.validarPublicacionesActivas.mockResolvedValue({
        evaluados: 1,
        despublicados: 0,
      });

      await service.listProducts();

      expect(
        productSyncService.validarPublicacionesActivas,
      ).toHaveBeenCalledWith(['MLB123'], { MLB123: ['VAR1', 'VAR2'] });
    });

    it('should skip the publication validation when there are no active listings', async () => {
      const mockProductList = {
        status: 200,
        data: { results: [] as unknown[] },
      };

      mockAuthService.getAuthToken.mockResolvedValue('mock-token');
      mockHttpService.get.mockReturnValueOnce(of(mockProductList));

      await service.listProducts();

      expect(
        productSyncService.validarPublicacionesActivas,
      ).not.toHaveBeenCalled();
      expect(googleLoggingService.log).toHaveBeenCalledWith(
        'Sin publicaciones activas en ML: se omite la validación de publicaciones',
        expect.objectContaining({ total: 0 }),
        'WARNING',
        'listProducts',
        'mercado-libre',
      );
    });
  });

  describe('listProducts con listado incompleto', () => {
    it('no despublica nada si el listado de publicaciones está incompleto', async () => {
      jest.spyOn(service, 'getProductListFromML').mockResolvedValue({
        status: 200,
        data: {
          results: ['MLC1'],
          paging: { total: 1500 },
          listadoCompleto: false,
        },
      });
      jest.spyOn(service, 'getProductDetailsFromMl').mockResolvedValue({
        status: 200,
        error: undefined,
        data: {
          id: 'MLC1',
          title: 'X',
          variations: [],
        } as unknown as PublicacionMl,
      });
      mockProductSyncService.validateAndSyncProduct.mockResolvedValue({
        id: 1,
      });
      mockProductSyncService.validateStockAndPrice.mockResolvedValue(undefined);

      await service.listProducts();

      expect(
        productSyncService.validarPublicacionesActivas,
      ).not.toHaveBeenCalled();
    });
  });

  describe('obtenerOrdenesDesde', () => {
    const orden = (id: number, fecha: string) => ({
      id,
      date_created: `${fecha}T12:00:00.000-03:00`,
    });
    const pagina = (results: any[], total = 500) =>
      of({ status: 200, data: { results, paging: { total } } });
    const llena = (fecha: string, desdeId: number) =>
      Array.from({ length: 50 }, (_, i) => orden(desdeId + i, fecha));

    it('recorre varias páginas hasta llegar a una orden anterior a la fecha', async () => {
      mockHttpService.get
        .mockReturnValueOnce(pagina(llena('2026-12-10', 0)))
        .mockReturnValueOnce(
          pagina([orden(100, '2026-12-05'), orden(101, '2026-11-01')]),
        );

      const ordenes = await sincronizacionService.obtenerOrdenesDesde(
        1,
        {},
        '2026-12-01',
      );

      expect(httpService.get).toHaveBeenCalledTimes(2);
      expect(mockHttpService.get.mock.calls[1][0]).toContain(
        'limit=50&offset=50',
      );
      expect(ordenes).toHaveLength(51);
      expect(ordenes.map((o) => o.id)).not.toContain(101);
    });

    it('no pide más páginas si la última vino incompleta', async () => {
      mockHttpService.get.mockReturnValueOnce(
        pagina([orden(1, '2026-12-10'), orden(2, '2026-12-09')], 2),
      );

      const ordenes = await sincronizacionService.obtenerOrdenesDesde(
        1,
        {},
        '2026-12-01',
      );

      expect(httpService.get).toHaveBeenCalledTimes(1);
      expect(ordenes).toHaveLength(2);
    });

    it('si falla una página intermedia sigue con lo ya leído', async () => {
      mockHttpService.get
        .mockReturnValueOnce(pagina(llena('2026-12-10', 0)))
        .mockReturnValueOnce(of({ status: 500, data: { error: 'x' } }));

      const ordenes = await sincronizacionService.obtenerOrdenesDesde(
        1,
        {},
        '2026-12-01',
      );

      expect(ordenes).toHaveLength(50);
      expect(googleLoggingService.log).toHaveBeenCalledWith(
        'Error al leer una página de órdenes de Mercado Libre',
        expect.objectContaining({ offset: 50, status: 500 }),
        'WARNING',
        'syncSales',
        'mercado-libre',
      );
    });
  });

  describe('asociarVentaMl / vincularVentaExistente', () => {
    let afectadas: number;
    let ventaGuardada: any;
    const qb: any = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      setParameters: jest.fn().mockReturnThis(),
      execute: jest.fn(async () => ({ affected: afectadas })),
    };
    const manager: any = {
      createQueryBuilder: jest.fn(() => qb),
      findOne: jest.fn(async () => ({ id: 3, name: 'Envío ML' })),
      save: jest.fn(async (entidad: any) => {
        if (entidad instanceof Sales) {
          entidad.id = 50;
          ventaGuardada = entidad;
        }
        return entidad;
      }),
      delete: jest.fn(async () => ({ affected: 0 })),
    };
    const repo = (clase: any): any => moduleRef.get(getRepositoryToken(clase));
    const ventaMl = (cambios: any = {}) => ({
      id: 77,
      venta_id: null,
      costo_envio: 3990,
      comision_ml: 0,
      detalles: [
        {
          productos: [
            { sku: '780', titulo: 'Delantal', cantidad: 2, precio: 11900 },
          ],
        },
      ],
      ...cambios,
    });
    const dto = {
      venta_ml_id: 77,
      cliente: '1-9',
      tipo_documento: 1,
      documento: 555,
      medio_pago: 1,
    } as any;

    beforeEach(() => {
      afectadas = 1;
      ventaGuardada = undefined;
      (moduleRef.get(DataSource) as any).transaction.mockImplementation(
        (cb: any) => cb(manager),
      );
      repo(Entities).findOne.mockResolvedValue({ rut: '1-9' });
      repo(DocumentType).findOne.mockResolvedValue({ id: 1 });
      repo(PaymentMethod).findOne.mockResolvedValue({ id: 1 });
      repo(Sales).findOne.mockResolvedValue(null);
      mockProductsRepository.findOne.mockResolvedValue({
        id: 1,
        descripcion: 'Delantal',
        stock: 5,
        costo_neto: 4000,
        costo_imp: 760,
        deprecado: false,
      });
    });

    it('registra la venta con el IVA separado, la vincula en ambos sentidos y guarda el envío', async () => {
      mockVentaMlRepository.findOne.mockResolvedValue(ventaMl());

      const result = await ventasMlService.asociarVentaMl(dto, 4);

      expect(result.data).toEqual({ venta_id: 50 });
      expect(ventaGuardada).toEqual(
        expect.objectContaining({
          monto_neto: 20000,
          monto_imp: 3800,
          usuario: 4,
          venta_ml_id: 77,
        }),
      );
      const costo = manager.save.mock.calls
        .map(([e]: any[]) => e)
        .find((e: any) => e instanceof SalesExtraCostDetails);
      expect(costo.monto).toBe(3990);
      expect(qb.where).toHaveBeenCalledWith('id = :id AND venta_id IS NULL', {
        id: 77,
      });
    });

    it('una venta ML ya asociada responde 409', async () => {
      mockVentaMlRepository.findOne.mockResolvedValue(ventaMl({ venta_id: 9 }));

      await expect(ventasMlService.asociarVentaMl(dto)).rejects.toThrow(
        ConflictException,
      );
    });

    it('un documento duplicado detectado por el índice único responde 409', async () => {
      mockVentaMlRepository.findOne.mockResolvedValue(ventaMl());
      (moduleRef.get(DataSource) as any).transaction.mockImplementation(
        async () => {
          throw Object.assign(new Error('Duplicate'), { code: 'ER_DUP_ENTRY' });
        },
      );

      await expect(ventasMlService.asociarVentaMl(dto)).rejects.toThrow(
        'Ya existe una venta con ese número de documento',
      );
    });

    it('un producto deprecado responde 400', async () => {
      mockVentaMlRepository.findOne.mockResolvedValue(ventaMl());
      mockProductsRepository.findOne.mockResolvedValue({
        id: 1,
        descripcion: 'Viejo',
        deprecado: true,
      });

      await expect(ventasMlService.asociarVentaMl(dto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('vincular una venta existente marca ambas y guarda los costos extra', async () => {
      mockVentaMlRepository.findOne.mockResolvedValue(ventaMl());
      repo(Sales).findOne.mockResolvedValue({ id: 50, venta_ml_id: null });

      const result = await ventasMlService.vincularVentaExistente({
        venta_ml_id: 77,
        venta_id: 50,
      });

      expect(result.data).toEqual({ venta_id: 50 });
      expect(qb.set).toHaveBeenCalledWith({ venta_id: 50 });
      expect(qb.set).toHaveBeenCalledWith({ venta_ml_id: 77 });
      expect(
        manager.save.mock.calls.some(
          ([e]: any[]) => e instanceof SalesExtraCostDetails,
        ),
      ).toBe(true);
    });

    it('vincular una venta directa quita su cobro automático de Finanzas', async () => {
      mockVentaMlRepository.findOne.mockResolvedValue(ventaMl());
      repo(Sales).findOne.mockResolvedValue({ id: 50, venta_ml_id: null });
      manager.delete.mockResolvedValueOnce({ affected: 1 });

      const result = await ventasMlService.vincularVentaExistente({
        venta_ml_id: 77,
        venta_id: 50,
      });

      expect(manager.delete).toHaveBeenCalledWith(FinancialMovement, {
        venta_id: 50,
      });
      expect(result.serverResponseMessage).toContain('cobro directo');
    });

    it('si otra vinculación ganó la carrera responde 409', async () => {
      mockVentaMlRepository.findOne.mockResolvedValue(ventaMl());
      repo(Sales).findOne.mockResolvedValue({ id: 50, venta_ml_id: null });
      afectadas = 0;

      await expect(
        ventasMlService.vincularVentaExistente({
          venta_ml_id: 77,
          venta_id: 50,
        }),
      ).rejects.toThrow(ConflictException);
    });
  });
});
