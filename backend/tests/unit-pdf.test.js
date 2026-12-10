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

  test('la fecha es la del cierre en hora de Colombia, escrita en letras como en el formato', async () => {
    // 22:00 del 07/12 en Colombia ya es 08/12 en UTC; el inicio del contrato es posterior
    const pdf = await generarPdf({
      contrato: { ...contrato, updatedAt: new Date('2026-12-08T03:00:00Z'), fecha_inicio: new Date('2026-12-21T00:00:00Z') },
      bienes,
      firmas,
    });
    const texto = extraerTexto(pdf);
    expect(texto).toContain('Diciembre 7 de 2026');
    expect(texto).not.toContain('Diciembre 8 de 2026');
    expect(texto).not.toMatch(/2[01]\/12\/2026/);
  });

  test('el PDF trae el encabezado del formato, la clasificación y el número del contrato', async () => {
    const pdf = await generarPdf({ contrato, bienes, firmas });

    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');

    const texto = extraerTexto(pdf);
    expect(texto).toContain('GCCON-F-088');
    expect(texto).toContain('ENTREGA DE BIENES E INFORMACIÓN DE EJECUCIÓN CONTRACTUAL POR EL CONTRATISTA');
    expect(texto).toContain('CLASIFICACIÓN DE LA INFORMACIÓN');
    expect(texto).toContain('CT-PDF-100');
    expect(texto).toContain('PAZ Y SALVO');
  });

  test('número SECOP con su fecha, cédula con puntos y oficina del centro', async () => {
    const pdf = await generarPdf({
      contrato: {
        ...contrato,
        numero_secop: 'CO1.PCCNTR.9937174',
        fecha_contrato: new Date('2026-09-11T12:00:00Z'),
        identificacion_contratista: '1005229628',
        direccion_oficina: null,
      },
      bienes,
      firmas,
    });
    const texto = extraerTexto(pdf);
    expect(texto).toContain('CO1.PCCNTR.9937174 del 11/09/2026');
    expect(texto).toContain('1.005.229.628');
    expect(texto).toContain('Centro Agroturístico');
    expect(texto).not.toContain('jurisdicción');
  });

  test('la dirección u oficina que escribe el contratista reemplaza la del centro, aunque sea larga', async () => {
    const corta = extraerTexto(await generarPdf({ contrato: { ...contrato, direccion_oficina: 'Sede Comercial PRUEBA' }, bienes, firmas }));
    expect(corta).toContain('Sede Comercial PRUEBA');
    expect(corta).not.toContain('Centro Agroturístico');

    // 100 caracteres (el máximo): se imprime con letra más pequeña sin romper el formato
    const larga = 'Sede PRUEBA ' + 'Calle Larga 123 '.repeat(6);
    const direccion = larga.slice(0, 100);
    const pdf = await generarPdf({ contrato: { ...contrato, direccion_oficina: direccion }, bienes, firmas });
    expect(extraerTexto(pdf)).toContain('Sede PRUEBA');
    expect((pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length).toBe(
      (await generarPdf({ contrato: { ...contrato, direccion_oficina: null }, bienes, firmas })).toString('latin1').match(/\/Type \/Page\b/g).length
    );
  });
});

