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
        { provide: getRepositoryToken(ReportData), useValue: {} },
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
});
