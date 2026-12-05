// Fechas en hora de Colombia.
// Los instantes (createdAt, updatedAt) se guardan en UTC: entre las 7:00 p. m. y la medianoche ya
// son "mañana" en UTC, así que se convierten a America/Bogota antes de mostrarlos.
// Las fechas de calendario (fecha_inicio, fecha_fin) se guardan a medianoche UTC y se leen en UTC.
export const ZONA_COLOMBIA = 'America/Bogota'

function aFecha(valor) {
  if (!valor) return null
  const d = new Date(valor)
  return Number.isNaN(d.getTime()) ? null : d
}

// Instante -> 'D/M/AAAA' en hora de Colombia
export function fechaColombia(valor) {
  const d = aFecha(valor)
  return d ? d.toLocaleDateString('es-CO', { timeZone: ZONA_COLOMBIA }) : ''
}

// Instante -> 'AAAA-MM-DD' en hora de Colombia
export function fechaISOColombia(valor = new Date()) {
  const d = aFecha(valor)
  return d ? d.toLocaleDateString('en-CA', { timeZone: ZONA_COLOMBIA }) : ''
}

// Fecha de calendario (guardada a medianoche UTC) -> 'D/M/AAAA'
export function fechaCalendario(valor) {
  const d = aFecha(valor)
  return d ? d.toLocaleDateString('es-CO', { timeZone: 'UTC' }) : ''
}