describe('generarPdf: filas del formato, firmas, QR y sello', () => {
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
    supervisor: { _id: 's1', nombre_completo: 'Supervisor PRUEBA' },
  };
  const firmas = [{ area_id: { _id: 'd4', nombre_dependencia: 'Almacén' }, estado: 'Aprobado', hash_verificacion: 'c'.repeat(64), firma_imagen: PNG, nombre_firmante: 'Responsable Almacén PRUEBA' }];
  const filas = [
    { id_fila: 1, dependencia: 'GESTIÓN DE TIC', dependencia_id: 'd1', nombres: ['Responsable TIC PRUEBA'], aplica: false },
    { id_fila: 4, dependencia: 'ALMACÉN E INVENTARIOS', dependencia_id: 'd4', nombres: ['Responsable Almacén PRUEBA'], aplica: true },
    { id_fila: 14, dependencia: 'SUPERVISOR DE CONTRATO', dependencia_id: null, nombres: ['Supervisor PRUEBA'], aplica: true },
  ];

  test('cada fila muestra su dependencia, la marca y quién firmó; las que no aplican dicen N/A', async () => {
    const pdf = await generarPdf({ contrato: base, bienes: [{ descripcion: 'Portátil', codigo_inventario: 'INV-1' }], firmas, filas });
    const texto = extraerTexto(pdf);
    expect(texto).toContain('DEPENDENCIA SENA');
    expect(texto).toContain('ALMACÉN E INVENTARIOS');
    expect(texto).toContain('Responsable Almacén PRUEBA');
    expect(texto).toContain('SUPERVISOR DE CONTRATO');
    expect(texto).toContain('Supervisor PRUEBA');
    expect(texto).toContain('N/A');
    expect(texto).toContain('No aplica');
    expect(texto).toContain('Firma del Contratista');
  });

  test('hoja 1 el formato y hoja 2 el anexo con el inventario, los códigos, el QR y el sello', async () => {
    const pdf = await generarPdf({ contrato: base, bienes: [{ descripcion: 'Portátil', codigo_inventario: 'INV-1' }], firmas, filas });
    expect(paginas(pdf)).toBe(2);
    const texto = extraerTexto(pdf);
    expect(texto).toContain('INVENTARIO REGISTRADO POR EL CONTRATISTA');
    expect(texto).toContain('c'.repeat(64));
    expect(texto).toContain('VERIFICACIÓN DE AUTENTICIDAD');
    expect(texto).toContain('PAZ Y SALVO');
  });

  test('con muchos bienes el anexo sigue en otra hoja sin partir el sello', async () => {
    const bienes = Array.from({ length: 40 }, (_, i) => ({ descripcion: `Bien ${i + 1}`, codigo_inventario: `INV-${i + 1}` }));
    const pdf = await generarPdf({ contrato: base, bienes, firmas, filas });
    expect(paginas(pdf)).toBe(3);
    // El QR y el sello salen completos una sola vez
    expect(extraerTexto(pdf).split('VERIFICACIÓN DE AUTENTICIDAD').length - 1).toBe(1);
  });
});

describe('generarPdf: fila de Almacén sin firma', () => {
  test('muestra la instrucción de Miinventario en lugar de firmante y firma', async () => {
    const instruccion = 'Generar reporte de https://miinventario.sena.edu.co/Inicio.aspx y anexar al formato, garantizando que no tiene elementos a su cargo.';
    const pdf = await generarPdf({
      contrato: { numero_contrato: 'CT-PDF-300', nombre_contratista: 'Contratista PRUEBA', estado: 'Finalizado' },
      bienes: [],
      firmas: [],
      filas: [{ id_fila: 4, dependencia: 'ALMACÉN E INVENTARIOS', dependencia_id: 'd4', nombres: ['Responsable Almacén PRUEBA'], aplica: true, sin_firma: true, instruccion }],
    });
    const texto = extraerTexto(pdf);
    expect(texto).toContain('miinventario.sena.edu.co/Inicio.aspx');
    expect(texto).not.toContain('Responsable Almacén PRUEBA');
  });
});

describe('generarPdf: casilla con firma adicional', () => {
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  test('muestra a los dos firmantes en la fila y el código de la firma adicional en el anexo', async () => {
    const pdf = await generarPdf({
      contrato: { numero_contrato: 'CT-PDF-400', nombre_contratista: 'Contratista PRUEBA', estado: 'Finalizado' },
      bienes: [],
      firmas: [{
        area_id: { _id: 'd9', nombre_dependencia: 'Biblioteca' },
        estado: 'Aprobado',
        hash_verificacion: 'a'.repeat(64),
        firma_imagen: PNG,
        nombre_firmante: 'Andrea PRUEBA',
        firmas_adicionales: [{ nombre_firmante: 'Yudith PRUEBA', firma_imagen: PNG, hash_verificacion: 'b'.repeat(64), fecha_firma: new Date('2026-12-09T15:00:00Z') }],
      }],
      filas: [{ id_fila: 9, dependencia: 'BIBLIOTECA', dependencia_id: 'd9', nombres: ['Andrea PRUEBA', 'Yudith PRUEBA'], aplica: true }],
    });
    const texto = extraerTexto(pdf);
    expect(texto).toContain('Andrea PRUEBA / Yudith PRUEBA');
    expect(texto).toContain('Firma adicional');
    expect(texto).toContain('b'.repeat(64));
  });
});
