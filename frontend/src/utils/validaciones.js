// Reglas de los formularios de usuarios (Usuarios, Supervisores y Contratistas).
// El servidor aplica las mismas validaciones (utils/validarUsuario.js y utils/documento.js).

// Número de documento con puntos de miles, como en el formato oficial: 1005229628 -> 1.005.229.628
export function documentoConPuntos(valor) {
  const digitos = String(valor ?? '').replace(/\D/g, '')
  return digitos ? digitos.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : String(valor ?? '')
}

// Número del contrato en SECOP II (igual que en el servidor: backend/src/utils/datosFormato.js)
export const NUMERO_SECOP = /^CO1\.PCCNTR\.\d{4,12}$/
export const normalizarSecop = (v) => String(v || '').replace(/\s+/g, '').toUpperCase()
export const reglasSecop = [
  (v) => !!normalizarSecop(v) || 'El número del contrato es obligatorio',
  (v) => NUMERO_SECOP.test(normalizarSecop(v)) || 'Debe tener la forma CO1.PCCNTR.1234567',
]
// Fecha del contrato: obligatoria y no posterior a hoy (hoy en 'AAAA-MM-DD')
export const reglasFechaContratoHasta = (hoy) => [
  (v) => !!v || 'La fecha del contrato es obligatoria',
  (v) => !v || v <= hoy || 'No puede ser posterior a hoy: es la fecha en que se firmó',
]

// Cédula: se ignoran puntos, espacios y guiones; solo números, de 5 a 10 dígitos
export const limpiarDocumento = (v) => String(v || '').replace(/[\s.-]/g, '').toUpperCase()
export function reglasDocumento(obligatorio = () => true) {
  return [
    (v) => !obligatorio() || !!String(v || '').trim() || 'El documento es obligatorio',
    (v) =>
      !String(v || '').trim() ||
      /^\d{5,10}$/.test(limpiarDocumento(v)) ||
      'Solo números (sin letras ni puntos), de 5 a 10 dígitos',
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
