import { QueryRunner } from 'typeorm';
import { AddUniqueDocumentoToVentas1797379200000 } from './1797379200000-AddUniqueDocumentoToVentas';

describe('AddUniqueDocumentoToVentas1797379200000', () => {
  const migracion = new AddUniqueDocumentoToVentas1797379200000();

  /** queryRunner que responde: índice inexistente, sin duplicados y luego `alCrear` */
  const queryRunnerCon = (alCrear: () => Promise<unknown>) => {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('information_schema.STATISTICS')) return [{ total: 0 }];
      if (sql.includes('HAVING COUNT(*) > 1')) return [];
      return alCrear();
    });
    return { query } as unknown as QueryRunner & { query: jest.Mock };
  };

  beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it('crea el índice único', async () => {
    const qr = queryRunnerCon(async () => undefined);

    await migracion.up(qr);

    expect(qr.query).toHaveBeenLastCalledWith(
      expect.stringContaining('CREATE UNIQUE INDEX UQ_ventas_documento_tipo'),
    );
  });

  it('sin permiso INDEX no falla: avisa con el SQL para phpMyAdmin', async () => {
    const qr = queryRunnerCon(async () => {
      throw Object.assign(new Error('INDEX command denied'), { errno: 1142 });
    });

    await expect(migracion.up(qr)).resolves.toBeUndefined();
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining('CREATE UNIQUE INDEX UQ_ventas_documento_tipo'),
    );
  });

  it('otros errores al crear el índice sí fallan', async () => {
    const qr = queryRunnerCon(async () => {
      throw Object.assign(new Error('Lock wait timeout'), { errno: 1205 });
    });

    await expect(migracion.up(qr)).rejects.toThrow('Lock wait timeout');
  });
});
