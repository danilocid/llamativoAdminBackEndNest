import { InjectRepository } from '@nestjs/typeorm';
import { Sales } from '../sales/entities/sales.entity';
import { Purchases } from '../purchases/entities/purchases.entity';
import { Repository, Between, LessThan, MoreThanOrEqual, And } from 'typeorm';
import { ReportDataType } from './entities/report-data-type.entity';
import { ReportDataTypeDto } from './dto/report-data-type.dto';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ReportData } from './entities/report-data.entity';
import { InsertReportDataDto } from './dto/insert-report-data.dto';
import { GoogleLoggingService } from 'src/common/services/google-logging.service';
import { Injectable } from '@nestjs/common';
import { Reception } from '../receptions/entities/reception.entity';
import { Inventory } from '../inventory/entities/inventory.entity';
import { FinancesService } from '../finances/finances.service';
import { AnnualReportYear } from './annual-report.types';

/** Id de "Impuestos Pagados" en `tipo_dato_resumen` */
const TAXES_PAID_TYPE_ID = 20;

/** Tipo de documento presente en alguno de los periodos comparados */
export interface TipoDocumentoReporte {
  id: number;
  name: string;
}

/** Ventas de un mes agrupadas por tipo de documento */
export interface VentasPorTipoDocumento extends TipoDocumentoReporte {
  total: number;
  count: number;
  cost: number;
  gross: number;
  extraCosts: number;
}

/** Fila del resumen mensual: un tipo de documento en los tres periodos comparados */
export interface FilaResumenVentas extends TipoDocumentoReporte {
  currentMonth: number;
  currentMonthCount: number;
  previousMonth: number;
  previousMonthCount: number;
  previousYear: number;
  previousYearCount: number;
  currentMonthExtraCosts: number;
  previousMonthExtraCosts: number;
  previousYearExtraCosts: number;
}

