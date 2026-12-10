// Etiquetas visibles y colores de los estados del contrato (T8 / RF-013).
// El campo `estado` interno conserva el valor real que produce el backend;
// estas funciones solo definen cómo se MUESTRA al usuario, para no romper
// las comparaciones de lógica (=== 'Rechazado', === 'Finalizado', etc.).
const ETIQUETAS_ESTADO = {
  Borrador: 'Borrador',
  EnProceso: 'En revisión',
  'Pendiente de Firmas': 'Pendiente de Firmas',
  'Pendiente de Firma del Contratista': 'Firma del Contratista',
  Aprobado: 'Aprobado',
  Rechazado: 'Rechazado',
  Finalizado: 'Paz y Salvo',
  Firmado: 'Firmado',
}

// Color único por estado (nombre de color de Quasar).
const COLORES_ESTADO = {
  Borrador: 'grey-7',
  EnProceso: 'primary',
  'Pendiente de Firmas': 'warning',
  'Pendiente de Firma del Contratista': 'purple',
  Aprobado: 'teal',
  Rechazado: 'negative',
  Finalizado: 'positive',
  Firmado: 'teal',
}

export function etiquetaEstado(estado) {
  if (!estado) return 'Borrador'
  return ETIQUETAS_ESTADO[estado] || estado
}

export function colorEstado(estado) {
  if (!estado) return COLORES_ESTADO.Borrador
  return COLORES_ESTADO[estado] || 'grey-7'
}

// Color de texto que contrasta con el color de fondo del badge.
export function textColorEstado(estado) {
  const c = colorEstado(estado)
  // warning (ámbar) es claro y necesita texto oscuro para contrastar
  if (c === 'warning') return 'dark'
  return 'white'
}

// Orden de atención de las listas: primero lo que espera revisión del supervisor, luego lo que
// está en firmas, lo que espera al contratista y al final lo cerrado.
export const PRIORIDAD_ESTADOS = [
  'EnProceso',
  'Pendiente de Firmas',
  'Pendiente de Firma del Contratista',
  'Rechazado',
  'Borrador',
  'Finalizado',
]

// Orden del trámite, de principio a fin (gráficas y conteos por estado)
export const ORDEN_TRAMITE = [
  'Borrador',
  'EnProceso',
  'Pendiente de Firmas',
  'Pendiente de Firma del Contratista',
  'Rechazado',
  'Finalizado',
]

// Posición de un estado en un orden; los estados desconocidos van al final
export function posicionEstado(estado, orden = PRIORIDAD_ESTADOS) {
  const i = orden.indexOf(estado || 'Borrador')
  return i === -1 ? orden.length : i
}

export function compararEstados(a, b, orden = PRIORIDAD_ESTADOS) {
  return posicionEstado(a, orden) - posicionEstado(b, orden)
}

// Para `sort` de una columna de q-table: ordena por la fila (estado real), no por la etiqueta
export const ordenColumnaEstado = (_a, _b, filaA, filaB) => compararEstados(filaA.estado, filaB.estado)
