import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { FinancialAccount } from './entities/financial-account.entity';
import {
  CategoryType,
  MovementCategory,
} from './entities/movement-category.entity';
import { FinancialMovement } from './entities/financial-movement.entity';
import { PaymentMethodAccount } from './entities/payment-method-account.entity';
import { CreditSale } from './entities/credit-sale.entity';
import { PaymentMethod } from '../common/entities/payment_method.entity';
import { SetPaymentMethodAccountDto } from './dto/payment-method.dto';
import { validateAccountUsable, validateNotInFuture } from './account-rules';
import { CreateAccountDto, UpdateAccountDto } from './dto/account.dto';
import { CreateCategoryDto, UpdateCategoryDto } from './dto/category.dto';
import { GetMovementsDto, SaveMovementDto } from './dto/movement.dto';
import {
  AccountSummary,
  AggregatedMovementRow,
  CategorySummary,
  monthRange,
  SALES_CATEGORY,
  summarizeAccounts,
  summarizeCategories,
} from './finance.util';

/** Rango que cubre todos los movimientos (para el saldo actual) */
const ALL_TIME = { start: '0000-01-01', end: '9999-12-31' };

/** Saldos y flujos de un período */
export interface PeriodFinanceSummary {
  accounts: AccountSummary[];
  categories: CategorySummary[];
  totals: {
    openingBalance: number;
    income: number;
    expenses: number;
    netFlow: number;
    closingBalance: number;
  };
}

@Injectable()
export class FinancesService {
  constructor(
    @InjectRepository(FinancialAccount)
    private readonly accountRepository: Repository<FinancialAccount>,
    @InjectRepository(MovementCategory)
    private readonly categoryRepository: Repository<MovementCategory>,
    @InjectRepository(FinancialMovement)
    private readonly movementRepository: Repository<FinancialMovement>,
    @InjectRepository(PaymentMethodAccount)
    private readonly paymentMethodAccountRepository: Repository<PaymentMethodAccount>,
    @InjectRepository(PaymentMethod)
    private readonly paymentMethodRepository: Repository<PaymentMethod>,
    @InjectRepository(CreditSale)
    private readonly creditSaleRepository: Repository<CreditSale>,
  ) {}

  // ───────────────────────────── Cuentas ─────────────────────────────

