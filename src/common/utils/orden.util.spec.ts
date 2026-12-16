import { resolverOrden } from './orden.util';

describe('resolverOrden', () => {
  const columnas = ['id', 'descripcion', 'comuna.comuna'] as const;

  it('acepta una columna de la lista blanca', () => {
    expect(resolverOrden('descripcion', 'DESC', columnas)).toEqual({
      columna: 'descripcion',
      sentido: 'DESC',
    });
  });

  it('acepta columnas de una relación incluidas en la lista', () => {
    expect(resolverOrden('comuna.comuna', 'asc', columnas)).toEqual({
      columna: 'comuna.comuna',
      sentido: 'ASC',
    });
  });

  it('ignora una columna fuera de la lista (intento de inyección SQL)', () => {
    expect(resolverOrden('id, (SELECT SLEEP(5))', 'ASC', columnas)).toBeNull();
    expect(resolverOrden('password', 'ASC', columnas)).toBeNull();
  });

  it('sin order no ordena', () => {
    expect(resolverOrden(undefined, 'ASC', columnas)).toBeNull();
    expect(resolverOrden('', 'ASC', columnas)).toBeNull();
  });

  it('un sentido inválido usa el sentido por defecto', () => {
    expect(resolverOrden('id', 'ASC; DROP TABLE x', columnas, 'DESC')).toEqual({
      columna: 'id',
      sentido: 'DESC',
    });
    expect(resolverOrden('id', undefined, columnas)).toEqual({
      columna: 'id',
      sentido: 'ASC',
    });
  });
});
