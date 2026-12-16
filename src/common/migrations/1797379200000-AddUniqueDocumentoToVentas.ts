import { MigrationInterface, QueryRunner } from 'typeorm';

const INDICE = 'UQ_ventas_documento_tipo';

const SQL_CREAR_INDICE = `CREATE UNIQUE INDEX ${INDICE} ON ventas (documento, tipo_documento)`;

/** ER_TABLEACCESS_DENIED_ERROR: el usuario de la app no tiene el permiso INDEX */
const SIN_PERMISO_INDEX = 1142;

/**
 * Impide registrar dos ventas con el mismo número y tipo de documento (antes
 * solo lo validaba la aplicación, con una consulta previa que no evita una
 * carrera entre dos peticiones).
 *
 * Si ya hay duplicados en la tabla no se crea el índice (la migración no falla
 * y la app arranca igual): se informa por consola para revisarlos a mano.
 *
 * Lo mismo si el usuario de la base no tiene el permiso INDEX (pasa en el
 * hosting compartido): se avisa en el log con el SQL para crearlo desde
 * phpMyAdmin. Mientras tanto la app sigue validando el duplicado por consulta.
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

    try {
      await queryRunner.query(SQL_CREAR_INDICE);
    } catch (error: unknown) {
      if ((error as { errno?: number })?.errno !== SIN_PERMISO_INDEX) {
        throw error;
      }
      console.warn(
        `[${this.name}] No se creó ${INDICE}: el usuario de la base no tiene el permiso INDEX. Crearlo desde phpMyAdmin con: ${SQL_CREAR_INDICE};`,
      );
    }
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
