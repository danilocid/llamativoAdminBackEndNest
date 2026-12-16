import { Test, TestingModule } from '@nestjs/testing';
import { PurchasesService } from './purchases.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PurchasesTypes } from './entities/purchases-types.entity';
import { Purchases } from './entities/purchases.entity';
import { Entities } from '../entities/entities/entities.entity';
import { DocumentType } from '../common/entities/document_type.entity';
import { Notification } from '../notifications/entities/notification.entity';
import { GoogleLoggingService } from 'src/common/services/google-logging.service';
import { NotificationsService } from '../notifications/notifications.service';
import { TelegramService } from '../settings/telegram.service';
import { BadRequestException, NotFoundException } from '@nestjs/common';

describe('PurchasesService', () => {
  let service: PurchasesService;
  let purchaseTypeRepository: jest.Mocked<Repository<PurchasesTypes>>;
  let purchaseRepository: jest.Mocked<Repository<Purchases>>;
  let notificationRepository: jest.Mocked<Repository<Notification>>;

  const mockPurchaseType: PurchasesTypes = { id: 1, tipo_compra: 'Recibido' };

  const mockDocumentType: DocumentType = { id: 33 } as DocumentType;

  const mockEntity: Entities = {
    rut: '12345678-9',
    nombre: 'Proveedor Test',
    giro: 'Sin giro',
    tipo: 'P',
    direccion: 'Sin dirección',
    comuna: {
      id: 204,
      comuna: 'Quillon',
      region: { id: 10, region: 'Ñuble' },
    } as any,
    telefono: 994679847,
    mail: 'test@test.com',
  };

  const mockPurchase: Purchases = {
    id: 1,
    proveedor: mockEntity,
    tipo_documento: mockDocumentType,
    documento: 12345,
    fecha_documento: new Date('2025-01-15'),
    monto_neto_documento: 100000,
    monto_imp_documento: 19000,
    costo_neto_documento: 100000,
    costo_imp_documento: 19000,
    tipo_compra: mockPurchaseType,
    observaciones: '',
  };

  const mockPurchaseTypeRepository = {
    find: jest.fn(),
    findOne: jest.fn(),
  };

  const mockPurchaseRepository = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn().mockImplementation((dto) => dto),
    save: jest.fn(),
  };

  const mockEntitiesRepository = {
    findOne: jest.fn(),
    create: jest.fn().mockImplementation((dto) => dto),
    save: jest.fn(),
  };

  const mockDocumentTypeRepository = {
    findOne: jest.fn(),
  };

  const mockNotificationRepository = {
    create: jest.fn(),
    save: jest.fn(),
  };

  const mockGoogleLoggingService = {
    log: jest.fn().mockResolvedValue(undefined),
  };

  const mockNotificationsService = {
    limitNotifications: jest.fn().mockResolvedValue(undefined),
  };

  const mockTelegramService = {
    sendNotification: jest.fn().mockResolvedValue(true),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PurchasesService,
        {
          provide: getRepositoryToken(PurchasesTypes),
          useValue: mockPurchaseTypeRepository,
        },
        {
          provide: getRepositoryToken(Purchases),
          useValue: mockPurchaseRepository,
        },
        {
          provide: getRepositoryToken(Entities),
          useValue: mockEntitiesRepository,
        },
        {
          provide: getRepositoryToken(DocumentType),
          useValue: mockDocumentTypeRepository,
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
          provide: NotificationsService,
          useValue: mockNotificationsService,
        },
        {
          provide: TelegramService,
          useValue: mockTelegramService,
        },
      ],
    }).compile();

    service = module.get<PurchasesService>(PurchasesService);
    purchaseTypeRepository = module.get(getRepositoryToken(PurchasesTypes));
    purchaseRepository = module.get(getRepositoryToken(Purchases));
    notificationRepository = module.get(getRepositoryToken(Notification));
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // ─── getTypes ────────────────────────────────────────────────────────────────

  describe('getTypes', () => {
    it('should return all purchase types', async () => {
      mockPurchaseTypeRepository.find.mockResolvedValue([mockPurchaseType]);

      const result = await service.getTypes();

      expect(result).toEqual({
        serverResponseCode: 200,
        serverResponseMessage: 'Tipos de compra obtenidos.',
        data: [mockPurchaseType],
      });
      expect(purchaseTypeRepository.find).toHaveBeenCalledWith({
        order: { id: 'ASC' },
      });
    });
  });

  // ─── getAllPurchases ──────────────────────────────────────────────────────────

  describe('getAllPurchases', () => {
    const dto = { month: 1, year: 2025 };

    it('should return purchases for the given month and year', async () => {
      mockPurchaseRepository.find.mockResolvedValue([mockPurchase]);

      const result = await service.getAllPurchases(dto);

      expect(result).toEqual({
        serverResponseCode: 200,
        serverResponseMessage: 'Compras obtenidas.',
        data: [mockPurchase],
      });
      expect(purchaseRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({
          order: { fecha_documento: 'ASC' },
          relations: ['proveedor', 'tipo_documento', 'tipo_compra'],
        }),
      );
    });
  });

  // ─── editPurchase ─────────────────────────────────────────────────────────────

  describe('editPurchase', () => {
    const updateDto = {
      TipoCompra: 1,
      Observaciones: 'nueva obs',
      CostoTotal: 119000,
    };

    it('lanza NotFoundException (404) cuando la compra no existe', async () => {
      mockPurchaseRepository.findOne.mockResolvedValue(null);

      await expect(service.editPurchase(99, updateDto)).rejects.toThrow(
        new NotFoundException('Compra no encontrada.'),
      );
    });

    it('lanza NotFoundException (404) y no guarda si el tipo de compra no existe', async () => {
      mockPurchaseRepository.findOne.mockResolvedValue({ ...mockPurchase });
      mockPurchaseTypeRepository.findOne.mockResolvedValue(null);

      await expect(service.editPurchase(1, updateDto)).rejects.toThrow(
        new NotFoundException('Tipo de compra no encontrado.'),
      );
      expect(purchaseRepository.save).not.toHaveBeenCalled();
    });

    it('should update and return the purchase', async () => {
      mockPurchaseRepository.findOne.mockResolvedValue({ ...mockPurchase });
      mockPurchaseTypeRepository.findOne.mockResolvedValue(mockPurchaseType);
      mockPurchaseRepository.save.mockResolvedValue({ ...mockPurchase });

      const result = await service.editPurchase(1, updateDto);

      expect(result.serverResponseCode).toBe(200);
      expect(result.serverResponseMessage).toBe('Compra actualizada.');
      expect(purchaseRepository.save).toHaveBeenCalled();
    });

    it('separa el costo total en neto e IVA sin invertirlos', async () => {
      mockPurchaseRepository.findOne.mockResolvedValue({ ...mockPurchase });
      mockPurchaseTypeRepository.findOne.mockResolvedValue(mockPurchaseType);
      mockPurchaseRepository.save.mockImplementation(async (p: any) => p);

      await service.editPurchase(1, { ...updateDto, CostoTotal: 24990 });

      const guardada = mockPurchaseRepository.save.mock.calls[0][0];
      expect(guardada.costo_neto_documento).toBe(21000);
      expect(guardada.costo_imp_documento).toBe(3990);
    });

    it('lanza BadRequestException (400) cuando falla el guardado', async () => {
      mockPurchaseRepository.findOne.mockResolvedValue({ ...mockPurchase });
      mockPurchaseTypeRepository.findOne.mockResolvedValue(mockPurchaseType);
      mockPurchaseRepository.save.mockRejectedValue(new Error('DB error'));

      await expect(service.editPurchase(1, updateDto)).rejects.toThrow(
        new BadRequestException('Error al actualizar la compra.'),
      );
    });
  });

  // ─── getReport ────────────────────────────────────────────────────────────────

  describe('getReport', () => {
    const dto = { month: 3, year: 2025 };

    it('should return report with totals for current and previous month', async () => {
      mockPurchaseRepository.find
        .mockResolvedValueOnce([mockPurchase])
        .mockResolvedValueOnce([mockPurchase]);

      const result = await service.getReport(dto);

      expect(result.serverResponseCode).toBe(200);
      expect(result.data.totals.currentMonth.count).toBe(1);
      expect(result.data.totals.previousMonth.count).toBe(1);
      expect(result.data.totals.currentMonth.total).toBe(119000);
    });

    it('should handle month = 1 by rolling back to december of previous year', async () => {
      mockPurchaseRepository.find
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]);

      const result = await service.getReport({ month: 1, year: 2025 });

      expect(result.serverResponseCode).toBe(200);
      expect(purchaseRepository.find).toHaveBeenCalledTimes(2);
    });
  });

  // ─── createPurchase ───────────────────────────────────────────────────────────

  describe('createPurchase', () => {
    const createDto = {
      proveedor: '12345678-9',
      tipo_documento: 33,
      documento: 12345,
      fecha_documento: '2025-01-15',
      monto_neto_documento: 100000,
      monto_imp_documento: 19000,
      costo_neto_documento: 100000,
      costo_imp_documento: 19000,
      tipo_compra: 1,
      observaciones: 'Test',
    };

    it('should throw BadRequestException when proveedor is not found', async () => {
      mockEntitiesRepository.findOne.mockResolvedValue(null);

      await expect(service.createPurchase(createDto)).rejects.toThrow(
        new BadRequestException('Proveedor no encontrado'),
      );
    });

    it('should throw BadRequestException when tipo_documento is not found', async () => {
      mockEntitiesRepository.findOne.mockResolvedValue(mockEntity);
      mockDocumentTypeRepository.findOne.mockResolvedValue(null);

      await expect(service.createPurchase(createDto)).rejects.toThrow(
        new BadRequestException('Tipo de documento no encontrado'),
      );
    });

    it('should throw BadRequestException when tipo_compra is not found', async () => {
      mockEntitiesRepository.findOne.mockResolvedValue(mockEntity);
      mockDocumentTypeRepository.findOne.mockResolvedValue(mockDocumentType);
      mockPurchaseTypeRepository.findOne.mockResolvedValue(null);

      await expect(service.createPurchase(createDto)).rejects.toThrow(
        new BadRequestException('Tipo de compra no encontrado'),
      );
    });

    it('should throw BadRequestException when purchase already exists', async () => {
      mockEntitiesRepository.findOne.mockResolvedValue(mockEntity);
      mockDocumentTypeRepository.findOne.mockResolvedValue(mockDocumentType);
      mockPurchaseTypeRepository.findOne.mockResolvedValue(mockPurchaseType);
      mockPurchaseRepository.findOne.mockResolvedValue(mockPurchase);

      await expect(service.createPurchase(createDto)).rejects.toThrow(
        new BadRequestException(
          'Ya existe una compra con el mismo número de documento, tipo de documento y proveedor',
        ),
      );
    });

    it('should create and return the new purchase', async () => {
      mockEntitiesRepository.findOne.mockResolvedValue(mockEntity);
      mockDocumentTypeRepository.findOne.mockResolvedValue(mockDocumentType);
      mockPurchaseTypeRepository.findOne.mockResolvedValue(mockPurchaseType);
      mockPurchaseRepository.findOne.mockResolvedValue(null);
      mockPurchaseRepository.save.mockResolvedValue(mockPurchase);

      const result = await service.createPurchase(createDto);

      expect(result).toEqual({
        serverResponseCode: 201,
        serverResponseMessage: 'Compra creada exitosamente',
        data: mockPurchase,
      });
      expect(purchaseRepository.save).toHaveBeenCalled();
    });

    it('should throw BadRequestException on unexpected error', async () => {
      mockEntitiesRepository.findOne.mockRejectedValue(new Error('DB error'));

      await expect(service.createPurchase(createDto)).rejects.toThrow(
        new BadRequestException('Error al crear la compra'),
      );
    });
  });

  // ─── importRcvData ───────────────────────────────────────────────────────────

  const rcvRegistro = {
    'Tipo Doc': '33',
    Folio: '100',
    'RUT Proveedor': '12345678-9',
    'Razon Social': 'Test',
    'Tipo Compra': 'Del Giro',
    'Fecha Docto': '15/01/2025',
    'Fecha Recepcion': '15/01/2025',
    'Fecha Acuse': '',
    'Monto Exento': '0',
    'Monto Neto': '100000',
    'Monto IVA Recuperable': '19000',
    'Monto Iva No Recuperable': '0',
    'Codigo IVA No Rec.': '0',
    'Monto Total': '119000',
    'Monto Neto Activo Fijo': '0',
    'IVA Activo Fijo': '0',
    'IVA uso Comun': '0',
    'Impto. Sin Derecho a Credito': '0',
    'IVA No Retenido': '0',
    'Tabacos Puros': '0',
    'Tabacos Cigarrillos': '0',
    'Tabacos Elaborados': '0',
    'NCE o NDE sobre Fact. de Compra': '',
    'Codigo Otro Impuesto': '0',
    'Valor Otro Impuesto': '0',
    'Tasa Otro Impuesto': '0',
    Nro: '',
  };

  describe('importRcvData', () => {
    const mockNotif = { title: '', description: '', url: '' };

    const buildDto = (tipoDoc: string) => ({
      mes: 6,
      anio: 2026,
      registros: [{ ...rcvRegistro, 'Tipo Doc': tipoDoc }],
    });

    it('should notify when no records are received', async () => {
      mockNotificationRepository.create.mockReturnValue(mockNotif);
      mockNotificationRepository.save.mockResolvedValue(mockNotif);

      const result = await service.importRcvData({
        mes: 6,
        anio: 2026,
        registros: [],
      });

      expect(result.serverResponseCode).toBe(200);
      expect(result.data.purchasesCreated).toBe(0);
      expect(notificationRepository.save).toHaveBeenCalled();
      expect(mockNotificationsService.limitNotifications).toHaveBeenCalled();
    });

    it('should create purchases from received records', async () => {
      mockDocumentTypeRepository.findOne.mockResolvedValue(mockDocumentType);
      mockPurchaseRepository.findOne.mockResolvedValue(null);
      mockEntitiesRepository.findOne.mockResolvedValue(mockEntity);
      mockPurchaseTypeRepository.findOne.mockResolvedValue(mockPurchaseType);
      mockPurchaseRepository.save.mockResolvedValue(mockPurchase);
      mockNotificationRepository.create.mockReturnValue(mockNotif);
      mockNotificationRepository.save.mockResolvedValue(mockNotif);

      const result = await service.importRcvData(buildDto('33'));

      expect(result.serverResponseCode).toBe(200);
      expect(result.data.purchasesCreated).toBe(1);
      expect(result.data.totalScraped).toBe(1);
      expect(purchaseRepository.save).toHaveBeenCalled();
      expect(notificationRepository.save).toHaveBeenCalled();
      expect(mockNotificationsService.limitNotifications).toHaveBeenCalled();
    });

    it('should skip purchase when tipo_documento is not found', async () => {
      mockDocumentTypeRepository.findOne.mockResolvedValue(null);
      mockNotificationRepository.create.mockReturnValue(mockNotif);
      mockNotificationRepository.save.mockResolvedValue(mockNotif);

      const result = await service.importRcvData(buildDto('99'));

      expect(result.serverResponseCode).toBe(200);
      expect(result.data.purchasesCreated).toBe(0);
      expect(purchaseRepository.save).not.toHaveBeenCalled();
      expect(result.data.fallidos).toEqual([
        expect.objectContaining({
          folio: '100',
          motivo: 'Tipo de documento 99 no existe en el sistema',
        }),
      ]);
    });

    it('deduplica por folio, tipo de documento y RUT del proveedor', async () => {
      mockDocumentTypeRepository.findOne.mockResolvedValue(mockDocumentType);
      mockPurchaseRepository.findOne.mockResolvedValue(null);
      mockEntitiesRepository.findOne.mockResolvedValue(mockEntity);
      mockPurchaseTypeRepository.findOne.mockResolvedValue(mockPurchaseType);
      mockPurchaseRepository.save.mockResolvedValue(mockPurchase);
      mockNotificationRepository.create.mockReturnValue(mockNotif);

      await service.importRcvData(buildDto('33'));

      expect(purchaseRepository.findOne).toHaveBeenCalledWith({
        where: {
          documento: 100,
          tipo_documento: { id: 33 },
          proveedor: { rut: '12345678-9' },
        },
      });
    });

    it('guarda el mismo folio de otro proveedor y cuenta los duplicados', async () => {
      mockDocumentTypeRepository.findOne.mockResolvedValue(mockDocumentType);
      // Ya existe la factura 100 del proveedor 12345678-9, no la del otro
      mockPurchaseRepository.findOne.mockImplementation(async (opts: any) =>
        opts.where.proveedor.rut === '12345678-9' ? mockPurchase : null,
      );
      mockEntitiesRepository.findOne.mockResolvedValue(mockEntity);
      mockPurchaseTypeRepository.findOne.mockResolvedValue(mockPurchaseType);
      mockPurchaseRepository.save.mockResolvedValue(mockPurchase);
      mockNotificationRepository.create.mockReturnValue(mockNotif);

      const result = await service.importRcvData({
        mes: 6,
        anio: 2026,
        registros: [
          rcvRegistro,
          { ...rcvRegistro, 'RUT Proveedor': '76543210-K' },
        ],
      });

      expect(result.data.purchasesCreated).toBe(1);
      expect(result.data.duplicados).toBe(1);
      expect(result.data.fallidos).toEqual([]);
    });

    it('informa los registros que fallan al guardarse y notifica', async () => {
      mockDocumentTypeRepository.findOne.mockResolvedValue(mockDocumentType);
      mockPurchaseRepository.findOne.mockResolvedValue(null);
      mockEntitiesRepository.findOne.mockResolvedValue(mockEntity);
      mockPurchaseTypeRepository.findOne.mockResolvedValue(mockPurchaseType);
      mockPurchaseRepository.save.mockRejectedValue(new Error('Data too long'));
      mockNotificationRepository.create.mockImplementation((n: any) => n);

      const result = await service.importRcvData({
        mes: 6,
        anio: 2026,
        registros: [rcvRegistro, { ...rcvRegistro, 'RUT Proveedor': '' }],
      });

      expect(result.data.purchasesCreated).toBe(0);
      // En el orden recibido: el primero falla al guardar, el segundo no trae RUT
      expect(result.data.fallidos).toEqual([
        expect.objectContaining({ folio: '100', motivo: 'Data too long' }),
        expect.objectContaining({
          folio: '100',
          motivo: 'Sin RUT de proveedor',
        }),
      ]);
      expect(result.serverResponseMessage).toContain('2 registros sin guardar');
      expect(notificationRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          title: '2 compras del RCV no se registraron',
        }),
      );
      // Con fallos no se avisa "no hay nuevas compras"
      expect(notificationRepository.create).not.toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'No hay nuevas compras para el mes en curso',
        }),
      );
    });
  });
});
