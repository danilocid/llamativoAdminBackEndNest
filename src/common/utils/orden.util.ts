export type SentidoOrden = 'ASC' | 'DESC';

/**
 * Valida el orden pedido por un listado (`order` y `sort` del query string).
 *
 * `order` termina interpolado en el SQL (`ORDER BY ...`), así que solo se
 * aceptan columnas de una lista blanca; cualquier otro valor se ignora y se
 * devuelve null (el listado queda con su orden por defecto). `sort` solo puede
 * ser ASC o DESC, sin importar mayúsculas; otro valor usa `sentidoPorDefecto`.
 */
export function resolverOrden(
  order: string | undefined,
  sort: string | undefined,
  columnasPermitidas: readonly string[],
  sentidoPorDefecto: SentidoOrden = 'ASC',
): { columna: string; sentido: SentidoOrden } | null {
  if (!order || !columnasPermitidas.includes(order)) {
    return null;
  }
  const sentidoPedido = String(sort ?? '').toUpperCase();
  const sentido: SentidoOrden =
    sentidoPedido === 'ASC' || sentidoPedido === 'DESC'
      ? sentidoPedido
      : sentidoPorDefecto;
  return { columna: order, sentido };
}
