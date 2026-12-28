import { Entity, PrimaryColumn } from 'typeorm';

/** Venta directa que se guardó pendiente de pago (la fila queda al pagarla) */
@Entity('ventas_a_credito')
export class CreditSale {
  @PrimaryColumn({ type: 'int' })
  venta_id: number;
}
