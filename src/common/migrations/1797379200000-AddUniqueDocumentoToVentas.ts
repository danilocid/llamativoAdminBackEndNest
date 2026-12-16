import { MigrationInterface, QueryRunner } from 'typeorm';

const INDICE = 'UQ_ventas_documento_tipo';

/**
 * Impide registrar dos ventas con el mismo número y tipo de documento (antes
 * solo lo validaba la aplicación, con una consulta previa que no evita una
 * carrera entre dos peticiones).
 *
 * Si ya hay duplicados en la tabla no se crea el índice (la migración no falla
 * y la app arranca igual): se informa por consola para revisarlos a mano.
 */
export class AddUniqueDocumentoToVentas1797379200000 implements MigrationInterface {
  name = 'AddUniqueDocumentoToVentas1797379200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await this.existeIndice(queryRunner)) return;

    const duplicados = await queryRunner.query(`
      SELECT documento, tipo_documento, COUNT(*) AS total
      FROM ventas
      GROUP BY documento, tipo_documento
      HAVING COUNT(*) > 1
    `);
    if (duplicados.length > 0) {
      console.warn(
        `[${this.name}] No se creó ${INDICE}: hay ventas duplicadas`,
        duplicados,
      );
      return;
    }

    await queryRunner.query(
      `CREATE UNIQUE INDEX ${INDICE} ON ventas (documento, tipo_documento)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await this.existeIndice(queryRunner)) {
      await queryRunner.query(`DROP INDEX ${INDICE} ON ventas`);
    }
  }

  private async existeIndice(queryRunner: QueryRunner): Promise<boolean> {
    const resultado = await queryRunner.query(
      `
      SELECT COUNT(*) AS total
      FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'ventas'
        AND INDEX_NAME = ?
    `,
      [INDICE],
    );
    return Number(resultado?.[0]?.total ?? 0) > 0;
  }
}
