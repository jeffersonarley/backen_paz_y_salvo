const AppError = require('./AppError');

// Número de documento (cédula): único por persona. Se guarda normalizado para que
// "1.095.888.777", "1095 888 777" y "1095888777" sean el mismo documento.
const normalizarDocumento = (valor) =>
  typeof valor === 'string' || typeof valor === 'number'
    ? String(valor).replace(/[\s.\-]/g, '').toUpperCase()
    : '';

// Cédula de ciudadanía / extranjería: solo números, de 5 a 10 dígitos
const DOCUMENTO_VALIDO = /^\d{5,10}$/;
const MENSAJE_DOCUMENTO = 'El número de documento solo admite números, de 5 a 10 dígitos (sin letras).';

// Devuelve el documento normalizado o lanza 400 si no es válido. Si es el mismo documento
// que ya tiene la cuenta (registrado con la regla anterior), se acepta tal cual.
const validarDocumento = (valor, actual) => {
  const documento = normalizarDocumento(valor);
  if (actual && documento === actual) return documento;
  if (!DOCUMENTO_VALIDO.test(documento)) throw new AppError(MENSAJE_DOCUMENTO, 400);
  return documento;
};

module.exports = { normalizarDocumento, validarDocumento, DOCUMENTO_VALIDO };
