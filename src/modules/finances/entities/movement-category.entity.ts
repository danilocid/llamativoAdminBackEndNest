import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export const CATEGORY_TYPES = ['ingreso', 'egreso'] as const;
export type CategoryType = (typeof CATEGORY_TYPES)[number];

/** Clasificación de ingresos y egresos: sueldos, arriendo, intereses, etc. */
@Entity('categorias_movimiento')
export class MovementCategory {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 100 })
  nombre: string;

  @Column({ type: 'varchar', length: 10 })
  tipo: CategoryType;

  @Column({ type: 'tinyint', default: 1 })
  activa: boolean;
}
