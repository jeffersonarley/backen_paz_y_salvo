// Prueba unitaria del generador de PDF GCCON-F-088 (T10 / RF-14 / M-20).
// No requiere base de datos: se invoca directamente el servicio.
process.env.JWT_SECRET = 'secreto_de_pruebas_unitarias_con_mas_de_32_caracteres';

const { generarPdf } = require('../src/services/pdfService');

// pdfkit escribe el texto del PDF en hexadecimal (<474343...>); se decodifica
// para poder verificar el contenido real generado.
function extraerTexto(buffer) {
  const s = buffer.toString('latin1');
  const re = /<([0-9a-fA-F]+)>/g;
  let out = '';
  let m;
  while ((m = re.exec(s)) !== null) {
    for (let i = 0; i + 1 < m[1].length; i += 2) {
      out += String.fromCharCode(parseInt(m[1].slice(i, i + 2), 16));
    }
  }
  return out;
}

describe('generarPdf (T10)', () => {
  const contrato = {
    numero_contrato: 'CT-PDF-100',
    nombre_contratista: 'Juan Prueba',
    correo_contratista: 'juan@prueba.co',
    estado: 'Finalizado',
    version_formato: 1,
    clasificacion: 'Publica',
    causal_terminacion: 'CESION',
    ciudad: 'San Gil',
    regional: 'Santander',
    identificacion_contratista: '123456789',
    direccion_oficina: 'Calle 1 #2-3',
    dependencia: { nombre_dependencia: 'Gestión Tecnológica' },
  };
  const bienes = [{ descripcion: 'Laptop', codigo_inventario: 'INV-1', cantidad: 1, estado_bien: 'Bueno' }];
  const firmas = [{ area_id: { nombre_dependencia: 'Gestión Tecnológica' }, estado: 'Aprobado', hash_verificacion: 'a'.repeat(64) }];

  test('la fecha de expedición es la del cierre en hora de Colombia, no el inicio del contrato', async () => {
    // 22:00 del 07/12 en Colombia ya es 08/12 en UTC; el inicio del contrato es posterior
    const pdf = await generarPdf({
      contrato: { ...contrato, updatedAt: new Date('2026-12-08T03:00:00Z'), fecha_inicio: new Date('2026-12-21T00:00:00Z') },
      bienes,
      firmas,
    });
    const texto = extraerTexto(pdf);
    const esperada = new Date('2026-12-08T03:00:00Z').toLocaleDateString('es-CO', { timeZone: 'America/Bogota' });
    expect(esperada).toMatch(/^0?7\/12\/2026$/);
    expect(texto).toContain(esperada);
    expect(texto).not.toMatch(/2[01]\/12\/2026/);
  });

  test('el PDF contiene cabecera, código, número de contrato, clasificación y estado', async () => {
    const pdf = await generarPdf({ contrato, bienes, firmas, firma: null });

    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');

    const texto = extraerTexto(pdf);
    expect(texto).toContain('GCCON-F-088');
    expect(texto).toContain('CT-PDF-100');
    expect(texto).toContain('CLASIFICACI');
    expect(texto).toContain('Salvo');
    expect(texto).toContain('SENA');
  });
});

describe('generarPdf: distribución de firmas, QR y sello', () => {
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const paginas = (buffer) => (buffer.toString('latin1').match(/\/Type \/Page\b/g) || []).length;
  const base = {
    numero_contrato: 'CT-PDF-200',
    nombre_contratista: 'Contratista PRUEBA',
    estado: 'Finalizado',
    firma_supervisor: PNG,
    firma_contratista: PNG,
    hash_firma_supervisor: 'a'.repeat(64),
    hash_firma_contratista: 'b'.repeat(64),
    supervisor: { nombre_completo: 'Supervisor PRUEBA' },
  };
  const firmas = [{ area_id: { nombre_dependencia: 'Almacén' }, estado: 'Aprobado', hash_verificacion: 'c'.repeat(64) }];

  test('con firmas y pocos bienes, todo cabe en una sola página', async () => {
    const pdf = await generarPdf({ contrato: base, bienes: [{ descripcion: 'Portátil', codigo_inventario: 'INV-1' }], firmas });
    expect(paginas(pdf)).toBe(1);
    const texto = extraerTexto(pdf);
    expect(texto).toContain('PAZ Y SALVO');
    expect(texto).toContain('VERIFICACIÓN DE AUTENTICIDAD');
  });

  test('con muchos bienes, el sello y el QR pasan completos a la página siguiente', async () => {
    const bienes = Array.from({ length: 40 }, (_, i) => ({ descripcion: `Bien ${i + 1}`, codigo_inventario: `INV-${i + 1}` }));
    const pdf = await generarPdf({ contrato: base, bienes, firmas });
    // Antes el texto del sello se partía en páginas sueltas (4 o más)
    expect(paginas(pdf)).toBe(2);
  });
});
