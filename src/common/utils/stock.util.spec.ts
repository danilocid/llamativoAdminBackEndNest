import { EntityManager } from 'typeorm';
import { Products } from '../../modules/products/entities/products.entity';
import { bloquearProducto, descontarStock, sumarStock } from './stock.util';

describe('stock.util', () => {
  const crearManager = (affected: number) => {
    const qb = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      setParameters: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected }),
    };
    const manager = {
      createQueryBuilder: jest.fn(() => qb),
      findOne: jest.fn(),
    };
    return {
      qb,
      manager: manager as unknown as EntityManager & typeof manager,
    };
  };

  describe('descontarStock', () => {
    it('hace un UPDATE relativo que exige stock suficiente', async () => {
      const { qb, manager } = crearManager(1);

      const ok = await descontarStock(manager, 7, 3);

      expect(ok).toBe(true);
      expect(qb.update).toHaveBeenCalledWith(Products);
      const [{ stock }] = qb.set.mock.calls[0];
      expect(stock()).toBe('stock - :cantidad');
      expect(qb.where).toHaveBeenCalledWith(
        'id = :productoId AND stock >= :cantidad',
      );
      expect(qb.setParameters).toHaveBeenCalledWith({
        productoId: 7,
        cantidad: 3,
      });
    });

    it('devuelve false cuando no se actualizó ninguna fila (stock insuficiente)', async () => {
      const { manager } = crearManager(0);

      expect(await descontarStock(manager, 7, 3)).toBe(false);
    });
  });

  describe('sumarStock', () => {
    it('hace un UPDATE relativo sumando la cantidad', async () => {
      const { qb, manager } = crearManager(1);

      await sumarStock(manager, 7, 4);

      const [{ stock }] = qb.set.mock.calls[0];
      expect(stock()).toBe('stock + :cantidad');
      expect(qb.setParameters).toHaveBeenCalledWith({
        productoId: 7,
        cantidad: 4,
      });
    });
  });

  describe('bloquearProducto', () => {
    it('lee el producto con bloqueo pesimista de escritura', async () => {
      const { manager } = crearManager(0);

      await bloquearProducto(manager, 7);

      expect(manager.findOne).toHaveBeenCalledWith(Products, {
        where: { id: 7 },
        lock: { mode: 'pessimistic_write' },
      });
    });
  });
});
