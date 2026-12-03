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

// Escapa caracteres HTML para evitar inyección en los correos
const escaparHtml = (texto) => String(texto || '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

// Plantilla HTML con identidad institucional del SENA.
// `cuerpo` es HTML (puede incluir botones/enlaces); el título se escapa.
const plantillaHtml = ({ titulo, cuerpo, color = '#39a900' }) => `
  <!DOCTYPE html>
  <html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escaparHtml(titulo)}</title>
  </head>
  <body style="margin:0;padding:0;background:#eef1ef;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:28px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 14px rgba(0,0,0,0.08);">
            <tr>
              <td style="background:${color};padding:22px 28px;">
                <div style="color:#ffffff;font-size:17px;font-weight:bold;">GCCON-F-088 · Paz y Salvo Contractual</div>
                <div style="color:rgba(255,255,255,0.9);font-size:12px;">Servicio Nacional de Aprendizaje — SENA</div>
              </td>
            </tr>
            <tr>
              <td style="padding:30px 28px;">
                <div style="font-size:18px;font-weight:bold;color:#1f2937;margin-bottom:16px;">${escaparHtml(titulo)}</div>
                <div style="font-size:14px;color:#374151;line-height:1.65;">${cuerpo}</div>
              </td>
            </tr>
            <tr>
              <td style="background:#f3f6f3;padding:16px 28px;border-top:1px solid #e5e7eb;">
                <div style="font-size:11px;color:#6b7280;line-height:1.5;">
                  Este es un correo automático del Sistema de Paz y Salvo Contractual. Por favor no responda a este mensaje.<br />
                  Servicio Nacional de Aprendizaje — SENA
                </div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
  </html>
`;

// Botón estilizado para acciones (p. ej. restablecer contraseña)
const botonHtml = (texto, url) => `
  <div style="margin:20px 0;">
    <a href="${escaparHtml(url)}" style="display:inline-block;background:#39a900;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-size:14px;font-weight:bold;">${escaparHtml(texto)}</a>
  </div>
`;

// Enviar un correo de forma segura (no rompe el flujo si falla el envío).
// Devuelve { ok, error } para que quien llama pueda registrar el fallo.
const enviarCorreo = async ({ to, subject, text, html, attachments = [] }) => {
  const transport = obtenerTransport();
  if (!transport) {
    return { ok: false, error: 'EMAIL_USER/EMAIL_PASS no configurados.' };
  }

  try {
    await transport.sendMail({
      from: process.env.EMAIL_USER,
      to,
      subject,
      text,
      html: html || String(text || '').replace(/\n/g, '<br>'),
      attachments
    });
    return { ok: true };
  } catch (error) {
    console.error('Error enviando correo:', error.message);
    return { ok: false, error: error.message };
  }
};

module.exports = { enviarCorreo, plantillaHtml, botonHtml, escaparHtml };
