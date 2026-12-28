import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { FinancialAccount } from './financial-account.entity';
import { MovementCategory } from './movement-category.entity';

export const MOVEMENT_TYPES = ['ingreso', 'egreso', 'transferencia'] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

/**
 * Movimiento de dinero en una cuenta.
 *
 * - ingreso: suma `monto` a `cuenta`
 * - egreso: resta `monto` de `cuenta`
 * - transferencia: resta `monto` de `cuenta` y lo suma a `cuenta_destino`
 *
 * `monto` siempre es positivo (CLP, sin decimales).
 */
@Entity('movimientos_financieros')
export class FinancialMovement {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => FinancialAccount, { nullable: false })
  @JoinColumn({ name: 'cuenta_id' })
  cuenta: FinancialAccount;

  @ManyToOne(() => FinancialAccount, { nullable: true })
  @JoinColumn({ name: 'cuenta_destino_id' })
  cuenta_destino: FinancialAccount | null;

  @ManyToOne(() => MovementCategory, { nullable: true })
  @JoinColumn({ name: 'categoria_id' })
  categoria: MovementCategory | null;

  /** YYYY-MM-DD (TypeORM devuelve las columnas DATE como texto) */
  @Column({ type: 'date' })
  fecha: string;

  @Column({ type: 'varchar', length: 15 })
  tipo: MovementType;

  @Column({ type: 'int' })
  monto: number;

  @Column({ type: 'varchar', length: 255, nullable: true })
  descripcion: string | null;

  @Column({ type: 'int', default: 1 })
  usuario: number;

  /** Venta que generó este ingreso; null si se registró a mano */
  @Column({ type: 'int', nullable: true })
  venta_id: number | null;

  /** Venta de Mercado Libre cuyo dinero liberado registra este ingreso */
  @Column({ type: 'int', nullable: true })
  venta_ml_id: number | null;

  @CreateDateColumn({ name: 'createdAt', default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updatedAt', default: () => 'CURRENT_TIMESTAMP' })
  updatedAt: Date;
}
