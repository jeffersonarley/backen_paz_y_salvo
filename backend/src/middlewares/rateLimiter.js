const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const jwt = require('jsonwebtoken');

const creadorLimite = (opciones) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === 'test',
    ...opciones
  });

// Clave del límite global: el usuario autenticado (token válido) o, sin sesión, la IP.
// Antes era siempre la IP: en una sede con una sola IP pública todos los usuarios compartían
// las mismas peticiones y, con pocos trabajando a la vez, el sistema respondía 429 a todos.
// Solo se usa el id de un token con firma válida, así que no se puede suplantar a otro usuario.
const claveUsuarioOIp = (req) => {
  const encabezado = req.headers.authorization || '';
  const secreto = process.env.JWT_SECRET;
  if (secreto && /^bearer\s+/i.test(encabezado)) {
    try {
      const datos = jwt.verify(encabezado.replace(/^bearer\s+/i, '').trim(), secreto, { algorithms: ['HS256'] });
      const id = datos?.id || datos?._id;
      if (id) return `usuario:${id}`;
    } catch {
      // Token inválido o vencido: se limita por IP
    }
  }
  return ipKeyGenerator(req.ip);
};

const apiLimiter = creadorLimite({
  max: Number(process.env.API_RATE_LIMIT_MAX) || 600,
  keyGenerator: claveUsuarioOIp,
  message: { mensaje: 'Demasiadas peticiones. Intente de nuevo más tarde.' }
});

const authLimiter = creadorLimite({
  windowMs: 3 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_MAX) || 10,
  message: { mensaje: 'Demasiados intentos. Intente de nuevo más tarde.' }
});

module.exports = { apiLimiter, authLimiter, claveUsuarioOIp };
