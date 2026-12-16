import { BadRequestException } from '@nestjs/common';
import {
  calcularTotalesVenta,
  obtenerOCrearCostoExtra,
  registrarVenta,
} from './registrar-venta';
import { Sales } from './entities/sales.entity';
import { SalesDetails } from './entities/sales-details.entity';
import { SalesExtraCosts } from './entities/sales-extra-costs.entity';
import { SalesExtraCostDetails } from './entities/sales-extra-cost-details.entity';
import { Products } from '../products/entities/products.entity';
import { ProductMovementDetail } from '../products-movements/entities/product_movement_detail.entity';

describe('registrarVenta', () => {
  let stockDisponible: boolean;
  const qb: any = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    setParameters: jest.fn().mockReturnThis(),
    execute: jest.fn(async () => ({ affected: stockDisponible ? 1 : 0 })),
  };
  const manager: any = {
    createQueryBuilder: jest.fn(() => qb),
    findOne: jest.fn(async (clase: unknown) =>
      clase === Products ? { id: 1, stock: 1 } : { id: 2 },
    ),
    save: jest.fn(async (entidad: any) => {
      if (entidad instanceof Sales) entidad.id = 50;
      return entidad;
    }),
  };
  const guardadosDe = (clase: new () => unknown) =>
    manager.save.mock.calls
      .map(([e]: any[]) => e)
      .filter((e: unknown) => e instanceof clase);

  const linea = (cambios: any = {}) => ({
    articulo: { id: 1, descripcion: 'Delantal' } as Products,
    cantidad: 2,
    precio_neto: 1000,
    precio_imp: 190,
    costo_neto: 500,
    costo_imp: 95,
    ...cambios,
  });
  const datos = (cambios: any = {}) => ({
    documento: 10,
    tipo_documento: { id: 1 } as any,
    cliente: { rut: '1-9' } as any,
    medio_pago: { id: 1 } as any,
    usuario: 4,
    lineas: [linea()],
    ...cambios,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    stockDisponible = true;
  });

  it('calcula los totales desde las líneas si no se indican', async () => {
    const venta = await registrarVenta(
      manager,
      datos({ lineas: [linea(), linea({ cantidad: 1 })] }),
    );

    expect(venta.monto_neto).toBe(3000);
    expect(venta.monto_imp).toBe(570);
    expect(venta.costo_neto).toBe(1500);
    expect(venta.costo_imp).toBe(285);
    expect(venta.usuario).toBe(4);
  });

  it('respeta los totales indicados', async () => {
    const totales = {
      monto_neto: 1,
      monto_imp: 2,
      costo_neto: 3,
      costo_imp: 4,
    };
    const venta = await registrarVenta(manager, datos({ totales }));

    expect(venta).toEqual(expect.objectContaining(totales));
  });

  it('guarda detalle, movimiento y costos extra, y la venta ML de origen', async () => {
    const tipo = { id: 3, name: 'Envío ML' } as SalesExtraCosts;
    const venta = await registrarVenta(
      manager,
      datos({ costosExtra: [{ tipo, monto: 3990 }], venta_ml_id: 77 }),
    );

    expect(venta.venta_ml_id).toBe(77);
    expect(guardadosDe(SalesDetails)).toHaveLength(1);
    const [movimiento] = guardadosDe(ProductMovementDetail) as any[];
    expect(movimiento).toEqual(
      expect.objectContaining({ cantidad: 2, id_movimiento: 50 }),
    );
    const [costo] = guardadosDe(SalesExtraCostDetails) as any[];
    expect(costo).toEqual(
      expect.objectContaining({ costo_extra: tipo, monto: 3990 }),
    );
  });

  it('sin stock suficiente lanza BadRequestException con el disponible', async () => {
    stockDisponible = false;

    await expect(registrarVenta(manager, datos())).rejects.toThrow(
      new BadRequestException(
        'Stock insuficiente para "Delantal" (disponible: 1, solicitado: 2).',
      ),
    );
    expect(guardadosDe(SalesDetails)).toHaveLength(0);
  });

  it('calcularTotalesVenta suma unitario × cantidad', () => {
    expect(calcularTotalesVenta([linea({ cantidad: 3 })])).toEqual({
      monto_neto: 3000,
      monto_imp: 570,
      costo_neto: 1500,
      costo_imp: 285,
    });
  });

  describe('obtenerOCrearCostoExtra', () => {
    it('devuelve el existente', async () => {
      manager.findOne.mockResolvedValueOnce({ id: 9, name: 'Envío ML' });

      const tipo = await obtenerOCrearCostoExtra(manager, 'Envío ML');

      expect(tipo.id).toBe(9);
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('lo crea si no existe', async () => {
      manager.findOne.mockResolvedValueOnce(null);

      const tipo = await obtenerOCrearCostoExtra(manager, 'Comisión ML');

      expect(tipo).toBeInstanceOf(SalesExtraCosts);
      expect(tipo.name).toBe('Comisión ML');
    });
  });
});
