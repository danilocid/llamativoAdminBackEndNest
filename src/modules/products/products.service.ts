import { InjectRepository } from '@nestjs/typeorm';
import { resolverOrden } from 'src/common/utils/orden.util';
import { Products } from './entities/products.entity';
import { Repository, Brackets, FindOptionsWhere, In, Not } from 'typeorm';
import { GetProductsDto } from './dto/get.dto';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ResponseDto } from 'src/common/dto/response.dto';
import { Notification } from '../notifications/entities/notification.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { MercadoLibreService } from '../mercado-libre/mercado-libre.service';
import { SincronizacionVentasMlService } from '../mercado-libre/sincronizacion-ventas-ml.service';
import { Injectable } from '@nestjs/common';
import { GoogleLoggingService } from 'src/common/services/google-logging.service';
import { WoocommerceService } from '../woocommerce/woocommerce.service';
import { Sales } from '../sales/entities/sales.entity';

// Tipo de documento de la boleta electronica en la tabla tipo_documento
const TIPO_BOLETA_ELECTRONICA = 39;
// Numero de boleta hasta el que se proyecta la llegada
const OBJETIVO_BOLETA = 1000;
// Ventana (en dias) de las boletas usadas para promediar el ritmo de emision
const VENTANA_BOLETAS_DIAS = 365;
// Milisegundos de un dia, para pasar de intervalos a dias y de dias a fecha
const MS_POR_DIA = 1000 * 60 * 60 * 24;

/** Columnas por las que se puede ordenar el listado de productos */
export const COLUMNAS_ORDEN_PRODUCTOS = [
  'id',
  'cod_interno',
  'cod_barras',
  'descripcion',
  'stock',
  'publicado',
] as const;

@Injectable()
export class ProductsService {
  constructor(
    @InjectRepository(Products)
    private productsRepository: Repository<Products>,
    @InjectRepository(Notification)
    private notificationRepository: Repository<Notification>,
    @InjectRepository(Sales)
    private salesRepository: Repository<Sales>,
    private readonly notificationsService: NotificationsService,
    private mercadoLibreService: MercadoLibreService,
    private readonly sincronizacionVentasMlService: SincronizacionVentasMlService,
    private readonly woocommerceService: WoocommerceService,
    private readonly googleLoggingService: GoogleLoggingService,
  ) {}

