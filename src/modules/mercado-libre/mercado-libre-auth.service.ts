import { Injectable } from '@nestjs/common';
import { MercadoLibreToken } from './entities/mercado-libre.entity';
import { firstValueFrom } from 'rxjs';
import { HttpService } from '@nestjs/axios';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Not, Repository } from 'typeorm';
// Importar el servicio de logging de Google
import { GoogleLoggingService } from '../../common/services/google-logging.service';
import { GetCodeDto } from './dto/get-code.dto';

/**
 * Días que se conservan los tokens anteriores al vigente. Solo se usa el más
 * reciente; los demás quedan como historial para revisar refrescos fallidos.
 */
export const DIAS_RETENCION_TOKENS_ML = 7;

/** Redirect URI registrada en la app de Mercado Libre (se puede cambiar con ML_REDIRECT_URI) */
const ML_REDIRECT_URI_POR_DEFECTO =
  'https://llamativo-admin-backend-832653590074.us-central1.run.app/mercado-libre';

@Injectable()
export class MercadoLibreAuthService {
  constructor(
    private readonly httpService: HttpService,
    @InjectRepository(MercadoLibreToken)
    private readonly mercadoLibreTokenRepository: Repository<MercadoLibreToken>,
    private readonly googleLoggingService: GoogleLoggingService, // Inyectar el servicio
  ) {}

  async getAuthToken() {
    const url = 'https://api.mercadolibre.com/oauth/token';
    const token = await this.getTokenFromDb();

    if (!token) {
      await this.googleLoggingService.log(
        'No se encontró el token en la base de datos',
        null,
        'ERROR',
        'getAuthToken',
        'mercado-libre-auth',
      );
      throw new Error('No se encontró el token en la base de datos');
    }
    if (token) {
      const now = new Date();
      const createdAt = new Date(token.createdAt);
      const diffInSeconds = Math.floor(
        (now.getTime() - createdAt.getTime()) / 1000,
      );
      await this.googleLoggingService.log(
        `Diferencia en segundos: ${diffInSeconds}`,
        null,
        'INFO',
        'getAuthToken',
        'mercado-libre-auth',
      );
      if (diffInSeconds < 21500) {
        // Si el token es válido (menos de 21500 segundos desde su creación), lo devolvemos
        await this.googleLoggingService.log(
          'Token válido, no es necesario refrescarlo',
          null,
          'INFO',
          'getAuthToken',
          'mercado-libre-auth',
        );
        return token.accessToken;
      }
    }
    // Si el token no es válido o no existe, lo refrescamos
    await this.googleLoggingService.log(
      'Token no válido o no existe, refrescando token...',
      null,
      'INFO',
      'getAuthToken',
      'mercado-libre-auth',
    );

    const data = {
      grant_type: 'refresh_token',
      client_id: process.env.ML_CLIENT_ID,
      client_secret: process.env.ML_CLIENT_SECRET,
      refresh_token: token.refreshToken,
      redirect_uri: process.env.ML_REDIRECT_URI || ML_REDIRECT_URI_POR_DEFECTO,
    };
    const headers = {
      'Content-Type': 'application/x-www-form-urlencoded',
    };

    let response = await firstValueFrom(
      this.httpService.post(url, data, {
        headers: headers,
        validateStatus: () => true,
      }),
    );

    if (response.data?.error || !response.data?.access_token) {
      await this.googleLoggingService.log(
        'Error al refrescar el token de MercadoLibre',
        {
          status: response.status,
          error: response.data?.error,
          message: response.data?.message,
          cause: response.data?.cause,
        },
        'ERROR',
        'getAuthToken',
        'mercado-libre-auth',
      );
      throw new Error(
        `MercadoLibre error ${response.status}: ${response.data?.message ?? response.data?.error ?? 'Error desconocido'}`,
      );
    }

    await this.saveTokenToDb({
      id: token.id,
      accessToken: response.data.access_token,
      refreshToken: response.data.refresh_token,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    // No se registran el access ni el refresh token: solo datos no sensibles
    await this.googleLoggingService.log(
      'Token de MercadoLibre refrescado',
      {
        expires_in: response.data.expires_in,
        scope: response.data.scope,
        user_id: response.data.user_id,
      },
      'INFO',
      'getAuthToken',
      'mercado-libre-auth',
    );
    return response.data.access_token;
  }

  async getTokenFromDb() {
    // Obtener el token más reciente de la base de datos
    const tokens = await this.mercadoLibreTokenRepository.find({
      order: { createdAt: 'DESC' },
      take: 1, // Limitar el resultado a un solo registro
    });

    if (tokens.length === 0) {
      await this.googleLoggingService.log(
        'No se encontró el token en la base de datos',
        null,
        'ERROR',
        'getTokenFromDb',
        'mercado-libre-auth',
      );
      throw new Error('No se encontró el token en la base de datos');
    }

    return tokens[0]; // Retornar el primer (y único) token encontrado
  }

  async saveTokenToDb(token: MercadoLibreToken) {
    // Guardar el token en la base de datos
    // Siempre como fila nueva: sin el id del token anterior
    const datos: Partial<MercadoLibreToken> = { ...token };
    delete datos.id;
    const newToken = this.mercadoLibreTokenRepository.create(datos);
    const saved = await this.mercadoLibreTokenRepository.save(newToken);
    await this.eliminarTokensAntiguos(saved?.id);
  }

  /**
   * Borra los tokens con más de DIAS_RETENCION_TOKENS_ML días. Nunca borra el
   * token recién guardado (`idVigente`), así que siempre queda al menos uno.
   * Si la limpieza falla solo se registra: no debe impedir usar el token nuevo.
   */
  async eliminarTokensAntiguos(idVigente?: string) {
    if (!idVigente) {
      return;
    }
    const limite = new Date(
      Date.now() - DIAS_RETENCION_TOKENS_ML * 24 * 60 * 60 * 1000,
    );
    try {
      const result = await this.mercadoLibreTokenRepository.delete({
        createdAt: LessThan(limite),
        id: Not(idVigente),
      });
      if (result.affected) {
        await this.googleLoggingService.log(
          `Tokens de MercadoLibre antiguos eliminados: ${result.affected}`,
          null,
          'INFO',
          'eliminarTokensAntiguos',
          'mercado-libre-auth',
        );
      }
    } catch (error) {
      await this.googleLoggingService.log(
        'No se pudieron eliminar los tokens de MercadoLibre antiguos',
        { message: error instanceof Error ? error.message : String(error) },
        'WARNING',
        'eliminarTokensAntiguos',
        'mercado-libre-auth',
      );
    }
  }

  getAuthCode(query: GetCodeDto) {
    this.googleLoggingService.log(
      'Query recibida',
      query,
      'INFO',
      'getAuthCode',
      'mercado-libre-auth',
    );
    if (query.code) {
      this.googleLoggingService.log(
        'Código de autorización',
        { code: query.code },
        'INFO',
        'getAuthCode',
        'mercado-libre-auth',
      );
      return { code: query.code };
    } else if (query.error) {
      this.googleLoggingService.log(
        'Error en autorización',
        { error: query.error, description: query.error_description },
        'ERROR',
        'getAuthCode',
        'mercado-libre-auth',
      );
      return {
        error: query.error,
        error_description: query.error_description,
      };
    }
    return { message: 'No se recibió ningún código de autorización' };
  }
}
