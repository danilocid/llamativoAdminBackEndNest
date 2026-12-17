import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { AxiosResponse } from 'axios';
import { firstValueFrom } from 'rxjs';
import { respuestaHttpDeError } from 'src/common/utils/errores.util';

/**
 * Cliente HTTP de la API REST de WooCommerce (`/wp-json/wc/v3`): arma la URL,
 * agrega las claves y reintenta con el otro modo de autenticación si hace
 * falta. Los demás servicios de WooCommerce llaman a la API solo por aquí.
 */
@Injectable()
export class WoocommerceApiService {
  private readonly logger = new Logger(WoocommerceApiService.name);
  private readonly baseUrl: string;
  private readonly consumerKey: string;
  private readonly consumerSecret: string;

  /**
   * Cómo se envían las claves de la API: primero con Basic auth (no quedan en
   * la URL ni en los logs de acceso). Algunos servidores descartan el header
   * Authorization; si WooCommerce responde 401 se pasa a las claves en el
   * query string.
   */
  private modoAuth: 'basic' | 'query' = 'basic';

  constructor(
    private readonly httpService: HttpService,
    configService: ConfigService,
  ) {
    this.baseUrl = configService.get<string>('WOO_BASE_URL') ?? '';
    this.consumerKey = configService.get<string>('WOO_CONSUMER_KEY') ?? '';
    this.consumerSecret =
      configService.get<string>('WOO_CONSUMER_SECRET') ?? '';
  }

  /** GET `/wp-json/wc/v3/{ruta}` con los parámetros indicados */
  get<T = unknown>(
    ruta: string,
    params: Record<string, unknown> = {},
  ): Promise<AxiosResponse<T>> {
    return this.llamar(() =>
      firstValueFrom(
        this.httpService.get<T>(this.url(ruta), this.autenticacion(params)),
      ),
    );
  }

  /** POST `/wp-json/wc/v3/{ruta}` (crear) */
  post<T = unknown>(ruta: string, body: unknown): Promise<AxiosResponse<T>> {
    return this.llamar(() =>
      firstValueFrom(
        this.httpService.post<T>(this.url(ruta), body, this.autenticacion()),
      ),
    );
  }

  /**
   * Actualiza un recurso. Va como POST con `X-HTTP-Method-Override: PUT`
   * porque algunos hostings bloquean el método PUT.
   */
  actualizar<T = unknown>(
    ruta: string,
    body: unknown,
  ): Promise<AxiosResponse<T>> {
    return this.llamar(() =>
      firstValueFrom(
        this.httpService.post<T>(this.url(ruta), body, {
          ...this.autenticacion(),
          headers: { 'X-HTTP-Method-Override': 'PUT' },
        }),
      ),
    );
  }

  private url(ruta: string): string {
    return `${this.baseUrl}/wp-json/wc/v3/${ruta}`;
  }

  /** Opciones de autenticación de una petición, más sus otros parámetros */
  private autenticacion(params: Record<string, unknown> = {}) {
    if (this.modoAuth === 'query') {
      return {
        params: {
          consumer_key: this.consumerKey,
          consumer_secret: this.consumerSecret,
          ...params,
        },
      };
    }
    return {
      auth: { username: this.consumerKey, password: this.consumerSecret },
      params,
    };
  }

  /**
   * Ejecuta una petición. Si la Basic auth es rechazada (401), cambia al modo
   * query string y la reintenta una vez; `peticion` vuelve a armar las
   * opciones con autenticacion().
   */
  private async llamar<T>(peticion: () => Promise<T>): Promise<T> {
    try {
      return await peticion();
    } catch (error: unknown) {
      if (
        this.modoAuth === 'basic' &&
        respuestaHttpDeError(error)?.status === 401
      ) {
        this.modoAuth = 'query';
        this.logger.warn(
          'WooCommerce rechazó la autenticación Basic (el servidor puede estar descartando el header Authorization); se usan las claves en el query string',
        );
        return peticion();
      }
      throw error;
    }
  }
}
