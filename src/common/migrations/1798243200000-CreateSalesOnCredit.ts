import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `ventas_a_credito`: ventas directas que se guardaron pendientes de pago. La
 * fila se conserva al pagarlas; una venta está pendiente mientras no exista un
 * ingreso con su `venta_id` en `movimientos_financieros`.
 *
 * Va en una tabla aparte, y no como columna de `ventas`, para que un problema
 * con esta migración no afecte a las consultas de ventas.
 */
export class CreateSalesOnCredit1798243200000 implements MigrationInterface {
  name = 'CreateSalesOnCredit1798243200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ventas_a_credito (
        venta_id INT NOT NULL,
        PRIMARY KEY (venta_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS ventas_a_credito`);
  }
}
