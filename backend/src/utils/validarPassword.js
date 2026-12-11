// Política de contraseñas (RF-015 esc.4 / RNF):
// mínimo 8 caracteres, al menos una mayúscula, una minúscula, un número y un carácter especial.
// Se aplica a las contraseñas nuevas (creación, cambio, asignación y recuperación); las que ya
// existen siguen sirviendo para iniciar sesión.
// El frontend usa la misma expresión (frontend/src/utils/validaciones.js, CARACTER_ESPECIAL).
const CARACTER_ESPECIAL = /[^\p{L}\p{N}\s]/u;

const validarPassword = (password) => {
  if (!password || typeof password !== 'string') {
    return { valida: false, mensaje: 'La contraseña es obligatoria.' };
  }
  if (password.length < 8) {
    return { valida: false, mensaje: 'La contraseña debe tener al menos 8 caracteres.' };
  }
  if (!/[A-Z]/.test(password)) {
    return { valida: false, mensaje: 'La contraseña debe incluir al menos una mayúscula.' };
  }
  if (!/[a-z]/.test(password)) {
    return { valida: false, mensaje: 'La contraseña debe incluir al menos una minúscula.' };
  }
  if (!/[0-9]/.test(password)) {
    return { valida: false, mensaje: 'La contraseña debe incluir al menos un número.' };
  }
  // Carácter especial: cualquier signo que no sea letra (las tildes y la ñ son letras), número ni espacio
  if (!CARACTER_ESPECIAL.test(password)) {
    return { valida: false, mensaje: 'La contraseña debe incluir al menos un carácter especial (por ejemplo ! @ # . - _).' };
  }
  return { valida: true };
};

module.exports = validarPassword;
