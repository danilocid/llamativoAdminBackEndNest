import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Módulo de finanzas: cuentas, categorías y movimientos de dinero.
 *
 * Los índices y llaves foráneas van dentro del CREATE TABLE: así basta el
 * permiso CREATE (el usuario de la base en el hosting no tiene INDEX).
 *
 * Deja sembradas las cuentas BancoEstado, MercadoPago y Efectivo (saldo 0
 * desde hoy, a ajustar desde la app) y las categorías más comunes.
 */
export class CreateFinanceTables1797984000000 implements MigrationInterface {
  name = 'CreateFinanceTables1797984000000';

  private async tableExists(
    queryRunner: QueryRunner,
    table: string,
  ): Promise<boolean> {
    const rows = await queryRunner.query(
      `SELECT COUNT(*) AS total
       FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
      [table],
    );
    return Number(rows?.[0]?.total ?? 0) > 0;
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await this.tableExists(queryRunner, 'cuentas_financieras'))) {
      await queryRunner.query(`
        CREATE TABLE cuentas_financieras (
          id INT NOT NULL AUTO_INCREMENT,
          nombre VARCHAR(100) NOT NULL,
          tipo VARCHAR(20) NOT NULL,
          saldo_inicial INT NOT NULL DEFAULT 0,
          fecha_saldo_inicial DATE NOT NULL,
          activa TINYINT NOT NULL DEFAULT 1,
          observaciones VARCHAR(255) NULL,
          createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          UNIQUE KEY UK_cuentas_financieras_nombre (nombre)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      const accounts: Array<[string, string]> = [
        ['BancoEstado', 'banco'],
        ['MercadoPago', 'billetera'],
        ['Efectivo', 'efectivo'],
      ];
      for (const [name, type] of accounts) {
        await queryRunner.query(
          `INSERT IGNORE INTO cuentas_financieras (nombre, tipo, saldo_inicial, fecha_saldo_inicial)
           VALUES (?, ?, 0, CURDATE())`,
          [name, type],
        );
      }
    }

    if (!(await this.tableExists(queryRunner, 'categorias_movimiento'))) {
      await queryRunner.query(`
        CREATE TABLE categorias_movimiento (
          id INT NOT NULL AUTO_INCREMENT,
          nombre VARCHAR(100) NOT NULL,
          tipo VARCHAR(10) NOT NULL,
          activa TINYINT NOT NULL DEFAULT 1,
          PRIMARY KEY (id),
          UNIQUE KEY UK_categorias_movimiento_nombre_tipo (nombre, tipo)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      const categories: Array<[string, string]> = [
        ['Ventas', 'ingreso'],
        ['Intereses y rentabilidad', 'ingreso'],
        ['Aporte de capital', 'ingreso'],
        ['Otros ingresos', 'ingreso'],
        ['Pago a proveedores', 'egreso'],
        ['Comisiones Mercado Libre', 'egreso'],
        ['Envíos', 'egreso'],
        ['Sueldos y honorarios', 'egreso'],
        ['Arriendo', 'egreso'],
        ['Servicios básicos', 'egreso'],
        ['Impuestos', 'egreso'],
        ['Comisiones bancarias', 'egreso'],
        ['Retiro de socios', 'egreso'],
        ['Otros egresos', 'egreso'],
      ];
      for (const [name, type] of categories) {
        await queryRunner.query(
          `INSERT IGNORE INTO categorias_movimiento (nombre, tipo) VALUES (?, ?)`,
          [name, type],
        );
      }
    }

    if (!(await this.tableExists(queryRunner, 'movimientos_financieros'))) {
      await queryRunner.query(`
        CREATE TABLE movimientos_financieros (
          id INT NOT NULL AUTO_INCREMENT,
          cuenta_id INT NOT NULL,
          cuenta_destino_id INT NULL,
          categoria_id INT NULL,
          fecha DATE NOT NULL,
          tipo VARCHAR(15) NOT NULL,
          monto INT NOT NULL,
          descripcion VARCHAR(255) NULL,
          usuario INT NOT NULL DEFAULT 1,
          createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          KEY IDX_movimientos_financieros_cuenta_fecha (cuenta_id, fecha),
          KEY IDX_movimientos_financieros_destino_fecha (cuenta_destino_id, fecha),
          KEY IDX_movimientos_financieros_fecha (fecha),
          CONSTRAINT FK_movimientos_financieros_cuenta
            FOREIGN KEY (cuenta_id) REFERENCES cuentas_financieras(id),
          CONSTRAINT FK_movimientos_financieros_cuenta_destino
            FOREIGN KEY (cuenta_destino_id) REFERENCES cuentas_financieras(id),
          CONSTRAINT FK_movimientos_financieros_categoria
            FOREIGN KEY (categoria_id) REFERENCES categorias_movimiento(id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of [
      'movimientos_financieros',
      'categorias_movimiento',
      'cuentas_financieras',
    ]) {
      if (await this.tableExists(queryRunner, table)) {
        await queryRunner.query(`DROP TABLE ${table}`);
      }
    }
  }
}
