const path = require('path');
const fs = require('fs');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const {
  OFICINA_EJECUCION, REGIONAL, documentoConPuntos, fechaLarga, fechaDMY, numeroYFechaContrato
} = require('../utils/datosFormato');

// PDF del paz y salvo GCCON-F-088 con la misma cuadrícula del formato oficial (hoja 1) y un anexo
// de verificación (hoja 2: inventario registrado, firmas con su código y QR). Es el que se adjunta
// al correo final y el que se descarga desde la solicitud.

// Causales de terminación en el orden del formato
const CAUSALES = [
  ['LIQUIDACION_MUTUO_ACUERDO', 'LIQUIDACIÓN POR MUTUO ACUERDO'],
  ['CESION', 'CESIÓN'],
  ['LIQUIDACION_ANTICIPADA', 'LIQUIDACIÓN ANTICIPADA POR MUTUO ACUERDO'],
  ['TERMINACION_UNILATERAL', 'TERMINACIÓN UNILATERAL'],
];
const CLASIFICACIONES = [
  ['Publica', 'Pública'],
  ['Publica Clasificada', 'Pública Clasificada'],
  ['Publica Reservada', 'Pública Reservada'],
];

const RUTA_LOGO = path.join(__dirname, '..', 'assets', 'logo-sena.png');
let logo = null;
try {
  logo = fs.readFileSync(RUTA_LOGO);
} catch {
  logo = null; // sin logo el formato se genera igual
}

// Imagen de firma guardada en base64 (con o sin prefijo data:) -> Buffer; null si no hay o no es válida
function decodificarImagen(base64) {
  if (!base64 || typeof base64 !== 'string') return null;
  try {
    const limpio = base64.replace(/^data:image\/(png|jpe?g);base64,/i, '').replace(/\s/g, '');
    const buffer = Buffer.from(limpio, 'base64');
    return buffer.length > 0 ? buffer : null;
  } catch {
    return null;
  }
}

const idDe = (valor) => (valor && (valor._id || valor)) ? String(valor._id || valor) : '';

// Filas del formato cuando no se recibe la plantilla: una por cada área con casilla y la del supervisor
function filasDesdeFirmas(firmas, contrato) {
  const filas = (firmas || []).map((f, i) => ({
    id_fila: i + 1,
    dependencia: (f.area_id?.nombre_dependencia || f.nombre_area || 'Dependencia').toUpperCase(),
    dependencia_id: f.area_id?._id || f.area_id || null,
    nombres: f.nombre_firmante ? [f.nombre_firmante] : [],
    aplica: true,
  }));
  filas.push({
    id_fila: 14,
    dependencia: 'SUPERVISOR DE CONTRATO',
    dependencia_id: null,
    nombres: contrato.supervisor?.nombre_completo ? [contrato.supervisor.nombre_completo] : [],
    aplica: true,
  });
  return filas;
}

