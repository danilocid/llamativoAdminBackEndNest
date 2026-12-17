import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between } from 'typeorm';
import { PurchasesTypes } from './entities/purchases-types.entity';
import { Purchases } from './entities/purchases.entity';
import { Entities } from '../entities/entities/entities.entity';
import { GetPurchasesDto } from './dto/get-purchases.dto';
import { PurchaseApiData } from './dto/purchases-api.interface';
import { DocumentType } from '../common/entities/document_type.entity';
import { Notification } from '../notifications/entities/notification.entity';
import { UpdatePurchaseDto } from './dto/update-purchase.dto';
import { CreatePurchaseDto } from './dto/create-purchase.dto';
import { GoogleLoggingService } from 'src/common/services/google-logging.service';
import {
  Injectable,
  BadRequestException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ImportRcvDto } from './dto/import-rcv.dto';
import { NotificationsService } from '../notifications/notifications.service';
import { TelegramService } from '../settings/telegram.service';
import { codigoDeError, mensajeDeError } from 'src/common/utils/errores.util';

/** Registro del RCV que no se pudo guardar como compra */
export interface CompraRcvFallida {
  folio: string;
  tipoDoc: string;
  rutProveedor: string;
  motivo: string;
}

@Injectable()
export class PurchasesService {
  private readonly logger = new Logger(PurchasesService.name);

  constructor(
    @InjectRepository(PurchasesTypes)
    private purchaseTypeRepository: Repository<PurchasesTypes>,
    @InjectRepository(Purchases)
    private purchaseRepository: Repository<Purchases>,
    @InjectRepository(Entities)
    private entitiesRepository: Repository<Entities>,
    @InjectRepository(DocumentType)
    private documentTypeRepository: Repository<DocumentType>,
    @InjectRepository(Notification)
    private notificationRepository: Repository<Notification>,
    private readonly googleLoggingService: GoogleLoggingService,
    private readonly notificationsService: NotificationsService,
    private readonly telegramService: TelegramService,
  ) {}

