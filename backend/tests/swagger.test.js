// La documentación de /api-docs debe cubrir exactamente las rutas que existen en src/routes.
const fs = require('fs');
const path = require('path');
const { swaggerDocument } = require('../src/config/swagger');

const SRC = path.join(__dirname, '..', 'src');

// Lee los montajes de app.js: app.use('/api/xxx', require('./routes/archivo'))
const montajes = () => {
  const app = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
  return [...app.matchAll(/app\.use\(\s*'([^']+)'\s*,\s*require\('\.\/routes\/([^']+)'\)/g)].map(([, base, archivo]) => ({ base, archivo }));
};

// Lee las rutas declaradas en cada archivo: router.get('/x', ...) o router.put(\n '/x', ...)
const rutasDeclaradas = () => {
  const salida = new Set();
  for (const { base, archivo } of montajes()) {
    const codigo = fs.readFileSync(path.join(SRC, 'routes', `${archivo}.js`), 'utf8');
    for (const [, metodo, sub] of codigo.matchAll(/router\.(get|post|put|patch|delete)\(\s*'([^']+)'/g)) {
      const completa = (base + (sub === '/' ? '' : sub)).replace(/:([A-Za-z]+)/g, '{$1}');
      salida.add(`${metodo.toUpperCase()} ${completa}`);
    }
  }
  return salida;
};

const rutasDocumentadas = () => {
  const salida = new Set();
  for (const [ruta, ops] of Object.entries(swaggerDocument.paths)) {
    for (const metodo of Object.keys(ops)) salida.add(`${metodo.toUpperCase()} ${ruta}`);
  }
  return salida;
};

describe('Documentación Swagger', () => {
  test('documenta todas las rutas de la API y ninguna que no exista', () => {
    const declaradas = rutasDeclaradas();
    const documentadas = rutasDocumentadas();
    expect(declaradas.size).toBeGreaterThan(40);
    expect([...declaradas].filter((r) => !documentadas.has(r))).toEqual([]);
    expect([...documentadas].filter((r) => !declaradas.has(r))).toEqual([]);
  });

  test('las referencias a esquemas existen y el servidor es relativo', () => {
    const texto = JSON.stringify(swaggerDocument);
    const usados = [...texto.matchAll(/#\/components\/schemas\/(\w+)/g)].map((m) => m[1]);
    for (const nombre of new Set(usados)) {
      expect(swaggerDocument.components.schemas).toHaveProperty(nombre);
    }
    expect(swaggerDocument.servers[0].url).toBe('/');
  });
});
