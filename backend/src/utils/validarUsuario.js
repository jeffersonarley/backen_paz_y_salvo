const AppError = require('./AppError');
const { normalizarTelefono } = require('./reglasContrato');

// Mismas reglas que los formularios (frontend/src/utils/validaciones.js)

// Nombre y apellido: letras (con tildes y ñ), espacios, punto, apóstrofo y guion; máximo 100
const NOMBRE_VALIDO = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ][A-Za-zÁÉÍÓÚÜÑáéíóúüñ.'\- ]*$/;
const validarNombre = (valor) => {
    const nombre = typeof valor === 'string' ? valor.trim().replace(/\s+/g, ' ') : '';
    if (!nombre) throw new AppError('El nombre completo es obligatorio.', 400);
    if (nombre.length > 100) throw new AppError('El nombre completo admite máximo 100 caracteres.', 400);
    if (!NOMBRE_VALIDO.test(nombre)) throw new AppError('El nombre completo solo admite letras y espacios.', 400);
    if (nombre.split(' ').length < 2) throw new AppError('Escriba el nombre y el apellido.', 400);
    return nombre;
};

// Teléfono opcional: vacío se guarda vacío; si trae algo, exactamente 10 dígitos
const validarTelefonoOpcional = (valor) => {
    if (valor === null || valor === undefined || String(valor).trim() === '') return '';
    return normalizarTelefono(valor);
};

// Cargo opcional (los formularios lo llenan solos): texto de máximo 100 caracteres
const validarCargoOpcional = (valor) => {
    if (valor === null || valor === undefined) return valor;
    if (typeof valor !== 'string') throw new AppError('El cargo debe ser texto.', 400);
    const cargo = valor.trim().replace(/\s+/g, ' ');
    if (cargo.length > 100) throw new AppError('El cargo admite máximo 100 caracteres.', 400);
    return cargo;
};

module.exports = { validarNombre, validarTelefonoOpcional, validarCargoOpcional, NOMBRE_VALIDO };
