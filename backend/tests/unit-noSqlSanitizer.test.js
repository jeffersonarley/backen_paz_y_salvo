// Pruebas unitarias del middleware de sanitización NoSQL (T12 / RNF-01 / M-15).
const noSqlSanitizer = require('../src/middlewares/noSqlSanitizer');

describe('noSqlSanitizer', () => {
  test('rechaza claves que empiezan con $ en el body (400)', () => {
    const next = jest.fn();
    noSqlSanitizer(
      { body: { correo_institucional: { $gt: '' } }, query: {}, params: {} },
      {},
      next
    );
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });

  test('rechaza claves con punto en el query (400)', () => {
    const next = jest.fn();
    noSqlSanitizer(
      { body: {}, query: { 'usuario.rol': 'Administrador' }, params: {} },
      {},
      next
    );
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });

  test('rechaza claves $ anidadas dentro de arrays del body (400)', () => {
    const next = jest.fn();
    noSqlSanitizer(
      { body: { bienes: [{ $ne: null }] }, query: {}, params: {} },
      {},
      next
    );
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });

  test('deja pasar claves y valores legítimos', () => {
    const next = jest.fn();
    noSqlSanitizer(
      {
        body: { correo_institucional: 'a@b.co', password: 'Clave123!' },
        query: { rol: 'Supervisor' },
        params: { id: '507f1f77bcf86cd799439011' },
      },
      {},
      next
    );
    expect(next).toHaveBeenCalledWith();
  });
});
