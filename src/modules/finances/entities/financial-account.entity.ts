import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const ACCOUNT_TYPES = [
  'banco',
  'billetera',
  'efectivo',
  'inversion',
  'otro',
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

/**
 * Cuenta donde está el dinero: banco (BancoEstado), billetera (MercadoPago),
 * caja en efectivo, inversiones, etc.
 *
 * `saldo_inicial` es el saldo al comienzo del día `fecha_saldo_inicial`; los
 * movimientos de la cuenta no pueden ser anteriores a esa fecha.
 */
@Entity('cuentas_financieras')
export class FinancialAccount {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 100, unique: true })
  nombre: string;

  @Column({ type: 'varchar', length: 20 })
  tipo: AccountType;

  @Column({ type: 'int', default: 0 })
  saldo_inicial: number;

  /** YYYY-MM-DD (TypeORM devuelve las columnas DATE como texto) */
  @Column({ type: 'date' })
  fecha_saldo_inicial: string;

  @Column({ type: 'tinyint', default: 1 })
  activa: boolean;

  @Column({ type: 'varchar', length: 255, nullable: true })
  observaciones: string | null;

  @CreateDateColumn({ name: 'createdAt', default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updatedAt', default: () => 'CURRENT_TIMESTAMP' })
  updatedAt: Date;
}
