import {
  codigoDeError,
  mensajeDeError,
  respuestaHttpDeError,
} from './errores.util';

describe('errores.util', () => {
  it('mensajeDeError lee Error, objetos con message y cualquier otro valor', () => {
    expect(mensajeDeError(new Error('falló'))).toBe('falló');
    expect(mensajeDeError({ message: 'desde objeto' })).toBe('desde objeto');
    expect(mensajeDeError('texto')).toBe('texto');
    expect(mensajeDeError(undefined)).toBe('undefined');
  });

  it('respuestaHttpDeError devuelve la respuesta de axios o undefined', () => {
    const error = { response: { status: 401, data: { error: 'x' } } };
    expect(respuestaHttpDeError(error)?.status).toBe(401);
    expect(respuestaHttpDeError(new Error('sin respuesta'))).toBeUndefined();
    expect(respuestaHttpDeError(null)).toBeUndefined();
  });

  it('codigoDeError lee el code de errores de red o de base de datos', () => {
    expect(codigoDeError({ code: 'ECONNRESET' })).toBe('ECONNRESET');
    expect(codigoDeError(new Error('sin code'))).toBeUndefined();
  });
});
