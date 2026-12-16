import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException } from '@nestjs/common';
import { ReportsService } from './reports.service';
import { Sales } from '../sales/entities/sales.entity';
import { Purchases } from '../purchases/entities/purchases.entity';
import { ReportDataType } from './entities/report-data-type.entity';
import { ReportData } from './entities/report-data.entity';
import { GoogleLoggingService } from 'src/common/services/google-logging.service';

describe('ReportsService', () => {
  let service: ReportsService;

  const mockReportDataTypeRepository = {
    findOne: jest.fn(),
    find: jest.fn(),
    save: jest.fn(),
  };

  const mockReportDataRepository = {
    findOne: jest.fn(),
    save: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReportsService,
        { provide: getRepositoryToken(Sales), useValue: {} },
        { provide: getRepositoryToken(Purchases), useValue: {} },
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
