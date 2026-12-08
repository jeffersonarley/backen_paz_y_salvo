// Reglas de los formularios de usuarios (Usuarios, Supervisores y Contratistas).
// El servidor aplica las mismas validaciones (utils/validarUsuario.js y utils/documento.js).

// Cédula: se ignoran puntos, espacios y guiones; solo letras y números, de 5 a 15 caracteres
export const limpiarDocumento = (v) => String(v || '').replace(/[\s.-]/g, '').toUpperCase()
export function reglasDocumento(obligatorio = () => true) {
  return [
    (v) => !obligatorio() || !!String(v || '').trim() || 'El documento es obligatorio',
    (v) =>
      !String(v || '').trim() ||
      /^[A-Z0-9]{5,15}$/.test(limpiarDocumento(v)) ||
      'Solo números o letras, de 5 a 15 caracteres',
  ]
}

// Nombre y apellido: letras (con tildes y ñ), espacios, punto, apóstrofo y guion
export const NOMBRE_VALIDO = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ][A-Za-zÁÉÍÓÚÜÑáéíóúüñ.'\- ]*$/
export const reglasNombre = [
  (v) => !!String(v || '').trim() || 'El nombre es obligatorio',
  (v) => NOMBRE_VALIDO.test(String(v || '').trim()) || 'Solo letras y espacios',
  (v) => String(v || '').trim().split(/\s+/).length >= 2 || 'Escriba nombre y apellido',
  (v) => String(v || '').trim().length <= 100 || 'Máximo 100 caracteres',
]

export const reglasCorreo = [
  (v) => !!String(v || '').trim() || 'El correo es obligatorio',
  (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || '').trim()) || 'Ingrese un correo válido',
  (v) => String(v || '').trim().length <= 100 || 'Máximo 100 caracteres',
]

// Teléfono: de 10 a 15 dígitos (se permiten espacios, guiones y un "+" inicial), igual que en la solicitud
export const limpiarTelefono = (v) => String(v || '').replace(/[\s-]/g, '')
export function reglasTelefono(obligatorio = () => true) {
  return [
    (v) => !obligatorio() || !!String(v || '').trim() || 'El teléfono es obligatorio',
    (v) =>
      !String(v || '').trim() ||
      /^\+?\d{10,15}$/.test(limpiarTelefono(v)) ||
      'Debe tener de 10 a 15 dígitos (ej. 3001234567)',
  ]
}

// Contraseña: mínimo 8 caracteres con mayúscula, minúscula y número (opcional al editar)
export function reglasPassword(obligatoria = () => true) {
  const vacia = (v) => !v
  return [
    (v) => !obligatoria() || !vacia(v) || 'La contraseña es obligatoria',
    (v) => vacia(v) || v.length >= 8 || 'Mínimo 8 caracteres',
    (v) => vacia(v) || v.length <= 128 || 'Máximo 128 caracteres',
    (v) => vacia(v) || /[A-Z]/.test(v) || 'Debe incluir al menos una mayúscula',
    (v) => vacia(v) || /[a-z]/.test(v) || 'Debe incluir al menos una minúscula',
    (v) => vacia(v) || /[0-9]/.test(v) || 'Debe incluir al menos un número',
  ]
}
