// Reglas de las fechas del contrato (el servidor también las valida en reglasContrato.js):
// días hábiles (lunes a viernes), terminación no pasada y duración de 15 días a 1 mes calendario.

// Fecha y hora actuales en Colombia (UTC-5), expresadas en los campos UTC de un Date
export const ahoraColombia = () => new Date(Date.now() - 5 * 60 * 60 * 1000)
export const hoyISO = () => ahoraColombia().toISOString().slice(0, 10)
// q-date entrega las fechas como 'YYYY/MM/DD'; el servidor, como ISO completo
export const aISO = (fecha) => String(fecha || '').replace(/\//g, '-').slice(0, 10)
export const esFinDeSemana = (fecha) => {
  const dia = new Date(`${aISO(fecha)}T12:00:00Z`).getUTCDay()
  return dia === 0 || dia === 6
}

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
 */
export function reglasRangoFechas(obtenerInicio, obtenerFin, exigirFinFutura = () => true) {
  const opcionesFechaInicio = (fecha) => !esFinDeSemana(fecha) && inicioCompatible(fecha, obtenerFin())
  const opcionesFechaFin = (fecha) =>
    !esFinDeSemana(fecha) &&
    (!exigirFinFutura() || aISO(fecha) >= hoyISO()) &&
    (!obtenerInicio() || inicioCompatible(obtenerInicio(), fecha))
  const hintFechaFin = () =>
    obtenerInicio()
      ? `Entre el ${aDMY(finMinimo(obtenerInicio()))} y el ${aDMY(finMaximo(obtenerInicio()))}, de lunes a viernes`
      : 'De 15 días a 1 mes después del inicio, de lunes a viernes'
  const reglasFechaInicio = [
    (val) => !!val || 'Seleccione la fecha inicial',
    (val) => !esFinDeSemana(val) || 'No puede ser sábado ni domingo',
  ]
  const reglasFechaFin = [
    (val) => !!val || 'Seleccione la fecha final',
    (val) => !esFinDeSemana(val) || 'No puede ser sábado ni domingo',
    (val) => !exigirFinFutura() || aISO(val) >= hoyISO() || 'No puede ser un día pasado',
    (val) => !obtenerInicio() || aISO(val) >= aISO(obtenerInicio()) || 'Debe ser posterior al inicio',
    (val) =>
      !obtenerInicio() ||
      aISO(val) >= finMinimo(obtenerInicio()) ||
      `Mínimo ${DURACION_MINIMA_DIAS} días después del inicio`,
    (val) =>
      !obtenerInicio() || aISO(val) <= finMaximo(obtenerInicio()) || 'Máximo 1 mes después del inicio',
  ]
  return { opcionesFechaInicio, opcionesFechaFin, hintFechaFin, reglasFechaInicio, reglasFechaFin }
}
