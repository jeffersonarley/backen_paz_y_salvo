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
