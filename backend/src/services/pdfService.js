const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');

// Texto legible de cada causal de terminación del formato GCCON-F-088
const CAUSALES_TEXTO = {
  LIQUIDACION_MUTUO_ACUERDO: 'Liquidación por Mutuo Acuerdo',
  CESION: 'Cesión',
  LIQUIDACION_ANTICIPADA: 'Liquidación Anticipada por Mutuo Acuerdo',
  TERMINACION_UNILATERAL: 'Terminación Unilateral',
};

// Decodifica la firma del contratista (PNG base64) a un Buffer utilizable por pdfkit.
// Devuelve null si no hay firma o si el dato no es válido.
function decodificarFirmaContratista(base64) {
  if (!base64 || typeof base64 !== 'string') return null;
  try {
    const limpio = base64.replace(/^data:image\/(png|jpe?g);base64,/i, '').replace(/\s/g, '');
    const buffer = Buffer.from(limpio, 'base64');
    return buffer.length > 0 ? buffer : null;
  } catch {
    return null;
  }
}

// Genera el PDF oficial GCCON-F-088 EN MEMORIA y devuelve un Buffer.
// (No se escribe en disco: en Vercel/serverless el sistema de archivos es de solo lectura.)
// `firma` es un Buffer de imagen (PNG/JPEG) del responsable de área, o null.
const generarPdf = async ({ contrato, bienes = [], firmas = [], firma = null }) => {
  const doc = new PDFDocument({ size: 'LETTER', margin: 45, compress: false });

  const partes = [];
  const bufferFinal = new Promise((resolve, reject) => {
    doc.on('data', (parte) => partes.push(parte));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
  });

  const anchoUtil = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const nombreDependencia = contrato.dependencia?.nombre_dependencia || contrato.dependencia || 'N/A';
  const clasificacion = contrato.clasificacion || 'Publica';
  const causal = contrato.causal_terminacion || 'LIQUIDACION_MUTUO_ACUERDO';
  const version = contrato.version_formato || 1;
  const fechaExpedicion = contrato.fecha_inicio
    ? new Date(contrato.fecha_inicio).toLocaleDateString('es-CO')
    : new Date().toLocaleDateString('es-CO');

  // ---------------------------------------------------------------------------
  // Cabecera oficial SENA
  // ---------------------------------------------------------------------------
  doc.font('Helvetica-Bold').fontSize(13).fillColor('#000000')
    .text('SERVICIO NACIONAL DE APRENDIZAJE - SENA', { align: 'center' });
  doc.font('Helvetica').fontSize(8)
    .text('Sistema de Gestión de la Calidad', { align: 'center' });
  doc.moveDown(0.4);

  doc.font('Helvetica-Bold').fontSize(9).text('PROCESO: GESTIÓN CONTRACTUAL', { align: 'center' });
  doc.font('Helvetica').fontSize(9)
    .text('NOMBRE DEL FORMATO: ENTREGA DE BIENES E INFORMACIÓN DE EJECUCIÓN CONTRACTUAL POR EL CONTRATISTA', { align: 'center' });
  doc.moveDown(0.4);
  doc.font('Helvetica-Bold').fontSize(10)
    .text(`Código: GCCON-F-088    Versión: ${version}`, { align: 'right' });
  doc.moveDown(0.3);

  doc.moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).stroke();
  doc.moveDown(0.5);

  // ---------------------------------------------------------------------------
  // Tabla de clasificación de la información
  // ---------------------------------------------------------------------------
  doc.font('Helvetica-Bold').fontSize(9).text('CLASIFICACIÓN DE LA INFORMACIÓN');
  const clasificaciones = ['Publica', 'Publica Clasificada', 'Publica Reservada'];
  const colW = anchoUtil / clasificaciones.length;
  const yClasif = doc.y + 2;
  clasificaciones.forEach((c, i) => {
    const x = doc.page.margins.left + i * colW;
    doc.rect(x, yClasif, colW, 22).stroke();
    const marcada = clasificacion === c || (!clasificacion && c === 'Publica');
    doc.font('Helvetica').fontSize(8).fillColor('#000000')
      .text(`${marcada ? '[X]' : '[ ]'} ${c}`, x + 4, yClasif + 7, { width: colW - 8 });
  });
  doc.y = yClasif + 28;
  doc.moveDown(0.5);

  // ---------------------------------------------------------------------------
  // Datos del contratista y del contrato
  // ---------------------------------------------------------------------------
  doc.font('Helvetica-Bold').fontSize(9).text('NOMBRES Y APELLIDOS DEL CONTRATISTA:');
  doc.font('Helvetica').fontSize(10).text(contrato.nombre_contratista || 'N/A');
  doc.moveDown(0.3);

  doc.font('Helvetica-Bold').fontSize(9).text('IDENTIFICACIÓN:');
  doc.font('Helvetica').fontSize(10).text(contrato.identificacion_contratista || 'N/A');
  doc.moveDown(0.3);

  doc.font('Helvetica-Bold').fontSize(9).text('CIUDAD:');
  doc.font('Helvetica').fontSize(10).text(contrato.ciudad || 'San Gil');
  doc.moveDown(0.3);

  doc.font('Helvetica-Bold').fontSize(9).text('REGIONAL:');
  doc.font('Helvetica').fontSize(10).text(contrato.regional || 'Santander');
  doc.moveDown(0.3);

  doc.font('Helvetica-Bold').fontSize(9).text('FECHA DE EXPEDICIÓN:');
  doc.font('Helvetica').fontSize(10).text(fechaExpedicion);
  doc.moveDown(0.3);

  doc.font('Helvetica-Bold').fontSize(9).text('DIRECCIÓN U OFICINA DONDE SE EJECUTÓ EL CONTRATO:');
  doc.font('Helvetica').fontSize(10).text(contrato.direccion_oficina || 'N/A');
  doc.moveDown(0.3);

  doc.font('Helvetica-Bold').fontSize(9).text('NÚMERO DE CONTRATO:');
  doc.font('Helvetica').fontSize(10).text(contrato.numero_contrato || 'N/A');
  doc.moveDown(0.3);

  doc.font('Helvetica-Bold').fontSize(9).text('DEPENDENCIA:');
  doc.font('Helvetica').fontSize(10).text(nombreDependencia);
  doc.moveDown(0.3);

  doc.font('Helvetica-Bold').fontSize(9).text('ESTADO:');
  doc.font('Helvetica').fontSize(10).text(contrato.estado === 'Finalizado' ? 'Paz y Salvo' : contrato.estado);
  doc.moveDown(0.5);

  // ---------------------------------------------------------------------------
  // Causal de terminación
  // ---------------------------------------------------------------------------
  doc.font('Helvetica-Bold').fontSize(9).text('CAUSAL DE TERMINACIÓN DEL CONTRATO:');
  doc.font('Helvetica').fontSize(10).text(CAUSALES_TEXTO[causal] || causal);
  doc.moveDown(0.5);

  // ---------------------------------------------------------------------------
  // Inventario de bienes
  // ---------------------------------------------------------------------------
  doc.font('Helvetica-Bold').fontSize(9).text('INVENTARIO DE BIENES:');
  bienes.forEach((b, i) => {
    doc.font('Helvetica').fontSize(9)
      .text(`${i + 1}. ${b.descripcion || 'Sin descripción'} — ${b.codigo_inventario || 'N/A'} — Cantidad: ${b.cantidad ?? 1} — Estado: ${b.estado_bien || 'Bueno'}`);
  });
  doc.moveDown(0.5);

  // ---------------------------------------------------------------------------
  // Firmas de verificación por área (con hash)
  // ---------------------------------------------------------------------------
  doc.font('Helvetica-Bold').fontSize(9).text('FIRMAS DE VERIFICACIÓN POR ÁREA:');
  if (firmas.length === 0) {
    doc.font('Helvetica').fontSize(9).text('Sin firmas registradas.');
  }
  firmas.forEach((f) => {
    const nombreArea = f.area_id?.nombre_dependencia || f.area_id || 'N/A';
    doc.font('Helvetica').fontSize(9)
      .text(`Área: ${nombreArea} — Estado: ${f.estado || 'Pendiente'} — Hash: ${f.hash_verificacion || 'N/A'}`);
  });
  doc.moveDown(0.5);

  // ---------------------------------------------------------------------------
  // Firma del supervisor del contrato (fila 14, al aprobar)
  // ---------------------------------------------------------------------------
  const firmaSupervisor = decodificarFirmaContratista(contrato.firma_supervisor);
  if (firmaSupervisor) {
    // Si firmó el apoyo de supervisión en nombre del coordinador, se indica quién firmó
    const firmante = contrato.firmante_supervisor;
    const firmoApoyo = firmante?.nombre_completo
        && String(firmante._id) !== String(contrato.supervisor?._id || contrato.supervisor);
    const nombreSup = firmoApoyo
        ? ` (${firmante.nombre_completo}, apoyo de supervisión de ${contrato.supervisor?.nombre_completo || 'el coordinador'})`
        : contrato.supervisor?.nombre_completo ? ` (${contrato.supervisor.nombre_completo})` : '';
    doc.font('Helvetica-Bold').fontSize(9).text(`FIRMA DEL SUPERVISOR DEL CONTRATO${nombreSup}:`);
    try {
      doc.image(firmaSupervisor, { fit: [220, 90] });
    } catch (e) {
      doc.font('Helvetica').fontSize(9).text('(firma no disponible)');
    }
    if (contrato.hash_firma_supervisor) {
      doc.font('Helvetica').fontSize(7).text(`Hash: ${contrato.hash_firma_supervisor}`);
    }
    doc.moveDown(0.5);
  }

  // ---------------------------------------------------------------------------
  // Firma del contratista (en su casilla)
  // ---------------------------------------------------------------------------
  const firmaContratista = decodificarFirmaContratista(contrato.firma_contratista);
  if (firmaContratista) {
    doc.font('Helvetica-Bold').fontSize(9).text('FIRMA DEL CONTRATISTA:');
    try {
      doc.image(firmaContratista, { fit: [220, 90] });
    } catch (e) {
      doc.font('Helvetica').fontSize(9).text('(firma no disponible)');
    }
    doc.moveDown(0.5);
  }

  // ---------------------------------------------------------------------------
  // Sello de Paz y Salvo
  // ---------------------------------------------------------------------------
  const selloY = doc.y;
  doc.roundedRect(doc.page.width - doc.page.margins.right - 150, selloY, 150, 60, 6)
    .lineWidth(2).strokeColor('#0a7d33').stroke();
  doc.font('Helvetica-Bold').fontSize(12).fillColor('#0a7d33')
    .text('PAZ Y SALVO', doc.page.width - doc.page.margins.right - 150, selloY + 8, { width: 150, align: 'center' });
  doc.font('Helvetica').fontSize(9).fillColor('#0a7d33')
    .text(contrato.estado === 'Finalizado' ? 'CONTRACTUAL' : 'BORRADOR / EN TRÁMITE', doc.page.width - doc.page.margins.right - 150, selloY + 28, { width: 150, align: 'center' });
  doc.font('Helvetica').fontSize(8).fillColor('#0a7d33')
    .text('GCCON-F-088', doc.page.width - doc.page.margins.right - 150, selloY + 44, { width: 150, align: 'center' });
  doc.fillColor('#000000');
  doc.moveDown(4);

  // ---------------------------------------------------------------------------
  // Código QR de verificación (apunta a /api/firmas/verificar/:hash)
  // ---------------------------------------------------------------------------
  const hashFirma = (firmas || []).find((f) => f.hash_verificacion)?.hash_verificacion
    || contrato.hash_firma_contratista
    || null;

  if (hashFirma) {
    const base = (process.env.APP_URL || process.env.FRONTEND_URL || '').replace(/\/+$/, '');
    const qrTexto = base ? `${base}/api/firmas/verificar/${hashFirma}` : `/api/firmas/verificar/${hashFirma}`;
    try {
      const qrPng = await QRCode.toBuffer(qrTexto, { type: 'png', width: 160, margin: 1 });
      doc.font('Helvetica-Bold').fontSize(8).text('VERIFICACIÓN DE AUTENTICIDAD:');
      doc.image(qrPng, { fit: [90, 90] });
      doc.font('Helvetica').fontSize(7).fillColor('#444444').text(qrTexto);
    } catch (e) {
      /* QR opcional: si falla no detiene la generación del PDF */
    }
  }

  doc.end();
  return bufferFinal;
};

module.exports = { generarPdf };
