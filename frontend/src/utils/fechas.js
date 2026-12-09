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

const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
]

// Instante -> 'Diciembre 16 de 2026' en hora de Colombia (así escribe la fecha el formato oficial)
export function fechaLargaColombia(valor) {
  const iso = fechaISOColombia(valor)
  if (!iso) return ''
  const [anio, mes, dia] = iso.split('-')
  return `${MESES[Number(mes) - 1]} ${Number(dia)} de ${anio}`
}

// Fecha de calendario (guardada en UTC) -> 'DD/MM/AAAA', con ceros como en el formato oficial
export function fechaDMY(valor) {
  const d = aFecha(valor)
  if (!d) return ''
  const [anio, mes, dia] = d.toISOString().slice(0, 10).split('-')
  return `${dia}/${mes}/${anio}`
}

// Fecha de calendario (guardada a medianoche UTC) -> 'D/M/AAAA'
export function fechaCalendario(valor) {
  const d = aFecha(valor)
  return d ? d.toLocaleDateString('es-CO', { timeZone: 'UTC' }) : ''
}
