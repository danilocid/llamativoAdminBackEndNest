import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cobro automático de las ventas directas:
 *
 * - `movimientos_financieros.venta_id`: venta que generó el ingreso.
 * - `cuentas_por_medio_pago`: cuenta que recibe el dinero de cada medio de
 *   pago. Parte vacía: un medio de pago sin cuenta no genera cobro.
 *
 * `venta_id` y `medio_pago_id` no llevan llave foránea: `ventas` y
 * `medios_de_pago` vienen del sistema anterior y el tipo de su id puede no
 * calzar. La columna va primero: si existe la tabla, existe también la columna.
 */
export class LinkSalesToFinances1798070400000 implements MigrationInterface {
  name = 'LinkSalesToFinances1798070400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await this.columnExists(queryRunner))) {
      await queryRunner.query(
        `ALTER TABLE movimientos_financieros ADD COLUMN venta_id INT NULL`,
      );
    }

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS cuentas_por_medio_pago (
        medio_pago_id INT NOT NULL,
        cuenta_id INT NOT NULL,
        PRIMARY KEY (medio_pago_id),
        KEY IDX_cuentas_por_medio_pago_cuenta (cuenta_id),
        CONSTRAINT FK_cuentas_por_medio_pago_cuenta
          FOREIGN KEY (cuenta_id) REFERENCES cuentas_financieras(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS cuentas_por_medio_pago`);
    if (await this.columnExists(queryRunner)) {
      await queryRunner.query(
        `ALTER TABLE movimientos_financieros DROP COLUMN venta_id`,
      );
    }
  }

  private async columnExists(queryRunner: QueryRunner): Promise<boolean> {
    const rows = await queryRunner.query(`
      SELECT COUNT(*) AS total
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'movimientos_financieros'
        AND COLUMN_NAME = 'venta_id'
    `);
    return Number(rows?.[0]?.total ?? 0) > 0;
  }
}
