import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { ProductMovementDetail } from '../products-movements/entities/product_movement_detail.entity';
import { ProductMovementType } from '../products-movements/entities/product_movement_type.entity';
import { Products } from '../products/entities/products.entity';
import { User } from '../auth/entities/user.entity';
import { GetInventoryDto } from './dto/get.dto';
import { SaveInventoryDto } from './dto/save-inventory.dto';
import { SubmitCountDto } from './dto/submit-count.dto';
import { BulkCountDto } from './dto/bulk-count.dto';
import { InventoryDetails } from './entities/inventory-details.entity';
import { Inventory } from './entities/inventory.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, DataSource, EntityManager, Repository } from 'typeorm';

@Injectable()
export class InventoryService {
  constructor(
    @InjectRepository(Inventory)
    private readonly inventoryRepository: Repository<Inventory>,
    @InjectRepository(InventoryDetails)
    private readonly inventoryDetailsRepository: Repository<InventoryDetails>,
    @InjectRepository(Products)
    private readonly productsRepository: Repository<Products>,
    @InjectRepository(ProductMovementDetail)
    private readonly productMovementDetailRepository: Repository<ProductMovementDetail>,
    @InjectRepository(ProductMovementType)
    private readonly productMovementTypeRepository: Repository<ProductMovementType>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Lee un producto bloqueando su fila hasta el fin de la transacción
   * (SELECT ... FOR UPDATE): el nuevo stock depende del actual, así que otra
   * operación concurrente debe esperar en vez de pisar el cambio.
   */
  private bloquearProducto(manager: EntityManager, id: number) {
    return manager.getRepository(Products).findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
  }

  /**
   * Tipo de movimiento con que se registran los conteos ("Ajuste de
   * inventario"). Si no existe es un problema de configuración de la base.
   */
  private async obtenerTipoAjuste(
    manager: EntityManager,
  ): Promise<ProductMovementType> {
    const tipo = await manager
      .getRepository(ProductMovementType)
      .createQueryBuilder('t')
      .where('LOWER(t.tipo_movimiento) LIKE :pattern', { pattern: '%ajuste%' })
      .getOne();
    if (!tipo) {
      throw new InternalServerErrorException(
        'No se encontró el tipo de movimiento de ajuste en la base de datos.',
      );
    }
    return tipo;
  }

  async getAllInventory(t: GetInventoryDto) {
    const skippedItems = ((t.page ?? 1) - 1) * 10;

    // Create a query builder
    const queryBuilder =
      this.inventoryRepository.createQueryBuilder('inventory');
    // Add order condition
    queryBuilder.orderBy(`inventory.id`, 'DESC');

    // add user and movement relations
    queryBuilder.leftJoinAndSelect('inventory.usuario', 'User');
    queryBuilder.leftJoinAndSelect(
      'inventory.tipo_movimiento',
      'ProductMovementType',
    );

    const [data, count] = await queryBuilder
      .skip(skippedItems)
      .take(10)
      .getManyAndCount();
    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Ajustes de inventario obtenidos.',
      data: data,
      count: count,
    };
  }

