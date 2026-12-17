import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { GoogleLoggingService } from '../../common/services/google-logging.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Notification } from '../notifications/entities/notification.entity';
import { MercadoLibreAuthService } from './mercado-libre-auth.service';
import { ProductSyncService } from './product-sync.service';
import { AxiosResponse } from 'axios';
import { mensajeDeError } from 'src/common/utils/errores.util';
import {
  ListadoPublicacionesMl,
  PublicacionMl,
  RespuestaMl,
} from './mercado-libre.types';

/** ID del vendedor en Mercado Libre (variable ML_SELLER_ID) */
const SELLER_ID_ML_POR_DEFECTO = '169479376';

/** Publicaciones por página: el máximo que acepta /users/{id}/items/search */
export const PUBLICACIONES_POR_PAGINA_ML = 100;

/**
 * Mercado Libre no entrega más allá de offset 1000 en la búsqueda por offset.
 * Por sobre eso el listado queda incompleto y no se usa para despublicar.
 */
export const MAX_OFFSET_PUBLICACIONES_ML = 1000;

@Injectable()
export class MercadoLibreService {
  constructor(
    private readonly googleLoggingService: GoogleLoggingService,
    private readonly httpService: HttpService,
    private readonly mercadoLibreAuthService: MercadoLibreAuthService,
    private readonly productSyncService: ProductSyncService,
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
  ) {}

  async listProducts() {
    const response = await this.getProductListFromML();

    // Registrar log en Google Cloud solo al inicio
    await this.googleLoggingService.log(
      'Iniciando listado de productos de Mercado Libre',
      { total: response.data?.results?.length ?? 0 },
      'INFO',
      'listProducts',
      'mercado-libre',
    );

    if (response.data?.results?.length) {
      response.data.details = [];

      // Variaciones vigentes de cada publicación activa, para que la
      // validación inversa pueda detectar variantes eliminadas
      const variacionesPorPublicacion: Record<string, string[]> = {};
      // Publicaciones que fallaron: se informan al final sin cortar el resto
      const publicacionesConError: { id: string; error: string }[] = [];

      for (const product of response.data.results) {
        try {
          const productDetails = await this.getProductDetailsFromMl(product);
          const publicacion = productDetails.data;
          if (!publicacion) {
            throw new Error(
              productDetails.error ??
                'Mercado Libre no devolvió la publicación',
            );
          }
          // ML entrega el id de la variante como número y la base lo guarda
          // como texto: se normaliza para poder compararlos
          variacionesPorPublicacion[product] = (
            publicacion.variations || []
          ).map((variation) => String(variation.id));
          delete publicacion.sale_terms;
          delete publicacion.pictures;
          delete publicacion.shipping;
          delete publicacion.seller_address;

          if (publicacion.variations?.length > 0) {
            for (const variation of publicacion.variations) {
              const productFromDB =
                await this.productSyncService.validateAndSyncProduct(
                  productDetails,
                  variation,
                  true,
                );

              if (productFromDB) {
                await this.productSyncService.validateStockAndPrice(
                  productFromDB,
                  variation,
                );
              } else {
                await this.productSyncService.createProductNotification(
                  'Producto no encontrado',
                  `El producto ${publicacion.title} con ID ${variation.id} no se encontró en la base de datos`,
                );
              }
            }
          } else {
            const productFromDB =
              await this.productSyncService.validateAndSyncProduct(
                productDetails,
                publicacion,
                false,
              );

            if (productFromDB) {
              await this.productSyncService.validateStockAndPrice(
                productFromDB,
                publicacion,
              );
            } else {
              let notificationText =
                'El producto ' +
                publicacion.title +
                ' con ID ' +
                publicacion.id +
                ' no se encontró en la base de datos';
              // Crear notificación
              await this.notificationRepository.save({
                title: 'Producto no encontrado',
                description: notificationText,
              });
            }
          }

          response.data.details.push(publicacion);
        } catch (error: unknown) {
          // Registrar solo un log de error por cada producto
          await this.googleLoggingService.log(
            'Error al obtener detalles del producto de Mercado Libre',
            { error: mensajeDeError(error), product },
            'ERROR',
            'listProducts',
            'mercado-libre',
          );
          // Un ítem con error no debe cortar la revisión de los demás (ni el
          // resto del job): se sigue con el siguiente
          publicacionesConError.push({
            id: product,
            error: mensajeDeError(error),
          });
        }
      }

      if (publicacionesConError.length > 0) {
        await this.googleLoggingService.log(
          'Publicaciones de Mercado Libre que no se pudieron revisar',
          { total: publicacionesConError.length, publicacionesConError },
          'WARNING',
          'listProducts',
          'mercado-libre',
        );
        await this.productSyncService.createProductNotification(
          'Publicaciones de ML sin revisar',
          `${publicacionesConError.length} publicaciones no se pudieron revisar: ${publicacionesConError
            .map((p) => p.id)
            .join(', ')}`.substring(0, 255),
        );
      }
      response.data.publicacionesConError = publicacionesConError;

      // Recorrido inverso: que todo producto marcado como publicado en la base
      // de datos tenga realmente una publicación activa en Mercado Libre.
      // Sin esto, un producto cuya publicación se cayó nunca se visita (el
      // listado solo trae publicaciones activas) y seguía quedando en true.
      // Solo con el listado completo: con uno parcial se despublicarían
      // productos cuya publicación sí está activa
      if (response.data.listadoCompleto === false) {
        await this.googleLoggingService.log(
          'Listado de publicaciones incompleto: se omite la validación de publicaciones',
          {
            total: response.data.paging?.total,
            leidas: response.data.results.length,
          },
          'WARNING',
          'listProducts',
          'mercado-libre',
        );
      } else {
        await this.productSyncService.validarPublicacionesActivas(
          response.data.results as string[],
          variacionesPorPublicacion,
        );
      }

      delete response.data.seller_id;
      delete response.data.paging;
      delete response.data.query;
      delete response.data.orders;
      delete response.data.available_orders;
      delete response.data.filters;
      delete response.data.available_filters;
      delete response.data.sale_terms;
      delete response.data.pictures;
      return response;
    } else {
      // ML no devolvió publicaciones activas: no hay listado confiable con el
      // que comparar, así que se omite la validación inversa para no marcar
      // como no publicado a todo el catálogo por una respuesta vacía
      await this.googleLoggingService.log(
        'Sin publicaciones activas en ML: se omite la validación de publicaciones',
        { total: response.data?.results?.length ?? 0 },
        'WARNING',
        'listProducts',
        'mercado-libre',
      );
      return response;
    }
  }

