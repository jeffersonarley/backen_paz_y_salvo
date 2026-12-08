import { esFestivo } from './festivos.js'

// Reglas de las fechas del contrato (el servidor también las valida en reglasContrato.js):
// días hábiles (lunes a viernes no festivos), inicio y terminación no pasados y duración de 15 días a 1 mes.

// Fecha y hora actuales en Colombia (UTC-5), expresadas en los campos UTC de un Date
export const ahoraColombia = () => new Date(Date.now() - 5 * 60 * 60 * 1000)
export const hoyISO = () => ahoraColombia().toISOString().slice(0, 10)
// q-date entrega las fechas como 'YYYY/MM/DD'; el servidor, como ISO completo
export const aISO = (fecha) =>
  String(fecha || '')
    .replace(/\//g, '-')
    .slice(0, 10)
export const esFinDeSemana = (fecha) => {
  const dia = new Date(`${aISO(fecha)}T12:00:00Z`).getUTCDay()
  return dia === 0 || dia === 6
}
export { esFestivo }
// Lunes a viernes que no sea festivo en Colombia
export const esDiaHabil = (fecha) => !esFinDeSemana(fecha) && !esFestivo(aISO(fecha))

// 'YYYY-MM-DD' -> 'DD/MM/YYYY' (para mostrar)
export const aDMY = (fecha) => aISO(fecha).split('-').reverse().join('/')

export const DURACION_MINIMA_DIAS = 15
export const sumarDias = (dia, dias) => {
  const d = new Date(`${aISO(dia)}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}
// Mismo día del mes siguiente; si no existe (31 de enero) se usa el último día de ese mes
export const sumarUnMes = (dia) => {
  const [anio, mes, d] = aISO(dia).split('-').map(Number)
  const ultimoDia = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate()
  return new Date(Date.UTC(anio, mes, Math.min(d, ultimoDia), 12)).toISOString().slice(0, 10)
}
export const finMinimo = (inicio) => sumarDias(inicio, DURACION_MINIMA_DIAS)
export const finMaximo = (inicio) => sumarUnMes(inicio)
// ¿La terminación cae dentro del rango permitido para ese inicio?
export const inicioCompatible = (inicio, fin) =>
  !fin || (aISO(fin) >= finMinimo(inicio) && aISO(fin) <= finMaximo(inicio))

/**
 * Reglas y opciones de calendario para un par Fecha de Inicio / Fecha de Terminación.
 * @param {() => string} obtenerInicio fecha de inicio actual del formulario
 * @param {() => string} obtenerFin fecha de terminación actual del formulario
 * @param {() => boolean} [exigirFinFutura] si la terminación no puede ser pasada (al editar,
 *   solo cuando la fecha cambió, igual que en el servidor)
 * @param {() => boolean} [exigirInicioFutura] lo mismo para la fecha de inicio
 */
export function reglasRangoFechas(
  obtenerInicio,
  obtenerFin,
  exigirFinFutura = () => true,
  exigirInicioFutura = () => true,
) {
  // Una fecha que ya pasó (solicitud con el plazo vencido) no limita el calendario de la otra:
  // si no, ninguna fecha sería elegible y el contratista no podría corregirlas.
  const vigente = (fecha) => !!fecha && aISO(fecha) >= hoyISO()
  const opcionesFechaInicio = (fecha) =>
    esDiaHabil(fecha) &&
    aISO(fecha) >= hoyISO() &&
    (!vigente(obtenerFin()) || inicioCompatible(fecha, obtenerFin()))
  const opcionesFechaFin = (fecha) =>
    esDiaHabil(fecha) &&
    (!exigirFinFutura() || aISO(fecha) >= hoyISO()) &&
    (!vigente(obtenerInicio()) || inicioCompatible(obtenerInicio(), fecha))
  const hintFechaFin = () =>
    obtenerInicio()
      ? `Entre el ${aDMY(finMinimo(obtenerInicio()))} y el ${aDMY(finMaximo(obtenerInicio()))}, días hábiles`
      : 'De 15 días a 1 mes después del inicio, en días hábiles'
  const reglasFechaInicio = [
    (val) => !!val || 'Seleccione la fecha inicial',
    (val) => !esFinDeSemana(val) || 'No puede ser sábado ni domingo',
    (val) => !esFestivo(aISO(val)) || 'No puede ser un día festivo',
    (val) => !exigirInicioFutura() || aISO(val) >= hoyISO() || 'No puede ser un día pasado',
  ]
  const reglasFechaFin = [
    (val) => !!val || 'Seleccione la fecha final',
    (val) => !esFinDeSemana(val) || 'No puede ser sábado ni domingo',
    (val) => !esFestivo(aISO(val)) || 'No puede ser un día festivo',
    (val) => !exigirFinFutura() || aISO(val) >= hoyISO() || 'No puede ser un día pasado',
    (val) =>
      !obtenerInicio() || aISO(val) >= aISO(obtenerInicio()) || 'Debe ser posterior al inicio',
    (val) =>
      !obtenerInicio() ||
      aISO(val) >= finMinimo(obtenerInicio()) ||
      `Mínimo ${DURACION_MINIMA_DIAS} días después del inicio`,
    (val) =>
      !obtenerInicio() ||
      aISO(val) <= finMaximo(obtenerInicio()) ||
      'Máximo 1 mes después del inicio',
  ]
  return { opcionesFechaInicio, opcionesFechaFin, hintFechaFin, reglasFechaInicio, reglasFechaFin }
}

// Plazo de la solicitud: vencido si la fecha de terminación ya pasó y no está finalizada
export const plazoVencido = (contrato) => {
  const fin = contrato?.fecha_fin ? aISO(contrato.fecha_fin) : ''
  return !!fin && contrato?.estado !== 'Finalizado' && fin < hoyISO()
}
// Días que faltan para la fecha de terminación (negativo si ya pasó); null si no tiene
export const diasParaVencer = (contrato) => {
  if (!contrato?.fecha_fin) return null
  const ms = new Date(`${aISO(contrato.fecha_fin)}T12:00:00Z`) - new Date(`${hoyISO()}T12:00:00Z`)
  return Math.round(ms / 86400000)
}
// Opciones del calendario para ampliar el plazo: días hábiles desde hoy hasta 1 mes después
export const opcionesAmpliarPlazo = (fecha) =>
  esDiaHabil(fecha) && aISO(fecha) >= hoyISO() && aISO(fecha) <= sumarUnMes(hoyISO())
// ¿Hay algún día válido para ampliar el plazo? (hábil, posterior a la terminación actual y como
// máximo un mes después de hoy). Si la terminación ya llega a ese límite, no hay nada que ampliar.
export const hayFechaParaAmpliar = (contrato) => {
  const limite = sumarUnMes(hoyISO())
  const fin = contrato?.fecha_fin ? aISO(contrato.fecha_fin) : ''
  let dia = fin && fin >= hoyISO() ? fin : hoyISO()
  for (let i = 0; i < 40; i++) {
    dia = new Date(new Date(`${dia}T12:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10)
    if (dia > limite) return false
    if (esDiaHabil(dia) && (!fin || dia > fin)) return true
  }
  return false
}
