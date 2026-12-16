import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { USUARIO_SISTEMA } from 'src/common/utils/db-errors.util';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { GoogleLoggingService } from '../../common/services/google-logging.service';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Products } from '../products/entities/products.entity';
import { descontarStock } from '../../common/utils/stock.util';
import { Notification } from '../notifications/entities/notification.entity';
import { VentaMl } from './entities/venta-ml.entity';
import { DetalleVentaMl } from './entities/detalle-venta-ml.entity';
import { MercadoLibreAuthService } from './mercado-libre-auth.service';
import { ProductSyncService } from './product-sync.service';
import { Sales } from '../sales/entities/sales.entity';
import { SalesDetails } from '../sales/entities/sales-details.entity';
import { SalesExtraCosts } from '../sales/entities/sales-extra-costs.entity';
import { SalesExtraCostDetails } from '../sales/entities/sales-extra-cost-details.entity';
import { Entities } from '../entities/entities/entities.entity';
import { DocumentType } from '../common/entities/document_type.entity';
import { PaymentMethod } from '../common/entities/payment_method.entity';
import { ProductMovementDetail } from '../products-movements/entities/product_movement_detail.entity';
import { ProductMovementType } from '../products-movements/entities/product_movement_type.entity';
import { AsociarVentaMlDto } from './dto/asociar-venta-ml.dto';
import { TelegramService } from '../settings/telegram.service';

/**
 * Fecha de corte para la sincronización de ventas de Mercado Libre.
 * Solo se importan las órdenes creadas a partir de este día (inclusive),
 * para no arrastrar ventas históricas anteriores a la puesta en marcha.
 */
const FECHA_CORTE_VENTAS_ML = '2026-10-07';

/** ID del vendedor en Mercado Libre (variable ML_SELLER_ID) */
const SELLER_ID_ML_POR_DEFECTO = '169479376';

/** Publicaciones por página: el máximo que acepta /users/{id}/items/search */
export const PUBLICACIONES_POR_PAGINA_ML = 100;

/**
 * Mercado Libre no entrega más allá de offset 1000 en la búsqueda por offset.
 * Por sobre eso el listado queda incompleto y no se usa para despublicar.
 */
export const MAX_OFFSET_PUBLICACIONES_ML = 1000;

/** Órdenes por página en /orders/search (máximo permitido: 51) */
export const ORDENES_POR_PAGINA_ML = 50;

/**
 * Días hacia atrás que revisa cada sincronización de ventas: toma las ventas
 * nuevas y los cambios de estado de las recientes, aunque entre una corrida y
 * otra haya habido muchas órdenes.
 */
export const DIAS_VENTANA_SYNC_VENTAS_ML = 14;

/** Tope de páginas de órdenes por corrida, por si la API no deja de paginar */
const MAX_PAGINAS_ORDENES_ML = 20;

@Injectable()
export class MercadoLibreService {
  constructor(
    private readonly googleLoggingService: GoogleLoggingService,
    private readonly httpService: HttpService,
    private readonly mercadoLibreAuthService: MercadoLibreAuthService,
    private readonly productSyncService: ProductSyncService,
    private readonly telegramService: TelegramService,
    @InjectRepository(Products)
    private readonly productsRepository: Repository<Products>,
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
    @InjectRepository(VentaMl)
    private readonly ventaMlRepository: Repository<VentaMl>,
    @InjectRepository(DetalleVentaMl)
    private readonly detalleVentaMlRepository: Repository<DetalleVentaMl>,
    @InjectRepository(Sales)
    private readonly salesRepository: Repository<Sales>,
    @InjectRepository(SalesDetails)
    private readonly salesDetailsRepository: Repository<SalesDetails>,
    @InjectRepository(SalesExtraCosts)
    private readonly salesExtraCostsRepository: Repository<SalesExtraCosts>,
    @InjectRepository(SalesExtraCostDetails)
    private readonly salesExtraCostDetailsRepository: Repository<SalesExtraCostDetails>,
    @InjectRepository(Entities)
    private readonly entitiesRepository: Repository<Entities>,
    @InjectRepository(DocumentType)
    private readonly documentTypeRepository: Repository<DocumentType>,
    @InjectRepository(PaymentMethod)
    private readonly paymentMethodRepository: Repository<PaymentMethod>,
    @InjectRepository(ProductMovementDetail)
    private readonly productMovementDetailRepository: Repository<ProductMovementDetail>,
    @InjectRepository(ProductMovementType)
    private readonly productMovementTypeRepository: Repository<ProductMovementType>,
    private readonly dataSource: DataSource,
  ) {}