  async getProductDetailsFromMl(id: string) {
    const url = `https://api.mercadolibre.com/items/${id}?include_attributes=all`;
    let response: AxiosResponse<PublicacionMl & { error?: string }>;

    const token = await this.mercadoLibreAuthService.getAuthToken();

    const headers = {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    };
    try {
      response = await firstValueFrom(
        this.httpService.get<PublicacionMl & { error?: string }>(url, {
          validateStatus: () => true,
          headers: headers,
        }),
      );
    } catch (error: unknown) {
      throw new Error(
        'Error al obtener detalles del producto de Mercado Libre: ' +
          mensajeDeError(error),
      );
    }

    return {
      error: response?.data?.error,
      status: response?.status,
      data: response?.data ?? null,
    };
  }

  /**
   * Lista los IDs de todas las publicaciones activas, recorriendo las páginas
   * de /users/{id}/items/search. `data.results` trae el listado completo y
   * `data.listadoCompleto` indica si se pudo leer entero (false cuando hay
   * más publicaciones que las que la API entrega por offset).
   */
  async getProductListFromML(): Promise<RespuestaMl<ListadoPublicacionesMl>> {
    const token = await this.mercadoLibreAuthService.getAuthToken();
    const sellerId = process.env.ML_SELLER_ID || SELLER_ID_ML_POR_DEFECTO;
    const baseUrl = `https://api.mercadolibre.com/users/${sellerId}/items/search?include_filters=true&status=active`;
    const headers = {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    };

    const ids: string[] = [];
    let primeraPagina: AxiosResponse<ListadoPublicacionesMl> | null = null;
    let total = 0;
    let offset = 0;

    while (true) {
      const url = `${baseUrl}&limit=${PUBLICACIONES_POR_PAGINA_ML}&offset=${offset}`;
      let response: AxiosResponse<ListadoPublicacionesMl>;
      try {
        response = await firstValueFrom(
          this.httpService.get<ListadoPublicacionesMl>(url, {
            validateStatus: () => true,
            headers: headers,
          }),
        );
      } catch (error: unknown) {
        await this.googleLoggingService.log(
          'Error al listar productos de Mercado Libre',
          { error: mensajeDeError(error), offset },
          'ERROR',
          'getProductListFromML',
          'mercado-libre',
        );
        throw new Error(
          'Error al listar productos de Mercado Libre: ' +
            mensajeDeError(error),
        );
      }

      const resultados = response?.data?.results;
      const paginaValida = !response?.data?.error && Array.isArray(resultados);

      if (!primeraPagina) {
        if (!paginaValida) {
          // Sin listado: se devuelve la respuesta tal cual, y listProducts
          // omite la validación de publicaciones
          return {
            error: response?.data?.error,
            status: response?.status,
            data: response?.data,
          };
        }
        primeraPagina = response;
        total = Number(response.data.paging?.total ?? resultados.length);
      } else if (!paginaValida) {
        // Un listado a medias haría despublicar productos que sí están
        // activos: se corta toda la sincronización
        await this.googleLoggingService.log(
          'Error al leer una página de publicaciones de Mercado Libre',
          {
            offset,
            status: response?.status,
            error: response?.data?.error,
          },
          'ERROR',
          'getProductListFromML',
          'mercado-libre',
        );
        throw new Error(
          `Error al listar productos de Mercado Libre: la página con offset ${offset} respondió ${response?.status}`,
        );
      }

      ids.push(...resultados);
      offset += PUBLICACIONES_POR_PAGINA_ML;
      if (
        resultados.length === 0 ||
        offset >= total ||
        offset >= MAX_OFFSET_PUBLICACIONES_ML
      ) {
        break;
      }
    }

    const listadoCompleto = ids.length >= total;
    if (!listadoCompleto) {
      await this.googleLoggingService.log(
        'Listado de publicaciones de Mercado Libre incompleto',
        { total, leidas: ids.length },
        'WARNING',
        'getProductListFromML',
        'mercado-libre',
      );
    }

    return {
      error: primeraPagina.data?.error,
      status: primeraPagina.status,
      data: {
        ...primeraPagina.data,
        results: ids,
        paging: { total, offset: 0, limit: ids.length },
        listadoCompleto,
      },
    };
  }
}
