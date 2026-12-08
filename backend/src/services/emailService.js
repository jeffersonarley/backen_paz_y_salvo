const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');

// Transport reutilizable (antes se creaba uno nuevo por cada correo)
let transporter = null;

const obtenerTransport = () => {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    return null;
  }
  if (!transporter) {
    transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
      },
      // No bloquear la petición si el SMTP no responde
      connectionTimeout: 10000, // 10 s
      socketTimeout: 15000,     // 15 s
      greetingTimeout: 10000    // 10 s
    });
  }
  return transporter;
};

// Logo del SENA: viaja adjunto en el correo y se muestra en línea (cid). Muchos clientes
// (p. ej. Gmail) bloquean las imágenes "data:" y las externas hasta que el usuario las permite.
const LOGO_CID = 'logo-sena@pazysalvo';
const RUTA_LOGO = path.join(__dirname, '..', 'assets', 'logo-sena.png');
let logoBuffer;
const obtenerLogo = () => {
  if (logoBuffer === undefined) {
    try {
      logoBuffer = fs.readFileSync(RUTA_LOGO);
    } catch {
      logoBuffer = null;
    }
  }
  return logoBuffer;
};

const VERDE_SENA = '#39a900';

// Escapa caracteres HTML para evitar inyección en los correos
const escaparHtml = (texto) => String(texto || '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

// Enlace al sistema (si FRONTEND_URL está configurado)
const urlSistema = (ruta = '/login') => {
  const base = String(process.env.FRONTEND_URL || '').split(',')[0].trim().replace(/\/+$/, '');
  return base ? `${base}${ruta}` : null;
};

// Botón con tabla (se ve igual en Gmail, Outlook y móviles)
const botonHtml = (texto, url, color = VERDE_SENA) => `
  <table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 8px;">
    <tr>
      <td style="background:${color};border-radius:6px;">
        <a href="${escaparHtml(url)}" target="_blank" style="display:inline-block;padding:12px 26px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;color:#ffffff;text-decoration:none;">${escaparHtml(texto)}</a>
      </td>
    </tr>
  </table>
`;

// Tabla de datos clave/valor (contrato, contratista, dependencia...). Los valores se escapan.
const detallesHtml = (detalles) => {
  const filas = (detalles || []).filter(([, valor]) => valor !== undefined && valor !== null && String(valor).trim() !== '');
  if (filas.length === 0) return '';
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;border:1px solid #e3e8e3;border-radius:6px;border-collapse:separate;">
      ${filas.map(([clave, valor], i) => `
      <tr>
        <td style="padding:10px 14px;width:38%;font-size:12px;color:#5f6b5f;text-transform:uppercase;letter-spacing:0.3px;${i ? 'border-top:1px solid #e3e8e3;' : ''}background:#f6f9f5;">${escaparHtml(clave)}</td>
        <td style="padding:10px 14px;font-size:14px;color:#1f2937;font-weight:bold;${i ? 'border-top:1px solid #e3e8e3;' : ''}">${escaparHtml(valor)}</td>
      </tr>`).join('')}
    </table>
  `;
};

// Recuadro destacado (motivo de un rechazo, observación del supervisor...). El texto se escapa.
const notaHtml = ({ titulo, texto, color = '#c62828', fondo = '#fdecea' }) => `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;">
    <tr>
      <td style="border-left:4px solid ${color};background:${fondo};padding:12px 16px;border-radius:0 6px 6px 0;">
        ${titulo ? `<div style="font-size:12px;font-weight:bold;color:${color};text-transform:uppercase;letter-spacing:0.3px;margin-bottom:6px;">${escaparHtml(titulo)}</div>` : ''}
        <div style="font-size:14px;color:#1f2937;line-height:1.55;white-space:pre-line;">${escaparHtml(texto)}</div>
      </td>
    </tr>
  </table>
`;

// Plantilla HTML institucional del SENA.
//   titulo   : se escapa.
//   cuerpo   : HTML del mensaje (quien llama escapa los datos que inserta).
//   color    : color de la franja de estado (verde: normal, azul: información, rojo: novedad).
//   etiqueta : texto corto de la franja (p. ej. "Solicitud devuelta").
//   detalles : [[clave, valor], ...] tabla de datos; nota: { titulo, texto } recuadro destacado;
//   boton    : { texto, url } (si no se indica url, usa el enlace al sistema cuando existe).
//   codigo   : { texto, valor } código para copiar, debajo del botón (p. ej. recuperación).
const codigoHtml = ({ texto, valor }) => `
              <div style="margin-top:22px;font-size:13px;color:#4b5563;line-height:1.6;">${escaparHtml(texto)}</div>
              <div style="margin-top:8px;padding:12px 14px;background:#f3f4f6;border:1px dashed #9ca3af;border-radius:6px;font-family:Consolas,'Courier New',monospace;font-size:13px;color:#111827;word-break:break-all;">${escaparHtml(valor)}</div>`;

const plantillaHtml = ({ titulo, cuerpo = '', color = VERDE_SENA, etiqueta, detalles, nota, boton, codigo }) => {
  const logo = obtenerLogo()
    ? `<img src="cid:${LOGO_CID}" width="64" height="63" alt="SENA" style="display:block;border:0;outline:none;width:64px;height:auto;" />`
    : `<div style="font-size:26px;font-weight:bold;color:${VERDE_SENA};">SENA</div>`;
  const urlBoton = boton ? (boton.url || urlSistema()) : null;

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light" />
  <title>${escaparHtml(titulo)}</title>
</head>
<body style="margin:0;padding:0;background:#eef2ee;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escaparHtml(titulo)} — Paz y Salvo Contractual SENA</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2ee;">
    <tr>
      <td align="center" style="padding:28px 12px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #dfe6df;">
          <!-- Encabezado institucional -->
          <tr>
            <td style="padding:22px 28px 18px;border-bottom:4px solid ${VERDE_SENA};">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td width="76" valign="middle">${logo}</td>
                  <td valign="middle" style="padding-left:14px;">
                    <div style="font-size:12px;color:#5f6b5f;letter-spacing:0.4px;text-transform:uppercase;">Servicio Nacional de Aprendizaje</div>
                    <div style="font-size:18px;font-weight:bold;color:#1f2937;margin-top:2px;">Paz y Salvo Contractual</div>
                    <div style="font-size:12px;color:#5f6b5f;margin-top:2px;">Formato GCCON-F-088 · Gestión Contractual</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Franja de estado -->
          <tr>
            <td style="background:${color};padding:10px 28px;">
              <div style="font-size:13px;font-weight:bold;color:#ffffff;letter-spacing:0.3px;">${escaparHtml(etiqueta || titulo)}</div>
            </td>
          </tr>
          <!-- Contenido -->
          <tr>
            <td style="padding:28px 28px 24px;">
              <div style="font-size:20px;font-weight:bold;color:#1f2937;margin-bottom:14px;">${escaparHtml(titulo)}</div>
              <div style="font-size:14px;color:#374151;line-height:1.65;">${cuerpo}</div>
              ${nota ? notaHtml(nota) : ''}
              ${detallesHtml(detalles)}
              ${urlBoton ? botonHtml(boton.texto || 'Ingresar al sistema', urlBoton, boton.color || VERDE_SENA) : ''}
              ${codigo ? codigoHtml(codigo) : ''}
            </td>
          </tr>
          <!-- Pie -->
          <tr>
            <td style="background:#f6f9f5;padding:18px 28px;border-top:1px solid #e3e8e3;">
              <div style="font-size:11px;color:#6b7280;line-height:1.6;">
                Este es un mensaje automático del Sistema de Paz y Salvo Contractual; por favor no lo responda.<br />
                Si tiene dudas sobre su trámite, comuníquese con su supervisor del contrato.
              </div>
              <div style="font-size:11px;color:${VERDE_SENA};font-weight:bold;margin-top:8px;">SENA · Servicio Nacional de Aprendizaje</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

// Enviar un correo de forma segura (no rompe el flujo si falla el envío).
// Devuelve { ok, error } para que quien llama pueda registrar el fallo.
const enviarCorreo = async ({ to, subject, text, html, attachments = [] }) => {
  const transport = obtenerTransport();
  if (!transport) {
    return { ok: false, error: 'EMAIL_USER/EMAIL_PASS no configurados.' };
  }

  const cuerpoHtml = html || String(text || '').replace(/\n/g, '<br>');
  const adjuntos = [...attachments];
  const logo = obtenerLogo();
  if (logo && cuerpoHtml.includes(`cid:${LOGO_CID}`)) {
    adjuntos.push({ filename: 'logo-sena.png', content: logo, contentType: 'image/png', cid: LOGO_CID });
  }

  try {
    await transport.sendMail({
      from: { name: 'SENA · Paz y Salvo Contractual', address: process.env.EMAIL_USER },
      to,
      subject,
      text,
      html: cuerpoHtml,
      attachments: adjuntos
    });
    return { ok: true };
  } catch (error) {
    console.error('Error enviando correo:', error.message);
    return { ok: false, error: error.message };
  }
};

module.exports = { enviarCorreo, plantillaHtml, botonHtml, escaparHtml, urlSistema, LOGO_CID };
