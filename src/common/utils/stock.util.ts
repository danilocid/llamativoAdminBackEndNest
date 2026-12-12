import { EntityManager } from 'typeorm';
import { Products } from '../../modules/products/entities/products.entity';

/**
 * Cambios de stock atómicos. Se hacen con un UPDATE relativo en la base de
 * datos (`stock = stock ± n`) en vez de leer el stock, calcularlo en JS y
 * guardarlo: así dos operaciones simultáneas no se pisan.
 *
 * Deben llamarse dentro de `dataSource.transaction()` con su `manager`, para
 * que un error posterior revierta el cambio.
 */

/**
 * Descuenta `cantidad` del stock solo si alcanza (`stock >= cantidad`).
 * Devuelve `false` si no había stock suficiente; en ese caso no cambia nada.
 */
export async function descontarStock(
  manager: EntityManager,
  productoId: number,
  cantidad: number,
): Promise<boolean> {
  const result = await manager
    .createQueryBuilder()
    .update(Products)
    .set({ stock: () => 'stock - :cantidad' })
    .where('id = :productoId AND stock >= :cantidad')
    .setParameters({ productoId, cantidad })
    .execute();
  return (result.affected ?? 0) > 0;
}

/** Suma `cantidad` al stock. */
export async function sumarStock(
  manager: EntityManager,
  productoId: number,
  cantidad: number,
): Promise<void> {
  await manager
    .createQueryBuilder()
    .update(Products)
    .set({ stock: () => 'stock + :cantidad' })
    .where('id = :productoId')
    .setParameters({ productoId, cantidad })
    .execute();
}

/**
 * Lee el producto bloqueando su fila hasta el fin de la transacción
 * (`SELECT ... FOR UPDATE`). Úsese cuando el nuevo stock depende del actual
 * y no se puede expresar como un UPDATE relativo (conteos, ajustes que no
 * pueden dejar el stock negativo).
 */
export function bloquearProducto(
  manager: EntityManager,
  productoId: number,
): Promise<Products | null> {
  return manager.findOne(Products, {
    where: { id: productoId },
    lock: { mode: 'pessimistic_write' },
  });
}
