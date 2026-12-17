import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { firstValueFrom } from 'rxjs';
import { ListWoocommerceProductsDto } from './dto/list-woocommerce-products.dto';
import { WoocommerceApiService } from './woocommerce-api.service';
import { WoocommerceDesdeMlService } from './woocommerce-desde-ml.service';
import {
  compareProductTitles,
  resumirLista,
  truncarTexto,
} from './woocommerce.utils';
import { Products } from '../products/entities/products.entity';
import { MercadoLibreAuthService } from '../mercado-libre/mercado-libre-auth.service';
import { Notification } from '../notifications/entities/notification.entity';
import {
  mensajeDeError,
  respuestaHttpDeError,
} from 'src/common/utils/errores.util';
import { PublicacionMl } from '../mercado-libre/mercado-libre.types';
import { ProductoWoo } from './woocommerce.types';

/** Comparación de un producto de WooCommerce con la base de datos y con Mercado Libre */
export interface SincronizacionProductoWoo {
  found_in_db: boolean;
  mercado_libre: {
    found_in_ml: boolean;
    ml_id: string | null;
    ml_title: string | null;
    title_match: boolean | null;
    ml_permalink: string | null;
  };
  db_id?: number;
  price_match?: boolean;
  woo_price?: number;
  db_price?: number;
  /** null cuando WooCommerce no gestiona el stock del producto */
  stock_match?: boolean | null;
  woo_stock?: number | string | null;
  db_stock?: number;
  permalink?: string;
  /** Resultado de la actualización en WooCommerce, si hubo que corregirlo */
  updated?: boolean;
  /** Producto de la base de datos; solo se usa al procesar y se borra antes de responder */
  _dbRef?: Products;
}

