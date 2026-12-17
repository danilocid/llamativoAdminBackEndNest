/** Usuario con el que quedan los registros creados sin un usuario identificado */
export const USUARIO_SISTEMA = 1;

/** true si el error de la base de datos es una violación de índice único */
export function esErrorDuplicado(error: unknown): boolean {
  const e = error as {
    code?: string;
    errno?: number;
    driverError?: { code?: string };
  };
  return (
    e?.code === 'ER_DUP_ENTRY' ||
    e?.errno === 1062 ||
    e?.driverError?.code === 'ER_DUP_ENTRY'
  );
}