// Genera el PDF EN MEMORIA y devuelve un Buffer (en Vercel el disco es de solo lectura).
//   contrato: solicitud (con dependencia, supervisor y firmante_supervisor poblados si se tienen)
//   bienes:   inventario registrado
//   firmas:   casillas de las áreas (TrazabilidadFirma con area_id poblado y '+firma_imagen')
//   filas:    filas de la plantilla del contrato (plantillaService.obtenerPlantillaContrato)
const generarPdf = async ({ contrato, bienes = [], firmas = [], filas = null }) => {
  const doc = new PDFDocument({ size: 'LETTER', margin: 28, compress: false });
  const partes = [];
  const bufferFinal = new Promise((resolve, reject) => {
    doc.on('data', (parte) => partes.push(parte));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
  });

  const M = doc.page.margins.left;
  const W = doc.page.width - M * 2;
  const limite = () => doc.page.height - doc.page.margins.bottom;
  const version = contrato.version_formato || 1;
  const finalizado = contrato.estado === 'Finalizado';
  doc.lineWidth(0.6).strokeColor('#000000').fillColor('#000000');

  // Celda con borde y texto centrado verticalmente
  const celda = (x, y, w, h, texto = '', o = {}) => {
    if (o.fondo) doc.save().rect(x, y, w, h).fill(o.fondo).restore();
    doc.rect(x, y, w, h).stroke();
    if (texto === '' || texto === null || texto === undefined) return;
    const fuente = o.negrita ? 'Helvetica-Bold' : 'Helvetica';
    const tam = o.tam || 7;
    const ancho = w - 6;
    doc.font(fuente).fontSize(tam);
    const alto = doc.heightOfString(String(texto), { width: ancho });
    doc.fillColor(o.color || '#000000')
      .text(String(texto), x + 3, y + Math.max(1, (h - alto) / 2), { width: ancho, align: o.alinear || 'left' });
    doc.fillColor('#000000');
  };
  const barra = (y, texto, negra) => {
    celda(M, y, W, 14, texto, { negrita: true, tam: 8, alinear: 'center', fondo: negra ? '#000000' : null, color: negra ? '#FFFFFF' : '#000000' });
    return y + 14;
  };

  // ---------------------------------------------------------------------------
  // HOJA 1: el formato
  // ---------------------------------------------------------------------------
  let y = M;
  // Encabezado: logo | versión y código
  const anchoCodigo = 90;
  celda(M, y, W - anchoCodigo, 50);
  if (logo) {
    try {
      doc.image(logo, M + (W - anchoCodigo) / 2 - 20, y + 5, { fit: [40, 40] });
    } catch {
      /* logo opcional */
    }
  } else {
    celda(M, y, W - anchoCodigo, 50, 'SENA', { negrita: true, tam: 14, alinear: 'center' });
  }
  celda(M + W - anchoCodigo, y, anchoCodigo, 20, `Versión: ${version}`, { tam: 7, alinear: 'center' });
  celda(M + W - anchoCodigo, y + 20, anchoCodigo, 30, 'Código:\nGCCON-F-088', { tam: 7, alinear: 'center' });
  y += 50;
  y = barra(y, 'PROCESO', true);
  y = barra(y, 'GESTIÓN CONTRACTUAL', false);
  y = barra(y, 'NOMBRE DEL FORMATO', true);
  y = barra(y, 'ENTREGA DE BIENES E INFORMACIÓN DE EJECUCIÓN CONTRACTUAL POR EL CONTRATISTA', false);
  y = barra(y, 'CLASIFICACIÓN DE LA INFORMACIÓN', true);

  // Clasificación: tres opciones con su casilla
  const clasificacion = contrato.clasificacion || 'Publica';
  const anchosClasif = [150, 40, 150, 40, 136, 40];
  let x = M;
  CLASIFICACIONES.forEach(([valor, etiqueta], i) => {
    celda(x, y, anchosClasif[i * 2], 14, etiqueta, { negrita: true, tam: 8, alinear: 'center' });
    x += anchosClasif[i * 2];
    celda(x, y, anchosClasif[i * 2 + 1], 14, clasificacion === valor ? 'X' : '', { negrita: true, tam: 8, alinear: 'center' });
    x += anchosClasif[i * 2 + 1];
  });
  y += 18;

  // Datos del contratista y del contrato
  const anchoIdent = 110;
  celda(M, y, W - anchoIdent, 14, `NOMBRES Y APELLIDOS DEL CONTRATISTA:  ${contrato.nombre_contratista || ''}`, { negrita: true });
  celda(M + W - anchoIdent, y, anchoIdent, 14, 'IDENTIFICACIÓN', { negrita: true, alinear: 'center' });
  y += 14;
  const fila2 = [
    [50, 'CIUDAD', true], [96, contrato.ciudad || 'San Gil', false],
    [46, 'FECHA', true], [120, fechaLarga(contrato.updatedAt || new Date()), false],
    [56, 'REGIONAL', true], [78, contrato.regional || REGIONAL, false],
    [anchoIdent, documentoConPuntos(contrato.identificacion_contratista), false],
  ];
  x = M;
  fila2.forEach(([ancho, texto, negrita], i) => {
    celda(x, y, ancho, 14, texto, { negrita, alinear: negrita ? 'left' : i === fila2.length - 1 ? 'right' : 'center' });
    x += ancho;
  });
  y += 14;
  celda(M, y, 230, 14, 'DIRECCIÓN U OFICINA DONDE SE EJECUTÓ EL CONTRATO:', { negrita: true });
  // La dirección la escribe el contratista (máx. 100 caracteres): si no cabe en la línea, letra más pequeña
  const direccion = contrato.direccion_oficina || OFICINA_EJECUCION;
  let tamDireccion = 7;
  doc.font('Helvetica');
  while (tamDireccion > 5 && doc.fontSize(tamDireccion).widthOfString(direccion) > W - 230 - 6) tamDireccion -= 0.5;
  celda(M + 230, y, W - 230, 14, direccion, { alinear: 'center', tam: tamDireccion });
  y += 14;
  celda(M, y, 150, 16, 'NÚMERO Y FECHA DE CONTRATO:', { negrita: true });
  celda(M + 150, y, W - 150, 16, numeroYFechaContrato(contrato), { tam: 9 });
  y += 16;

  // Causal de terminación
  celda(M, y, W, 20, 'CAUSAL DE TERMINACIÓN DEL CONTRATO', { negrita: true, tam: 10, alinear: 'center' });
  y += 20;
  const causal = contrato.causal_terminacion || 'LIQUIDACION_MUTUO_ACUERDO';
  const anchosCausal = [120, 36, 100, 36, 130, 36, 62, 36];
  celda(M, y, W, 32);
  x = M;
  CAUSALES.forEach(([valor, etiqueta], i) => {
    const anchoEtiqueta = anchosCausal[i * 2];
    const anchoCasilla = anchosCausal[i * 2 + 1];
    doc.font('Helvetica-Bold').fontSize(6.5);
    const alto = doc.heightOfString(etiqueta, { width: anchoEtiqueta - 6 });
    doc.text(etiqueta, x + 3, y + (32 - alto) / 2, { width: anchoEtiqueta - 6, align: 'center' });
    const lado = 20;
    const cx = x + anchoEtiqueta + (anchoCasilla - lado) / 2;
    doc.rect(cx, y + 6, lado, lado).stroke();
    if (causal === valor) {
      doc.font('Helvetica-Bold').fontSize(12).text('X', cx, y + 10, { width: lado, align: 'center' });
    }
    x += anchoEtiqueta + anchoCasilla;
  });
  y += 32;

  // Tabla de dependencias
  const colDep = 150;
  const colMarca = 40;
  const colNombre = (W - colDep - colMarca) / 2;
  const colFirma = colNombre;
  const encabezadoTabla = () => {
    celda(M, y, colDep, 26, 'DEPENDENCIA SENA', { negrita: true, alinear: 'center' });
    celda(M + colDep, y, colMarca, 26, 'Marcar con x', { negrita: true, tam: 6.5, alinear: 'center' });
    celda(M + colDep + colMarca, y, colNombre + colFirma, 14, 'RESPONSABLES', { negrita: true, alinear: 'center' });
    celda(M + colDep + colMarca, y + 14, colNombre, 12, 'NOMBRES Y APELLIDOS', { negrita: true, tam: 6.5, alinear: 'center' });
    celda(M + colDep + colMarca + colNombre, y + 14, colFirma, 12, 'FIRMA', { negrita: true, tam: 6.5, alinear: 'center' });
    y += 26;
  };
  encabezadoTabla();

  // Firma de cada casilla aprobada, por dependencia
  const firmaPorArea = new Map();
  (firmas || []).forEach((f) => {
    if (f.estado === 'Aprobado') firmaPorArea.set(idDe(f.area_id), f);
  });

  const filasFormato = Array.isArray(filas) && filas.length ? filas : filasDesdeFirmas(firmas, contrato);
  for (const fila of filasFormato) {
    const aplica = fila.aplica !== false;
    const esSupervision = Number(fila.id_fila) === 14;
    const dependencia = String(fila.dependencia || fila.dependencia_nombre || '').replace(/<br\s*\/?>/gi, '\n');
    let nombres = (Array.isArray(fila.nombres) ? fila.nombres : [fila.nombres]).filter(Boolean).join(' / ');
    let imagen = null;
    let imagenesExtra = [];
    let nota = '';
    if (esSupervision) {
      // Fila 14: la firma con que el supervisor (o su apoyo) aprobó la solicitud
      imagen = decodificarImagen(contrato.firma_supervisor);
      const firmante = contrato.firmante_supervisor;
      const supervisorId = idDe(contrato.supervisor);
      if (firmante?.nombre_completo && idDe(firmante) !== supervisorId) {
        nombres = firmante.nombre_completo;
        nota = `Apoyo de supervisión de ${contrato.supervisor?.nombre_completo || 'el coordinador'}`;
      } else if (contrato.supervisor?.nombre_completo) {
        nombres = contrato.supervisor.nombre_completo;
      }
    } else if (aplica) {
      const firma = firmaPorArea.get(idDe(fila.dependencia_id));
      if (firma) {
        imagen = decodificarImagen(firma.firma_imagen);
        if (firma.nombre_firmante) nombres = firma.nombre_firmante;
        if (firma.nombre_en_nombre_de) nota = `En nombre de ${firma.nombre_en_nombre_de}`;
        // Firmas opcionales de otros responsables de la misma dependencia
        const adicionales = firma.firmas_adicionales || [];
        if (adicionales.length) {
          nombres = [nombres, ...adicionales.map((a) => a.nombre_firmante).filter(Boolean)].join(' / ');
          imagenesExtra = adicionales.map((a) => decodificarImagen(a.firma_imagen)).filter(Boolean);
        }
      }
    }
    if (!aplica) nombres = 'No aplica';

    doc.font('Helvetica').fontSize(6.5);
    const altoDep = doc.heightOfString(dependencia, { width: colDep - 6 });
    // Fila sin casilla de firma (Almacén): la instrucción ocupa nombres y firma, como en el formato oficial
    if (aplica && fila.sin_firma && fila.instruccion) {
      doc.font('Helvetica-Bold').fontSize(7);
      const altoInstr = doc.heightOfString(fila.instruccion, { width: colNombre + colFirma - 8 });
      const hInstr = Math.max(22, altoDep + 6, altoInstr + 8);
      if (y + hInstr > limite()) {
        doc.addPage();
        y = M;
        encabezadoTabla();
      }
      celda(M, y, colDep, hInstr, dependencia, { tam: 6.5 });
      celda(M + colDep, y, colMarca, hInstr, 'X', { tam: 8, alinear: 'center' });
      celda(M + colDep + colMarca, y, colNombre + colFirma, hInstr, fila.instruccion, { negrita: true, tam: 7, alinear: 'center' });
      y += hInstr;
      continue;
    }
    doc.font('Helvetica-Bold').fontSize(7.5);
    const altoNombre = doc.heightOfString(nombres || ' ', { width: colNombre - 6 }) + (nota ? 9 : 0);
    const h = Math.max(22, altoDep + 6, altoNombre + 6);
    if (y + h > limite()) {
      doc.addPage();
      y = M;
      encabezadoTabla();
    }
    celda(M, y, colDep, h, dependencia, { tam: 6.5 });
    celda(M + colDep, y, colMarca, h, aplica ? 'X' : 'N/A', { tam: aplica ? 8 : 6.5, alinear: 'center' });
    celda(M + colDep + colMarca, y, colNombre, h);
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor(aplica ? '#000000' : '#777777');
    const yNombre = y + (h - altoNombre) / 2;
    doc.text(nombres || '', M + colDep + colMarca + 3, yNombre, { width: colNombre - 6 });
    if (nota) {
      doc.font('Helvetica-Oblique').fontSize(6).fillColor('#444444')
        .text(nota, M + colDep + colMarca + 3, yNombre + altoNombre - 8, { width: colNombre - 6 });
    }
    doc.fillColor('#000000');
    celda(M + colDep + colMarca + colNombre, y, colFirma, h);
    // Varias firmas en la misma casilla: se reparten el ancho de la celda
    const imagenes = [imagen, ...imagenesExtra].filter(Boolean);
    const anchoCada = (colFirma - 8) / Math.max(1, imagenes.length);
    imagenes.forEach((img, i) => {
      try {
        doc.image(img, M + colDep + colMarca + colNombre + 4 + i * anchoCada, y + 3, { fit: [anchoCada - 2, h - 6], align: 'center', valign: 'center' });
      } catch {
        /* una imagen dañada no detiene el documento */
      }
    });
    y += h;
  }

  // Elementos faltantes y otros
  if (y + 50 + 70 > limite()) {
    doc.addPage();
    y = M;
  }
  celda(M, y, W, 50);
  doc.font('Helvetica').fontSize(6.5)
    .text('ELEMENTOS FALTANTES U OBLIGACIONES PENDIENTES (Relacionar con su respectivo valor)', M + 3, y + 5, { width: W - 6 });
  if (contrato.valor_obligaciones_pendientes) {
    doc.font('Helvetica').fontSize(8).text(String(contrato.valor_obligaciones_pendientes), M + 3, y + 16, { width: W - 6 });
  }
  doc.font('Helvetica').fontSize(6.5).text('OTROS :', M + 3, y + 36);
  doc.moveTo(M + 40, y + 43).lineTo(M + W - 10, y + 43).stroke();
  y += 50;

  // Firma del contratista
  celda(M, y, W, 70);
  const imagenContratista = decodificarImagen(contrato.firma_contratista);
  const xFirma = M + W - 190;
  if (imagenContratista) {
    try {
      doc.image(imagenContratista, xFirma + 20, y + 4, { fit: [140, 44], align: 'center', valign: 'bottom' });
    } catch {
      /* firma opcional */
    }
  }
  doc.moveTo(xFirma, y + 52).lineTo(xFirma + 180, y + 52).stroke();
  doc.font('Helvetica').fontSize(7).text('Firma del Contratista', xFirma, y + 56, { width: 180, align: 'center' });
  y += 70;

  // ---------------------------------------------------------------------------
  // HOJA 2: anexo de verificación
  // ---------------------------------------------------------------------------
  doc.addPage();
  y = M;
  const asegurar = (alto) => {
    if (y + alto > limite()) {
      doc.addPage();
      y = M;
    }
  };
  doc.font('Helvetica-Bold').fontSize(11)
    .text('ANEXO — VERIFICACIÓN DEL PAZ Y SALVO GCCON-F-088', M, y, { width: W, align: 'center' });
  y += 18;
  doc.font('Helvetica').fontSize(8)
    .text(`Contratista: ${contrato.nombre_contratista || ''}  ·  Identificación: ${documentoConPuntos(contrato.identificacion_contratista)}  ·  Contrato: ${numeroYFechaContrato(contrato)}${contrato.numero_secop ? `  ·  Consecutivo interno: ${contrato.numero_contrato || ''}` : ''}`, M, y, { width: W, align: 'center' });
  y = doc.y + 10;

  // Inventario registrado por el contratista
  doc.font('Helvetica-Bold').fontSize(9).text('INVENTARIO REGISTRADO POR EL CONTRATISTA', M, y);
  y = doc.y + 3;
  const colsBienes = [24, W - 24 - 120 - 50 - 60, 120, 50, 60];
  const filaBien = (valores, negrita) => {
    asegurar(14);
    let xb = M;
    valores.forEach((v, i) => {
      celda(xb, y, colsBienes[i], 14, v, { negrita, tam: 7, alinear: i === 1 ? 'left' : 'center' });
      xb += colsBienes[i];
    });
    y += 14;
  };
  filaBien(['#', 'Descripción', 'Código de inventario', 'Cantidad', 'Estado'], true);
  if (!bienes.length) filaBien(['', 'Sin bienes registrados', '', '', ''], false);
  bienes.forEach((b, i) => filaBien([
    String(i + 1),
    String(b.descripcion || 'Sin descripción').slice(0, 90),
    String(b.codigo_inventario || ''),
    String(b.cantidad ?? 1),
    b.estado_bien || 'Bueno',
  ], false));
  y += 10;

  // Firmas registradas con su código de verificación
  asegurar(30);
  doc.font('Helvetica-Bold').fontSize(9).text('FIRMAS REGISTRADAS Y CÓDIGOS DE VERIFICACIÓN', M, y);
  y = doc.y + 3;
  const lineaFirma = (texto) => {
    doc.font('Helvetica').fontSize(7);
    const alto = doc.heightOfString(texto, { width: W });
    asegurar(alto + 3);
    doc.text(texto, M, y, { width: W });
    y += alto + 3;
  };
  if (contrato.hash_firma_supervisor) {
    lineaFirma(`Supervisor del contrato — ${contrato.firmante_supervisor?.nombre_completo || contrato.supervisor?.nombre_completo || ''} — Código: ${contrato.hash_firma_supervisor}`);
  }
  (firmas || []).forEach((f) => {
    const area = f.area_id?.nombre_dependencia || f.nombre_area || 'Dependencia';
    const quien = f.nombre_firmante ? ` — ${f.nombre_firmante}` : '';
    const enNombre = f.nombre_en_nombre_de ? ` (en nombre de ${f.nombre_en_nombre_de})` : '';
    const fecha = f.fecha_firma ? ` — ${fechaDMY(f.fecha_firma)}` : '';
    const codigo = f.hash_verificacion ? ` — Código: ${f.hash_verificacion}` : '';
    lineaFirma(`${area} — ${f.estado || 'Pendiente'}${quien}${enNombre}${fecha}${codigo}`);
    (f.firmas_adicionales || []).forEach((a) => {
      const fechaA = a.fecha_firma ? ` — ${fechaDMY(a.fecha_firma)}` : '';
      lineaFirma(`${area} — Firma adicional — ${a.nombre_firmante || ''}${fechaA} — Código: ${a.hash_verificacion}`);
    });
  });
  if (contrato.hash_firma_contratista) {
    lineaFirma(`Contratista — ${contrato.nombre_contratista || ''} — Código: ${contrato.hash_firma_contratista}`);
  }
  y += 8;

  // QR de verificación y sello
  const hashFirma = (firmas || []).find((f) => f.hash_verificacion)?.hash_verificacion
    || contrato.hash_firma_contratista
    || null;
  let qrPng = null;
  let qrTexto = '';
  if (hashFirma) {
    const base = (process.env.APP_URL || process.env.FRONTEND_URL || '').split(',')[0].trim().replace(/\/+$/, '');
    qrTexto = `${base}/api/firmas/verificar/${hashFirma}`;
    try {
      qrPng = await QRCode.toBuffer(qrTexto, { type: 'png', width: 160, margin: 1 });
    } catch {
      qrPng = null; // QR opcional
    }
  }
  const altoCierre = qrPng ? 125 : 70;
  asegurar(altoCierre);
  if (qrPng) {
    doc.font('Helvetica-Bold').fontSize(8).text('VERIFICACIÓN DE AUTENTICIDAD:', M, y, { width: 300 });
    doc.image(qrPng, M, y + 12, { fit: [85, 85] });
    doc.font('Helvetica').fontSize(6.5).fillColor('#444444').text(qrTexto, M, y + 100, { width: W - 170 });
    doc.fillColor('#000000');
  }
  const xSello = M + W - 150;
  const ySello = y + (qrPng ? 20 : 0);
  doc.roundedRect(xSello, ySello, 150, 60, 6).lineWidth(2).strokeColor('#0a7d33').stroke();
  doc.font('Helvetica-Bold').fontSize(12).fillColor('#0a7d33')
    .text('PAZ Y SALVO', xSello, ySello + 8, { width: 150, align: 'center' });
  doc.font('Helvetica').fontSize(9)
    .text(finalizado ? 'CONTRACTUAL' : 'BORRADOR / EN TRÁMITE', xSello, ySello + 28, { width: 150, align: 'center' });
  doc.font('Helvetica').fontSize(8).text('GCCON-F-088', xSello, ySello + 44, { width: 150, align: 'center' });
  doc.fillColor('#000000').strokeColor('#000000').lineWidth(0.6);

  doc.end();
  return bufferFinal;
};

module.exports = { generarPdf };
