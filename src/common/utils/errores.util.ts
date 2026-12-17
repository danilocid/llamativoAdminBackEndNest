/**
 * `catch` recibe `unknown`: estas funciones sacan de un error lo que se
 * registra o se devuelve, sin suponer su forma.
 */

/** Mensaje legible de cualquier error capturado */
export function mensajeDeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error);
}

/** Respuesta HTTP de un error de axios (estado y cuerpo), si la trae */
export function respuestaHttpDeError(
  error: unknown,
): { status?: number; data?: unknown } | undefined {
  if (typeof error === 'object' && error !== null && 'response' in error) {
    return (error as { response?: { status?: number; data?: unknown } })
      .response;
  }
  return undefined;
}

/** Código del error de red o de base de datos (ECONNRESET, ER_DUP_ENTRY...) */
export function codigoDeError(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return String((error as { code: unknown }).code);
  }
  return undefined;
}