  /** Cuentas con su saldo actual (`balance`) */
  async getAccounts(onlyActive: boolean) {
    const accounts = await this.accountRepository.find({
      where: onlyActive ? { activa: true } : {},
      order: { activa: 'DESC', id: 'ASC' },
    });
    const rows = await this.aggregateMovements(ALL_TIME.start, ALL_TIME.end);
    const balances = summarizeAccounts(accounts, rows, ALL_TIME.end);

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Cuentas obtenidas.',
      data: accounts.map((account) => ({
        ...account,
        balance: balances.find((b) => b.id === account.id)?.closingBalance ?? 0,
      })),
    };
  }

  async createAccount(dto: CreateAccountDto) {
    await this.validateAccountName(dto.nombre);
    const account = await this.accountRepository.save(
      this.accountRepository.create({
        ...dto,
        activa: dto.activa ?? true,
        observaciones: dto.observaciones ?? null,
      }),
    );
    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Cuenta creada.',
      data: account,
    };
  }

  async updateAccount(id: number, dto: UpdateAccountDto) {
    const account = await this.findAccount(id);

    if (dto.nombre !== undefined && dto.nombre !== account.nombre) {
      await this.validateAccountName(dto.nombre, id);
    }

    // Desactivarla cortaría en silencio los cobros automáticos de ventas
    if (dto.activa === false && account.activa) {
      const assigned = await this.paymentMethodAccountRepository.count({
        where: { cuenta: { id } },
      });
      if (assigned > 0) {
        throw new BadRequestException(
          'La cuenta recibe los cobros de un medio de pago. Asígnale otra cuenta en "Medios de pago" antes de desactivarla.',
        );
      }
    }

    // El saldo inicial es el punto de partida: no puede quedar después de
    // movimientos ya registrados en la cuenta
    if (
      dto.fecha_saldo_inicial !== undefined &&
      dto.fecha_saldo_inicial > account.fecha_saldo_inicial
    ) {
      const earlier = await this.movementRepository
        .createQueryBuilder('m')
        .where('(m.cuenta_id = :id OR m.cuenta_destino_id = :id)', { id })
        .andWhere('m.fecha < :date', { date: dto.fecha_saldo_inicial })
        .getCount();
      if (earlier > 0) {
        throw new BadRequestException(
          `La cuenta tiene ${earlier} movimiento(s) anteriores al ${dto.fecha_saldo_inicial}.`,
        );
      }
    }

    Object.assign(account, dto);
    const saved = await this.accountRepository.save(account);
    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Cuenta actualizada.',
      data: saved,
    };
  }

  // ──────────────────────────── Categorías ───────────────────────────

  async getCategories(onlyActive: boolean) {
    const categories = await this.categoryRepository.find({
      where: onlyActive ? { activa: true } : {},
      order: { tipo: 'DESC', nombre: 'ASC' },
    });
    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Categorías obtenidas.',
      data: categories,
    };
  }

  async createCategory(dto: CreateCategoryDto) {
    await this.validateCategoryName(dto.nombre, dto.tipo);
    const category = await this.categoryRepository.save(
      this.categoryRepository.create({ ...dto, activa: dto.activa ?? true }),
    );
    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Categoría creada.',
      data: category,
    };
  }

  async updateCategory(id: number, dto: UpdateCategoryDto) {
    const category = await this.categoryRepository.findOne({ where: { id } });
    if (!category) throw new NotFoundException('Categoría no encontrada');

    const name = dto.nombre ?? category.nombre;
    const type = dto.tipo ?? category.tipo;
    if (name !== category.nombre || type !== category.tipo) {
      if (category.nombre === SALES_CATEGORY && category.tipo === 'ingreso') {
        throw new BadRequestException(
          `La categoría "${SALES_CATEGORY}" la usan los cobros automáticos: no se puede renombrar ni cambiar de tipo.`,
        );
      }
      await this.validateCategoryName(name, type, id);
    }
    if (type !== category.tipo) {
      const used = await this.movementRepository.count({
        where: { categoria: { id } },
      });
      if (used > 0) {
        throw new BadRequestException(
          'No se puede cambiar el tipo de una categoría que ya tiene movimientos.',
        );
      }
    }

    Object.assign(category, dto);
    const saved = await this.categoryRepository.save(category);
    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Categoría actualizada.',
      data: saved,
    };
  }

  // ───────────────────────── Medios de pago ──────────────────────────

  /** Medios de pago con la cuenta que recibe sus ventas (null si ninguna) */
  async getPaymentMethods() {
    const [methods, assignments] = await Promise.all([
      this.paymentMethodRepository.find({ order: { id: 'ASC' } }),
      this.paymentMethodAccountRepository.find({ relations: ['cuenta'] }),
    ]);
    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Medios de pago obtenidos.',
      data: methods.map((method) => ({
        id: method.id,
        name: method.medio_de_pago,
        accountId:
          assignments.find((a) => a.medio_pago_id === method.id)?.cuenta.id ??
          null,
      })),
    };
  }

  /** Solo afecta a las ventas nuevas: los cobros ya registrados no cambian */
  async setPaymentMethodAccount(id: number, dto: SetPaymentMethodAccountDto) {
    const method = await this.paymentMethodRepository.findOne({
      where: { id },
    });
    if (!method) throw new NotFoundException('Medio de pago no encontrado');

    if (dto.cuenta_id === null) {
      await this.paymentMethodAccountRepository.delete({ medio_pago_id: id });
    } else {
      const account = await this.findAccount(dto.cuenta_id);
      if (!account.activa) {
        throw new BadRequestException(
          `La cuenta "${account.nombre}" está desactivada.`,
        );
      }
      await this.paymentMethodAccountRepository.save({
        medio_pago_id: id,
        cuenta: account,
      });
    }
    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Medio de pago actualizado.',
      data: { id, name: method.medio_de_pago, accountId: dto.cuenta_id },
    };
  }

  // ─────────────────────────── Movimientos ───────────────────────────

  async getMovements(filters: GetMovementsDto) {
    const page = filters.page ?? 1;
    const qb = this.movementRepository
      .createQueryBuilder('m')
      .leftJoinAndSelect('m.cuenta', 'cuenta')
      .leftJoinAndSelect('m.cuenta_destino', 'cuenta_destino')
      .leftJoinAndSelect('m.categoria', 'categoria');

    if (filters.account) {
      qb.andWhere(
        '(m.cuenta_id = :account OR m.cuenta_destino_id = :account)',
        {
          account: filters.account,
        },
      );
    }
    if (filters.type) qb.andWhere('m.tipo = :type', { type: filters.type });
    if (filters.category) {
      qb.andWhere('m.categoria_id = :category', { category: filters.category });
    }
    if (filters.from) qb.andWhere('m.fecha >= :from', { from: filters.from });
    if (filters.to) qb.andWhere('m.fecha <= :to', { to: filters.to });
    if (filters.param) {
      qb.andWhere('m.descripcion LIKE :param', {
        param: `%${filters.param}%`,
      });
    }

    qb.orderBy('m.fecha', 'DESC')
      .addOrderBy('m.id', 'DESC')
      .skip((page - 1) * 10)
      .take(10);

    const [movements, count] = await qb.getManyAndCount();
    const locked = await this.findLockedSales(movements);
    const data = movements.map((m) => ({
      ...m,
      deletable: !m.venta_id || !locked.has(m.venta_id),
    }));
    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Movimientos obtenidos.',
      data,
      count,
      page,
    };
  }

  async getMovement(id: number) {
    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Movimiento obtenido.',
      data: await this.findMovement(id),
    };
  }

  async createMovement(dto: SaveMovementDto, userId: number) {
    const values = await this.validateMovement(dto);
    const movement = await this.movementRepository.save(
      this.movementRepository.create({ ...values, usuario: userId }),
    );
    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Movimiento registrado.',
      data: movement,
    };
  }

  async updateMovement(id: number, dto: SaveMovementDto, userId: number) {
    const movement = await this.findMovement(id);
    if (
      movement.venta_id &&
      (dto.tipo !== movement.tipo || dto.monto !== movement.monto)
    ) {
      throw new BadRequestException(
        `Es el cobro de la venta #${movement.venta_id}: no se puede cambiar su tipo ni su monto.`,
      );
    }
    if (movement.venta_id) validateNotInFuture(dto.fecha, 'del pago');
    if (movement.venta_ml_id) {
      validateNotInFuture(dto.fecha, 'de la liberación');
    }
    // El monto sí se corrige: Mercado Libre puede descontar otro valor
    if (movement.venta_ml_id && dto.tipo !== movement.tipo) {
      throw new BadRequestException(
        'Es la liberación de una venta de Mercado Libre: no se puede cambiar su tipo.',
      );
    }
    const values = await this.validateMovement(dto, movement);
    Object.assign(movement, values, { usuario: userId });
    const saved = await this.movementRepository.save(movement);
    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Movimiento actualizado.',
      data: saved,
    };
  }

  async deleteMovement(id: number) {
    const movement = await this.findMovement(id);
    // El pago de una venta a crédito sí: la venta vuelve a quedar por cobrar
    if ((await this.findLockedSales([movement])).size > 0) {
      throw new BadRequestException(
        `Es el cobro de la venta #${movement.venta_id}: no se puede eliminar.`,
      );
    }
    await this.movementRepository.remove(movement);
    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Movimiento eliminado.',
      data: { id },
    };
  }

  // ───────────────────────── Resumen mensual ─────────────────────────

  /**
   * Saldos de cada cuenta al inicio y cierre del mes, ingresos y egresos por
   * categoría y totales. Lo usa el resumen mensual de reportes.
   */
  async getMonthlySummary(month: number, year: number) {
    if (!Number.isInteger(month) || month < 1 || month > 12 || !year) {
      throw new BadRequestException('Mes o año inválido.');
    }
    const { start, end } = monthRange(month, year);

    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Resumen financiero obtenido.',
      data: { month, year, ...(await this.summarizePeriod(start, end)) },
    };
  }

  /** Lo mismo que el resumen mensual, para un año completo (reporte anual) */
  async getYearlySummary(year: number): Promise<PeriodFinanceSummary> {
    return this.summarizePeriod(`${year}-01-01`, `${year}-12-31`);
  }

  // ───────────────────────────── Privados ────────────────────────────

  private async summarizePeriod(
    start: string,
    end: string,
  ): Promise<PeriodFinanceSummary> {
    const [accounts, categories, rows] = await Promise.all([
      this.accountRepository.find({ order: { id: 'ASC' } }),
      this.categoryRepository.find(),
      this.aggregateMovements(start, end),
    ]);

    // Las cuentas desactivadas solo aparecen si les queda saldo o se movieron
    const accountSummaries = summarizeAccounts(accounts, rows, end).filter(
      (a) =>
        a.active ||
        a.openingBalance !== 0 ||
        a.closingBalance !== 0 ||
        a.income + a.expenses + a.transfersIn + a.transfersOut > 0,
    );
    const categorySummaries = summarizeCategories(categories, rows);

    const sum = (
      field: 'openingBalance' | 'closingBalance' | 'income' | 'expenses',
    ) => accountSummaries.reduce((total, a) => total + a[field], 0);

    return {
      accounts: accountSummaries,
      categories: categorySummaries,
      totals: {
        openingBalance: sum('openingBalance'),
        income: sum('income'),
        expenses: sum('expenses'),
        netFlow: sum('income') - sum('expenses'),
        closingBalance: sum('closingBalance'),
      },
    };
  }

  /** Montos agrupados por cuenta, destino, categoría y tipo hasta `end` */
  private async aggregateMovements(
    start: string,
    end: string,
  ): Promise<AggregatedMovementRow[]> {
    return this.movementRepository
      .createQueryBuilder('m')
      .select('m.cuenta_id', 'account_id')
      .addSelect('m.cuenta_destino_id', 'destination_account_id')
      .addSelect('m.categoria_id', 'category_id')
      .addSelect('m.tipo', 'type')
      .addSelect(
        'CASE WHEN m.fecha < :start THEN 1 ELSE 0 END',
        'before_period',
      )
      .addSelect('SUM(m.monto)', 'total')
      .addSelect('COUNT(*)', 'count')
      .where('m.fecha <= :end')
      .setParameters({ start, end })
      .groupBy('m.cuenta_id')
      .addGroupBy('m.cuenta_destino_id')
      .addGroupBy('m.categoria_id')
      .addGroupBy('m.tipo')
      .addGroupBy('before_period')
      .getRawMany<AggregatedMovementRow>();
  }

  private async findAccount(id: number): Promise<FinancialAccount> {
    const account = await this.accountRepository.findOne({ where: { id } });
    if (!account) throw new NotFoundException(`Cuenta ${id} no encontrada`);
    return account;
  }

  /**
   * Ventas de estos movimientos que se cobraron al venderlas: ese cobro no se
   * elimina. Quedan fuera las ventas a crédito, cuyo pago se puede deshacer.
   */
  private async findLockedSales(
    movements: FinancialMovement[],
  ): Promise<Set<number>> {
    const saleIds = movements
      .map((m) => m.venta_id)
      .filter((id): id is number => Boolean(id));
    if (saleIds.length === 0) return new Set();
    const credits = await this.creditSaleRepository.find({
      where: { venta_id: In(saleIds) },
    });
    const onCredit = new Set(credits.map((c) => c.venta_id));
    return new Set(saleIds.filter((id) => !onCredit.has(id)));
  }

  private async findMovement(id: number): Promise<FinancialMovement> {
    const movement = await this.movementRepository.findOne({
      where: { id },
      relations: ['cuenta', 'cuenta_destino', 'categoria'],
    });
    if (!movement) throw new NotFoundException('Movimiento no encontrado');
    return movement;
  }

  private async validateAccountName(name: string, currentId?: number) {
    const existing = await this.accountRepository.findOne({
      where: { nombre: name },
    });
    if (existing && existing.id !== currentId) {
      throw new BadRequestException(`Ya existe una cuenta llamada "${name}".`);
    }
  }

  private async validateCategoryName(
    name: string,
    type: CategoryType,
    currentId?: number,
  ) {
    const existing = await this.categoryRepository.findOne({
      where: { nombre: name, tipo: type },
    });
    if (existing && existing.id !== currentId) {
      throw new BadRequestException(
        `Ya existe una categoría de ${type} llamada "${name}".`,
      );
    }
  }

  /**
   * Revisa las reglas de un movimiento y devuelve los valores a guardar.
   * Una cuenta desactivada no recibe movimientos nuevos, pero los que ya
   * tenía se pueden corregir.
   */
  private async validateMovement(
    dto: SaveMovementDto,
    current?: FinancialMovement,
  ): Promise<Partial<FinancialMovement>> {
    const account = await this.findAccount(dto.cuenta_id);
    validateAccountUsable(account, dto.fecha, current?.cuenta?.id);

    let destination: FinancialAccount | null = null;
    let category: MovementCategory | null = null;

    if (dto.tipo === 'transferencia') {
      if (!dto.cuenta_destino_id) {
        throw new BadRequestException('Indica la cuenta de destino.');
      }
      if (dto.cuenta_destino_id === dto.cuenta_id) {
        throw new BadRequestException(
          'La cuenta de destino debe ser distinta a la de origen.',
        );
      }
      if (dto.categoria_id) {
        throw new BadRequestException(
          'Las transferencias no llevan categoría.',
        );
      }
      destination = await this.findAccount(dto.cuenta_destino_id);
      validateAccountUsable(
        destination,
        dto.fecha,
        current?.cuenta_destino?.id,
      );
    } else {
      if (dto.cuenta_destino_id) {
        throw new BadRequestException(
          'Solo las transferencias llevan cuenta de destino.',
        );
      }
      if (dto.categoria_id) {
        category = await this.categoryRepository.findOne({
          where: { id: dto.categoria_id },
        });
        if (!category) throw new NotFoundException('Categoría no encontrada');
        if (category.tipo !== dto.tipo) {
          throw new BadRequestException(
            `La categoría "${category.nombre}" es de ${category.tipo}, no de ${dto.tipo}.`,
          );
        }
      }
    }

    return {
      tipo: dto.tipo,
      cuenta: account,
      cuenta_destino: destination,
      categoria: category,
      fecha: dto.fecha,
      monto: dto.monto,
      descripcion: dto.descripcion?.trim() || null,
    };
  }
}
