const AppError = require('./AppError');

// Número de documento (cédula): único por persona. Se guarda normalizado para que
// "1.095.888.777", "1095 888 777" y "1095888777" sean el mismo documento.
const normalizarDocumento = (valor) =>
  typeof valor === 'string' || typeof valor === 'number'
    ? String(valor).replace(/[\s.\-]/g, '').toUpperCase()
    : '';

// Cédula de ciudadanía / extranjería: solo letras y números, entre 5 y 15 caracteres
const DOCUMENTO_VALIDO = /^[A-Z0-9]{5,15}$/;

// Devuelve el documento normalizado o lanza 400 si no es válido
const validarDocumento = (valor) => {
  const documento = normalizarDocumento(valor);
  if (!DOCUMENTO_VALIDO.test(documento)) {
    throw new AppError('El número de documento no es válido (solo números o letras, de 5 a 15 caracteres).', 400);
  }
  return documento;
};

module.exports = { normalizarDocumento, validarDocumento };