  // get inventory by id
  async getInventoryById(t: { id: string | number }) {
    const queryBuilder =
      this.inventoryRepository.createQueryBuilder('inventory');
    queryBuilder.where('inventory.id = :id', { id: t.id });
    queryBuilder.leftJoinAndSelect('inventory.usuario', 'User');
    queryBuilder.leftJoinAndSelect(
      'inventory.tipo_movimiento',
      'ProductMovementType',
    );
    const data = await queryBuilder.getOne();
    if (!data) {
      throw new NotFoundException('Ajuste de inventario no encontrado.');
    }
    const queryBuilderDetails =
      this.inventoryDetailsRepository.createQueryBuilder('inventoryDetails');
    queryBuilderDetails.where('ajuste_de_inventario_id = :id', { id: t.id });
    queryBuilderDetails.leftJoinAndSelect(
      'inventoryDetails.producto',
      'Product',
    );
    const inventoryDetails = await queryBuilderDetails.getMany();

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Ajuste de inventario obtenido.',
      data: data,
      inventoryDetails: inventoryDetails,
    };
  }

  // save inventory
  // Todo en una transacción: si un producto no existe o algo falla, no queda
  // un ajuste a medias ni stock cambiado sin su detalle.
  async saveInventory(t: SaveInventoryDto) {
    return this.dataSource.transaction(async (manager) => {
      const inventoryRepo = manager.getRepository(Inventory);
      const detailsRepo = manager.getRepository(InventoryDetails);
      const productsRepo = manager.getRepository(Products);
      const movementDetailRepo = manager.getRepository(ProductMovementDetail);

      const productMovementType = await manager
        .getRepository(ProductMovementType)
        .findOne({ where: { id: t.tipo_movimiento } });
      if (!productMovementType) {
        throw new NotFoundException('Tipo de movimiento no encontrado.');
      }

      // Bloquear y validar todos los productos antes de guardar nada.
      // Se bloquean en orden de id para evitar deadlocks entre ajustes.
      const ids = [...new Set(t.articulos.map((a) => a.id))].sort(
        (a, b) => a - b,
      );
      const productos = new Map<number, Products>();
      for (const id of ids) {
        const product = await this.bloquearProducto(manager, id);
        if (!product) {
          throw new NotFoundException(`Producto ${id} no encontrado.`);
        }
        productos.set(id, product);
      }

      // Unidades realmente movidas por línea: una salida no puede dejar el
      // stock bajo 0, así que se limita a lo disponible. El detalle, el
      // movimiento y los totales registran lo que de verdad cambió.
      const lineas = t.articulos.map((detail) => {
        const product = productos.get(detail.id);
        if (!product) {
          throw new NotFoundException(`Producto ${detail.id} no encontrado.`);
        }
        const disponible = product.stock + detail.entradas;
        const salidas = Math.min(detail.salidas, disponible);
        // Un mismo producto puede venir en más de una línea
        product.stock = disponible - salidas;
        return { detail, product, entradas: detail.entradas, salidas };
      });

      // Totales calculados desde el detalle: costo unitario por unidades movidas
      const inventory = new Inventory();
      inventory.costo_neto = lineas.reduce(
        (sum, l) =>
          sum + Math.round(l.detail.costo_neto) * (l.entradas + l.salidas),
        0,
      );
      inventory.costo_imp = lineas.reduce(
        (sum, l) =>
          sum + Math.round(l.detail.costo_imp) * (l.entradas + l.salidas),
        0,
      );
      inventory.entradas = lineas.reduce((sum, l) => sum + l.entradas, 0);
      inventory.salidas = lineas.reduce((sum, l) => sum + l.salidas, 0);
      inventory.observaciones = t.obs;
      inventory.tipo_movimiento = productMovementType;
      await inventoryRepo.save(inventory);

      for (const { detail, product, entradas, salidas } of lineas) {
        // El detalle guarda el costo unitario (la vista lo multiplica por
        // las unidades)
        const inventoryDetail = new InventoryDetails();
        inventoryDetail.inventory = inventory;
        inventoryDetail.producto = product;
        inventoryDetail.costo_neto = Math.round(detail.costo_neto);
        inventoryDetail.costo_imp = Math.round(detail.costo_imp);
        inventoryDetail.entradas = entradas;
        inventoryDetail.salidas = salidas;
        await detailsRepo.save(inventoryDetail);

        //if product is inactive, set it to active
        product.activo = true;
        // update() solo escribe estas columnas: no pisa otros cambios
        await productsRepo.update(product.id, {
          stock: product.stock,
          activo: true,
        });

        //create product movement detail
        const productMovementDetail = new ProductMovementDetail();
        productMovementDetail.producto = product;
        productMovementDetail.cantidad = entradas - salidas;
        productMovementDetail.id_movimiento = inventory.id;
        productMovementDetail.movimiento = productMovementType;
        await movementDetailRepo.save(productMovementDetail);
      }

      return {
        serverResponseCode: 201,
        serverResponseMessage: 'Ajuste de inventario creado.',
        data: inventory,
      };
    });
  }

  // ─── Conteo aleatorio ────────────────────────────────────────────────────────

  async getNextProductToCount() {
    const oneWeekAgo = new Date();
    oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);

    const candidates = await this.productsRepository
      .createQueryBuilder('product')
      .where('product.stock > 0')
      .andWhere('product.activo = :isActive', { isActive: true })
      .andWhere('product.deprecado = :isDeprecated', { isDeprecated: false })
      .andWhere('product.last_cont < :oneWeekAgo', { oneWeekAgo })
      .getMany();

    if (candidates.length === 0) {
      throw new NotFoundException(
        'No hay productos con stock pendiente de contar.',
      );
    }

    const product = candidates[Math.floor(Math.random() * candidates.length)];

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Producto obtenido.',
      data: product,
    };
  }

  async submitRandomCount(dto: SubmitCountDto, userId: number) {
    return this.dataSource.transaction(async (manager) => {
      // Bloquear el producto: la diferencia se calcula contra el stock actual
      const product = await this.bloquearProducto(manager, dto.product_id);

      if (!product) {
        throw new NotFoundException('Producto no encontrado.');
      }

      const now = new Date();
      let adjustmentCreated = false;
      let adjustment: Inventory | null = null;
      let nuevoStock = product.stock;

      if (dto.stock_counted !== product.stock) {
        const diff = dto.stock_counted - product.stock;
        const entradas = diff > 0 ? diff : 0;
        const salidas = diff < 0 ? Math.abs(diff) : 0;

        const movementType = await this.obtenerTipoAjuste(manager);

        const user = await manager.getRepository(User).findOne({
          where: { id: userId },
        });

        // Crear ajuste de inventario
        const inventory = new Inventory();
        // Costo total del ajuste: unitario por las unidades de diferencia
        inventory.costo_neto = product.costo_neto * Math.abs(diff);
        inventory.costo_imp = product.costo_imp * Math.abs(diff);
        inventory.entradas = entradas;
        inventory.salidas = salidas;
        inventory.observaciones = `Conteo aleatorio - ${product.descripcion}`;
        inventory.tipo_movimiento = movementType;
        inventory.usuario = user;
        await manager.getRepository(Inventory).save(inventory);

        // Detalle del ajuste
        const detail = new InventoryDetails();
        detail.inventory = inventory;
        detail.producto = product;
        detail.costo_neto = product.costo_neto;
        detail.costo_imp = product.costo_imp;
        detail.entradas = entradas;
        detail.salidas = salidas;
        await manager.getRepository(InventoryDetails).save(detail);

        // Detalle de movimiento
        const movementDetail = new ProductMovementDetail();
        movementDetail.producto = product;
        movementDetail.cantidad = diff;
        movementDetail.id_movimiento = inventory.id;
        movementDetail.movimiento = movementType;
        movementDetail.user_id = userId;
        await manager.getRepository(ProductMovementDetail).save(movementDetail);

        nuevoStock = dto.stock_counted < 0 ? 0 : dto.stock_counted;
        adjustmentCreated = true;
        adjustment = inventory;
      }

      // update() solo escribe stock y last_cont: no pisa otros cambios
      await manager.getRepository(Products).update(product.id, {
        stock: nuevoStock,
        last_cont: now,
      });

      return {
        serverResponseCode: 200,
        serverResponseMessage: adjustmentCreated
          ? 'Conteo registrado y ajuste de inventario creado'
          : 'Conteo registrado sin diferencias',
        adjustmentCreated,
        data: adjustment,
      };
    });
  }

  async getInventoryReportByMonth(month: number, year: number) {
    const startDate = new Date(year, month - 1, 1);
    const endDate = new Date(year, month, 1);

    const adjustments = await this.inventoryRepository.find({
      where: { createdAt: Between(startDate, endDate) },
      order: { createdAt: 'ASC' },
      relations: ['tipo_movimiento', 'usuario'],
    });

    let totalCostoNeto = 0;
    let totalCostoImp = 0;
    let totalEntradas = 0;
    let totalSalidas = 0;

    adjustments.forEach((adj) => {
      totalCostoNeto += adj.costo_neto;
      totalCostoImp += adj.costo_imp;
      totalEntradas += adj.entradas;
      totalSalidas += adj.salidas;
    });

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Ajustes de inventario obtenidos exitosamente',
      data: {
        totals: {
          count: adjustments.length,
          entradas: totalEntradas,
          salidas: totalSalidas,
          costoNeto: totalCostoNeto,
          costoImp: totalCostoImp,
          costoTotal: totalCostoNeto + totalCostoImp,
        },
      },
    };
  }

  // ─── Lookup por SKU ──────────────────────────────────────────────────────────

  async lookupBySku(sku: string) {
    if (!sku || sku.trim() === '') {
      throw new BadRequestException('El SKU es obligatorio.');
    }

    const product = await this.productsRepository
      .createQueryBuilder('product')
      .where('product.cod_interno = :sku OR product.cod_barras = :sku', {
        sku: sku.trim(),
      })
      .andWhere('product.activo = :activo', { activo: true })
      .getOne();

    if (!product) {
      throw new NotFoundException('Producto no encontrado.');
    }

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Producto encontrado.',
      data: product,
    };
  }

  // ─── Conteo múltiple (hasta 10 productos) ────────────────────────────────────

  async submitBulkCount(dto: BulkCountDto, userId: number) {
    return this.dataSource.transaction(async (manager) => {
      const user = await manager
        .getRepository(User)
        .findOne({ where: { id: userId } });

      // Mismo tipo que el conteo aleatorio ("Ajuste de inventario"). Antes
      // se usaba el id 1, que es "Recepcion"
      const adjustmentType = await this.obtenerTipoAjuste(manager);

      const now = new Date();
      let adjustmentCreated = false;
      let inventory: Inventory | null = null;

      // Calcular totales para la cabecera del ajuste
      let totalEntradas = 0;
      let totalSalidas = 0;
      let totalCostoNeto = 0;
      let totalCostoImp = 0;

      // Recolectar productos y diferencias
      const itemsWithDiff: {
        product: Products;
        diff: number;
        stockCounted: number;
      }[] = [];

      // Bloquear en orden de id para evitar deadlocks entre conteos
      const items = [...dto.items].sort((a, b) => a.product_id - b.product_id);
      for (const item of items) {
        const product = await this.bloquearProducto(manager, item.product_id);
        if (!product) continue;

        const diff = item.stock_counted - product.stock;
        itemsWithDiff.push({ product, diff, stockCounted: item.stock_counted });

        if (diff !== 0) {
          if (diff > 0) totalEntradas += diff;
          else totalSalidas += Math.abs(diff);
          totalCostoNeto += Math.abs(diff) * product.costo_neto;
          totalCostoImp += Math.abs(diff) * product.costo_imp;
        }
      }

      const hasDifferences = itemsWithDiff.some((i) => i.diff !== 0);

      if (hasDifferences) {
        // Crear ajuste de inventario
        inventory = new Inventory();
        inventory.costo_neto = totalCostoNeto;
        inventory.costo_imp = totalCostoImp;
        inventory.entradas = totalEntradas;
        inventory.salidas = totalSalidas;
        inventory.observaciones = 'Conteo múltiple de inventario';
        inventory.tipo_movimiento = adjustmentType;
        inventory.usuario = user;
        await manager.getRepository(Inventory).save(inventory);

        for (const { product, diff, stockCounted } of itemsWithDiff) {
          if (diff === 0) continue;

          const entradas = diff > 0 ? diff : 0;
          const salidas = diff < 0 ? Math.abs(diff) : 0;

          const detail = new InventoryDetails();
          detail.inventory = inventory;
          detail.producto = product;
          // Costo unitario, como en el resto de los ajustes
          detail.costo_neto = product.costo_neto;
          detail.costo_imp = product.costo_imp;
          detail.entradas = entradas;
          detail.salidas = salidas;
          await manager.getRepository(InventoryDetails).save(detail);

          // Actualizar stock
          product.stock = stockCounted < 0 ? 0 : stockCounted;

          // Registrar movimiento
          const movDetail = new ProductMovementDetail();
          movDetail.producto = product;
          movDetail.cantidad = diff;
          movDetail.id_movimiento = inventory.id;
          movDetail.movimiento = adjustmentType;
          await manager.getRepository(ProductMovementDetail).save(movDetail);
        }

        adjustmentCreated = true;
      }

      // Actualizar stock y last_cont en todos los productos, independientemente
      // de si hubo diferencias. update() solo escribe estas columnas.
      for (const { product } of itemsWithDiff) {
        product.last_cont = now;
        await manager.getRepository(Products).update(product.id, {
          stock: product.stock,
          last_cont: now,
        });
      }

      return {
        serverResponseCode: 201,
        serverResponseMessage: hasDifferences
          ? 'Conteo finalizado con diferencias — ajuste de inventario creado'
          : 'Conteo finalizado sin diferencias — fechas de último conteo actualizadas',
        data: {
          adjustmentCreated,
          inventoryId: inventory?.id ?? null,
          itemsProcessed: itemsWithDiff.length,
        },
      };
    });
  }
}
