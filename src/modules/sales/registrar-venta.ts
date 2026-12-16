import {
  BadRequestException,
  InternalServerErrorException,
} from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { descontarStock } from 'src/common/utils/stock.util';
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

/** Una línea de la venta, con el producto ya validado */
export interface LineaVenta {
  articulo: Products;
  cantidad: number;
  precio_neto: number;
  precio_imp: number;
  costo_neto: number;
  costo_imp: number;
}

/** Un costo extra de la venta (envío, comisión...) */
export interface CostoExtraVenta {
  tipo: SalesExtraCosts;
  monto: number;
}

export interface TotalesVenta {
  monto_neto: number;
  monto_imp: number;
  costo_neto: number;
  costo_imp: number;
}

/** Todo lo necesario para registrar una venta; las referencias ya validadas */
export interface DatosVenta {
  documento: number;
  tipo_documento: DocumentType;
  cliente: Entities;
  medio_pago: PaymentMethod;
  usuario: number;
  lineas: LineaVenta[];
  costosExtra?: CostoExtraVenta[];
  /** Si no se indican, se calculan desde las líneas */
  totales?: TotalesVenta;
  /** Venta de Mercado Libre de la que proviene, si corresponde */
  venta_ml_id?: number;
}

/** Totales de la venta: precio y costo unitarios por la cantidad de cada línea */
export function calcularTotalesVenta(lineas: LineaVenta[]): TotalesVenta {
  return lineas.reduce(
    (totales, l) => ({
      monto_neto: totales.monto_neto + l.precio_neto * l.cantidad,
      monto_imp: totales.monto_imp + l.precio_imp * l.cantidad,
      costo_neto: totales.costo_neto + l.costo_neto * l.cantidad,
      costo_imp: totales.costo_imp + l.costo_imp * l.cantidad,
    }),
    { monto_neto: 0, monto_imp: 0, costo_neto: 0, costo_imp: 0 },
  );
}

/**
 * Registra una venta dentro de una transacción ya abierta: cabecera, costos
 * extra, detalle, descuento atómico de stock y movimientos de stock.
 *
 * Es el único lugar donde se escribe una venta: lo usan la venta manual
 * (`POST /sales`) y la asociación de una venta de Mercado Libre. Si un
 * producto no tiene stock suficiente lanza BadRequestException y, como corre
 * en la transacción del llamador, no queda nada guardado.
 */
export async function registrarVenta(
  manager: EntityManager,
  datos: DatosVenta,
): Promise<Sales> {
  const totales = datos.totales ?? calcularTotalesVenta(datos.lineas);

  const sale = new Sales();
  sale.documento = datos.documento;
  sale.tipo_documento = datos.tipo_documento;
  sale.cliente = datos.cliente;
  sale.medio_pago = datos.medio_pago;
  sale.monto_neto = totales.monto_neto;
  sale.monto_imp = totales.monto_imp;
  sale.costo_neto = totales.costo_neto;
  sale.costo_imp = totales.costo_imp;
  sale.fecha = new Date();
  sale.usuario = datos.usuario;
  if (datos.venta_ml_id) {
    sale.venta_ml_id = datos.venta_ml_id;
  }
  const saleSaved = await manager.save(sale);

  for (const costo of datos.costosExtra ?? []) {
    const detalleCosto = new SalesExtraCostDetails();
    detalleCosto.venta = saleSaved;
    detalleCosto.costo_extra = costo.tipo;
    detalleCosto.monto = costo.monto;
    await manager.save(detalleCosto);
  }

  const tipoMovimiento = await manager.findOne(ProductMovementType, {
    where: { tipo_movimiento: 'venta' },
  });
  if (!tipoMovimiento) {
    throw new InternalServerErrorException(
      'Falta el tipo de movimiento "venta".',
    );
  }

  for (const linea of datos.lineas) {
    // Descontar stock de forma atómica: falla si no alcanza (también cuando
    // el mismo producto aparece en varias líneas)
    const descontado = await descontarStock(
      manager,
      linea.articulo.id,
      linea.cantidad,
    );
    if (!descontado) {
      const actual = await manager.findOne(Products, {
        where: { id: linea.articulo.id },
      });
      throw new BadRequestException(
        `Stock insuficiente para "${linea.articulo.descripcion}" ` +
          `(disponible: ${actual?.stock ?? 0}, solicitado: ${linea.cantidad}).`,
      );
    }

    const detail = new SalesDetails();
    detail.venta = saleSaved;
    detail.articulo = linea.articulo;
    detail.cantidad = linea.cantidad;
    detail.precio_neto = linea.precio_neto;
    detail.precio_imp = linea.precio_imp;
    detail.costo_neto = linea.costo_neto;
    detail.costo_imp = linea.costo_imp;
    await manager.save(detail);

    const movimiento = new ProductMovementDetail();
    movimiento.producto = linea.articulo;
    movimiento.cantidad = linea.cantidad;
    movimiento.createdAt = new Date();
    movimiento.movimiento = tipoMovimiento;
    movimiento.id_movimiento = saleSaved.id;
    await manager.save(movimiento);
  }

  return saleSaved;
}

/** Busca un tipo de costo extra por nombre y lo crea si no existe */
export async function obtenerOCrearCostoExtra(
  manager: EntityManager,
  nombre: string,
): Promise<SalesExtraCosts> {
  const existente = await manager.findOne(SalesExtraCosts, {
    where: { name: nombre },
  });
  if (existente) {
    return existente;
  }
  const nuevo = new SalesExtraCosts();
  nuevo.name = nombre;
  return manager.save(nuevo);
}