@Injectable()
export class ReportsService {
  constructor(
    // Inject the Sales entity
    @InjectRepository(Sales)
    private salesRepository: Repository<Sales>,
    @InjectRepository(Purchases)
    private purchasesRepository: Repository<Purchases>,
    @InjectRepository(ReportDataType)
    private reportDataTypeRepository: Repository<ReportDataType>,
    @InjectRepository(ReportData)
    private reportDataRepository: Repository<ReportData>,
    @InjectRepository(Reception)
    private receptionRepository: Repository<Reception>,
    @InjectRepository(Inventory)
    private inventoryRepository: Repository<Inventory>,
    private readonly financesService: FinancesService,
    private readonly googleLoggingService: GoogleLoggingService,
  ) {}
  async getMonthlySales(month: number, year: number) {
    const currentMonthSales = await this.getMonthlySalesData(month, year);

    //get the sales of the previous month
    // Enero se compara con diciembre del año anterior
    const previousMonth = month === 1 ? 12 : month - 1;
    const previousMonthYear = month === 1 ? year - 1 : year;

    const previousMonthSales = await this.getMonthlySalesData(
      previousMonth,
      previousMonthYear,
    );

    // Mismo mes del año anterior
    const previousYearSales = await this.getMonthlySalesData(month, year - 1);

    // get the unique document types from the current month, previous month, and previous year
    const docTypes: TipoDocumentoReporte[] = [];
    currentMonthSales.data.forEach((sale) => {
      const docExist = docTypes.find((doc) => doc.id === sale.id);
      if (!docExist) {
        docTypes.push({
          id: sale.id,
          name: sale.name,
        });
      }
    });

    previousMonthSales.data.forEach((sale) => {
      const docExist = docTypes.find((doc) => doc.id === sale.id);
      if (!docExist) {
        docTypes.push({
          id: sale.id,
          name: sale.name,
        });
      }
    });

    previousYearSales.data.forEach((sale) => {
      const docExist = docTypes.find((doc) => doc.id === sale.id);
      if (!docExist) {
        docTypes.push({
          id: sale.id,
          name: sale.name,
        });
      }
    });

    // get the total amount of sales for each document type
    const sales: FilaResumenVentas[] = [];
    let totalCurrentMonth = 0;
    let totalPreviousMonth = 0;
    let totalPreviousYear = 0;
    let countCurrentMonth = 0;
    let countPreviousMonth = 0;
    let countPreviousYear = 0;
    let totalCurrentMonthCost = 0;
    let totalPreviousMonthCost = 0;
    let totalPreviousYearCost = 0;
    let totalGrossCurrentMonth = 0;
    let totalGrossPreviousMonth = 0;
    let totalGrossPreviousYear = 0;
    let totalCurrentMonthExtraCosts = 0;
    let totalPreviousMonthExtraCosts = 0;
    let totalPreviousYearExtraCosts = 0;
    docTypes.forEach((doc) => {
      const currentMonthDoc = currentMonthSales.data.find(
        (sale) => sale.id === doc.id,
      );
      const previousMonthDoc = previousMonthSales.data.find(
        (sale) => sale.id === doc.id,
      );
      const previousYearDoc = previousYearSales.data.find(
        (sale) => sale.id === doc.id,
      );

      sales.push({
        id: doc.id,
        name: doc.name,
        currentMonth: currentMonthDoc ? currentMonthDoc.total : 0,
        currentMonthCount: currentMonthDoc ? currentMonthDoc.count : 0,
        previousMonth: previousMonthDoc ? previousMonthDoc.total : 0,
        previousMonthCount: previousMonthDoc ? previousMonthDoc.count : 0,
        previousYear: previousYearDoc ? previousYearDoc.total : 0,
        previousYearCount: previousYearDoc ? previousYearDoc.count : 0,
        currentMonthExtraCosts: currentMonthDoc
          ? currentMonthDoc.extraCosts
          : 0,
        previousMonthExtraCosts: previousMonthDoc
          ? previousMonthDoc.extraCosts
          : 0,
        previousYearExtraCosts: previousYearDoc
          ? previousYearDoc.extraCosts
          : 0,
      });

      totalCurrentMonth += currentMonthDoc ? currentMonthDoc.total : 0;
      totalPreviousMonth += previousMonthDoc ? previousMonthDoc.total : 0;
      totalPreviousYear += previousYearDoc ? previousYearDoc.total : 0;
      countCurrentMonth += currentMonthDoc ? currentMonthDoc.count : 0;
      countPreviousMonth += previousMonthDoc ? previousMonthDoc.count : 0;
      countPreviousYear += previousYearDoc ? previousYearDoc.count : 0;

      totalCurrentMonthCost += currentMonthDoc ? currentMonthDoc.cost : 0;
      totalPreviousMonthCost += previousMonthDoc ? previousMonthDoc.cost : 0;
      totalPreviousYearCost += previousYearDoc ? previousYearDoc.cost : 0;

      totalGrossCurrentMonth += currentMonthDoc ? currentMonthDoc.gross : 0;
      totalGrossPreviousMonth += previousMonthDoc ? previousMonthDoc.gross : 0;
      totalGrossPreviousYear += previousYearDoc ? previousYearDoc.gross : 0;

      totalCurrentMonthExtraCosts += currentMonthDoc
        ? currentMonthDoc.extraCosts
        : 0;
      totalPreviousMonthExtraCosts += previousMonthDoc
        ? previousMonthDoc.extraCosts
        : 0;
      totalPreviousYearExtraCosts += previousYearDoc
        ? previousYearDoc.extraCosts
        : 0;
    });

    await this.googleLoggingService.log(
      'Reporte mensual de ventas generado exitosamente',
      {
        totalCurrentMonth,
        totalPreviousMonth,
        totalPreviousYear,
        countCurrentMonth,
        countPreviousMonth,
        countPreviousYear,
        totalCurrentMonthExtraCosts,
        totalPreviousMonthExtraCosts,
        totalPreviousYearExtraCosts,
      },
      'INFO',
      'getMonthlySales',
      'reports',
    );

    // Acumulado del año en curso (enero al mes actual)
    const yearlyData = await this.getYearlyAccumulated(year, month);

    // Acumulado del año anterior (enero al mismo mes)
    const previousYearAccumulated = await this.getYearlyAccumulated(
      year - 1,
      month,
    );

    // Total de compras del mes (costo neto + impuesto)
    const purchasesCurrentMonth = await this.getPurchasesTotal(month, year);
    const purchasesPreviousMonth = await this.getPurchasesTotal(
      previousMonth,
      previousMonthYear,
    );
    const purchasesPreviousYear = await this.getPurchasesTotal(month, year - 1);
    const purchasesYear = await this.getPurchasesYearlyAccumulated(year, month);
    const purchasesYearPrev = await this.getPurchasesYearlyAccumulated(
      year - 1,
      month,
    );

    // Ganancia neta: ventas totales - costo total facturas de compras
    const netProfitCurrentMonth = totalCurrentMonth - purchasesCurrentMonth;
    const netProfitPreviousMonth = totalPreviousMonth - purchasesPreviousMonth;
    const netProfitPreviousYear = totalPreviousYear - purchasesPreviousYear;
    const netProfitYear = yearlyData.total - purchasesYear;

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Ventas mensuales obtenidas.',
      data: {
        sales,
        totalCurrentMonth,
        totalPreviousMonth,
        totalPreviousYear,
        countCurrentMonth,
        countPreviousMonth,
        countPreviousYear,
        totalCurrentMonthCost,
        totalPreviousMonthCost,
        totalPreviousYearCost,
        totalGrossCurrentMonth,
        totalGrossPreviousMonth,
        totalGrossPreviousYear,
        totalCurrentMonthExtraCosts,
        totalPreviousMonthExtraCosts,
        totalPreviousYearExtraCosts,
        // Acumulado anual
        totalYear: yearlyData.total,
        countYear: yearlyData.count,
        totalCostYear: yearlyData.cost,
        totalGrossYear: yearlyData.gross,
        totalExtraCostsYear: yearlyData.extraCosts,
        // Acumulado año anterior
        totalYearPrev: previousYearAccumulated.total,
        countYearPrev: previousYearAccumulated.count,
        totalCostYearPrev: previousYearAccumulated.cost,
        totalGrossYearPrev: previousYearAccumulated.gross,
        totalExtraCostsYearPrev: previousYearAccumulated.extraCosts,
        // Compras del mes
        purchasesCurrentMonth,
        purchasesPreviousMonth,
        purchasesPreviousYear,
        purchasesYear,
        purchasesYearPrev,
        // Ganancia neta (ventas - costos facturas de compras)
        netProfitCurrentMonth,
        netProfitPreviousMonth,
        netProfitPreviousYear,
        netProfitYear,
        netProfitYearPrev: previousYearAccumulated.total - purchasesYearPrev,
      },
    };
  }

  async getYearlyAccumulated(year: number, upToMonth: number) {
    const initialDate = new Date(year, 0, 1, 0, 0, 0);
    const finalDate = new Date(year, upToMonth, 0, 23, 59, 59);

    const sales = await this.salesRepository.find({
      where: {
        fecha: Between(initialDate, finalDate),
      },
      relations: [
        'tipo_documento',
        'sales_extra_cost_details',
        'sales_extra_cost_details.costo_extra',
      ],
    });

    let total = 0;
    let count = 0;
    let cost = 0;
    let gross = 0;
    let extraCosts = 0;

    sales.forEach((sale) => {
      const saleExtraCosts =
        sale.sales_extra_cost_details?.reduce(
          (sum, detail) => sum + detail.monto,
          0,
        ) || 0;

      total += sale.monto_neto + sale.monto_imp;
      count += 1;
      cost += sale.costo_neto + sale.costo_imp;
      gross +=
        sale.monto_neto +
        sale.monto_imp -
        (sale.costo_neto + sale.costo_imp) -
        saleExtraCosts;
      extraCosts += saleExtraCosts;
    });

    return { total, count, cost, gross, extraCosts };
  }

  async getPurchasesTotal(month: number, year: number) {
    const initialDate = new Date(year, month - 1, 1, 0, 0, 0);
    const finalDate = new Date(year, month, 0, 23, 59, 59);

    const purchases = await this.purchasesRepository.find({
      where: {
        fecha_documento: Between(initialDate, finalDate),
      },
    });

    let total = 0;
    purchases.forEach((purchase) => {
      total += purchase.costo_neto_documento + purchase.costo_imp_documento;
    });

    return total;
  }

  async getPurchasesYearlyAccumulated(year: number, upToMonth: number) {
    const initialDate = new Date(year, 0, 1, 0, 0, 0);
    const finalDate = new Date(year, upToMonth, 0, 23, 59, 59);

    const purchases = await this.purchasesRepository.find({
      where: {
        fecha_documento: Between(initialDate, finalDate),
      },
    });

    let total = 0;
    purchases.forEach((purchase) => {
      total += purchase.costo_neto_documento + purchase.costo_imp_documento;
    });

    return total;
  }

  async getMonthlySalesData(month: number, year: number) {
    // Get all sales from the given month and year
    // Return the total amount of sales
    // get a report of the sales for the given month and year
    //the report is a result of the sum of the total amount of all sales, by document type
    //the report is grouped by document type

    const initialDate = new Date(year, month - 1, 1, 0, 0, 0);
    const finalDate = new Date(year, month, 0, 23, 59, 59);
    const docTypes = await this.getSalesByDocumentType(initialDate, finalDate);

    await this.googleLoggingService.log(
      'Datos de ventas mensuales procesados',
      {
        month,
        year,
        salesCount: docTypes.reduce((sum, doc) => sum + doc.count, 0),
        docTypesCount: docTypes.length,
      },
      'INFO',
      'getMonthlySalesData',
      'reports',
    );

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Ventas mensuales obtenidas.',
      data: docTypes,
    };
  }

  /**
   * Resumen anual: el año pedido y los dos anteriores, del más nuevo al más
   * antiguo. Son años calendario completos (el año en curso, hasta hoy).
   */
  async getAnnualReport(year: number) {
    if (year < 2000 || year > 9999) {
      throw new BadRequestException('Año inválido.');
    }

    const years = await Promise.all(
      [year, year - 1, year - 2].map((y) => this.getAnnualReportYear(y)),
    );

    await this.googleLoggingService.log(
      'Reporte anual generado exitosamente',
      { year, salesCount: years.map((y) => y.sales.count) },
      'INFO',
      'getAnnualReport',
      'reports',
    );

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Reporte anual obtenido.',
      data: { year, years },
    };
  }

  private async getAnnualReportYear(year: number): Promise<AnnualReportYear> {
    const start = new Date(year, 0, 1);
    const nextYear = new Date(year + 1, 0, 1);
    const inYear = () => And(MoreThanOrEqual(start), LessThan(nextYear));

    const [documents, purchases, receptions, adjustments, finances, taxes] =
      await Promise.all([
        this.getSalesByDocumentType(start, new Date(year, 11, 31, 23, 59, 59)),
        this.purchasesRepository.find({ where: { fecha_documento: inYear() } }),
        this.receptionRepository.find({ where: { fecha: inYear() } }),
        this.inventoryRepository.find({ where: { createdAt: inYear() } }),
        this.getAnnualFinances(year),
        this.reportDataRepository.find({
          where: { año: year, reportDataType: { id: TAXES_PAID_TYPE_ID } },
        }),
      ]);

    const sum = <T>(rows: T[], value: (row: T) => number) =>
      rows.reduce((total, row) => total + value(row), 0);

    const count = sum(documents, (d) => d.count);
    const total = sum(documents, (d) => d.total);
    const profit = sum(documents, (d) => d.gross);
    const purchasesCost = sum(
      purchases,
      (p) => p.costo_neto_documento + p.costo_imp_documento,
    );

    return {
      year,
      sales: {
        count,
        total,
        cost: sum(documents, (d) => d.cost),
        extraCosts: sum(documents, (d) => d.extraCosts),
        profit,
        // Igual que en el reporte mensual: ventas menos facturas de compra
        netProfit: total - purchasesCost,
        margin: total ? (profit / total) * 100 : 0,
        averageTicket: count ? total / count : 0,
      },
      // El dato se guarda como texto
      taxesPaid: taxes.length ? sum(taxes, (t) => Number(t.dato) || 0) : null,
      documents: documents.map(({ id, name, count, total }) => ({
        id,
        name,
        count,
        total,
      })),
      purchases: {
        count: purchases.length,
        total: sum(
          purchases,
          (p) => p.monto_neto_documento + p.monto_imp_documento,
        ),
        cost: purchasesCost,
      },
      receptions: {
        count: receptions.length,
        units: sum(receptions, (r) => r.unidades),
        netCost: sum(receptions, (r) => r.costo_neto),
        totalCost: sum(receptions, (r) => r.costo_neto + r.costo_imp),
      },
      adjustments: {
        count: adjustments.length,
        unitsIn: sum(adjustments, (a) => a.entradas),
        unitsOut: sum(adjustments, (a) => a.salidas),
        totalCost: sum(adjustments, (a) => a.costo_neto + a.costo_imp),
      },
      finances,
    };
  }

  /** Si finanzas falla, el resto del reporte se entrega igual (sin la sección) */
  private async getAnnualFinances(
    year: number,
  ): Promise<AnnualReportYear['finances']> {
    try {
      return await this.financesService.getYearlySummary(year);
    } catch (error) {
      await this.googleLoggingService.log(
        'No se pudo obtener el resumen financiero del reporte anual',
        { year, error: error instanceof Error ? error.message : String(error) },
        'ERROR',
        'getAnnualFinances',
        'reports',
      );
      return null;
    }
  }

  /** Ventas entre dos fechas, agrupadas por tipo de documento */
  private async getSalesByDocumentType(
    initialDate: Date,
    finalDate: Date,
  ): Promise<VentasPorTipoDocumento[]> {
    const sales = await this.salesRepository.find({
      where: {
        fecha: Between(initialDate, finalDate),
      },
      relations: [
        'tipo_documento',
        'sales_extra_cost_details',
        'sales_extra_cost_details.costo_extra',
      ],
    });

    const docTypes: VentasPorTipoDocumento[] = [];
    sales.forEach((sale) => {
      // Calculate extra costs for this sale
      const extraCostsTotal =
        sale.sales_extra_cost_details?.reduce(
          (sum, detail) => sum + detail.monto,
          0,
        ) || 0;

      // If the document type is not in the object, add it
      const docExist = docTypes.find(
        (doc) => doc.id === sale.tipo_documento.id,
      );
      if (!docExist) {
        docTypes.push({
          id: sale.tipo_documento.id,
          name: sale.tipo_documento.tipo,
          total: sale.monto_neto + sale.monto_imp,
          count: 1,
          cost: sale.costo_neto + sale.costo_imp,
          gross:
            sale.monto_neto +
            sale.monto_imp -
            (sale.costo_neto + sale.costo_imp) -
            extraCostsTotal,
          extraCosts: extraCostsTotal,
        });
      } else {
        // If the document type is already in the object, sum the total amount
        docExist.total += sale.monto_neto + sale.monto_imp;
        docExist.count += 1;
        docExist.cost += sale.costo_neto + sale.costo_imp;
        docExist.gross +=
          sale.monto_neto +
          sale.monto_imp -
          (sale.costo_neto + sale.costo_imp) -
          extraCostsTotal;
        docExist.extraCosts += extraCostsTotal;
      }
    });

    return docTypes;
  }

  // get report data types
  async getReportDataTypes(activo: boolean) {
    // Get all report data types
    // Return the report data types that are active
    // get all report data types
    //return all report data types that are active
    let reportDataTypes: ReportDataType[];
    if (activo == true) {
      reportDataTypes = await this.reportDataTypeRepository.find({
        where: {
          activo: true,
        },
        order: {
          orden: 'ASC',
        },
      });
    } else {
      reportDataTypes = await this.reportDataTypeRepository.find({
        order: {
          orden: 'ASC',
        },
      });
    }

    await this.googleLoggingService.log(
      'Tipos de datos de reporte obtenidos',
      { activo, count: reportDataTypes.length },
      'INFO',
      'getReportDataTypes',
      'reports',
    );

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Tipos de datos de reporte obtenidos.',
      data: reportDataTypes,
    };
  }

  // update report data type
  async updateReportDataType(id: number, reportDataTypeDto: ReportDataTypeDto) {
    // Update the report data type with the given id
    // Return the updated report data type
    //update the report data type with the given id
    const reportDataType = await this.reportDataTypeRepository.findOne({
      where: {
        id,
      },
    });
    if (!reportDataType) {
      throw new NotFoundException('Tipo de dato de reporte no encontrado.');
    }

    // if the report data type order is different from the current one, update the order of the other report data types
    // the order of the report data types must be consecutive numbers starting from 1
    //update the report data type only if the order is greater than the current new order
    if (reportDataType.orden > reportDataTypeDto.orden) {
      // Actualizar elementos con orden entre el nuevo y el viejo
      const reportDataTypes = await this.reportDataTypeRepository.find({
        where: {
          orden: Between(reportDataTypeDto.orden, reportDataType.orden - 1),
        },
      });

      for (const rdt of reportDataTypes) {
        rdt.orden = rdt.orden + 1;
        await this.reportDataTypeRepository.save(rdt);
      }
    } else if (reportDataType.orden < reportDataTypeDto.orden) {
      // Actualizar elementos con orden entre el viejo y el nuevo
      const reportDataTypes = await this.reportDataTypeRepository.find({
        where: {
          orden: Between(reportDataType.orden + 1, reportDataTypeDto.orden),
        },
      });

      for (const rdt of reportDataTypes) {
        rdt.orden = rdt.orden - 1;
        await this.reportDataTypeRepository.save(rdt);
      }
    }

    reportDataType.dato = reportDataTypeDto.dato;
    reportDataType.orden = reportDataTypeDto.orden;
    reportDataType.activo = reportDataTypeDto.activo == 1 ? true : false;
    reportDataType.isNumber = reportDataTypeDto.isNumber == 1 ? true : false;
    reportDataType.isMoney = reportDataTypeDto.isMoney == 1 ? true : false;
    reportDataType.updatedAt = new Date();
    reportDataType.createdAt = new Date();

    await this.reportDataTypeRepository.save(reportDataType);

    await this.googleLoggingService.log(
      'Tipo de dato de reporte actualizado exitosamente',
      { id, reportDataTypeId: reportDataType.id },
      'INFO',
      'updateReportDataType',
      'reports',
    );

    //update the report data type order

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Tipo de dato de reporte actualizado.',
      data: reportDataType,
    };
  }

  //create report data type
  async createReportDataType(reportDataTypeDto: ReportDataTypeDto) {
    // Create a new report data type
    // Return the created report data type
    //create a new report data type

    // check if the data type already exists
    const reportDataTypeExist = await this.reportDataTypeRepository.findOne({
      where: {
        dato: reportDataTypeDto.dato,
      },
    });

    if (reportDataTypeExist) {
      throw new BadRequestException('El tipo de dato de reporte ya existe.');
    }
    const reportDataType = new ReportDataType();
    reportDataType.dato = reportDataTypeDto.dato;
    reportDataType.orden = reportDataTypeDto.orden;
    reportDataType.activo = reportDataTypeDto.activo == 1 ? true : false;
    reportDataType.isNumber = reportDataTypeDto.isNumber == 1 ? true : false;
    reportDataType.isMoney = reportDataTypeDto.isMoney == 1 ? true : false;
    reportDataType.createdAt = new Date();
    reportDataType.updatedAt = new Date();

    await this.reportDataTypeRepository.save(reportDataType);

    const reportDataTypes = await this.reportDataTypeRepository.find({
      order: {
        orden: 'ASC',
      },
    });

    for (let i = 0; i < reportDataTypes.length; i++) {
      reportDataTypes[i].orden = i + 1;
      await this.reportDataTypeRepository.save(reportDataTypes[i]);
    }

    await this.googleLoggingService.log(
      'Tipo de dato de reporte creado exitosamente',
      { reportDataTypeId: reportDataType.id, dato: reportDataType.dato },
      'INFO',
      'createReportDataType',
      'reports',
    );

    return {
      serverResponseCode: 201,
      serverResponseMessage: 'Tipo de dato de reporte creado.',
      data: reportDataType,
    };
  }

  // get report data
  async getReportData(month: number, year: number) {
    // Get all report data from the given month and year
    // Return the report data
    //get all report data for the given month and year

    const reportData = await this.reportDataRepository.find({
      where: {
        mes: month,
        año: year,
      },
      relations: ['reportDataType'],
    });

    await this.googleLoggingService.log(
      'Datos de reporte obtenidos exitosamente',
      { month, year, count: reportData.length },
      'INFO',
      'getReportData',
      'reports',
    );

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Datos de reporte obtenidos.',
      data: reportData,
    };
  }

  // insertReportData
  async insertReportData(data: InsertReportDataDto) {
    // Insert the report data
    // Return the inserted report data
    //insert the report data

    // check if the report data already exists
    const reportDataExist = await this.reportDataRepository.findOne({
      where: {
        mes: data.mes,
        año: data.año,
      },
    });

    if (reportDataExist) {
      throw new BadRequestException('Los datos de reporte ya existen.');
    }

    // Validar todos los tipos antes de guardar nada
    const tipos = new Map<number, ReportDataType>();
    for (const d of data.data) {
      const tipo = await this.reportDataTypeRepository.findOne({
        where: { id: d.id },
      });
      if (!tipo) {
        throw new NotFoundException(`Tipo de dato ${d.id} no encontrado.`);
      }
      tipos.set(d.id, tipo);
    }

    for (const d of data.data) {
      const reportData = new ReportData();
      reportData.mes = data.mes;
      reportData.año = data.año;
      reportData.dato = d.valor;
      reportData.reportDataType = tipos.get(d.id) as ReportDataType;
      reportData.createdAt = new Date();
      await this.reportDataRepository.save(reportData);
    }

    await this.googleLoggingService.log(
      'Datos de reporte insertados exitosamente',
      { mes: data.mes, año: data.año, dataCount: data.data.length },
      'INFO',
      'insertReportData',
      'reports',
    );

    return {
      serverResponseCode: 201,
      serverResponseMessage: 'Datos de reporte insertados.',
    };
  }
}
