import {
  Catch,
  HttpException,
  ArgumentsHost,
  HttpStatus,
  Logger,
  ExceptionFilter,
} from '@nestjs/common';
import { Response } from 'express';

const MENSAJE_ERROR_INTERNO = 'Error interno del servidor';

/**
 * Convierte cualquier excepción al formato estándar de respuesta
 * `{ serverResponseCode, serverResponseMessage, data }`.
 *
 * - `HttpException`: usa su status (`getStatus()`) y su mensaje.
 * - Cualquier otro error (un `Error` plano, un error de TypeORM...): responde
 *   500 con un mensaje genérico, sin exponer el detalle, y lo deja en el log.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();

    let status: number = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string = MENSAJE_ERROR_INTERNO;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const cuerpo = exception.getResponse();
      const mensaje =
        typeof cuerpo === 'string'
          ? cuerpo
          : (cuerpo as { message?: string | string[] })?.message;
      // La ValidationPipe devuelve un arreglo de mensajes: se informa el primero
      message =
        (Array.isArray(mensaje) ? mensaje[0] : mensaje) ||
        exception.message ||
        MENSAJE_ERROR_INTERNO;
    } else {
      this.logger.error(
        exception instanceof Error ? exception.message : String(exception),
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    response.status(status).json({
      serverResponseMessage: message,
      serverResponseCode: status,
      data: null,
    });
  }
}
