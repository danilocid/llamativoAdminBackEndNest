import { PeriodFinanceSummary } from '../finances/finances.service';

/** Totales de un año en el resumen anual (`GET /reports/annual/:year`) */
export interface AnnualReportYear {
  year: number;
  sales: {
    count: number;
    total: number;
    cost: number;
    extraCosts: number;
    /** Ventas menos costo y costos extra */
    profit: number;
    /** Ventas menos el costo de las facturas de compra */
    netProfit: number;
    /** `profit` sobre las ventas, en % */
    margin: number;
    averageTicket: number;
  };
  /** Suma de los impuestos cargados mes a mes (`null`: ningún mes cargado) */
  taxesPaid: number | null;
  /** Ventas por tipo de documento */
  documents: { id: number; name: string; count: number; total: number }[];
  purchases: { count: number; total: number; cost: number };
  receptions: {
    count: number;
    units: number;
    netCost: number;
    totalCost: number;
  };
  adjustments: {
    count: number;
    unitsIn: number;
    unitsOut: number;
    totalCost: number;
  };
  /** `null` si no se pudo obtener */
  finances: PeriodFinanceSummary | null;
}
