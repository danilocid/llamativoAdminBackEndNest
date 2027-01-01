import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ReportsService } from './reports.service';
import { Sales } from '../sales/entities/sales.entity';
import { Purchases } from '../purchases/entities/purchases.entity';
import { ReportDataType } from './entities/report-data-type.entity';
import { ReportData } from './entities/report-data.entity';
import { Reception } from '../receptions/entities/reception.entity';
import { Inventory } from '../inventory/entities/inventory.entity';
import { FinancesService } from '../finances/finances.service';
import { GoogleLoggingService } from 'src/common/services/google-logging.service';

describe('ReportsService', () => {
  let service: ReportsService;

  const mockReportDataTypeRepository = {
    findOne: jest.fn(),
    find: jest.fn(),
    save: jest.fn(),
  };

  const mockReportDataRepository = {
    find: jest.fn(),
    findOne: jest.fn(),
    save: jest.fn(),
  };

  const salesRepository = { find: jest.fn() };
  const purchasesRepository = { find: jest.fn() };
  const receptionRepository = { find: jest.fn() };
  const inventoryRepository = { find: jest.fn() };
  const financesService = { getYearlySummary: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReportsService,
        { provide: getRepositoryToken(Sales), useValue: salesRepository },
        {
          provide: getRepositoryToken(Purchases),
          useValue: purchasesRepository,
        },
        {
          provide: getRepositoryToken(Reception),
          useValue: receptionRepository,
        },
        {
          provide: getRepositoryToken(Inventory),
          useValue: inventoryRepository,
        },
        { provide: FinancesService, useValue: financesService },
        {
          provide: getRepositoryToken(ReportDataType),
          useValue: mockReportDataTypeRepository,
        },
        {
          provide: getRepositoryToken(ReportData),
          useValue: mockReportDataRepository,
        },
        { provide: GoogleLoggingService, useValue: { log: jest.fn() } },
      ],
    }).compile();

    service = module.get<ReportsService>(ReportsService);
  });

  describe('updateReportDataType', () => {
    it('lanza NotFoundException (404) cuando el tipo de dato no existe', async () => {
      mockReportDataTypeRepository.findOne.mockResolvedValue(null);

      await expect(
        service.updateReportDataType(99, {
          dato: 'Boletas',
          orden: 1,
          isNumber: 1,
          isMoney: 0,
          activo: 1,
        } as any),
      ).rejects.toThrow(
        new NotFoundException('Tipo de dato de reporte no encontrado.'),
      );
      expect(mockReportDataTypeRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('insertReportData', () => {
    const datos = {
      mes: 11,
      año: 2026,
      data: [
        { id: 1, valor: 10 },
        { id: 99, valor: 5 },
      ],
    };

    it('no guarda nada si algún tipo de dato no existe', async () => {
      mockReportDataRepository.findOne.mockResolvedValue(null);
      mockReportDataTypeRepository.findOne.mockImplementation(
        async ({ where }: { where: { id: number } }) =>
          where.id === 1 ? { id: 1 } : null,
      );

      await expect(service.insertReportData(datos as any)).rejects.toThrow(
        new NotFoundException('Tipo de dato 99 no encontrado.'),
      );
      expect(mockReportDataRepository.save).not.toHaveBeenCalled();
    });

    it('guarda un dato por tipo con su tipo asociado', async () => {
      mockReportDataRepository.findOne.mockResolvedValue(null);
      mockReportDataTypeRepository.findOne.mockImplementation(
        async ({ where }: { where: { id: number } }) => ({ id: where.id }),
      );

      const resultado = await service.insertReportData(datos as any);

      expect(resultado.serverResponseCode).toBe(201);
      expect(mockReportDataRepository.save).toHaveBeenCalledTimes(2);
      expect(
        mockReportDataRepository.save.mock.calls[1][0].reportDataType,
      ).toEqual({ id: 99 });
    });
  });

  describe('getAnnualReport', () => {
    const sale = (neto: number, costo: number, extra = 0) => ({
      monto_neto: neto,
      monto_imp: 0,
      costo_neto: costo,
      costo_imp: 0,
      tipo_documento: { id: 39, tipo: 'Boleta' },
      sales_extra_cost_details: extra ? [{ monto: extra }] : [],
    });

    beforeEach(() => {
      // Solo el primer año pedido (2026) tiene ventas y compras
      salesRepository.find
        .mockResolvedValue([])
        .mockResolvedValueOnce([sale(1000, 400, 100), sale(500, 200)]);
      purchasesRepository.find.mockResolvedValue([]).mockResolvedValueOnce([
        {
          monto_neto_documento: 700,
          monto_imp_documento: 133,
          costo_neto_documento: 600,
          costo_imp_documento: 100,
        },
      ]);
      receptionRepository.find.mockResolvedValue([]);
      inventoryRepository.find.mockResolvedValue([]);
      mockReportDataRepository.find
        .mockResolvedValue([])
        .mockResolvedValueOnce([{ dato: '40455' }, { dato: '50212' }]);
      financesService.getYearlySummary.mockResolvedValue({ accounts: [] });
    });

    it('entrega el año pedido y los dos anteriores, con sus totales', async () => {
      const { data } = await service.getAnnualReport(2026);

      expect(data.years.map((y) => y.year)).toEqual([2026, 2025, 2024]);
      expect(data.years[0].sales).toEqual({
        count: 2,
        total: 1500,
        cost: 600,
        extraCosts: 100,
        profit: 800,
        netProfit: 800,
        margin: (800 / 1500) * 100,
        averageTicket: 750,
      });
      expect(data.years[0].purchases).toEqual({
        count: 1,
        total: 833,
        cost: 700,
      });
      // Sin ventas no hay división por cero
      expect(data.years[1].sales.margin).toBe(0);
      expect(data.years[1].sales.averageTicket).toBe(0);
    });

    it('suma los impuestos pagados de cada año', async () => {
      const { data } = await service.getAnnualReport(2026);

      expect(data.years.map((y) => y.taxesPaid)).toEqual([90667, null, null]);
      expect(mockReportDataRepository.find).toHaveBeenCalledWith({
        where: { año: 2026, reportDataType: { id: 20 } },
      });
    });

    it('entrega el reporte aunque fallen las finanzas', async () => {
      financesService.getYearlySummary.mockRejectedValue(
        new Error('sin tabla'),
      );

      const { data } = await service.getAnnualReport(2026);

      expect(data.years[0].finances).toBeNull();
      expect(data.years[0].sales.total).toBe(1500);
    });

    it('rechaza un año inválido', async () => {
      await expect(service.getAnnualReport(26)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('getMonthlySales: período de comparación', () => {
    const vacio = { data: [] as unknown[] };

    const espiar = () => {
      const ventas = jest
        .spyOn(service, 'getMonthlySalesData')
        .mockResolvedValue(vacio as any);
      const compras = jest
        .spyOn(service, 'getPurchasesTotal')
        .mockResolvedValue(0);
      const acumulado = {
        total: 0,
        count: 0,
        cost: 0,
        gross: 0,
        extraCosts: 0,
      };
      jest
        .spyOn(service as any, 'getYearlyAccumulated')
        .mockResolvedValue(acumulado);
      jest
        .spyOn(service as any, 'getPurchasesYearlyAccumulated')
        .mockResolvedValue(0);
      return { ventas, compras };
    };

    it('compara enero con diciembre del año anterior', async () => {
      const { ventas, compras } = espiar();

      await service.getMonthlySales(1, 2027);

      expect(ventas).toHaveBeenCalledWith(12, 2026);
      expect(ventas).toHaveBeenCalledWith(1, 2026);
      expect(compras).toHaveBeenCalledWith(12, 2026);
    });

    it('calcula la ganancia neta acumulada de cada año con sus propias ventas', async () => {
      espiar();
      jest
        .spyOn(service, 'getYearlyAccumulated')
        .mockImplementation(async (year) => ({
          total: year === 2026 ? 1000 : 700,
          count: 1,
          cost: 0,
          gross: 0,
          extraCosts: 0,
        }));
      jest
        .spyOn(service, 'getPurchasesYearlyAccumulated')
        .mockImplementation(async (year) => (year === 2026 ? 400 : 300));

      const { data } = await service.getMonthlySales(12, 2026);

      expect(data.netProfitYear).toBe(600);
      expect(data.netProfitYearPrev).toBe(400);
    });

    it('toma las compras del mes anterior del mismo año', async () => {
      const { ventas, compras } = espiar();

      await service.getMonthlySales(5, 2026);

      expect(ventas).toHaveBeenCalledWith(4, 2026);
      expect(compras).toHaveBeenCalledWith(4, 2026);
      expect(compras).toHaveBeenCalledWith(5, 2025);
      expect(compras).not.toHaveBeenCalledWith(4, 2025);
    });
  });
});
