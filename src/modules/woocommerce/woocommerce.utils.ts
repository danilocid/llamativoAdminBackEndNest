/** Funciones de texto compartidas por los servicios de WooCommerce */

export function resumirLista(items: string[], maximo = 6): string {
  return items.length <= maximo
    ? items.join(' · ')
    : `${items.slice(0, maximo).join(' · ')} … y ${items.length - maximo} más`;
}

export function truncarTexto(texto: string, maximo = 250): string {
  return texto.length > maximo ? `${texto.slice(0, maximo - 1)}…` : texto;
}

export function compareProductTitles(
  wooTitle?: string,
  mlTitle?: string,
): boolean {
  const normalizedWoo = normalizeTitle(wooTitle);
  const normalizedMl = normalizeTitle(mlTitle);
  return normalizedWoo.length > 0 && normalizedWoo === normalizedMl;
}

export function normalizeTitle(title?: string): string {
  return (title ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}