  private async limitNotifications() {
    const MAX_NOTIFICATIONS = 30;
    const count = await this.notificationRepository.count();
    if (count > MAX_NOTIFICATIONS) {
      const notificationsToDelete = await this.notificationRepository.find({
        order: { createdAt: 'ASC' },
        take: count - MAX_NOTIFICATIONS,
      });
      if (notificationsToDelete.length > 0) {
        const idsToDelete = notificationsToDelete.map((n) => n.id);
        await this.notificationRepository.delete(idsToDelete);
      }
    }
  }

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
        let productDetails = null;
        try {
          productDetails = await this.getProductDetailsFromMl(product);
          variacionesPorPublicacion[product] = (
            productDetails.data.variations || []
          ).map((variation: any) => variation.id);
          delete productDetails.data.sale_terms;
          delete productDetails.data.pictures;
          delete productDetails.data.shipping;
          delete productDetails.data.seller_address;
          //productDetails.data.attributes;

          if (productDetails.data.variations.length > 0) {
            for (let variation of productDetails.data.variations) {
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
                  `El producto ${productDetails.data.title} con ID ${variation.id} no se encontró en la base de datos`,
                );
              }
            }
          } else {
            const productFromDB =
              await this.productSyncService.validateAndSyncProduct(
                productDetails,
                productDetails.data,
                false,
              );

            if (productFromDB) {
              await this.productSyncService.validateStockAndPrice(
                productFromDB,
                productDetails.data,
              );
            } else {
              let notificationText =
                'El producto ' +
                productDetails.data.title +
                ' con ID ' +
                productDetails.data.id +
                ' no se encontró en la base de datos';
              // Crear notificación
              await this.notificationRepository.save({
                title: 'Producto no encontrado',
                description: notificationText,
              });
            }
          }

          response.data.details.push(productDetails.data);
        } catch (error: any) {
          // Registrar solo un log de error por cada producto
          await this.googleLoggingService.log(
            'Error al obtener detalles del producto de Mercado Libre',
            { error: error.message, product },
            'ERROR',
            'listProducts',
            'mercado-libre',
          );
          // Un ítem con error no debe cortar la revisión de los demás (ni el
          // resto del job): se sigue con el siguiente
          publicacionesConError.push({ id: product, error: error.message });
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
    let response = null;

    let token = await this.mercadoLibreAuthService.getAuthToken();

    const headers = {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    };
    try {
      response = await firstValueFrom(
        this.httpService.get(url, {
          validateStatus: () => true,
          headers: headers,
        }),
      );
    } catch (error: any) {
      /*  await this.googleLoggingService.log(
        'Error al obtener detalles del producto de Mercado Libre',
        { error: error.message, id },
        'ERROR',
        'getProductDetailsFromMl',
        'mercado-libre',
      ); */
      response = {
        error: error.message,
        status: error.response?.status,
        data: null,
      };
      throw new Error(
        'Error al obtener detalles del producto de Mercado Libre: ' +
          error.message,
      );
    }

    return {
      error: response?.data?.error,
      status: response?.status,
      data: response?.data,
    };
  }

  /**
   * Lista los IDs de todas las publicaciones activas, recorriendo las páginas
   * de /users/{id}/items/search. `data.results` trae el listado completo y
   * `data.listadoCompleto` indica si se pudo leer entero (false cuando hay
   * más publicaciones que las que la API entrega por offset).
   */
  async getProductListFromML(): Promise<{
    error?: string;
    status?: number;
    data?: any;
  }> {
    const token = await this.mercadoLibreAuthService.getAuthToken();
    const sellerId = process.env.ML_SELLER_ID || SELLER_ID_ML_POR_DEFECTO;
    const baseUrl = `https://api.mercadolibre.com/users/${sellerId}/items/search?include_filters=true&status=active`;
    const headers = {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    };

    const ids: string[] = [];
    let primeraPagina: any = null;
    let total = 0;
    let offset = 0;

    while (true) {
      const url = `${baseUrl}&limit=${PUBLICACIONES_POR_PAGINA_ML}&offset=${offset}`;
      let response: any;
      try {
        response = await firstValueFrom(
          this.httpService.get(url, {
            validateStatus: () => true,
            headers: headers,
          }),
        );
      } catch (error: any) {
        await this.googleLoggingService.log(
          'Error al listar productos de Mercado Libre',
          { error: error.message, offset },
          'ERROR',
          'getProductListFromML',
          'mercado-libre',
        );
        throw new Error(
          'Error al listar productos de Mercado Libre: ' + error.message,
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

  async getMe(): Promise<{
    error?: string;
    status?: number;
    data?: any;
  }> {
    const token = await this.mercadoLibreAuthService.getAuthToken();
    const url = 'https://api.mercadolibre.com/users/me';

    const headers = {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    };

    const response = await firstValueFrom(
      this.httpService.get(url, {
        validateStatus: () => true,
        headers: headers,
      }),
    );

    return {
      error: response?.data?.error,
      status: response?.status,
      data: response?.data,
    };
  }

  async listSales(): Promise<{
    error?: string;
    status?: number;
    data?: any;
  }> {
    let response = null;

    const token = await this.mercadoLibreAuthService.getAuthToken();

    const userResponse = await firstValueFrom(
      this.httpService.get('https://api.mercadolibre.com/users/me', {
        validateStatus: () => true,
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
      }),
    );

    const sellerId = userResponse.data?.id;
    if (!sellerId) {
      return {
        error: 'No se pudo obtener el ID del vendedor',
        status: 400,
        data: null,
      };
    }

    const url = `https://api.mercadolibre.com/orders/search?seller=${sellerId}&sort=date_desc&limit=25`;

    const headers = {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    };
    let newData = [];
    try {
      response = await firstValueFrom(
        this.httpService.get(url, {
          validateStatus: () => true,
          headers: headers,
        }),
      );

      await this.googleLoggingService.log(
        'Listado de ventas de Mercado Libre',
        { sellerId, total: response.data?.results?.length ?? 0 },
        'INFO',
        'listSales',
        'mercado-libre',
      );

      if (response.data?.results?.length > 0) {
        for (const order of response.data.results) {
          const shipmentId = order.shipping?.id;
          if (shipmentId) {
            try {
              const shipmentResponse = await firstValueFrom(
                this.httpService.get(
                  `https://api.mercadolibre.com/shipments/${shipmentId}`,
                  {
                    validateStatus: () => true,
                    headers: {
                      Authorization: 'Bearer ' + token,
                      'Content-Type': 'application/json',
                    },
                  },
                ),
              );
              order.shipping = shipmentResponse.data;
              delete order.payments;
              delete order.fulfilled;
              delete order.taxes;
              delete order.expiration_date;
              delete order.order_request;
              delete order.feedback;
            } catch (error: any) {
              await this.googleLoggingService.log(
                'Error al obtener detalle de envío',
                { shipmentId, error: error.message },
                'ERROR',
                'listSales',
                'mercado-libre',
              );
            }
          }
          newData.push({
            idShipment: shipmentId,
            fulfilled: order.fulfilled,
          });
        }
      }
    } catch (error: any) {
      await this.googleLoggingService.log(
        'Error al listar ventas de Mercado Libre',
        { error: error.message },
        'ERROR',
        'listSales',
        'mercado-libre',
      );
      response = {
        error: error.message,
        status: error.response?.status,
        data: null,
      };
    }

    return {
      error: response?.data?.error,
      status: response?.status,
      data: {
        mlData: response.data?.results,
        newData,
      },
    };
  }

  async validateProductExist(id: string, isVariant: boolean) {
    const product = await this.productsRepository.findOne({
      where: isVariant ? { id_variante_ml: id } : { id_ml: id },
    });

    if (!product) {
      return null;
    }

    return product;
  }

  async validateProductStockAndPrice(product: Products, productDetails: any) {
    // Validar si el stock en la base de datos es diferente al stock de Mercado Libre
    if (product.stock !== productDetails.available_quantity) {
      await this.googleLoggingService.log(
        'Stock diferente detectado',
        {
          productId: product.id,
          descripcion: product.descripcion,
          stockDB: product.stock,
          stockML: productDetails.available_quantity,
          productDetailsFromAPI: productDetails,
        },
        'WARNING',
        'validateProductStockAndPrice',
        'mercado-libre',
      );
      let notificationText = `El stock en la base de datos es diferente al stock de Mercado Libre. Base de datos: ${product.stock}, Mercado Libre: ${productDetails.available_quantity}`;
      await this.notificationRepository.save({
        title: 'Stock diferente:' + product.descripcion,
        description: notificationText,
        url: '/articulos/ver/' + product.id,
      });
    }
    // Validar si el precio en la base de datos es diferente al precio de Mercado Libre
    if (product.venta_neto + product.venta_imp !== productDetails.price) {
      await this.googleLoggingService.log(
        'Precio diferente detectado',
        {
          productId: product.id,
          descripcion: product.descripcion,
          precioDBTotal: product.venta_neto + product.venta_imp,
          precioDBNeto: product.venta_neto,
          precioDBImp: product.venta_imp,
          precioML: productDetails.price,
          productDetailsFromAPI: productDetails,
        },
        'WARNING',
        'validateProductStockAndPrice',
        'mercado-libre',
      );
      let notificationText = `El precio en la base de datos es diferente al precio de Mercado Libre. Base de datos: ${product.venta_neto + product.venta_imp}, Mercado Libre: ${productDetails.price}`;
      await this.notificationRepository.save({
        title: 'Precio diferente:' + product.descripcion,
        description: notificationText,
        url: '/articulos/ver/' + product.id,
      });
    }
    // validar si el enlace al producto es diferente
    if (product.enlace_ml !== productDetails.permalink) {
      await this.googleLoggingService.log(
        'Enlace al producto diferente, actualizando con el de Mercado Libre',
        {
          productId: product.id,
          descripcion: product.descripcion,
          oldLink: product.enlace_ml,
          newLink: productDetails.permalink,
          productDetailsFromAPI: productDetails,
        },
        'INFO',
        'validateProductStockAndPrice',
        'mercado-libre',
      );
      // Actualizar el enlace en la base de datos
      product.enlace_ml = productDetails.permalink;
      await this.productsRepository.update(product.id, {
        enlace_ml: product.enlace_ml,
      });
    }
  }

  async validateProductExistAndDetails(
    productDetails: any,
    variation: any,
    isVariant: boolean,
  ) {
    // Buscar producto en la base de datos
    const productFromDB = await this.productsRepository.findOne({
      where: isVariant
        ? { id_variante_ml: variation.id }
        : { id_ml: productDetails.data.id },
    });

    if (!productFromDB) {
      // Si no existe el producto, intentar buscarlo por SKU para actualizarlo
      if (variation.attributes) {
        const sku = variation.attributes.find(
          (attribute) => attribute.id === 'SELLER_SKU',
        )?.value_name;

        if (sku) {
          const productBySku = await this.productsRepository.findOne({
            where: { cod_barras: sku },
          });

          if (productBySku) {
            // Actualizar el producto con los detalles de Mercado Libre
            productBySku.id_variante_ml = variation.id;
            productBySku.id_ml = productDetails.data.id;
            productBySku.enlace_ml = productDetails.data.permalink;
            productBySku.publicado = true;

            // update() solo escribe estas columnas: no pisa el stock
            await this.productsRepository.update(productBySku.id, {
              id_variante_ml: productBySku.id_variante_ml,
              id_ml: productBySku.id_ml,
              enlace_ml: productBySku.enlace_ml,
              publicado: true,
            });

            await this.googleLoggingService.log(
              'Producto encontrado por SKU y actualizado',
              { productId: productBySku.id, sku, variationId: variation.id },
              'INFO',
              'validateProductExistAndDetails',
              'mercado-libre',
            );

            return productBySku;
          }
        }
      }

      await this.googleLoggingService.log(
        'Producto no encontrado en la base de datos',
        { variationId: variation.id, productId: productDetails.data.id },
        'WARNING',
        'validateProductExistAndDetails',
        'mercado-libre',
      );

      return null;
    }

    return productFromDB;
  }

  async syncSales() {
    const token = await this.mercadoLibreAuthService.getAuthToken();

    const userResponse = await firstValueFrom(
      this.httpService.get('https://api.mercadolibre.com/users/me', {
        validateStatus: () => true,
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
      }),
    );

    const sellerId = userResponse.data?.id;
    if (!sellerId) {
      console.warn(userResponse.data);
      // Falla de la API de Mercado Libre (servicio externo): 502
      throw new BadGatewayException(
        'No se pudo obtener el ID del vendedor desde Mercado Libre.',
      );
    }

    const headers = {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    };

    try {
      // Desde la fecha más reciente entre la de corte y el inicio de la ventana
      const inicioVentana = new Date(
        Date.now() - DIAS_VENTANA_SYNC_VENTAS_ML * 24 * 60 * 60 * 1000,
      )
        .toISOString()
        .slice(0, 10);
      const desde =
        inicioVentana > FECHA_CORTE_VENTAS_ML
          ? inicioVentana
          : FECHA_CORTE_VENTAS_ML;
      const ordenesRecientes = await this.obtenerOrdenesDesde(
        sellerId,
        headers,
        desde,
      );

      if (!ordenesRecientes.length) {
        return {
          serverResponseCode: 200,
          serverResponseMessage: 'No hay órdenes para sincronizar',
          data: { total: 0, nuevas: 0, actualizadas: 0 },
        };
      }

      let nuevas = 0;
      let actualizadas = 0;

      // Órdenes que efectivamente cambiaron en esta corrida. Solo esas generan
      // notificación: si se recorrieran todas, cada pasada del cron repetiría
      // los mismos avisos.
      const ordenesNotificar: any[] = [];

      // obtenerOrdenesDesde ya deja solo las órdenes desde la fecha de corte
      // (inclusive), para no importar ventas históricas
      const ordenes: any[] = ordenesRecientes;

      for (const order of ordenes) {
        const shipmentId = order.shipping?.id;
        if (!shipmentId) continue;

        let shipmentData = null;
        try {
          const shipmentResponse = await firstValueFrom(
            this.httpService.get(
              `https://api.mercadolibre.com/shipments/${shipmentId}`,
              {
                validateStatus: () => true,
                headers,
              },
            ),
          );
          shipmentData = shipmentResponse.data;
        } catch (error: any) {
          await this.googleLoggingService.log(
            'Error al obtener detalle de envío en syncSales',
            { shipmentId, error: error.message },
            'WARNING',
            'syncSales',
            'mercado-libre',
          );
        }

        const productos = (order.order_items || []).map((item: any) => ({
          id_ml: item.item?.id || '',
          sku: item.item?.seller_sku || '',
          titulo: item.item?.title || '',
          cantidad: item.quantity || 1,
          precio: item.unit_price || 0,
        }));

        const montoTotal = order.total_amount || 0;
        const costoEnvio = shipmentData?.shipping_option?.list_cost || null;
        const comisionMl = (order.order_items || []).reduce(
          (sum: number, item: any) => sum + (item.sale_fee || 0),
          0,
        );

        const shipmentIdStr = String(shipmentId);
        const compradorNombre =
          [order.buyer?.first_name, order.buyer?.last_name]
            .filter(Boolean)
            .join(' ') ||
          order.buyer?.nickname ||
          'Sin nombre';

        // Buscar si ya existe una venta con este envío
        let ventaMl = await this.ventaMlRepository.findOne({
          where: { id_envio_ml: shipmentIdStr },
        });

        if (ventaMl) {
          // Actualizar solo si los datos cambiaron
          const cambioEstado = ventaMl.estado !== order.status;
          const cambioComprador = ventaMl.comprador_nombre !== compradorNombre;
          const cambioComision = ventaMl.comision_ml !== comisionMl;
          const cambioEnvio = costoEnvio && ventaMl.costo_envio !== costoEnvio;

          if (
            cambioEstado ||
            cambioComprador ||
            cambioComision ||
            cambioEnvio
          ) {
            ventaMl.estado = order.status;
            ventaMl.comprador_nombre = compradorNombre;
            ventaMl.fecha_sync = new Date();
            ventaMl.comision_ml = comisionMl;
            if (costoEnvio) {
              ventaMl.costo_envio = costoEnvio;
            }
            await this.ventaMlRepository.save(ventaMl);
            actualizadas++;
            ordenesNotificar.push(order);
          }
        } else {
          // Crear nueva venta por envío
          ventaMl = new VentaMl();
          ventaMl.id_envio_ml = shipmentIdStr;
          ventaMl.estado = order.status;
          ventaMl.comprador_nombre = compradorNombre;
          ventaMl.comprador_email = order.buyer?.email || null;
          ventaMl.monto_total = montoTotal;
          ventaMl.moneda = order.currency_id || 'CLP';
          ventaMl.costo_envio = costoEnvio;
          ventaMl.comision_ml = comisionMl;
          ventaMl.fecha_venta_ml = new Date(order.date_created);
          ventaMl.fecha_sync = new Date();
          await this.ventaMlRepository.save(ventaMl);
          nuevas++;
          ordenesNotificar.push(order);
        }

        // Crear o actualizar detalle de orden (siempre, porque una venta puede tener múltiples órdenes)
        const ordenId = String(order.id);
        let detalle = await this.detalleVentaMlRepository.findOne({
          where: { id_orden_ml: ordenId },
        });

        if (!detalle) {
          detalle = new DetalleVentaMl();
          detalle.id_orden_ml = ordenId;
          detalle.venta_ml_id = ventaMl.id;
          detalle.productos = productos;
          detalle.monto_orden = montoTotal;
          detalle.fecha_orden_ml = new Date(order.date_created);
          await this.detalleVentaMlRepository.save(detalle);
        }

        // Recalcular monto total de la venta sumando todas sus órdenes
        const detalles = await this.detalleVentaMlRepository.find({
          where: { venta_ml_id: ventaMl.id },
        });
        ventaMl.monto_total = detalles.reduce(
          (sum, d) => sum + d.monto_orden,
          0,
        );
        await this.ventaMlRepository.save(ventaMl);
      }

      await this.googleLoggingService.log(
        'Sincronización de ventas ML completada',
        { total: ordenes.length, nuevas, actualizadas },
        'INFO',
        'syncSales',
        'mercado-libre',
      );

      // Notificar solo las órdenes que cambiaron en esta corrida. Si no hubo
      // novedad no se genera ninguna notificación: los avisos se reservan para
      // cuando realmente hay ventas nuevas o cambió algún dato.
      if (nuevas > 0 || actualizadas > 0) {
        for (const order of ordenesNotificar) {
          const shipmentId = order.shipping?.id;
          if (!shipmentId) continue;

          const shipmentIdStr = String(shipmentId);
          const ventaMl = await this.ventaMlRepository.findOne({
            where: { id_envio_ml: shipmentIdStr },
          });

          const compradorNombre =
            [order.buyer?.first_name, order.buyer?.last_name]
              .filter(Boolean)
              .join(' ') ||
            order.buyer?.nickname ||
            'Sin nombre';

          const montoTotal = order.total_amount || 0;
          const estado = order.status || 'desconocido';

          let titulo: string;
          let descripcion: string;

          if (ventaMl?.venta_id) {
            titulo = 'Venta ML vinculada';
            descripcion = `Envío #${shipmentIdStr} - ${compradorNombre} - $${montoTotal.toLocaleString('es-CL')} - Venta #${ventaMl.venta_id} - ${estado}`;
          } else {
            titulo = 'Venta ML pendiente';
            descripcion = `Envío #${shipmentIdStr} - ${compradorNombre} - $${montoTotal.toLocaleString('es-CL')} - Sin asociar - ${estado}`;
          }

          const url = ventaMl?.venta_id
            ? `/ventas/ver/${ventaMl.venta_id}`
            : `/mercado-libre/ventas-ml/ver/${ventaMl.id}`;

          await this.notificationRepository.save({
            title: titulo,
            description: descripcion,
            url,
          });

          // Aviso por Telegram de la nueva venta de Mercado Libre
          // (nunca interrumpe la sincronización).
          await this.telegramService.sendNotification(titulo, descripcion);
        }
      }

      // Mantener máximo 30 notificaciones
      await this.limitNotifications();

      return {
        serverResponseCode: 200,
        serverResponseMessage: 'Ventas sincronizadas correctamente',
        data: { total: ordenes.length, nuevas, actualizadas },
      };
    } catch (error: any) {
      await this.googleLoggingService.log(
        'Error al sincronizar ventas ML',
        { error: error.message },
        'ERROR',
        'syncSales',
        'mercado-libre',
      );
      throw new InternalServerErrorException(
        'Error al sincronizar ventas: ' + error.message,
      );
    }
  }

  /**
   * Órdenes del vendedor creadas desde `desde` (YYYY-MM-DD, inclusive),
   * recorriendo las páginas de /orders/search de la más nueva a la más
   * antigua. Deja de pedir páginas al llegar a una orden anterior a `desde`.
   * Si falla una página que no es la primera, se registra y se sigue con lo
   * leído: la sincronización es idempotente y la próxima corrida completa.
   */
  async obtenerOrdenesDesde(
    sellerId: string | number,
    headers: Record<string, string>,
    desde: string,
  ): Promise<any[]> {
    const ordenes: any[] = [];
    let offset = 0;

    for (let pagina = 0; pagina < MAX_PAGINAS_ORDENES_ML; pagina++) {
      const url = `https://api.mercadolibre.com/orders/search?seller=${sellerId}&sort=date_desc&limit=${ORDENES_POR_PAGINA_ML}&offset=${offset}`;
      const response = await firstValueFrom(
        this.httpService.get(url, { validateStatus: () => true, headers }),
      );
      const resultados = response?.data?.results;

      if (response?.data?.error || !Array.isArray(resultados)) {
        if (pagina > 0) {
          await this.googleLoggingService.log(
            'Error al leer una página de órdenes de Mercado Libre',
            {
              offset,
              status: response?.status,
              error: response?.data?.error,
            },
            'WARNING',
            'syncSales',
            'mercado-libre',
          );
        }
        break;
      }

      let llegoAlLimite = false;
      for (const order of resultados) {
        if (String(order.date_created || '').slice(0, 10) >= desde) {
          ordenes.push(order);
        } else {
          llegoAlLimite = true;
        }
      }

      offset += ORDENES_POR_PAGINA_ML;
      const total = Number(response.data.paging?.total ?? 0);
      if (
        llegoAlLimite ||
        resultados.length < ORDENES_POR_PAGINA_ML ||
        offset >= total
      ) {
        break;
      }
    }

    return ordenes;
  }

  async getVentasMl(
    page = 1,
    limit = 10,
    estado?: string,
    asociada?: string,
    paquete?: string,
  ) {
    const query = this.ventaMlRepository
      .createQueryBuilder('venta_ml')
      .leftJoinAndSelect('venta_ml.detalles', 'detalles');

    if (estado) {
      query.andWhere('venta_ml.estado = :estado', { estado });
    }

    if (asociada === 'true') {
      query.andWhere('venta_ml.venta_id IS NOT NULL');
    } else if (asociada === 'false') {
      query.andWhere('venta_ml.venta_id IS NULL');
    }

    // Busqueda por numero de paquete: se permite coincidencia parcial, ya que
    // el id de envio suele pegarse completo desde Mercado Libre
    const busquedaPaquete = paquete?.trim();
    if (busquedaPaquete) {
      query.andWhere('venta_ml.id_envio_ml LIKE :paquete', {
        paquete: `%${busquedaPaquete}%`,
      });
    }

    query.orderBy('venta_ml.fecha_venta_ml', 'DESC');

    const total = await query.getCount();
    const totalPages = Math.ceil(total / limit);
    const data = await query
      .skip((page - 1) * limit)
      .take(limit)
      .getMany();

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Ventas ML obtenidas',
      data,
      total,
      page,
      totalPages,
    };
  }

  async getVentaMlById(id: number) {
    const venta = await this.ventaMlRepository.findOne({
      where: { id },
      relations: ['detalles'],
    });

    if (!venta) {
      throw new NotFoundException('Venta ML no encontrada.');
    }

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Venta ML obtenida',
      data: venta,
    };
  }

  async asociarVentaMl(
    dto: AsociarVentaMlDto,
    usuarioId: number = USUARIO_SISTEMA,
  ) {
    const ventaMl = await this.ventaMlRepository.findOne({
      where: { id: dto.venta_ml_id },
      relations: ['detalles'],
    });

    if (!ventaMl) {
      throw new NotFoundException('Venta ML no encontrada');
    }

    if (ventaMl.venta_id) {
      throw new NotFoundException(
        'Esta venta ML ya está asociada a una venta del sistema',
      );
    }

    // Validar cliente
    const client = await this.entitiesRepository.findOne({
      where: { rut: dto.cliente },
    });
    if (!client) {
      throw new NotFoundException('Cliente no encontrado');
    }

    // Validar tipo documento
    const documentType = await this.documentTypeRepository.findOne({
      where: { id: dto.tipo_documento },
    });
    if (!documentType) {
      throw new NotFoundException('Tipo de documento no encontrado');
    }

    // Validar medio pago
    const paymentMethod = await this.paymentMethodRepository.findOne({
      where: { id: dto.medio_pago },
    });
    if (!paymentMethod) {
      throw new NotFoundException('Medio de pago no encontrado');
    }

    // Validar duplicado
    const saleExist = await this.salesRepository.findOne({
      where: { documento: dto.documento, tipo_documento: documentType },
    });
    if (saleExist) {
      throw new ConflictException(
        'Ya existe una venta con ese número de documento',
      );
    }

    // Recoger todos los productos de todas las órdenes
    const allProductos: any[] = [];
    for (const detalle of ventaMl.detalles) {
      if (Array.isArray(detalle.productos)) {
        allProductos.push(...detalle.productos);
      }
    }

    if (allProductos.length === 0) {
      throw new NotFoundException('La venta ML no tiene productos');
    }

    // Buscar productos por SKU (o por mapping si no tiene SKU) y validar stock
    const productosParaVenta: any[] = [];
    const iva = 19;

    for (const prodMl of allProductos) {
      let product = null;

      if (prodMl.sku) {
        // Buscar por SKU (cod_barras)
        product = await this.productsRepository.findOne({
          where: { cod_barras: prodMl.sku },
        });
      }

      if (!product && dto.producto_mapping?.[prodMl.titulo]) {
        // Buscar por mapping del usuario
        product = await this.productsRepository.findOne({
          where: { id: dto.producto_mapping[prodMl.titulo] },
        });
      }

      if (!product) {
        const busqueda = prodMl.sku
          ? `SKU ${prodMl.sku}`
          : `título "${prodMl.titulo}"`;
        throw new NotFoundException(
          `Producto con ${busqueda} no encontrado en el sistema`,
        );
      }

      if (product.stock < prodMl.cantidad) {
        throw new NotFoundException(
          `Stock insuficiente para "${product.descripcion}". Stock: ${product.stock}, requerido: ${prodMl.cantidad}`,
        );
      }

      if (product.deprecado) {
        throw new NotFoundException(
          `El producto "${product.descripcion}" está deprecado`,
        );
      }

      const precioConIva = prodMl.precio;
      const precioNeto = Math.round((precioConIva * 100) / (100 + iva));
      const precioImp = precioConIva - precioNeto;

      productosParaVenta.push({
        articulo: product,
        cantidad: prodMl.cantidad,
        precio_neto: precioNeto,
        precio_imp: precioImp,
        costo_neto: product.costo_neto,
        costo_imp: product.costo_imp,
      });
    }

    // Calcular totales
    let totalNeto = 0;
    let totalImp = 0;
    let totalCostoNeto = 0;
    let totalCostoImp = 0;

    for (const p of productosParaVenta) {
      totalNeto += p.precio_neto * p.cantidad;
      totalImp += p.precio_imp * p.cantidad;
      totalCostoNeto += p.costo_neto * p.cantidad;
      totalCostoImp += p.costo_imp * p.cantidad;
    }

    // Todo lo que escribe va en una transacción: si falla el stock de un
    // producto no queda una venta a medias.
    const ventaCreada = await this.dataSource.transaction(async (manager) => {
      // Crear venta
      const sale = new Sales();
      sale.documento = dto.documento;
      sale.tipo_documento = documentType;
      sale.cliente = client;
      sale.medio_pago = paymentMethod;
      sale.monto_neto = totalNeto;
      sale.monto_imp = totalImp;
      sale.costo_neto = totalCostoNeto;
      sale.costo_imp = totalCostoImp;
      sale.fecha = new Date();
      sale.usuario = usuarioId;

      const saleSaved = await manager.getRepository(Sales).save(sale);

      // Guardar detalles, descontar stock y registrar movimientos
      const productMovementType = await manager
        .getRepository(ProductMovementType)
        .findOne({
          where: { tipo_movimiento: 'venta' },
        });

      for (const prod of productosParaVenta) {
        const detail = new SalesDetails();
        detail.venta = saleSaved;
        detail.articulo = prod.articulo;
        detail.cantidad = prod.cantidad;
        detail.precio_neto = prod.precio_neto;
        detail.precio_imp = prod.precio_imp;
        detail.costo_neto = prod.costo_neto;
        detail.costo_imp = prod.costo_imp;
        await manager.getRepository(SalesDetails).save(detail);

        // Descontar stock de forma atómica: falla si no alcanza
        const descontado = await descontarStock(
          manager,
          prod.articulo.id,
          prod.cantidad,
        );
        if (!descontado) {
          throw new BadRequestException(
            `Stock insuficiente para "${prod.articulo.descripcion}" (requerido: ${prod.cantidad})`,
          );
        }

        // Registrar movimiento
        const productMovementDetail = new ProductMovementDetail();
        productMovementDetail.producto = prod.articulo;
        productMovementDetail.cantidad = prod.cantidad;
        productMovementDetail.createdAt = new Date();
        productMovementDetail.movimiento = productMovementType;
        productMovementDetail.id_movimiento = saleSaved.id;
        await manager
          .getRepository(ProductMovementDetail)
          .save(productMovementDetail);
      }

      // Crear costos extra si hay costo de envío o comisión ML
      if (ventaMl.costo_envio && ventaMl.costo_envio > 0) {
        let costoEnvioType = await manager
          .getRepository(SalesExtraCosts)
          .findOne({
            where: { name: 'Envío ML' },
          });
        if (!costoEnvioType) {
          costoEnvioType = await manager.getRepository(SalesExtraCosts).save({
            name: 'Envío ML',
          });
        }
        const extraCostEnvio = new SalesExtraCostDetails();
        extraCostEnvio.venta = saleSaved;
        extraCostEnvio.costo_extra = costoEnvioType;
        extraCostEnvio.monto = ventaMl.costo_envio;
        await manager.getRepository(SalesExtraCostDetails).save(extraCostEnvio);
      }

      if (ventaMl.comision_ml && ventaMl.comision_ml > 0) {
        let comisionType = await manager
          .getRepository(SalesExtraCosts)
          .findOne({
            where: { name: 'Comisión ML' },
          });
        if (!comisionType) {
          comisionType = await manager.getRepository(SalesExtraCosts).save({
            name: 'Comisión ML',
          });
        }
        const extraCostComision = new SalesExtraCostDetails();
        extraCostComision.venta = saleSaved;
        extraCostComision.costo_extra = comisionType;
        extraCostComision.monto = ventaMl.comision_ml;
        await manager
          .getRepository(SalesExtraCostDetails)
          .save(extraCostComision);
      }

      // Vincular venta ML con la venta creada. El WHERE venta_id IS NULL evita
      // que dos asociaciones simultáneas de la misma venta ML pasen las dos.
      const vinculo = await manager
        .createQueryBuilder()
        .update(VentaMl)
        .set({ venta_id: saleSaved.id })
        .where('id = :id AND venta_id IS NULL', { id: ventaMl.id })
        .execute();
      if (!vinculo.affected) {
        throw new BadRequestException(
          'Esta venta ML ya está asociada a una venta del sistema',
        );
      }
      ventaMl.venta_id = saleSaved.id;
      return saleSaved;
    });

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Venta ML asociada correctamente',
      data: { venta_id: ventaCreada.id },
    };
  }

  async vincularVentaExistente(dto: { venta_ml_id: number; venta_id: number }) {
    const ventaMl = await this.ventaMlRepository.findOne({
      where: { id: dto.venta_ml_id },
    });
    if (!ventaMl) {
      throw new NotFoundException('Venta ML no encontrada');
    }

    if (ventaMl.venta_id) {
      throw new NotFoundException(
        `La venta ML ya está vinculada a la venta #${ventaMl.venta_id}`,
      );
    }

    const sale = await this.salesRepository.findOne({
      where: { id: dto.venta_id },
    });
    if (!sale) {
      throw new NotFoundException('Venta no encontrada');
    }

    if (sale.venta_ml_id) {
      throw new NotFoundException(
        `La venta #${dto.venta_id} ya está vinculada a otra venta ML`,
      );
    }

    // Vincular
    ventaMl.venta_id = sale.id;
    await this.ventaMlRepository.save(ventaMl);

    sale.venta_ml_id = ventaMl.id;
    await this.salesRepository.save(sale);

    // Crear costos extra si corresponde
    if (ventaMl.costo_envio && ventaMl.costo_envio > 0) {
      let costoEnvioType = await this.salesExtraCostsRepository.findOne({
        where: { name: 'Envío ML' },
      });
      if (!costoEnvioType) {
        costoEnvioType = await this.salesExtraCostsRepository.save({
          name: 'Envío ML',
        });
      }
      const extraCostEnvio = new SalesExtraCostDetails();
      extraCostEnvio.venta = sale;
      extraCostEnvio.costo_extra = costoEnvioType;
      extraCostEnvio.monto = ventaMl.costo_envio;
      await this.salesExtraCostDetailsRepository.save(extraCostEnvio);
    }

    if (ventaMl.comision_ml && ventaMl.comision_ml > 0) {
      let comisionType = await this.salesExtraCostsRepository.findOne({
        where: { name: 'Comisión ML' },
      });
      if (!comisionType) {
        comisionType = await this.salesExtraCostsRepository.save({
          name: 'Comisión ML',
        });
      }
      const extraCostComision = new SalesExtraCostDetails();
      extraCostComision.venta = sale;
      extraCostComision.costo_extra = comisionType;
      extraCostComision.monto = ventaMl.comision_ml;
      await this.salesExtraCostDetailsRepository.save(extraCostComision);
    }

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Venta vinculada correctamente',
      data: { venta_id: sale.id },
    };
  }
}
