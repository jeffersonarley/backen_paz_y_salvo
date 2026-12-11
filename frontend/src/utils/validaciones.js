import { nextTick } from 'vue'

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

// Teléfono: exactamente 10 dígitos (celular o fijo de Colombia, sin el indicativo +57), igual que
// en el servidor. Se permiten espacios y guiones al escribirlo.
export const limpiarTelefono = (v) => String(v || '').replace(/[\s-]/g, '')
export const MENSAJE_TELEFONO = 'Debe tener 10 dígitos, sin el indicativo +57 (ej. 3001234567)'
export function reglasTelefono(obligatorio = () => true) {
  return [
    (v) => !obligatorio() || !!String(v || '').trim() || 'El teléfono es obligatorio',
    (v) => !String(v || '').trim() || /^\d{10}$/.test(limpiarTelefono(v)) || MENSAJE_TELEFONO,
  ]
}

// Lo que se escribe o pega en un campo de teléfono queda en solo dígitos y máximo 10. Si se pega
// con el indicativo de Colombia (+57 o 57 delante de 10 dígitos), se quita.
export function soloDigitosTelefono(v) {
  let digitos = String(v ?? '').replace(/\D/g, '')
  if (digitos.length === 12 && digitos.startsWith('57')) digitos = digitos.slice(2)
  return digitos.slice(0, 10)
}

// Para @update:model-value de un campo de teléfono: primero se deja lo escrito y en el siguiente
// ciclo se limpia (si se limpiara de una vez y quedara igual que antes, el campo seguiría
// mostrando la letra escrita)
export function ponerTelefono(destino, valor, campo = 'telefono') {
  destino[campo] = valor
  nextTick(() => {
    destino[campo] = soloDigitosTelefono(valor)
  })
}

// Carácter especial de la contraseña: cualquier signo que no sea letra (las tildes y la ñ son
// letras), número ni espacio. Igual que en el servidor (backend/src/utils/validarPassword.js).
export const CARACTER_ESPECIAL = /[^\p{L}\p{N}\s]/u

// Contraseña: mínimo 8 caracteres con mayúscula, minúscula, número y carácter especial (opcional al editar)
export function reglasPassword(obligatoria = () => true) {
  const vacia = (v) => !v
  return [
    (v) => !obligatoria() || !vacia(v) || 'La contraseña es obligatoria',
    (v) => vacia(v) || v.length >= 8 || 'Mínimo 8 caracteres',
    (v) => vacia(v) || v.length <= 128 || 'Máximo 128 caracteres',
    (v) => vacia(v) || /[A-Z]/.test(v) || 'Debe incluir al menos una mayúscula',
    (v) => vacia(v) || /[a-z]/.test(v) || 'Debe incluir al menos una minúscula',
    (v) => vacia(v) || /[0-9]/.test(v) || 'Debe incluir al menos un número',
    (v) =>
      vacia(v) ||
      CARACTER_ESPECIAL.test(v) ||
      'Debe incluir al menos un carácter especial (! @ # . - _)',
  ]
}
