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

// Roles que deben tener número de documento: del contratista sale la identificación del paz y
// salvo; el supervisor y el responsable de área firman el formato. El administrador no firma.
const DOCUMENTO_OBLIGATORIO = {
  Contratista: 'El número de documento del contratista es obligatorio: con él se llena la identificación del paz y salvo.',
  ResponsableArea: 'El número de documento del responsable de área es obligatorio: identifica a quien firma el paz y salvo.',
  Supervisor: 'El número de documento del supervisor es obligatorio: identifica a quien aprueba y firma el paz y salvo.',
};
const exigirDocumentoDelRol = (rol, documento) => {
  if (DOCUMENTO_OBLIGATORIO[rol] && !documento) throw new AppError(DOCUMENTO_OBLIGATORIO[rol], 400);
};

module.exports = { normalizarDocumento, validarDocumento, exigirDocumentoDelRol, DOCUMENTO_VALIDO };