  async getTypes() {
    const purchases = await this.purchaseTypeRepository.find({
      order: {
        id: 'ASC',
      },
    });

    await this.googleLoggingService.log(
      'Tipos de compra obtenidos exitosamente',
      { count: purchases.length },
      'INFO',
      'getTypes',
      'purchases',
    );

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Tipos de compra obtenidos.',
      data: purchases,
    };
  }

  async getAllPurchases(dto: GetPurchasesDto) {
    // get all purchases, from the expecific month and year
    const startDate = new Date(dto.year, dto.month - 1, 1);
    const endDate = new Date(dto.year, dto.month, 1);
    const purchases = await this.purchaseRepository.find({
      where: {
        fecha_documento: Between(startDate, endDate),
      },
      order: {
        fecha_documento: 'ASC',
      },
      relations: ['proveedor', 'tipo_documento', 'tipo_compra'],
    });

    await this.googleLoggingService.log(
      'Compras obtenidas exitosamente',
      { month: dto.month, year: dto.year, count: purchases.length },
      'INFO',
      'getAllPurchases',
      'purchases',
    );

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Compras obtenidas.',
      data: purchases,
    };
  }

  /**
   * Importa los registros extraidos del RCV por el servicio de scraping
   * (`llamativoAdminRcvScrapp`) y los persiste en la base de datos.
   * Endpoint: POST /purchases/import
   */
  async importRcvData(dto: ImportRcvDto) {
    const { mes, anio, registros } = dto;
    const totalRegistros = registros?.length || 0;

    this.logger.log(
      `Importando ${totalRegistros} registros del RCV para ${mes}/${anio}`,
    );

    try {
      if (totalRegistros === 0) {
        this.logger.warn(
          `No se recibieron registros del RCV para ${mes}/${anio}`,
        );

        const notification = this.notificationRepository.create({
          title: 'No hay compras para el mes en curso',
          description: `No se encontraron compras en el RCV del SII para ${mes}/${anio}`,
          url: '/compras',
        });
        await this.notificationRepository.save(notification);

        return {
          serverResponseCode: 200,
          serverResponseMessage: 'No se encontraron compras en el RCV',
          data: {
            month: mes,
            year: anio,
            purchasesCreated: 0,
            totalRegistros: 0,
          },
        };
      }

      const result = await this.savePurchasesFromData(
        registros,
        totalRegistros,
        mes,
        anio,
        'importRcvData',
      );

      if (result.fallidos.length > 0) {
        const folios = result.fallidos
          .map((f) => `${f.folio} (${f.rutProveedor || 'sin RUT'})`)
          .join(', ');
        const notification = this.notificationRepository.create({
          title: `${result.fallidos.length} compras del RCV no se registraron`,
          description:
            `Período ${mes}/${anio}. Folios: ${folios}. Motivo: ${result.fallidos[0].motivo}`.substring(
              0,
              255,
            ),
          url: '/compras',
        });
        await this.notificationRepository.save(notification);
      }

      if (result.count === 0 && result.fallidos.length === 0) {
        const notification = this.notificationRepository.create({
          title: 'No hay nuevas compras para el mes en curso',
          description: `No se encontraron nuevas compras para ${mes}/${anio}`,
          url: '/compras',
        });
        await this.notificationRepository.save(notification);
      } else {
        for (const purchase of result.purchases) {
          const tipoDocumento = await this.documentTypeRepository.findOne({
            where: { id: purchase.tipo_documento?.id },
          });
          const tipoNombre = tipoDocumento?.tipo || 'Documento';
          const titulo = `${tipoNombre} N° ${purchase.documento} registrado`;
          const descripcion = 'Compra registrada exitosamente';
          const notification = this.notificationRepository.create({
            title: titulo,
            description: descripcion,
            url: '/compras',
          });
          await this.notificationRepository.save(notification);

          // Aviso por Telegram de la nueva compra encontrada (nunca interrumpe la importación).
          await this.telegramService.sendNotification(titulo, descripcion);
        }
      }

      this.logger.log(
        `Importacion RCV completada: ${result.count} compras guardadas, ${result.duplicados} ya existían y ${result.fallidos.length} fallaron, de ${totalRegistros} registros recibidos`,
      );

      return {
        serverResponseCode: 200,
        serverResponseMessage:
          result.fallidos.length > 0
            ? `Importacion RCV completada con ${result.fallidos.length} registros sin guardar`
            : 'Importacion RCV completada',
        data: {
          month: mes,
          year: anio,
          purchasesCreated: result.count,
          duplicados: result.duplicados,
          fallidos: result.fallidos,
          totalScraped: totalRegistros,
        },
      };
    } catch (error) {
      this.logger.error(
        `Error importando RCV: ${(error as Error).message}`,
        (error as Error).stack,
      );

      const notification = this.notificationRepository.create({
        title: 'Error en scraping RCV',
        description:
          `Error al importar compras del RCV para ${mes}/${anio}: ${(error as Error).message}`.substring(
            0,
            255,
          ),
        url: '/compras',
      });
      await this.notificationRepository.save(notification);

      throw error;
    } finally {
      // La importación puede crear muchas notificaciones (una por compra):
      // siempre se respeta el tope máximo.
      await this.limitNotificationsQuietly();
    }
  }

  /** Aplica el tope de notificaciones sin fallar la importación si algo sale mal. */
  private async limitNotificationsQuietly(): Promise<void> {
    try {
      await this.notificationsService.limitNotifications();
    } catch (error) {
      this.logger.warn(
        `No se pudo aplicar el limite de notificaciones: ${(error as Error).message}`,
      );
    }
  }

  private async savePurchasesFromData(
    purchasesFromApi: PurchaseApiData[],
    totalRegistros: number,
    month: number,
    year: number,
    methodName: string,
  ) {
    let purchasesCount = 0;
    let duplicados = 0;
    const createdPurchases: Purchases[] = [];
    // Registros que no se pudieron guardar: se informan en la respuesta y en
    // una notificación, en vez de quedar solo en el log
    const fallidos: CompraRcvFallida[] = [];
    const registrarFallo = (purchase: PurchaseApiData, motivo: string) => {
      this.logger.warn(
        `Compra no guardada: folio ${purchase.Folio}, tipo ${purchase['Tipo Doc']}, proveedor ${purchase['RUT Proveedor']}: ${motivo}`,
      );
      fallidos.push({
        folio: purchase.Folio,
        tipoDoc: purchase['Tipo Doc'],
        rutProveedor: purchase['RUT Proveedor'],
        motivo,
      });
    };

    for (const purchase of purchasesFromApi) {
      const tipoDTE = parseInt(purchase['Tipo Doc']);
      if (isNaN(tipoDTE)) {
        registrarFallo(purchase, 'Tipo de documento inválido');
        continue;
      }

      const folio = parseInt(purchase.Folio);
      if (isNaN(folio)) {
        registrarFallo(purchase, 'Folio inválido');
        continue;
      }

      const rutProveedor = (purchase['RUT Proveedor'] || '').trim();
      if (!rutProveedor) {
        registrarFallo(purchase, 'Sin RUT de proveedor');
        continue;
      }

      const MAX_RETRIES = 3;

      for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        try {
          const tipoDocumento = await this.documentTypeRepository.findOne({
            where: { id: tipoDTE },
          });

          if (!tipoDocumento) {
            registrarFallo(
              purchase,
              `Tipo de documento ${tipoDTE} no existe en el sistema`,
            );
            break;
          }

          // Un mismo folio puede repetirse entre proveedores distintos: la
          // compra es única por folio + tipo de documento + proveedor
          const purchaseExists = await this.purchaseRepository.findOne({
            where: {
              documento: folio,
              tipo_documento: { id: tipoDTE },
              proveedor: { rut: rutProveedor },
            },
          });

          if (purchaseExists) {
            duplicados++;
            break;
          }

          let entity = await this.entitiesRepository.findOne({
            where: { rut: rutProveedor },
          });

          if (!entity) {
            const newEntity = this.entitiesRepository.create({
              rut: rutProveedor,
              nombre: purchase['Razon Social'],
              comuna: {
                id: 204,
                comuna: 'Quillon',
                region: { id: 10, region: 'Ñuble' },
              },
              direccion: 'Sin dirección',
              // El RCV no trae datos de contacto: quedan vacíos (antes se
              // usaban un teléfono y un correo personales) para completarlos
              // al editar el proveedor
              telefono: 0,
              mail: '',
              tipo: 'P',
              giro: 'Sin giro',
            });
            entity = await this.entitiesRepository.save(newEntity);
          }

          const tipoCompra = await this.purchaseTypeRepository.findOne({
            where: { tipo_compra: 'Recibido' },
          });
          if (!tipoCompra) {
            registrarFallo(
              purchase,
              'El tipo de compra "Recibido" no existe en el sistema',
            );
            break;
          }

          const [day, monthStr, yearStr] = purchase['Fecha Docto'].split('/');

          const parseChileanNumber = (val: string): number => {
            if (!val || val === '0') return 0;
            return parseFloat(val.replace(/\./g, '').replace(',', '.')) || 0;
          };

          const montoNeto = parseChileanNumber(purchase['Monto Neto']);
          const montoExento = parseChileanNumber(purchase['Monto Exento']);
          const montoIva = parseChileanNumber(
            purchase['Monto IVA Recuperable'],
          );

          const newPurchase = this.purchaseRepository.create({
            proveedor: entity,
            tipo_documento: tipoDocumento,
            tipo_compra: tipoCompra,
            documento: folio,
            fecha_documento: new Date(
              parseInt(yearStr),
              parseInt(monthStr) - 1,
              parseInt(day),
            ),
            observaciones: purchase['Tipo Compra'] || '',
            monto_neto_documento: montoNeto + montoExento,
            monto_imp_documento: montoIva,
            costo_neto_documento: montoNeto + montoExento,
            costo_imp_documento: montoIva,
          });

          const savedPurchase = await this.purchaseRepository.save(newPurchase);
          createdPurchases.push(savedPurchase);
          purchasesCount++;
          this.logger.log(`Compra guardada: ${folio}`);
          break;
        } catch (error: unknown) {
          const codigo = codigoDeError(error);
          if (
            (codigo === 'ECONNRESET' ||
              codigo === 'PROTOCOL_CONNECTION_LOST') &&
            attempt < MAX_RETRIES
          ) {
            this.logger.warn(
              `Error de conexión compra ${folio}, reintento ${attempt}/${MAX_RETRIES}`,
            );
            await new Promise((r) => setTimeout(r, 2000 * attempt));
            continue;
          }
          const mensaje = mensajeDeError(error);
          this.logger.error(`Error guardando compra ${folio}: ${mensaje}`);
          registrarFallo(purchase, mensaje || 'Error desconocido');
          break;
        }
      }
    }

    if (purchasesCount === 0) {
      await this.googleLoggingService.log(
        'No se crearon compras',
        { month, year },
        'WARN',
        methodName,
        'purchases',
      );
    } else {
      await this.googleLoggingService.log(
        'Compras creadas exitosamente',
        {
          purchasesCount,
          duplicados,
          fallidos: fallidos.length,
          totalRegistros,
          month,
          year,
        },
        'INFO',
        methodName,
        'purchases',
      );
    }

    if (fallidos.length > 0) {
      await this.googleLoggingService.log(
        'Compras del RCV que no se pudieron guardar',
        { month, year, fallidos },
        'ERROR',
        methodName,
        'purchases',
      );
    }

    return {
      success: fallidos.length === 0,
      count: purchasesCount,
      duplicados,
      fallidos,
      totalRegistros,
      purchases: createdPurchases,
    };
  }

  async editPurchase(id: number, dto: UpdatePurchaseDto) {
    const purchase = await this.purchaseRepository.findOne({
      where: { id: id },
    });

    if (!purchase) {
      await this.googleLoggingService.log(
        'Compra no encontrada para editar',
        { id },
        'WARN',
        'editPurchase',
        'purchases',
      );
      throw new NotFoundException('Compra no encontrada.');
    }

    const tipoCompra = await this.purchaseTypeRepository.findOne({
      where: { id: dto.TipoCompra },
    });
    if (!tipoCompra) {
      throw new NotFoundException('Tipo de compra no encontrado.');
    }
    purchase.tipo_compra = tipoCompra;
    purchase.observaciones = dto.Observaciones;
    // CostoTotal viene con IVA: neto = total / 1,19 (en pesos enteros) y el
    // IVA es la diferencia, para que neto + IVA sume exactamente el total
    const costoNeto = Math.round(dto.CostoTotal / 1.19);
    purchase.costo_neto_documento = costoNeto;
    purchase.costo_imp_documento = Math.round(dto.CostoTotal) - costoNeto;

    try {
      await this.purchaseRepository.save(purchase);
      await this.googleLoggingService.log(
        'Compra actualizada exitosamente',
        { id, documento: purchase.documento },
        'INFO',
        'editPurchase',
        'purchases',
      );
      return {
        serverResponseCode: 200,
        serverResponseMessage: 'Compra actualizada.',
        data: purchase,
      };
    } catch (error) {
      await this.googleLoggingService.log(
        'Error al actualizar compra',
        { id, error },
        'ERROR',
        'editPurchase',
        'purchases',
      );
      throw new BadRequestException('Error al actualizar la compra.');
    }
  }

  async getReport(dto: GetPurchasesDto) {
    const startDate = new Date(dto.year, dto.month - 1, 1);
    const endDate = new Date(dto.year, dto.month, 1);
    const currentMonthPurchases = await this.purchaseRepository.find({
      where: {
        fecha_documento: Between(startDate, endDate),
      },
      order: {
        fecha_documento: 'ASC',
      },
      relations: ['proveedor', 'tipo_documento', 'tipo_compra'],
    });

    let previousMonth = dto.month - 1;
    let previousYear = dto.year;
    if (previousMonth == 0) {
      previousYear = dto.year - 1;
      previousMonth = 12;
    }
    const previousMonthStart = new Date(previousYear, previousMonth - 1, 1);
    const previousMonthEnd = new Date(previousYear, previousMonth, 1);
    const previousMonthPurchases = await this.purchaseRepository.find({
      where: {
        fecha_documento: Between(previousMonthStart, previousMonthEnd),
      },
      order: {
        fecha_documento: 'ASC',
      },
    });
    let currentMonthCount = 0;
    let currentMonthTotal = 0;
    let currentMonthTotalCost = 0;

    let previousMonthCount = 0;
    let previousMonthTotal = 0;
    let previousMonthTotalCost = 0;

    currentMonthPurchases.forEach((purchase) => {
      currentMonthCount++;
      currentMonthTotal +=
        purchase.monto_neto_documento + purchase.monto_imp_documento;
      currentMonthTotalCost +=
        purchase.costo_neto_documento + purchase.costo_imp_documento;
    });

    previousMonthPurchases.forEach((purchase) => {
      previousMonthCount++;
      previousMonthTotal +=
        purchase.monto_neto_documento + purchase.monto_imp_documento;
      previousMonthTotalCost +=
        purchase.costo_neto_documento + purchase.costo_imp_documento;
    });

    await this.googleLoggingService.log(
      'Reporte de compras generado exitosamente',
      {
        month: dto.month,
        year: dto.year,
        currentMonthCount,
        currentMonthTotal,
        previousMonthCount,
        previousMonthTotal,
      },
      'INFO',
      'getReport',
      'purchases',
    );

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Reporte de compras obtenido.',
      data: {
        purchases: currentMonthPurchases,

        totals: {
          currentMonth: {
            count: currentMonthCount,
            total: currentMonthTotal,
            totalCost: currentMonthTotalCost,
          },
          previousMonth: {
            count: previousMonthCount,
            total: previousMonthTotal,
            totalCost: previousMonthTotalCost,
          },
        },
      },
    };
  }

  async createPurchase(dto: CreatePurchaseDto) {
    try {
      // Validar que el proveedor existe
      const proveedor = await this.entitiesRepository.findOne({
        where: { rut: dto.proveedor },
      });

      if (!proveedor) {
        await this.googleLoggingService.log(
          'Proveedor no encontrado para crear compra',
          { rutProveedor: dto.proveedor },
          'ERROR',
          'createPurchase',
          'purchases',
        );
        throw new BadRequestException('Proveedor no encontrado');
      }

      // Validar que el tipo de documento existe
      const tipoDocumento = await this.documentTypeRepository.findOne({
        where: { id: dto.tipo_documento },
      });

      if (!tipoDocumento) {
        await this.googleLoggingService.log(
          'Tipo de documento no encontrado para crear compra',
          { tipoDocumentoId: dto.tipo_documento },
          'ERROR',
          'createPurchase',
          'purchases',
        );
        throw new BadRequestException('Tipo de documento no encontrado');
      }

      // Validar que el tipo de compra existe
      const tipoCompra = await this.purchaseTypeRepository.findOne({
        where: { id: dto.tipo_compra },
      });

      if (!tipoCompra) {
        await this.googleLoggingService.log(
          'Tipo de compra no encontrado para crear compra',
          { tipoCompraId: dto.tipo_compra },
          'ERROR',
          'createPurchase',
          'purchases',
        );
        throw new BadRequestException('Tipo de compra no encontrado');
      }

      // Verificar que no existe una compra con el mismo documento, tipo de documento y proveedor
      const existingPurchase = await this.purchaseRepository.findOne({
        where: {
          documento: dto.documento,
          tipo_documento: tipoDocumento,
          proveedor: proveedor,
        },
      });

      if (existingPurchase) {
        await this.googleLoggingService.log(
          'Ya existe una compra con el mismo documento, tipo y proveedor',
          {
            documento: dto.documento,
            tipoDocumento: dto.tipo_documento,
            proveedor: dto.proveedor,
          },
          'WARN',
          'createPurchase',
          'purchases',
        );
        throw new BadRequestException(
          'Ya existe una compra con el mismo número de documento, tipo de documento y proveedor',
        );
      }

      // Crear la nueva compra
      const newPurchase = new Purchases();
      newPurchase.proveedor = proveedor;
      newPurchase.tipo_documento = tipoDocumento;
      newPurchase.documento = dto.documento;
      newPurchase.fecha_documento = new Date(dto.fecha_documento);
      newPurchase.monto_neto_documento = dto.monto_neto_documento;
      newPurchase.monto_imp_documento = dto.monto_imp_documento;
      newPurchase.costo_neto_documento = dto.costo_neto_documento;
      newPurchase.costo_imp_documento = dto.costo_imp_documento;
      newPurchase.tipo_compra = tipoCompra;
      newPurchase.observaciones = dto.observaciones || '';

      const savedPurchase = await this.purchaseRepository.save(newPurchase);

      await this.googleLoggingService.log(
        'Compra creada exitosamente',
        {
          purchaseId: savedPurchase.id,
          documento: savedPurchase.documento,
          proveedor: dto.proveedor,
          montoTotal: dto.monto_neto_documento + dto.monto_imp_documento,
          costoTotal: dto.costo_neto_documento + dto.costo_imp_documento,
        },
        'INFO',
        'createPurchase',
        'purchases',
      );

      return {
        serverResponseCode: 201,
        serverResponseMessage: 'Compra creada exitosamente',
        data: savedPurchase,
      };
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }

      await this.googleLoggingService.log(
        'Error inesperado al crear compra',
        { error: mensajeDeError(error), dto },
        'ERROR',
        'createPurchase',
        'purchases',
      );

      throw new BadRequestException('Error al crear la compra');
    }
  }
}