@Injectable()
export class WoocommerceService {
  private readonly logger = new Logger(WoocommerceService.name);

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
    private readonly wooApi: WoocommerceApiService,
    private readonly wooDesdeMl: WoocommerceDesdeMlService,
    private readonly mercadoLibreAuthService: MercadoLibreAuthService,
    @InjectRepository(Products)
    private readonly productsRepo: Repository<Products>,
    @InjectRepository(Notification)
    private readonly notificationRepo: Repository<Notification>,
  ) {}

  /** ID del vendedor en Mercado Libre, para buscar publicaciones por SKU */
  private get mlSellerId(): string {
    return this.configService.get<string>('ML_SELLER_ID') ?? '169479376';
  }

  async listProducts(
    t: ListWoocommerceProductsDto,
    opciones: { soloLectura?: boolean } = {},
  ) {
    this.logger.log(
      `Consultando productos WooCommerce | page=${t.page} per_page=${t.per_page} status=${t.status ?? 'any'} search=${t.search ?? ''}`,
    );
    try {
      const response = await this.wooApi.get<ProductoWoo[]>('products', {
        page: t.page,
        per_page: t.per_page,
        ...(t.search && { search: t.search }),
        ...(t.status && { status: t.status }),
      });

      const wooProducts = response.data.map((p) => ({
        id: p.id,
        name: p.name,
        slug: p.slug,
        permalink: p.permalink,
        type: p.type,
        status: p.status,
        description: p.description,
        short_description: p.short_description,
        sku: p.sku,
        price: p.price,
        regular_price: p.regular_price,
        sale_price: p.sale_price,
        on_sale: p.on_sale,
        purchasable: p.purchasable,
        manage_stock: p.manage_stock,
        stock_quantity: p.stock_quantity,
        stock_status: p.stock_status,
        weight: p.weight,
        dimensions: p.dimensions,
        categories: p.categories,
        tags: p.tags,
        images: p.images,
        attributes: p.attributes,
        variations: p.variations,
      }));

      this.logger.log(`WooCommerce devolvió ${wooProducts.length} productos`);

      // Buscar productos en BD por SKU (cod_interno o cod_barras)
      const skus = wooProducts.map((p) => p.sku).filter(Boolean);
      this.logger.log(`SKUs a buscar en BD: [${skus.join(', ')}]`);
      const dbProducts = skus.length
        ? await this.productsRepo
            .createQueryBuilder('p')
            .where(
              'TRIM(p.cod_interno) IN (:...skus) OR TRIM(p.cod_barras) IN (:...skus)',
              { skus },
            )
            .getMany()
        : [];

      this.logger.log(
        `Productos encontrados en BD: ${dbProducts.length} de ${skus.length} SKUs`,
      );

      // Mapear por cod_interno y cod_barras para cubrir ambos casos
      const dbMap = new Map<string, Products>();
      for (const p of dbProducts) {
        dbMap.set(p.cod_interno.trim(), p);
        dbMap.set(p.cod_barras.trim(), p);
      }

      const mlProductsBySku = new Map<string, PublicacionMl | null>();
      const getMlProductBySku = async (sku?: string) => {
        const cleanSku = sku?.trim();
        if (!cleanSku) return null;
        if (mlProductsBySku.has(cleanSku)) {
          return mlProductsBySku.get(cleanSku) ?? null;
        }
        const mlProduct = await this.findMercadoLibreProductBySku(cleanSku);
        mlProductsBySku.set(cleanSku, mlProduct);
        return mlProduct;
      };

      type ProductoWooComparado = (typeof wooProducts)[number] & {
        sync: SincronizacionProductoWoo;
      };
      const products = await Promise.all(
        wooProducts.map(async (woo): Promise<ProductoWooComparado> => {
          const mlProduct = await getMlProductBySku(woo.sku);
          const titleMatch = mlProduct
            ? compareProductTitles(woo.name, mlProduct.title)
            : null;
          const mlSync = {
            found_in_ml: Boolean(mlProduct),
            ml_id: mlProduct?.id ?? null,
            ml_title: mlProduct?.title ?? null,
            title_match: titleMatch,
            ml_permalink: mlProduct?.permalink ?? null,
          };

          if (mlProduct && titleMatch === false) {
            this.logger.warn(
              `Título desincronizado con MercadoLibre | SKU=${woo.sku} woo="${woo.name}" ml="${mlProduct.title}"`,
            );
          }

          const db = dbMap.get(woo.sku?.trim());
          if (!db) {
            this.logger.warn(
              `SKU "${woo.sku}" (${woo.name}) no encontrado en BD`,
            );
            return {
              ...woo,
              sync: { found_in_db: false, mercado_libre: mlSync },
            };
          }

          const wooPrice = Math.round(parseFloat(woo.price));
          const dbPrice = db.venta_imp + db.venta_neto;
          const priceMatch = wooPrice === dbPrice;
          const stockMatch = woo.manage_stock
            ? (woo.stock_quantity ?? 0) === db.stock
            : null;

          if (!priceMatch)
            this.logger.warn(
              `Precio desincronizado | SKU=${woo.sku} woo=$${wooPrice} db=$${dbPrice}`,
            );
          if (stockMatch === false)
            this.logger.warn(
              `Stock desincronizado  | SKU=${woo.sku} woo=${woo.stock_quantity} db=${db.stock}`,
            );

          return {
            ...woo,
            sync: {
              found_in_db: true,
              db_id: db.id,
              price_match: priceMatch,
              woo_price: wooPrice,
              db_price: dbPrice,
              stock_match: stockMatch,
              woo_stock: woo.manage_stock
                ? woo.stock_quantity
                : 'no gestionado',
              db_stock: db.stock,
              permalink: woo.permalink,
              mercado_libre: mlSync,
              _dbRef: db,
            },
          };
        }),
      );

      // Actualizar en WooCommerce los productos con precio o stock desincronizado
      // Los cambios se juntan en listas y se notifican al final como un único
      // resumen: el proceso corre con frecuencia y una notificación por producto
      // y por corrida se acumularía sin leerse nunca
      const preciosActualizados: string[] = [];
      const stocksActualizados: string[] = [];

      const updatePromises = products
        .filter((p) => p.sync.found_in_db)
        .filter(
          (p) => p.sync.price_match === false || p.sync.stock_match === false,
        )
        .map(async (p) => {
          // Modo solo lectura: no se escribe nada en la tienda, solo se
          // reporta la comparacion. La revision y actualizacion de stock
          // quedan reservadas para el job.
          const db = p.sync._dbRef;
          if (opciones.soloLectura === true || !db) {
            delete p.sync._dbRef;
            return;
          }
          const body: Record<string, unknown> = {};
          if (!p.sync.price_match) {
            body.regular_price = String(p.sync.db_price);
          }
          if (p.sync.stock_match === false) {
            body.manage_stock = true;
            body.stock_quantity = db.stock;
          }
          this.logger.log(
            `Actualizando producto id=${p.id} SKU=${p.sku} | cambios: ${JSON.stringify(body)}`,
          );
          try {
            await this.wooApi.actualizar(`products/${p.id}`, body);
            this.logger.log(`Producto id=${p.id} actualizado correctamente`);
            if (p.sync.price_match === false) {
              preciosActualizados.push(`${p.name} (SKU ${p.sku})`);
            }
            if (p.sync.stock_match === false) {
              stocksActualizados.push(`${p.name} (SKU ${p.sku}): ${db.stock}`);
            }
            p.sync.updated = true;
          } catch (err: unknown) {
            const respuesta = respuestaHttpDeError(err);
            this.logger.error(
              `Error actualizando producto id=${p.id} | status=${respuesta?.status} | body=${JSON.stringify(respuesta?.data)} | message=${mensajeDeError(err)}`,
            );
            p.sync.updated = false;
          }
          delete p.sync._dbRef;
        });

      await Promise.all(updatePromises);

      // Limpiar _dbRef de productos sin actualización
      products.forEach((p) => delete p.sync._dbRef);

      const updated = products.filter((p) => p.sync.updated === true).length;
      const outOfSync = products.filter(
        (p) =>
          p.sync.found_in_db &&
          (p.sync.price_match === false || p.sync.stock_match === false),
      ).length;
      this.logger.log(
        `Sincronización completada | total=${products.length} desincronizados=${outOfSync} actualizados=${updated}`,
      );

      return {
        data: products,
        total: response.headers['x-wp-total'],
        totalPages: response.headers['x-wp-totalpages'],
        cambios: { precios: preciosActualizados, stocks: stocksActualizados },
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Error en listProducts: ${message}`);
      throw new InternalServerErrorException(
        `Error al obtener productos de WooCommerce: ${message}`,
      );
    }
  }

  /**
   * Descarga todos los productos de WooCommerce paginando el catálogo completo.
   */
  private async descargarProductosWooCommerce(): Promise<ProductoWoo[]> {
    const perPage = 100;
    const wooProducts: ProductoWoo[] = [];
    let page = 1;
    let totalPages = 1;

    do {
      const response = await this.wooApi.get<ProductoWoo[]>('products', {
        page,
        per_page: perPage,
        status: 'any',
      });

      wooProducts.push(...(response.data ?? []));
      totalPages = Number(response.headers?.['x-wp-totalpages'] ?? 1) || 1;
      page += 1;
    } while (page <= totalPages);

    return wooProducts;
  }

  /**
   * Revisa el stock de cada producto de la base de datos (la fuente de verdad)
   * y lo deja igual en WooCommerce.
   *
   * La revisión existente (`listProducts`) recorre los productos de
   * WooCommerce hacia la base de datos, de modo que un producto que dejó de
   * existir en la tienda nunca se visitaba. Este método hace el recorrido
   * inverso: parte de la base de datos y exige que cada producto tenga su
   * stock real en WooCommerce, además de detectar los que quedaron sin
   * publicación en la tienda.
   *
   * Se ejecuta únicamente desde el job que sincroniza ventas de Mercado
   * Libre y valida artículos inactivos (`setInactive`), nunca en la
   * sincronización automática.
   *
   * Los productos cuya gestión de stock está desactivada en WooCommerce
   * quedan fuera de la comparación, porque la tienda no lleva un stock que
   * igualar.
   */
  async revisarStocksDesdeBaseDeDatos() {
    const wooProducts = await this.descargarProductosWooCommerce();

    // Misma guarda que en la validación de publicaciones de ML: sin catálogo
    // confiable no se toca nada, para no dar de baja a todo el catálogo por
    // una respuesta vacía o un problema de credenciales
    if (wooProducts.length === 0) {
      this.logger.warn(
        'WooCommerce no devolvió productos: se omite la revisión de stocks',
      );
      return {
        productosBD: 0,
        productosWoo: 0,
        stockActualizado: 0,
        sinGestionDeStock: 0,
        publicacionesFaltantes: 0,
      };
    }

    // El producto de WooCommerce puede venir identificado por id_ps o por SKU
    // (cod_interno o cod_barras), así que se indexa por ambas claves
    const wooPorId = new Map<string, ProductoWoo>();
    const wooPorSku = new Map<string, ProductoWoo>();
    for (const woo of wooProducts) {
      if (woo.id !== undefined && woo.id !== null) {
        wooPorId.set(String(woo.id), woo);
      }
      const sku = woo.sku?.trim();
      if (sku) wooPorSku.set(sku, woo);
    }

    const buscarPorSku = (sku?: string): ProductoWoo | null => {
      const limpio = sku?.trim();
      return limpio ? (wooPorSku.get(limpio) ?? null) : null;
    };

    const dbProducts = await this.productsRepo.find({
      where: { deprecado: false },
    });

    let stockActualizado = 0;
    let sinGestionDeStock = 0;
    let publicacionesFaltantes = 0;
    // El job corre con mucha frecuencia. En vez de dejar una notificación por
    // producto y por corrida —que se acumularían, porque solo se eliminan las
    // ya leídas— se juntan los cambios y se emite un único resumen que
    // reemplaza al de la corrida anterior
    const productosCorregidos: string[] = [];
    const productosSinPublicacion: string[] = [];

    for (const product of dbProducts) {
      const woo =
        (product.id_ps ? wooPorId.get(String(product.id_ps)) : null) ??
        buscarPorSku(product.cod_interno) ??
        buscarPorSku(product.cod_barras) ??
        null;

      if (!woo) {
        // No existe en la tienda: solo importa si la base de datos decía que
        // estaba publicado
        if (product.publicado_ps) {
          product.publicado_ps = false;
          // update() solo escribe esta columna: no pisa el stock
          await this.productsRepo.update(product.id, { publicado_ps: false });
          publicacionesFaltantes++;
          productosSinPublicacion.push(
            `${product.descripcion} (SKU ${product.cod_interno})`,
          );
          this.logger.warn(
            `Publicación inexistente en WooCommerce | id=${product.id} SKU=${product.cod_interno} id_ps=${product.id_ps}`,
          );
        }
        continue;
      }

      // WooCommerce no gestiona el stock de este producto: no hay valor con el
      // que comparar, y activar la gestión queda fuera de esta revisión
      if (!woo.manage_stock) {
        sinGestionDeStock++;
        continue;
      }

      const wooStock = woo.stock_quantity ?? 0;
      if (wooStock === product.stock) continue;

      try {
        await this.wooApi.actualizar(`products/${woo.id}`, {
          stock_quantity: product.stock,
        });
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(
          `Error actualizando stock en WooCommerce | id=${woo.id} SKU=${product.cod_interno} woo=${wooStock} bd=${product.stock} | ${message}`,
        );
        continue;
      }

      stockActualizado++;
      productosCorregidos.push(
        `${product.descripcion} (SKU ${product.cod_interno}): ${wooStock} → ${product.stock}`,
      );
      this.logger.log(
        `Stock corregido desde la base de datos | SKU=${product.cod_interno} woo=${wooStock} bd=${product.stock}`,
      );
    }

    const resumen = {
      productosBD: dbProducts.length,
      productosWoo: wooProducts.length,
      stockActualizado,
      sinGestionDeStock,
      publicacionesFaltantes,
    };
    this.logger.log(
      `Revisión de stocks desde la base de datos | ${JSON.stringify(resumen)}`,
    );

    // Solo se notifica cuando algo cambió, y en ese caso el resumen reemplaza
    // al de la corrida anterior para no acumular repetidas
    if (productosCorregidos.length > 0) {
      await this.reemplazarNotificacionNoLeida(
        'Stock actualizado en WooCommerce',
        `Se actualizó el stock de ${productosCorregidos.length} producto(s) en WooCommerce desde la base de datos: ${resumirLista(productosCorregidos)}`,
        '/articulos',
      );
    }
    if (productosSinPublicacion.length > 0) {
      await this.reemplazarNotificacionNoLeida(
        'Producto sin publicación en WooCommerce',
        `${productosSinPublicacion.length} producto(s) estaban marcados como publicados pero ya no existen en WooCommerce: ${resumirLista(productosSinPublicacion)}`,
        '/articulos',
      );
    }

    return resumen;
  }

  private async findMercadoLibreProductBySku(
    sku: string,
  ): Promise<PublicacionMl | null> {
    try {
      const token = await this.mercadoLibreAuthService.getAuthToken();
      const response = await firstValueFrom(
        this.httpService.get<{ results?: string[] }>(
          `https://api.mercadolibre.com/users/${this.mlSellerId}/items/search`,
          {
            params: {
              status: 'active',
              seller_sku: sku,
              limit: 1,
            },
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            validateStatus: () => true,
          },
        ),
      );

      if (response.status >= 400) {
        this.logger.warn(
          `MercadoLibre respondió status=${response.status} buscando SKU=${sku}`,
        );
        this.logger.debug(`Response data: ${JSON.stringify(response.data)}`);
        return null;
      }

      const itemId = response.data?.results?.[0];
      if (!itemId) {
        return null;
      }

      const detailResponse = await firstValueFrom(
        this.httpService.get<PublicacionMl>(
          `https://api.mercadolibre.com/items/${itemId}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            validateStatus: () => true,
          },
        ),
      );

      if (detailResponse.status >= 400) {
        this.logger.warn(
          `MercadoLibre respondió status=${detailResponse.status} al obtener detalle id=${itemId}`,
        );
        this.logger.debug(
          `Response data: ${JSON.stringify(detailResponse.data)}`,
        );
        return null;
      }

      return detailResponse.data ?? null;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Error buscando SKU=${sku} en MercadoLibre: ${message}`);
      return null;
    }
  }

  async syncForNotifications() {
    let processedPages = 0;
    let totalPages = 1;
    const perPage = 100;
    // Los cambios de todas las páginas se juntan para notificarlos una sola vez
    // al final: si cada página avisara por su cuenta, el resumen de una página
    // reemplazaría al de la anterior y se perdería lo anterior
    const preciosActualizados: string[] = [];
    const stocksActualizados: string[] = [];

    do {
      // Sin `opciones` la sincronización aplica los cambios: la base de datos
      // es la fuente de verdad y su precio y stock quedan iguales en la tienda
      const response = await this.listProducts({
        page: processedPages + 1,
        per_page: perPage,
        status: 'any',
      });
      preciosActualizados.push(...(response.cambios?.precios ?? []));
      stocksActualizados.push(...(response.cambios?.stocks ?? []));
      processedPages += 1;
      totalPages = Number(response.totalPages ?? 1) || 1;
    } while (processedPages < totalPages);

    await this.notificarCambiosDeSincronizacion({
      precios: preciosActualizados,
      stocks: stocksActualizados,
    });

    const createdFromMl =
      await this.wooDesdeMl.syncPublishedProductFromMercadoLibre();

    return {
      processedPages,
      createdFromMl,
    };
  }

  /**
   * Guarda una notificación reemplazando a la anterior no leída del mismo
   * título.
   *
   * El job de revisión corre con mucha frecuencia y `deleteReadedNotifications`
   * solo elimina las que ya fueron leídas: sin este reemplazo, cada corrida
   * dejaría una notificación nueva y las no leídas se acumularían sin fin.
   */
  private async reemplazarNotificacionNoLeida(
    title: string,
    description: string,
    url?: string,
  ) {
    const anteriores = await this.notificationRepo.find({
      where: { title, readed: false },
    });

    if (anteriores.length > 0) {
      await this.notificationRepo.delete(anteriores.map((n) => n.id));
    }

    await this.notificationRepo.save({
      title,
      // El campo es un varchar(255): el resumen se corta para que la fila
      // siempre se pueda guardar sin importar cuántos productos cambiaron
      description: truncarTexto(description),
      url,
      readed: false,
    });
  }

  /**
   * Notifica los cambios de precio y stock aplicados a WooCommerce durante una
   * sincronización.
   *
   * Emite como mucho un resumen por tipo de novedad y lo hace reemplazando a la
   * notificación no leída anterior, de modo que ejecuciones seguidas no
   * acumulen avisos repetidos.
   */
  async notificarCambiosDeSincronizacion(cambios?: {
    precios?: string[];
    stocks?: string[];
  }) {
    const precios = cambios?.precios ?? [];
    const stocks = cambios?.stocks ?? [];

    if (precios.length > 0) {
      await this.reemplazarNotificacionNoLeida(
        'Producto actualizado en WooCommerce',
        `Se actualizó el precio de ${precios.length} producto(s) en WooCommerce: ${resumirLista(precios)}`,
        '/articulos',
      );
    }

    if (stocks.length > 0) {
      await this.reemplazarNotificacionNoLeida(
        'Stock actualizado en WooCommerce',
        `Se actualizó el stock de ${stocks.length} producto(s) en WooCommerce: ${resumirLista(stocks)}`,
        '/articulos',
      );
    }
  }

  /**
   * Resume una lista de productos para el cuerpo de la notificación, que es un
   * varchar(255) y no admite un detalle por cada producto.
   */

  /**
   * Corta un texto para que quepa en un varchar(255) sin truncar la fila.
   */
}
