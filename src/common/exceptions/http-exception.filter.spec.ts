import {
  BadRequestException,
  HttpException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { HttpExceptionFilter } from './http-exception.filter';

describe('HttpExceptionFilter', () => {
  const filtro = new HttpExceptionFilter();

  const ejecutar = (exception: unknown) => {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const host: any = {
      switchToHttp: () => ({ getResponse: () => ({ status }) }),
    };
    filtro.catch(exception, host);
    return { status, cuerpo: json.mock.calls[0][0] };
  };

  beforeAll(() => {
    jest.spyOn((filtro as any).logger, 'error').mockImplementation(() => {});
  });

  it('usa el status de la excepción y su mensaje', () => {
    const { status, cuerpo } = ejecutar(
      new NotFoundException('Recepción no encontrada'),
    );
    expect(status).toHaveBeenCalledWith(404);
    expect(cuerpo).toEqual({
      serverResponseCode: 404,
      serverResponseMessage: 'Recepción no encontrada',
      data: null,
    });
  });

  it('informa el primer mensaje de la ValidationPipe', () => {
    const { status, cuerpo } = ejecutar(
      new BadRequestException(['page debe ser un número', 'otro']),
    );
    expect(status).toHaveBeenCalledWith(400);
    expect(cuerpo.serverResponseMessage).toBe('page debe ser un número');
  });

  it('acepta un HttpException con cuerpo de texto', () => {
    const { status, cuerpo } = ejecutar(
      new HttpException('Conflicto', HttpStatus.CONFLICT),
    );
    expect(status).toHaveBeenCalledWith(409);
    expect(cuerpo.serverResponseMessage).toBe('Conflicto');
  });

  it('un error que no es HTTP responde 500 genérico sin exponer el detalle', () => {
    const { status, cuerpo } = ejecutar(new Error('ER_DUP_ENTRY: secreto'));
    expect(status).toHaveBeenCalledWith(500);
    expect(cuerpo).toEqual({
      serverResponseCode: 500,
      serverResponseMessage: 'Error interno del servidor',
      data: null,
    });
    expect((filtro as any).logger.error).toHaveBeenCalled();
  });
});
