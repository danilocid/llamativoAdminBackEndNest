import { Sales } from './entities/sales.entity';
import { resolverOrden } from 'src/common/utils/orden.util';
import {
  esErrorDuplicado,
  USUARIO_SISTEMA,
} from 'src/common/utils/db-errors.util';
import { DataSource, Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { GetSalesDto } from './dto/get.dto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { SalesDetails } from './entities/sales-details.entity';
import { CreateSaleDto } from './dto/create-sale.dto';
import { Entities } from '../entities/entities/entities.entity';
import { DocumentType } from '../common/entities/document_type.entity';
import { PaymentMethod } from '../common/entities/payment_method.entity';
import { Products } from '../products/entities/products.entity';
import { ProductMovementDetail } from '../products-movements/entities/product_movement_detail.entity';
import { ProductMovementType } from '../products-movements/entities/product_movement_type.entity';
import { SalesExtraCosts } from './entities/sales-extra-costs.entity';
import { SalesExtraCostDetails } from './entities/sales-extra-cost-details.entity';
import { descontarStock } from '../../common/utils/stock.util';

/** Columnas por las que se puede ordenar el listado de ventas */
export const COLUMNAS_ORDEN_VENTAS = ['id', 'documento', 'fecha'] as const;

@Injectable()
export class SalesService {
  constructor(
    @InjectRepository(Sales)
    private salesRepository: Repository<Sales>,
    @InjectRepository(SalesDetails)
    private salesDetailsRepository: Repository<SalesDetails>,
    @InjectRepository(Entities)
    private entitiesRepository: Repository<Entities>,
    @InjectRepository(DocumentType)
    private documentTypeRepository: Repository<DocumentType>,
    @InjectRepository(PaymentMethod)
    private paymentMethodRepository: Repository<PaymentMethod>,
    @InjectRepository(Products)
    private productsRepository: Repository<Products>,
    @InjectRepository(ProductMovementDetail)
    private productMovementDetailRepository: Repository<ProductMovementDetail>,
    @InjectRepository(ProductMovementType)
    private productMovementTypeRepository: Repository<ProductMovementType>,
    @InjectRepository(SalesExtraCosts)
    private salesExtraCostsRepository: Repository<SalesExtraCosts>,
    @InjectRepository(SalesExtraCostDetails)
    private salesExtraCostsDetailsRepository: Repository<SalesExtraCostDetails>,
    private readonly dataSource: DataSource,
  ) {}
  async getAllSales(t: GetSalesDto) {
    const skippedItems = (t.page - 1) * 10;

    // Create a query builder
    const queryBuilder = this.salesRepository.createQueryBuilder('ventas');

    // Add relation to query builder
    queryBuilder.leftJoinAndSelect('ventas.cliente', 'cliente');
    queryBuilder.leftJoinAndSelect('ventas.tipo_documento', 'tipo_documento');
    queryBuilder.leftJoinAndSelect('ventas.medio_pago', 'medio_pago');

    // Filtro: ventas sin venta ML asociada
    if (t.filtro === 'sin_ml') {
      queryBuilder.andWhere('ventas.venta_ml_id IS NULL');
    }

    // Orden: solo columnas de la lista blanca (el valor va dentro del SQL)
    const orden = resolverOrden(t.order, t.sort, COLUMNAS_ORDEN_VENTAS, 'DESC');
    if (orden) {
      queryBuilder.orderBy(`ventas.${orden.columna}`, orden.sentido);
    }

    // Apply pagination
    queryBuilder.skip(skippedItems).take(10);

    // Return the result
    const [sales, total] = await queryBuilder.getManyAndCount();

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Ventas obtenidas.',
      data: sales,
      count: total,
    };
  }

  async getSaleById(id: number) {
    const sale = await this.salesRepository.findOne({
      where: { id },
      relations: ['cliente', 'tipo_documento', 'medio_pago', 'venta_ml'],
    });

    // if sale not found
    if (!sale) {
      throw new NotFoundException('Venta no encontrada.');
    }

    const details = await this.salesDetailsRepository.find({
      where: { venta: sale },
      relations: ['articulo'],
    });

    const extraCosts = await this.salesExtraCostsDetailsRepository.find({
      where: { venta: sale },
      relations: ['costo_extra'],
    });

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Venta obtenida.',
      data: {
        sale: sale,
        details: details,
        extraCosts: extraCosts,
      },
    };
  }

  // create a sale
  // Todo ocurre en una transacción: si algo falla (por ejemplo, un producto
  // sin stock) no queda ninguna parte de la venta guardada.
  async createSale(t: CreateSaleDto, usuarioId: number = USUARIO_SISTEMA) {
    try {
      return await this.guardarVenta(t, usuarioId);
    } catch (error: unknown) {
      // Dos peticiones simultáneas con el mismo documento: el índice único
      // rechaza la segunda
      if (esErrorDuplicado(error)) {
        throw new ConflictException('Venta ya existe.');
      }
      throw error;
    }
  }

  private guardarVenta(t: CreateSaleDto, usuarioId: number) {
    return this.dataSource.transaction(async (manager) => {
      const sale = new Sales();

      //validate the client
      const client = await manager.findOne(Entities, {
        where: { rut: t.cliente },
      });
      if (!client) {
        throw new NotFoundException('Cliente no encontrado.');
      }
      sale.cliente = client;

      //validate the document type
      const documentType = await manager.findOne(DocumentType, {
        where: { id: t.tipo_documento },
      });
      if (!documentType) {
        throw new NotFoundException('Tipo de documento no encontrado.');
      }
      sale.tipo_documento = documentType;

      //validate if is there a sale with the same document number and document type
      const saleExist = await manager.findOne(Sales, {
        where: {
          documento: t.documento,
          tipo_documento: { id: documentType.id },
        },
      });
      if (saleExist) {
        throw new ConflictException('Venta ya existe.');
      }

      //validate the payment method
      const paymentMethod = await manager.findOne(PaymentMethod, {
        where: { id: t.medio_pago },
      });
      if (!paymentMethod) {
        throw new NotFoundException('Medio de pago no encontrado.');
      }
      sale.medio_pago = paymentMethod;

      //validate each extra cost
      const extraCostEntities: SalesExtraCosts[] = [];
      for (const extraCost of t.extraCosts) {
        const extraCostEntity = await manager.findOne(SalesExtraCosts, {
          where: { id: extraCost.id },
        });
        if (!extraCostEntity) {
          throw new NotFoundException('Costo extra no encontrado.');
        }
        extraCostEntities.push(extraCostEntity);
      }

      //validate each product: exists and is not deprecated.
      //El stock se valida al descontarlo, de forma atómica.
      const productEntities: Products[] = [];
      for (const product of t.productos) {
        const productExist = await manager.findOne(Products, {
          where: { id: product.articulo },
        });
        if (!productExist) {
          throw new NotFoundException(
            `Producto ${product.articulo} no encontrado.`,
          );
        }
        if (productExist.deprecado) {
          throw new BadRequestException(
            `El producto "${productExist.descripcion}" está deprecado.`,
          );
        }
        productEntities.push(productExist);
      }

      const productMovementType = await manager.findOne(ProductMovementType, {
        where: { tipo_movimiento: 'venta' },
      });

      //save the sale
      sale.documento = t.documento;
      sale.monto_neto = t.monto_neto;
      sale.monto_imp = t.monto_imp;
      sale.fecha = new Date();
      sale.usuario = usuarioId;
      sale.costo_neto = t.costo_neto;
      sale.costo_imp = t.costo_imp;
      const saleSaved = await manager.save(sale);

      //save the extra costs
      for (const [index, extraCost] of t.extraCosts.entries()) {
        const saleExtraCost = new SalesExtraCostDetails();
        saleExtraCost.venta = saleSaved;
        saleExtraCost.costo_extra = extraCostEntities[index];
        saleExtraCost.monto = extraCost.value;
        await manager.save(saleExtraCost);
      }

      //save the details of the sale
      for (const [index, product] of t.productos.entries()) {
        const articulo = productEntities[index];

        //descontar stock de forma atómica: falla si no alcanza
        const descontado = await descontarStock(
          manager,
          articulo.id,
          product.cantidad,
        );
        if (!descontado) {
          const actual = await manager.findOne(Products, {
            where: { id: articulo.id },
          });
          throw new BadRequestException(
            `Stock insuficiente para "${articulo.descripcion}" ` +
              `(disponible: ${actual?.stock ?? 0}, solicitado: ${product.cantidad}).`,
          );
        }

        const detail = new SalesDetails();
        detail.venta = saleSaved;
        detail.articulo = articulo;
        detail.cantidad = product.cantidad;
        detail.precio_neto = product.precio_neto;
        detail.precio_imp = product.precio_imp;
        detail.costo_neto = product.costo_neto;
        detail.costo_imp = product.costo_imp;
        await manager.save(detail);

        // save the product movement
        const productMovementDetail = new ProductMovementDetail();
        productMovementDetail.producto = articulo;
        productMovementDetail.cantidad = product.cantidad;
        productMovementDetail.createdAt = new Date();
        productMovementDetail.movimiento = productMovementType;
        productMovementDetail.id_movimiento = saleSaved.id;
        await manager.save(productMovementDetail);
      }

      return saleSaved;
    });
  }

  async getExtraCosts() {
    const extraCosts = await this.salesExtraCostsRepository.find();

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Costos extra obtenidos.',
      data: extraCosts,
    };
  }

  async getLastExtraCostsByProduct(productId: number) {
    const lastDetails = await this.salesExtraCostsDetailsRepository
      .createQueryBuilder('detail')
      .innerJoinAndSelect('detail.costo_extra', 'cost')
      .innerJoin('detail.venta', 'venta')
      .innerJoin(
        'venta.sales_details',
        'saleDetail',
        'saleDetail.articulo = :productId',
        { productId },
      )
      .orderBy('detail.id', 'DESC')
      .getMany();

    const lastCostsMap = new Map<
      number,
      { id: number; name: string; monto: number }
    >();

    for (const detail of lastDetails) {
      const costId = detail.costo_extra.id;
      if (!lastCostsMap.has(costId)) {
        lastCostsMap.set(costId, {
          id: costId,
          name: detail.costo_extra.name,
          monto: detail.monto,
        });
      }
    }

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Últimos costos extra del producto obtenidos.',
      data: Array.from(lastCostsMap.values()),
    };
  }
}
