import { InjectRepository } from '@nestjs/typeorm';
import { PageDto } from 'src/common/dto/page.dto';
import { Reception } from './entities/reception.entity';
import { Between, DataSource, Repository } from 'typeorm';
import { ReceptionDetails } from './entities/reception-details.entity';
import { CreateReceptionDto } from './dto/create-reception.dto';
import { Entities } from '../entities/entities/entities.entity';
import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { DocumentType } from '../common/entities/document_type.entity';
import { ProductMovementType } from '../products-movements/entities/product_movement_type.entity';
import { Products } from '../products/entities/products.entity';
import { ProductMovementDetail } from '../products-movements/entities/product_movement_detail.entity';
import { sumarStock } from '../../common/utils/stock.util';

@Injectable()
export class ReceptionsService {
  constructor(
    @InjectRepository(Reception)
    private receptionRepository: Repository<Reception>,
    @InjectRepository(ReceptionDetails)
    private receptionDetailsRepository: Repository<ReceptionDetails>,
    @InjectRepository(Entities)
    private entitiesRepository: Repository<Entities>,
    @InjectRepository(DocumentType)
    private documentTypeRepository: Repository<DocumentType>,
    @InjectRepository(ProductMovementType)
    private productMovementTypeRepository: Repository<ProductMovementType>,
    @InjectRepository(Products)
    private productsRepository: Repository<Products>,
    @InjectRepository(ProductMovementDetail)
    private productMovementDetailRepository: Repository<ProductMovementDetail>,
    private readonly dataSource: DataSource,
  ) {}
  async getAllReceptions(t: PageDto) {
    //get all receptions
    const skippedItems = ((t.page ?? 1) - 1) * 10;
    const param = t.param || '';
    const queryBuilder =
      this.receptionRepository.createQueryBuilder('reception');
    if (param) {
      queryBuilder.where('reception.proveedor LIKE :param', {
        param: `%${param}%`,
      });
      queryBuilder.orWhere('reception.documento LIKE :param', {
        param: `%${param}%`,
      });
    }
    queryBuilder.orderBy('reception.fecha', 'DESC');
    queryBuilder.leftJoinAndSelect('reception.proveedor', 'Proveedor');
    queryBuilder.leftJoinAndSelect('reception.tipo_documento', 'TipoDocumento');
    queryBuilder.skip(skippedItems);
    queryBuilder.take(10);
    const [result, total] = await queryBuilder.getManyAndCount();
    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Recepciones obtenidas.',
      data: result,
      total: total,
      page: t.page,
    };
  }

  async getReceptionById(id: number) {
    //get reception by id
    const queryBuilder =
      this.receptionRepository.createQueryBuilder('reception');
    queryBuilder.where('reception.id = :id', { id: id });
    queryBuilder.leftJoinAndSelect('reception.proveedor', 'Proveedor');
    queryBuilder.leftJoinAndSelect('reception.tipo_documento', 'TipoDocumento');

    const reception = await queryBuilder.getOne();
    if (!reception) {
      throw new NotFoundException('Recepción no encontrada');
    }

    const details = await this.receptionDetailsRepository.find({
      where: { recepcion: reception },
      relations: ['producto'],
    });

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Recepción obtenida.',
      data: { reception, details },
    };
  }

  // Todo ocurre en una transacción: si algo falla no queda una recepción
  // a medias ni stock sumado sin su detalle.
  async createReception(t: CreateReceptionDto) {
    return this.dataSource.transaction(async (manager) => {
      const reception = new Reception();
      //validate entity
      const entity = await manager.findOne(Entities, {
        where: { rut: t.rut },
      });
      if (!entity) {
        throw new NotFoundException('Proveedor no encontrado.');
      }
      reception.proveedor = entity;
      //validate document type
      const documentType = await manager.findOne(DocumentType, {
        where: { id: t.tipoDocumento },
      });
      if (!documentType) {
        throw new NotFoundException('Tipo de documento no encontrado.');
      }
      reception.tipo_documento = documentType;

      //validate products before saving anything
      const products: Products[] = [];
      for (const product of t.products) {
        const producto = await manager.findOne(Products, {
          where: { id: product.id },
        });
        if (!producto) {
          throw new NotFoundException(`Producto ${product.id} no encontrado.`);
        }
        products.push(producto);
      }

      reception.documento = t.documento;
      reception.costo_imp = t.totalCostoImp;
      reception.costo_neto = t.totalCostoNeto;
      reception.unidades = t.totalUnidades;
      reception.fecha = new Date();

      //save reception
      await manager.save(reception);
      const productMovementType = await manager.findOne(ProductMovementType, {
        where: { tipo_movimiento: 'recepcion' },
      });
      if (!productMovementType) {
        throw new InternalServerErrorException(
          'Falta el tipo de movimiento "recepcion".',
        );
      }
      //save reception details
      for (const [index, product] of t.products.entries()) {
        const producto = products[index];
        const detail = new ReceptionDetails();
        detail.recepcion = reception;
        detail.producto = producto;
        detail.unidades = product.unidades;
        detail.costo_neto = product.costo_neto;
        detail.costo_imp = product.costo_imp;
        await manager.save(detail);
        //update the stock of the product (atómico)
        await sumarStock(manager, producto.id, product.unidades);
        // save the product movement
        const productMovementDetail = new ProductMovementDetail();
        productMovementDetail.producto = producto;
        productMovementDetail.cantidad = product.unidades;
        productMovementDetail.createdAt = new Date();
        productMovementDetail.movimiento = productMovementType;
        productMovementDetail.id_movimiento = reception.id;
        await manager.save(productMovementDetail);
      }
      return {
        serverResponseCode: 201,
        serverResponseMessage: 'Recepción creada.',
        data: { id: reception.id },
      };
    });
  }

  async getReceptionsByMonth(month: number, year: number) {
    const startDate = new Date(year, month - 1, 1);
    const endDate = new Date(year, month, 1);

    const receptions = await this.receptionRepository.find({
      where: {
        fecha: Between(startDate, endDate),
      },
      order: { fecha: 'ASC' },
      relations: ['proveedor', 'tipo_documento'],
    });

    let totalCostoNeto = 0;
    let totalCostoImp = 0;
    let totalUnidades = 0;

    receptions.forEach((reception) => {
      totalCostoNeto += reception.costo_neto;
      totalCostoImp += reception.costo_imp;
      totalUnidades += reception.unidades;
    });

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Recepciones obtenidas exitosamente',
      data: {
        receptions,
        totals: {
          count: receptions.length,
          costoNeto: totalCostoNeto,
          costoImp: totalCostoImp,
          costoTotal: totalCostoNeto + totalCostoImp,
          unidades: totalUnidades,
        },
      },
    };
  }
}