  async getAllProducts(
    t: GetProductsDto,
  ): Promise<ResponseDto<{ products: Products[]; count: number }>> {
    const skippedItems = ((t.page ?? 1) - 1) * 10;
    const stockt = t.stock === 'true';
    const active = t.active === 'true';
    const includeDeprecated = t.includeDeprecated === 'true';
    const param = t.param || '';

    // Create a query builder
    const queryBuilder = this.productsRepository.createQueryBuilder('product');

    // By default, exclude deprecated products unless explicitly requested
    if (!includeDeprecated) {
      queryBuilder.andWhere('product.deprecado = :deprecado', {
        deprecado: false,
      });
    }

    // Add stock condition if needed
    if (stockt) {
      queryBuilder.andWhere('product.stock != :stock', { stock: 0 });
    }

    // Add active condition if needed
    if (active) {
      queryBuilder.andWhere('product.activo = :active', { active: true });
    }

    // Add search parameter conditions
    if (param) {
      queryBuilder.andWhere(
        new Brackets((qb) => {
          qb.where('product.descripcion LIKE :param', { param: `%${param}%` })
            .orWhere('product.cod_interno LIKE :param', { param: `%${param}%` })
            .orWhere('product.cod_barras LIKE :param', { param: `%${param}%` });
        }),
      );
    }

    // Orden: solo columnas de la lista blanca (el valor va dentro del SQL)
    const orden = resolverOrden(t.order, t.sort, COLUMNAS_ORDEN_PRODUCTOS);
    if (orden) {
      queryBuilder.orderBy(`product.${orden.columna}`, orden.sentido);
    }

    // Apply pagination
    if (t.all !== 'true') {
      queryBuilder.take(10).skip(skippedItems);
    }

    // Execute the query and get the results
    const [products, count] = await queryBuilder.getManyAndCount();

    await this.googleLoggingService.log(
      'Productos obtenidos exitosamente',
      { count, filters: { stockt, active, includeDeprecated, param } },
      'INFO',
      'getAllProducts',
      'products',
    );

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Productos obtenidos.',
      data: { products, count },
    };
  }

  async getOneProduct(idp: number): Promise<ResponseDto> {
    const product = await this.findProductOrFail(idp);
    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Producto obtenido.',
      data: product,
    };
  }

  async createProduct(t: CreateProductDto): Promise<ResponseDto> {
    // Validar existencia por cod_interno o cod_barras
    if (await this.existsProductByCodeOrBar(t.cod_interno, t.cod_barras)) {
      throw new BadRequestException(
        'Ya existe un producto con ese código interno o código de barras.',
      );
    }
    const product = this.productsRepository.create(t);
    product.stock = 0;
    product.activo = true;
    product.deprecado = t.deprecado || false; // Establecer deprecado como false por defecto
    // if product does not have a cod_barras, set it to a number based on the id plus 5000
    // take in mind that id is not set until the product is saved
    if (!product.cod_barras) {
      product.cod_barras = '';
    }

    await this.productsRepository.save(product);
    if (!t.cod_barras) {
      const cod_barras = product.id + 50000;
      product.cod_barras = cod_barras.toString();
      await this.productsRepository.save(product);
    }

    await this.googleLoggingService.log(
      'Producto creado exitosamente',
      { productId: product.id, cod_interno: product.cod_interno },
      'INFO',
      'createProduct',
      'products',
    );

    return {
      serverResponseCode: 201,
      serverResponseMessage: 'Producto creado.',
      data: product,
    };
  }

  //update a product

  async updateProduct(t: UpdateProductDto): Promise<ResponseDto> {
    await this.findProductOrFail(t.id);
    if (
      await this.existsProductByCodeOrBar(t.cod_interno, t.cod_barras, t.id)
    ) {
      throw new BadRequestException(
        'Ya existe un producto con ese código interno o código de barras.',
      );
    }
    // set updated_at to current date
    t.updatedAt = new Date();
    // set to null the enlace_ml, id_ml, id_variante_ml, id_ps and enlace_ps if are empty strings
    if (t.enlace_ml === '' || t.enlace_ml === undefined) t.enlace_ml = null;
    if (t.id_ml === '' || t.id_ml === undefined) t.id_ml = null;
    if (t.id_variante_ml === '' || t.id_variante_ml === undefined)
      t.id_variante_ml = null;
    if (t.enlace_ps === '' || t.enlace_ps === undefined) t.enlace_ps = null;
    if (t.id_ps === '' || t.id_ps === undefined) t.id_ps = null;

    // if cod_barras is empty, generate one based on the product id
    if (!t.cod_barras || t.cod_barras === '') {
      const generatedCodBarras = (t.id + 50000).toString();
      await this.productsRepository.update(t.id, {
        ...t,
        cod_barras: generatedCodBarras,
      });
    } else {
      await this.productsRepository.update(t.id, t);
    }

    await this.googleLoggingService.log(
      'Producto actualizado exitosamente',
      { productId: t.id },
      'INFO',
      'updateProduct',
      'products',
    );

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Producto actualizado.',
      data: null,
    };
  }

  async setInactive(
    clearNotifications?: boolean,
    skipNoPublicadoNotification?: boolean,
  ): Promise<ResponseDto> {
    // get all products with stock 0 and active true
    // Si clearNotifications es true, eliminar todas las notificaciones
    if (clearNotifications === true) {
      await this.notificationsService.deleteAllNotifications();
    } else {
      await this.notificationsService.deleteReadedNotifications();
    }

    if (!skipNoPublicadoNotification) {
      await this.createNotificationNoPublicado();
    }
    // Cada etapa del job es independiente: si la revisión de Mercado Libre
    // falla, igual se sincronizan las ventas y los stocks de WooCommerce
    try {
      await this.mercadoLibreService.listProducts();
    } catch (error: unknown) {
      await this.googleLoggingService.log(
        'Error revisando los productos de Mercado Libre al validar artículos inactivos',
        { error: error instanceof Error ? error.message : String(error) },
        'WARNING',
        'setInactive',
        'products',
      );
    }

    // Sincronizar ventas de Mercado Libre junto a la validación de
    // artículos inactivos (proceso disparado por el cron)
    try {
      const syncSalesResult =
        await this.sincronizacionVentasMlService.syncSales();
      await this.googleLoggingService.log(
        'Sincronización de ventas ML ejecutada al validar artículos inactivos',
        syncSalesResult,
        'INFO',
        'setInactive',
        'products',
      );
    } catch (error: unknown) {
      await this.googleLoggingService.log(
        'Error ejecutando sincronización de ventas ML al validar artículos inactivos',
        { error: error instanceof Error ? error.message : String(error) },
        'WARNING',
        'setInactive',
        'products',
      );
    }

    // Revisión de stocks hacia WooCommerce: la base de datos es la fuente de
    // verdad y su stock debe quedar igual en la tienda. Se ejecuta solo aquí,
    // dentro del job, y nunca en la sincronización automática.
    try {
      const wooStockResult =
        await this.woocommerceService.revisarStocksDesdeBaseDeDatos();
      await this.googleLoggingService.log(
        'Revisión de stocks de WooCommerce ejecutada al validar artículos inactivos',
        wooStockResult,
        'INFO',
        'setInactive',
        'products',
      );
    } catch (error: unknown) {
      await this.googleLoggingService.log(
        'Error ejecutando la revisión de stocks de WooCommerce',
        { error: error instanceof Error ? error.message : String(error) },
        'WARNING',
        'setInactive',
        'products',
      );
    }

    // get all products with stock 0 and active true, but not deprecated
    const products = await this.productsRepository.find({
      where: { stock: 0, activo: true, deprecado: false },
    });
    // if there are no products with stock 0 and active true, return an message
    if (products.length === 0) {
      await this.googleLoggingService.log(
        'No hay productos inactivos para procesar',
        null,
        'WARNING',
        'setInactive',
        'products',
      );
    } else {
      // set all products to inactive, set publicado to false and enlace_ml to null
      products.forEach((product) => {
        product.activo = false;
      });
      // update() solo escribe `activo`, y solo si el stock sigue en 0:
      // no pisa una venta o recepción ocurrida mientras corría el job
      await this.productsRepository.update(
        { id: In(products.map((p) => p.id)), stock: 0 },
        { activo: false },
      );
      // create a notification for each product set to inactive
      await Promise.all(
        products.map(async (product) => {
          const notification = new Notification();
          notification.title = 'Producto inactivo';
          notification.description = `El producto ${product.descripcion} ha sido seteado como inactivo.`;
          notification.readed = false;
          notification.url = `/articulos/ver/${product.id}`;
          await this.notificationRepository.save(notification);
        }),
      );
      await this.googleLoggingService.log(
        'Productos procesados como inactivos',
        {
          count: products.length,
          clearNotifications,
          skipNoPublicadoNotification,
        },
        'INFO',
        'setInactive',
        'products',
      );
    }

    // Activar productos con stock > 0 y no deprecados
    const productsWithStock = await this.productsRepository.find({
      where: { stock: Not(0), deprecado: false },
    });
    await this.setProductsAsActive(productsWithStock);

    // return a message with the amount of products set to inactive
    return {
      serverResponseCode: 200,
      serverResponseMessage: clearNotifications
        ? 'Productos inactivos procesados y notificaciones eliminadas'
        : 'Productos inactivos procesados',
      data: null,
    };
  }

  async createNotificationNoPublicado(): Promise<ResponseDto> {
    try {
      const wooSyncResult =
        await this.woocommerceService.syncForNotifications();
      await this.googleLoggingService.log(
        'Sincronización WooCommerce ejecutada al crear notificaciones',
        wooSyncResult,
        'INFO',
        'createNotificationNoPublicado',
        'products',
      );
    } catch (error: unknown) {
      await this.googleLoggingService.log(
        'Error ejecutando sincronización WooCommerce al crear notificaciones',
        { error: error instanceof Error ? error.message : String(error) },
        'WARNING',
        'createNotificationNoPublicado',
        'products',
      );
    }

    // Primero buscar productos no publicados con stock mayor a 0 y no deprecados
    const unpublishedProducts = await this.productsRepository.find({
      where: {
        stock: Not(0),
        deprecado: false,
        publicado: false,
      },
    });

    // Si hay productos no publicados, crear notificación para uno al azar
    if (unpublishedProducts.length > 0) {
      await this.setProductsAsActive(unpublishedProducts);

      const randomProduct =
        unpublishedProducts[
          Math.floor(Math.random() * unpublishedProducts.length)
        ];

      const notification = new Notification();
      notification.title = 'Producto no publicado';
      notification.description = `El producto ${randomProduct.descripcion} (${randomProduct.id}) no está publicado.`;
      notification.readed = false;
      notification.url = `/articulos/editar/${randomProduct.id}`;

      await this.notificationRepository.save(notification);

      await this.googleLoggingService.log(
        'Notificación creada para producto no publicado',
        { productId: randomProduct.id },
        'INFO',
        'createNotificationNoPublicado',
        'products',
      );

      return {
        serverResponseCode: 200,
        serverResponseMessage:
          'Notificación creada para producto no publicado.',
        data: null,
      };
    }

    // Si no hay productos no publicados, buscar productos con otras propiedades faltantes
    const products = await this.productsRepository.find({
      where: { stock: Not(0), deprecado: false },
    });

    if (products.length === 0) {
      await this.googleLoggingService.log(
        'No hay productos con stock disponible',
        null,
        'WARNING',
        'createNotificationNoPublicado',
        'products',
      );
      return {
        serverResponseCode: 200,
        serverResponseMessage: 'No hay productos con stock disponible.',
        data: null,
      };
    }

    await this.setProductsAsActive(products);

    // Filtramos los productos con problemas (excluyendo publicado ya que se verificó antes)
    const productsWithIssues = products
      .map((product) => {
        if (!product.enlace_ml) return { product, missingField: 'enlace_ml' };
        if (!product.id_ml) return { product, missingField: 'id_ml' };
        if (!product.id_variante_ml)
          return { product, missingField: 'id_variante_ml' };
        if (!product.publicado_ps)
          return { product, missingField: 'publicado_ps' };
        if (!product.id_ps) return { product, missingField: 'id_ps' };
        if (!product.enlace_ps) return { product, missingField: 'enlace_ps' };
        return null;
      })
      .filter((item) => item !== null);

    if (productsWithIssues.length === 0) {
      await this.googleLoggingService.log(
        'No hay productos con propiedades faltantes o no válidas',
        null,
        'INFO',
        'createNotificationNoPublicado',
        'products',
      );
      return {
        serverResponseCode: 200,
        serverResponseMessage:
          'No hay productos con propiedades faltantes o no válidas.',
        data: null,
      };
    }

    // Seleccionamos un producto con problemas al azar
    const { product, missingField } =
      productsWithIssues[Math.floor(Math.random() * productsWithIssues.length)];

    // Crear notificación con detalle de la propiedad faltante
    const notification = new Notification();
    notification.title = 'Producto con propiedad faltante';
    notification.description = `El producto ${product.descripcion} (${product.id}) tiene la propiedad faltante o no válida: ${missingField}.`;
    notification.readed = false;
    notification.url = `/articulos/editar/${product.id}`;

    await this.notificationRepository.save(notification);

    await this.googleLoggingService.log(
      'Notificación creada para producto con propiedad faltante',
      { productId: product.id, missingField },
      'INFO',
      'createNotificationNoPublicado',
      'products',
    );

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Notificación creada.',
      data: null,
    };
  }

  /**
   * Busca un producto por ID o lanza NotFoundException si no existe
   */
  private async findProductOrFail(id: number): Promise<Products> {
    const product = await this.productsRepository.findOne({ where: { id } });
    if (!product) {
      throw new NotFoundException('Producto no encontrado');
    }
    return product;
  }

  /**
   * Verifica si existe un producto por cod_interno o cod_barras (excluyendo opcionalmente un ID)
   */
  private async existsProductByCodeOrBar(
    cod_interno: string,
    cod_barras: string | undefined,
    excludeId?: number,
  ): Promise<boolean> {
    const where: FindOptionsWhere<Products>[] = [];
    if (cod_interno) where.push({ cod_interno });
    if (cod_barras) where.push({ cod_barras });
    if (where.length === 0) return false;
    const found = (await this.productsRepository.find({ where })) as Products[];
    if (excludeId) {
      return found.some((p) => p.id !== excludeId);
    }
    return found.length > 0;
  }

  /**
   * Proyecta la fecha en la que se emitira la boleta 1000.
   *
   * Toma las boletas electronicas emitidas en el ultimo año (ventana fija
   * de 365 dias), promedia los dias que pasan entre una y otra y multiplica
   * ese ritmo por las boletas que faltan para el objetivo. Con menos de dos
   * boletas en la ventana no hay intervalo que promediar y no estima fecha.
   */
  private async proyectarLlegadaBoleta() {
    const proyeccion = {
      target: OBJETIVO_BOLETA,
      current: 0,
      remaining: OBJETIVO_BOLETA,
      avgDaysBetween: null as number | null,
      daysRemaining: null as number | null,
      estimatedDate: null as string | null,
      reached: false,
    };

    // Ultimo numero de boleta emitido. Es el mismo criterio que el formulario
    // de venta usa para sugerir el siguiente numero (lastEmited)
    const emitidas = await this.salesRepository
      .createQueryBuilder('sales')
      .select('MAX(sales.documento)', 'lastDocument')
      .where('sales.tipo_documento = :tipo', { tipo: TIPO_BOLETA_ELECTRONICA })
      .getRawMany();

    proyeccion.current = Number(emitidas[0]?.lastDocument ?? 0);
    proyeccion.remaining = Math.max(0, OBJETIVO_BOLETA - proyeccion.current);
    proyeccion.reached = proyeccion.remaining === 0;

    if (proyeccion.reached) {
      proyeccion.daysRemaining = 0;
      proyeccion.estimatedDate = new Date().toISOString();
      return proyeccion;
    }

    // Boletas emitidas en el ultimo año, agregadas en SQL: con la primera,
    // la ultima y el total alcanza para promediar sin traer todas las filas
    const desde = new Date(Date.now() - VENTANA_BOLETAS_DIAS * MS_POR_DIA);
    const ventana = await this.salesRepository
      .createQueryBuilder('sales')
      .select('MIN(sales.fecha)', 'primera')
      .addSelect('MAX(sales.fecha)', 'ultima')
      .addSelect('COUNT(*)', 'total')
      .where('sales.tipo_documento = :tipo', { tipo: TIPO_BOLETA_ELECTRONICA })
      .andWhere('sales.fecha >= :desde', { desde })
      .getRawMany();

    const total = Number(ventana[0]?.total ?? 0);

    // Sin al menos dos boletas en la ventana no hay intervalo que promediar
    if (total < 2) {
      return proyeccion;
    }

    // El promedio de los intervalos consecutivos equivale al tramo total
    // dividido en la cantidad de saltos: (ultima - primera) / (n - 1)
    const tramoDias =
      (new Date(ventana[0].ultima).getTime() -
        new Date(ventana[0].primera).getTime()) /
      MS_POR_DIA;
    proyeccion.avgDaysBetween = tramoDias / (total - 1);
    proyeccion.daysRemaining = proyeccion.avgDaysBetween * proyeccion.remaining;
    proyeccion.estimatedDate = new Date(
      Date.now() + proyeccion.daysRemaining * MS_POR_DIA,
    ).toISOString();

    return proyeccion;
  }

  // get inventory resume
  async getInventoryResume(): Promise<
    ResponseDto<{
      totalUnits: number;
      totalCost: number;
      totalSale: number;
      totalProfit: number;
      boleta: Awaited<ReturnType<ProductsService['proyectarLlegadaBoleta']>>;
    }>
  > {
    let totalUnits = 0;
    let totalCost = 0;
    let totalSale = 0;
    let totalProfit = 0;

    // get all products with stock greater than 0 and not deprecated
    const products = await this.productsRepository.find({
      where: { stock: Not(0), deprecado: false },
    });

    // calculate total units, total cost, total sale and total profit
    products.forEach((product) => {
      const salePrice = product.venta_imp + product.venta_neto;
      const costPrice = product.costo_imp + product.costo_neto;
      totalUnits += product.stock;
      totalCost += product.stock * costPrice;
      totalSale += product.stock * salePrice;
      totalProfit += product.stock * (salePrice - costPrice);
    });

    const boleta = await this.proyectarLlegadaBoleta();

    await this.googleLoggingService.log(
      'Resumen de inventario calculado',
      { totalUnits, totalCost, totalSale, totalProfit, boleta },
      'INFO',
      'getInventoryResume',
      'products',
    );

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Resumen de inventario obtenido.',
      data: {
        totalUnits,
        totalCost,
        totalSale,
        totalProfit,
        boleta,
      },
    };
  }

  async setProductsAsActive(products: Products[]): Promise<ResponseDto> {
    // set products as active, when they have stock greater than 0, and are not active, and are not deprecated
    const productsToUpdate = products.filter(
      (product) => product.stock > 0 && !product.activo && !product.deprecado,
    );

    if (productsToUpdate.length === 0) {
      await this.googleLoggingService.log(
        'No hay productos para activar',
        null,
        'WARNING',
        'setProductsAsActive',
        'products',
      );
      return {
        serverResponseCode: 200,
        serverResponseMessage: 'No hay productos para activar.',
        data: null,
      };
    }

    productsToUpdate.forEach((product) => {
      product.activo = true;
    });

    // update() solo escribe `activo`: no pisa el stock
    await this.productsRepository.update(
      { id: In(productsToUpdate.map((p) => p.id)) },
      { activo: true },
    );

    // create a notification for each product set to active
    await Promise.all(
      productsToUpdate.map(async (product) => {
        const notification = new Notification();
        notification.title = 'Producto activo';
        notification.description = `El producto ${product.descripcion} ha sido seteado como activo.`;
        notification.readed = false;
        notification.url = `/articulos/ver/${product.id}`;
        await this.notificationRepository.save(notification);
      }),
    );

    await this.googleLoggingService.log(
      'Productos activados exitosamente',
      { count: productsToUpdate.length },
      'INFO',
      'setProductsAsActive',
      'products',
    );

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Productos activos procesados.',
      data: null,
    };
  }
}
