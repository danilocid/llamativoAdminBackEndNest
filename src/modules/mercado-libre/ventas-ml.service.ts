import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import {
  esErrorDuplicado,
  USUARIO_SISTEMA,
} from 'src/common/utils/db-errors.util';
import {
  CostoExtraVenta,
  LineaVenta,
  obtenerOCrearCostoExtra,
  registrarVenta,
} from '../sales/registrar-venta';
import { removeSaleCollection } from '../finances/sale-collection';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Products } from '../products/entities/products.entity';
import { VentaMl } from './entities/venta-ml.entity';
import { Sales } from '../sales/entities/sales.entity';
import { SalesExtraCostDetails } from '../sales/entities/sales-extra-cost-details.entity';
import { Entities } from '../entities/entities/entities.entity';
import { DocumentType } from '../common/entities/document_type.entity';
import { PaymentMethod } from '../common/entities/payment_method.entity';
import { AsociarVentaMlDto } from './dto/asociar-venta-ml.dto';
import { ProductoVentaMl } from './mercado-libre.types';

/**
 * Ventas de Mercado Libre ya sincronizadas: listado, detalle y su asociación
 * o vinculación con una venta del sistema.
 */
@Injectable()
export class VentasMlService {
  constructor(
    @InjectRepository(Products)
    private readonly productsRepository: Repository<Products>,
    @InjectRepository(VentaMl)
    private readonly ventaMlRepository: Repository<VentaMl>,
    @InjectRepository(Sales)
    private readonly salesRepository: Repository<Sales>,
    @InjectRepository(Entities)
    private readonly entitiesRepository: Repository<Entities>,
    @InjectRepository(DocumentType)
    private readonly documentTypeRepository: Repository<DocumentType>,
    @InjectRepository(PaymentMethod)
    private readonly paymentMethodRepository: Repository<PaymentMethod>,
    private readonly dataSource: DataSource,
  ) {}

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
      throw new ConflictException(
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
    const allProductos: ProductoVentaMl[] = [];
    for (const detalle of ventaMl.detalles) {
      if (Array.isArray(detalle.productos)) {
        allProductos.push(...detalle.productos);
      }
    }

    if (allProductos.length === 0) {
      throw new NotFoundException('La venta ML no tiene productos');
    }

    // Buscar productos por SKU (o por mapping si no tiene SKU). El stock se
    // valida al descontarlo, de forma atómica, en registrarVenta
    const lineas: LineaVenta[] = [];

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

      if (product.deprecado) {
        throw new BadRequestException(
          `El producto "${product.descripcion}" está deprecado`,
        );
      }

      // El precio de ML incluye IVA
      const precioNeto = Math.round(prodMl.precio / 1.19);
      lineas.push({
        articulo: product,
        cantidad: prodMl.cantidad,
        precio_neto: precioNeto,
        precio_imp: prodMl.precio - precioNeto,
        costo_neto: product.costo_neto,
        costo_imp: product.costo_imp,
      });
    }

    // Todo lo que escribe va en una transacción: si falla el stock de un
    // producto no queda una venta a medias.
    const ventaCreada = await this.dataSource
      .transaction(async (manager) => {
        const venta = await registrarVenta(manager, {
          documento: dto.documento,
          tipo_documento: documentType,
          cliente: client,
          medio_pago: paymentMethod,
          usuario: usuarioId,
          lineas,
          costosExtra: await this.costosExtraDeVentaMl(manager, ventaMl),
          venta_ml_id: ventaMl.id,
        });
        await this.vincularVentaMl(manager, ventaMl.id, venta.id);
        return venta;
      })
      .catch((error: unknown) => {
        if (esErrorDuplicado(error)) {
          throw new ConflictException(
            'Ya existe una venta con ese número de documento',
          );
        }
        throw error;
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
      throw new ConflictException(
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
      throw new ConflictException(
        `La venta #${dto.venta_id} ya está vinculada a otra venta ML`,
      );
    }

    // Vínculo en ambos sentidos y costos extra, todo o nada
    const cobroQuitado = await this.dataSource.transaction(async (manager) => {
      await this.vincularVentaMl(manager, ventaMl.id, sale.id);
      const vinculoVenta = await manager
        .createQueryBuilder()
        .update(Sales)
        .set({ venta_ml_id: ventaMl.id })
        .where('id = :id AND venta_ml_id IS NULL', { id: sale.id })
        .execute();
      if (!vinculoVenta.affected) {
        throw new ConflictException(
          `La venta #${dto.venta_id} ya está vinculada a otra venta ML`,
        );
      }

      for (const costo of await this.costosExtraDeVentaMl(manager, ventaMl)) {
        const detalle = new SalesExtraCostDetails();
        detalle.venta = sale;
        detalle.costo_extra = costo.tipo;
        detalle.monto = costo.monto;
        await manager.save(detalle);
      }

      // Si se registró como venta directa tiene un cobro (o un pendiente) por
      // el total, que no corresponde: Mercado Libre paga después y descuenta sus cargos
      return removeSaleCollection(manager, sale.id);
    });

    return {
      serverResponseCode: 200,
      serverResponseMessage: cobroQuitado
        ? 'Venta vinculada correctamente. Se quitó su cobro directo de Finanzas.'
        : 'Venta vinculada correctamente',
      data: { venta_id: sale.id },
    };
  }

  /** Costos extra de una venta ML (envío y comisión), si los tiene */
  private async costosExtraDeVentaMl(
    manager: EntityManager,
    ventaMl: VentaMl,
  ): Promise<CostoExtraVenta[]> {
    const costos: CostoExtraVenta[] = [];
    if (ventaMl.costo_envio && ventaMl.costo_envio > 0) {
      costos.push({
        tipo: await obtenerOCrearCostoExtra(manager, 'Envío ML'),
        monto: ventaMl.costo_envio,
      });
    }
    if (ventaMl.comision_ml && ventaMl.comision_ml > 0) {
      costos.push({
        tipo: await obtenerOCrearCostoExtra(manager, 'Comisión ML'),
        monto: ventaMl.comision_ml,
      });
    }
    return costos;
  }

  /**
   * Marca la venta ML como vinculada a la venta. El WHERE venta_id IS NULL
   * evita que dos vinculaciones simultáneas de la misma venta ML pasen las dos.
   */
  private async vincularVentaMl(
    manager: EntityManager,
    ventaMlId: number,
    ventaId: number,
  ): Promise<void> {
    const vinculo = await manager
      .createQueryBuilder()
      .update(VentaMl)
      .set({ venta_id: ventaId })
      .where('id = :id AND venta_id IS NULL', { id: ventaMlId })
      .execute();
    if (!vinculo.affected) {
      throw new ConflictException(
        'Esta venta ML ya está asociada a una venta del sistema',
      );
    }
  }
}
