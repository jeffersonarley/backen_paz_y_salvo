// Festivos de Colombia (Ley Emiliani). Copia de backend/src/utils/festivos.js: si cambia uno,
// cambie el otro. Fechas como texto 'YYYY-MM-DD'.
const aTexto = (d) => d.toISOString().slice(0, 10)
const fecha = (anio, mes, dia) => new Date(Date.UTC(anio, mes - 1, dia, 12))
const sumar = (d, dias) => new Date(d.getTime() + dias * 86400000)
const alLunes = (d) => {
  const dia = d.getUTCDay()
  return dia === 1 ? d : sumar(d, (8 - dia) % 7)
}

// Domingo de Pascua (algoritmo de Meeus/Jones/Butcher)
export function domingoDePascua(anio) {
  const a = anio % 19
  const b = Math.floor(anio / 100)
  const c = anio % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const mes = Math.floor((h + l - 7 * m + 114) / 31)
  const dia = ((h + l - 7 * m + 114) % 31) + 1
  return fecha(anio, mes, dia)
}

const cache = new Map()

export function festivosColombia(anio) {
  if (cache.has(anio)) return cache.get(anio)
  const pascua = domingoDePascua(anio)
  const lista = [
    fecha(anio, 1, 1),
    fecha(anio, 5, 1),
    fecha(anio, 7, 20),
    fecha(anio, 8, 7),
    fecha(anio, 12, 8),
    fecha(anio, 12, 25),
    ...[
      [1, 6],
      [3, 19],
      [6, 29],
      [8, 15],
      [10, 12],
      [11, 1],
      [11, 11],
    ].map(([mes, dia]) => alLunes(fecha(anio, mes, dia))),
    sumar(pascua, -3),
    sumar(pascua, -2),
    alLunes(sumar(pascua, 43)),
    alLunes(sumar(pascua, 64)),
    alLunes(sumar(pascua, 71)),
  ]
  const conjunto = new Set(lista.map(aTexto))
  cache.set(anio, conjunto)
  return conjunto
}

export const esFestivo = (dia) => {
  const anio = Number(String(dia).slice(0, 4))
  return Number.isInteger(anio) && festivosColombia(anio).has(String(dia).slice(0, 10))
}
