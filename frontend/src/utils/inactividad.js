// Cierre de sesión por inactividad (RF-03). La última actividad se guarda en localStorage para que
// sea la misma en todas las pestañas y también cuente cuando se cierra la pestaña y se vuelve luego.
export const TIEMPO_INACTIVIDAD = 15 * 60 * 1000 // 15 minutos
export const CLAVE_ULTIMA_ACTIVIDAD = 'ultima_actividad'

export function ultimaActividad() {
  try {
    const valor = Number(localStorage.getItem(CLAVE_ULTIMA_ACTIVIDAD))
    return Number.isFinite(valor) ? valor : 0
  } catch {
    return 0
  }
}

export function marcarActividad(ahora = Date.now()) {
  try {
    localStorage.setItem(CLAVE_ULTIMA_ACTIVIDAD, String(ahora))
  } catch {
    /* noop */
  }
}

export function olvidarActividad() {
  try {
    localStorage.removeItem(CLAVE_ULTIMA_ACTIVIDAD)
  } catch {
    /* noop */
  }
}

// Sin registro (sesiones de antes de este control) no se considera inactiva
export function sesionInactiva(ahora = Date.now()) {
  const ultima = ultimaActividad()
  return ultima > 0 && ahora - ultima > TIEMPO_INACTIVIDAD
}
