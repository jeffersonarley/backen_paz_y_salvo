const crypto = require('crypto');
const zlib = require('zlib');
const AppError = require('./AppError');
const { getHashSecret } = require('../config/env');

const MAX_BYTES = 512 * 1024; // 512 KB
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Detecta un PNG "en blanco": todos los píxeles transparentes o todos idénticos (p. ej. un lienzo
// de firma exportado sin trazos). Solo analiza PNG de 8 bits sin entrelazado; ante cualquier otro
// formato o error devuelve false para no rechazar firmas válidas.
const esPngEnBlanco = (buffer) => {
  try {
    if (!buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return false;
    let pos = 8;
    let ancho = 0; let alto = 0; let profundidad = 0; let tipoColor = 0; let entrelazado = 0;
    const idat = [];
    while (pos + 8 <= buffer.length) {
      const largo = buffer.readUInt32BE(pos);
      const tipo = buffer.toString('ascii', pos + 4, pos + 8);
      const datos = buffer.subarray(pos + 8, pos + 8 + largo);
      if (tipo === 'IHDR') {
        ancho = datos.readUInt32BE(0); alto = datos.readUInt32BE(4);
        profundidad = datos[8]; tipoColor = datos[9]; entrelazado = datos[12];
      } else if (tipo === 'IDAT') {
        idat.push(datos);
      } else if (tipo === 'IEND') {
        break;
      }
      pos += 12 + largo;
    }
    const canales = { 0: 1, 2: 3, 4: 2, 6: 4 }[tipoColor];
    if (!canales || profundidad !== 8 || entrelazado !== 0 || !ancho || !alto) return false;

    const crudo = zlib.inflateSync(Buffer.concat(idat));
    const bpp = canales;
    const fila = ancho * bpp;
    if (crudo.length < (fila + 1) * alto) return false;

    const tieneAlfa = tipoColor === 4 || tipoColor === 6;
    let previa = Buffer.alloc(fila);
    let primero = null;
    for (let y = 0; y < alto; y++) {
      const filtro = crudo[y * (fila + 1)];
      const linea = Buffer.from(crudo.subarray(y * (fila + 1) + 1, (y + 1) * (fila + 1)));
      for (let i = 0; i < fila; i++) {
        const a = i >= bpp ? linea[i - bpp] : 0;
        const b = previa[i];
        const c = i >= bpp ? previa[i - bpp] : 0;
        let suma = 0;
        if (filtro === 1) suma = a;
        else if (filtro === 2) suma = b;
        else if (filtro === 3) suma = (a + b) >> 1;
        else if (filtro === 4) {
          const p = a + b - c;
          const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c);
          suma = pa <= pb && pa <= pc ? a : (pb <= pc ? b : c);
        }
        linea[i] = (linea[i] + suma) & 0xff;
      }
      for (let x = 0; x < fila; x += bpp) {
        if (tieneAlfa && linea[x + bpp - 1] === 0) continue; // píxel transparente
        const pixel = linea.subarray(x, x + bpp);
        if (tieneAlfa) return false; // hay al menos un píxel visible
        if (!primero) primero = Buffer.from(pixel);
        else if (!pixel.equals(primero)) return false;
      }
      previa = linea;
    }
    return true;
  } catch {
    return false;
  }
};

// Valida y decodifica la imagen de firma enviada en base64 (con o sin prefijo data:).
// Solo acepta PNG/JPEG reales y limita el tamaño. Lanza AppError 400 si no es válida.
const decodificarFirma = (valor) => {
  if (typeof valor !== 'string') {
    throw new AppError('La firma debe enviarse como una cadena base64.', 400);
  }

  const limpio = valor.replace(/^data:image\/(png|jpe?g);base64,/i, '').replace(/\s/g, '');

  if (limpio.length === 0 || limpio.length > Math.ceil((MAX_BYTES * 4) / 3) + 4) {
    throw new AppError('La imagen de la firma está vacía o supera el tamaño permitido (512 KB).', 400);
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(limpio)) {
    throw new AppError('La firma no es una cadena base64 válida.', 400);
  }

  const buffer = Buffer.from(limpio, 'base64');
  const esPng = buffer.length > PNG_SIGNATURE.length && buffer.subarray(0, 8).equals(PNG_SIGNATURE);
  const esJpg = buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;

  if (buffer.length > MAX_BYTES || (!esPng && !esJpg)) {
    throw new AppError('La firma debe ser una imagen PNG o JPEG válida de máximo 512 KB.', 400);
  }
  if (esPng && esPngEnBlanco(buffer)) {
    throw new AppError('La firma está en blanco. Dibuje, pegue o cargue su firma.', 400);
  }

  return buffer;
};

// HMAC que ata la firma del contratista a su contrato. Se usa al firmar y en la verificación pública.
const calcularHashFirmaContratista = (contrato, bufferFirma) =>
  crypto.createHmac('sha256', getHashSecret())
    .update(JSON.stringify({
      contrato: String(contrato._id),
      numero: contrato.numero_contrato,
      firma_sha256: crypto.createHash('sha256').update(bufferFirma).digest('hex')
    }))
    .digest('hex');

// HMAC que ata la firma del supervisor (fila 14) a su contrato y a su aprobación
const calcularHashFirmaSupervisor = (contrato, supervisorId, bufferFirma) =>
  crypto.createHmac('sha256', getHashSecret())
    .update(JSON.stringify({
      contrato: String(contrato._id),
      numero: contrato.numero_contrato,
      supervisor: String(supervisorId),
      firma_sha256: crypto.createHash('sha256').update(bufferFirma).digest('hex')
    }))
    .digest('hex');

module.exports = { decodificarFirma, esPngEnBlanco, calcularHashFirmaContratista, calcularHashFirmaSupervisor, MAX_BYTES };
