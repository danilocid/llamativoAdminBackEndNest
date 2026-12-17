import {
  BadGatewayException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { GoogleLoggingService } from '../../common/services/google-logging.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Notification } from '../notifications/entities/notification.entity';
import { VentaMl } from './entities/venta-ml.entity';
import { DetalleVentaMl } from './entities/detalle-venta-ml.entity';
import { MercadoLibreAuthService } from './mercado-libre-auth.service';
import { TelegramService } from '../settings/telegram.service';
import {
  mensajeDeError,
  respuestaHttpDeError,
} from 'src/common/utils/errores.util';
import {
  BusquedaOrdenesMl,
  EnvioMl,
  OrdenMl,
  ProductoVentaMl,
  RespuestaMl,
} from './mercado-libre.types';

/** Usuario autenticado en Mercado Libre (GET /users/me) */
interface UsuarioMl {
  id?: number;
}

/** Envío de una orden en la respuesta de listSales */
export interface EnvioListadoMl {
  /** Vacío si la orden no tiene envío */
  idShipment?: number | string;
  fulfilled: unknown;
}

/**
 * Fecha de corte para la sincronización de ventas de Mercado Libre.
 * Solo se importan las órdenes creadas a partir de este día (inclusive),
 * para no arrastrar ventas históricas anteriores a la puesta en marcha.
 */
const FECHA_CORTE_VENTAS_ML = '2026-10-07';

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

/**
 * Sincronización de las órdenes de Mercado Libre hacia `ventas_ml`
 * (la ejecuta el job de /products/inactive y GET /mercado-libre/sync-sales).
 */
@Injectable()
export class SincronizacionVentasMlService {
  constructor(
    private readonly googleLoggingService: GoogleLoggingService,
    private readonly httpService: HttpService,
    private readonly mercadoLibreAuthService: MercadoLibreAuthService,
    private readonly telegramService: TelegramService,
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
    @InjectRepository(VentaMl)
    private readonly ventaMlRepository: Repository<VentaMl>,
    @InjectRepository(DetalleVentaMl)
    private readonly detalleVentaMlRepository: Repository<DetalleVentaMl>,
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

  async listSales(): Promise<
    RespuestaMl<{ mlData?: OrdenMl[]; newData: EnvioListadoMl[] }>
  > {
    let response: {
      error?: string;
      status?: number;
      data: BusquedaOrdenesMl | null;
    } | null = null;

    const token = await this.mercadoLibreAuthService.getAuthToken();

    const userResponse = await firstValueFrom(
      this.httpService.get<UsuarioMl>('https://api.mercadolibre.com/users/me', {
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
    const newData: EnvioListadoMl[] = [];
    try {
      response = await firstValueFrom(
        this.httpService.get<BusquedaOrdenesMl>(url, {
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

      const resultados = response.data?.results ?? [];
      if (resultados.length > 0) {
        for (const order of resultados) {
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
            } catch (error: unknown) {
              await this.googleLoggingService.log(
                'Error al obtener detalle de envío',
                { shipmentId, error: mensajeDeError(error) },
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
    } catch (error: unknown) {
      await this.googleLoggingService.log(
        'Error al listar ventas de Mercado Libre',
        { error: mensajeDeError(error) },
        'ERROR',
        'listSales',
        'mercado-libre',
      );
      response = {
        error: mensajeDeError(error),
        status: respuestaHttpDeError(error)?.status,
        data: null,
      };
    }

    return {
      error: response?.data?.error ?? response?.error,
      status: response?.status,
      data: {
        mlData: response?.data?.results,
        newData,
      },
    };
  }

  async syncSales() {
    const token = await this.mercadoLibreAuthService.getAuthToken();

    const userResponse = await firstValueFrom(
      this.httpService.get<UsuarioMl>('https://api.mercadolibre.com/users/me', {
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
      const ordenesNotificar: OrdenMl[] = [];

      // obtenerOrdenesDesde ya deja solo las órdenes desde la fecha de corte
      // (inclusive), para no importar ventas históricas
      const ordenes: OrdenMl[] = ordenesRecientes;

      for (const order of ordenes) {
        const shipmentId = order.shipping?.id;
        if (!shipmentId) continue;

        let shipmentData: EnvioMl | null = null;
        try {
          const shipmentResponse = await firstValueFrom(
            this.httpService.get<EnvioMl>(
              `https://api.mercadolibre.com/shipments/${shipmentId}`,
              {
                validateStatus: () => true,
                headers,
              },
            ),
          );
          shipmentData = shipmentResponse.data;
        } catch (error: unknown) {
          await this.googleLoggingService.log(
            'Error al obtener detalle de envío en syncSales',
            { shipmentId, error: mensajeDeError(error) },
            'WARNING',
            'syncSales',
            'mercado-libre',
          );
        }

        const productos: ProductoVentaMl[] = (order.order_items || []).map(
          (item) => ({
            id_ml: item.item?.id || '',
            sku: item.item?.seller_sku || '',
            titulo: item.item?.title || '',
            cantidad: item.quantity || 1,
            precio: item.unit_price || 0,
          }),
        );

        const montoTotal = order.total_amount || 0;
        const costoEnvio = shipmentData?.shipping_option?.list_cost || null;
        const comisionMl = (order.order_items || []).reduce(
          (sum, item) => sum + (item.sale_fee || 0),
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
          // Se acaba de guardar en esta corrida; si no está, no hay qué notificar
          if (!ventaMl) continue;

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

          if (ventaMl.venta_id) {
            titulo = 'Venta ML vinculada';
            descripcion = `Envío #${shipmentIdStr} - ${compradorNombre} - $${montoTotal.toLocaleString('es-CL')} - Venta #${ventaMl.venta_id} - ${estado}`;
          } else {
            titulo = 'Venta ML pendiente';
            descripcion = `Envío #${shipmentIdStr} - ${compradorNombre} - $${montoTotal.toLocaleString('es-CL')} - Sin asociar - ${estado}`;
          }

          const url = ventaMl.venta_id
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
    } catch (error: unknown) {
      await this.googleLoggingService.log(
        'Error al sincronizar ventas ML',
        { error: mensajeDeError(error) },
        'ERROR',
        'syncSales',
        'mercado-libre',
      );
      throw new InternalServerErrorException(
        'Error al sincronizar ventas: ' + mensajeDeError(error),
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
  ): Promise<OrdenMl[]> {
    const ordenes: OrdenMl[] = [];
    let offset = 0;

    for (let pagina = 0; pagina < MAX_PAGINAS_ORDENES_ML; pagina++) {
      const url = `https://api.mercadolibre.com/orders/search?seller=${sellerId}&sort=date_desc&limit=${ORDENES_POR_PAGINA_ML}&offset=${offset}`;
      const response = await firstValueFrom(
        this.httpService.get<BusquedaOrdenesMl>(url, {
          validateStatus: () => true,
          headers,
        }),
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
}
