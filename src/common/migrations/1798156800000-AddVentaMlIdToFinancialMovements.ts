import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `movimientos_financieros.venta_ml_id`: venta de Mercado Libre cuyo dinero
 * liberado registra el ingreso. Sin índice único porque el usuario de la base
 * en el hosting no tiene el permiso INDEX: que una venta se libere una sola
 * vez lo asegura MlReleasesService, bloqueando la fila de `ventas_ml`.
 */
export class AddVentaMlIdToFinancialMovements1798156800000 implements MigrationInterface {
  name = 'AddVentaMlIdToFinancialMovements1798156800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await this.columnExists(queryRunner)) return;
    await queryRunner.query(
      `ALTER TABLE movimientos_financieros ADD COLUMN venta_ml_id INT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (!(await this.columnExists(queryRunner))) return;
    await queryRunner.query(
      `ALTER TABLE movimientos_financieros DROP COLUMN venta_ml_id`,
    );
  }

  private async columnExists(queryRunner: QueryRunner): Promise<boolean> {
    const rows = await queryRunner.query(`
      SELECT COUNT(*) AS total
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'movimientos_financieros'
        AND COLUMN_NAME = 'venta_ml_id'
    `);
    return Number(rows?.[0]?.total ?? 0) > 0;
  }
}
