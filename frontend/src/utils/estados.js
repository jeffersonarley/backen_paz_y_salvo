// Etiquetas visibles de los estados del contrato (T8 / RF-013).
// El campo `estado` interno conserva el valor real que produce el backend;
// estas funciones solo definen cómo se MUESTRA al usuario, para no romper
// las comparaciones de lógica (=== 'Rechazado', === 'Finalizado', etc.).
const ETIQUETAS_ESTADO = {
  Borrador: 'Borrador',
  EnProceso: 'EnProceso',
  'Pendiente de Firmas': 'Pendiente de Firmas',
  Aprobado: 'Aprobado',
  Rechazado: 'Rechazado',
  Finalizado: 'Paz y Salvo',
  Firmado: 'Firmado',
}

export function etiquetaEstado(estado) {
  if (!estado) return 'Borrador'
  return ETIQUETAS_ESTADO[estado] || estado
}

export function colorEstado(estado) {
  switch (estado) {
    case 'Finalizado':
    case 'Firmado':
      return 'teal'
    case 'Rechazado':
      return 'negative'
    case 'Pendiente de Firmas':
      return 'warning'
    case 'Borrador':
      return 'grey-8'
    default:
      return 'warning'
  }
}
