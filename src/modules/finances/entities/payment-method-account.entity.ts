import { Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { FinancialAccount } from './financial-account.entity';

/** Cuenta que recibe el dinero de las ventas pagadas con un medio de pago */
@Entity('cuentas_por_medio_pago')
export class PaymentMethodAccount {
  @PrimaryColumn({ type: 'int' })
  medio_pago_id: number;

  @ManyToOne(() => FinancialAccount, { nullable: false })
  @JoinColumn({ name: 'cuenta_id' })
  cuenta: FinancialAccount;
}
