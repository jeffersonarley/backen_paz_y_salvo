const { validationResult } = require('express-validator');

// Middleware que recoge los errores de express-validator y responde 400
const validarCampos = (req, res, next) => {
  const errores = validationResult(req);
  if (!errores.isEmpty()) {
    // Cada mensaje ya trae su punto final: se unen con un espacio (antes salía "documento.. La")
    const mensaje = [...new Set(errores.array().map(e => String(e.msg).trim()))]
      .map(m => (/[.!?]$/.test(m) ? m : `${m}.`))
      .join(' ');
    return res.status(400).json({ mensaje });
  }
  next();
};

module.exports = validarCampos;
