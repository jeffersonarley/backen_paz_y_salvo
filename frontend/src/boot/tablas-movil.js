import { boot } from 'quasar/wrappers'

// En celulares, las tablas con la clase "tabla-movil" se muestran como tarjetas
// (ver app.scss). Aquí cada celda recibe el nombre de su columna en data-label
// para que aparezca a su lado. Se recalcula cuando la tabla cambia (paginación,
// filtros, carga de datos).
const etiquetaDe = (th) => {
  const copia = th.cloneNode(true)
  copia.querySelectorAll('.q-icon').forEach((icono) => icono.remove())
  return copia.textContent.trim().replace(/\s+/g, ' ')
}

const etiquetar = () => {
  document.querySelectorAll('.tabla-movil table').forEach((tabla) => {
    const encabezados = [...tabla.querySelectorAll(':scope > thead > tr:first-child > th')].map(
      etiquetaDe,
    )
    if (!encabezados.length) return
    tabla.querySelectorAll(':scope > tbody > tr').forEach((fila) => {
      let col = 0
      for (const celda of fila.children) {
        const etiqueta = encabezados[col] || ''
        if (celda.getAttribute('data-label') !== etiqueta)
          celda.setAttribute('data-label', etiqueta)
        col += Number(celda.getAttribute('colspan')) || 1
      }
    })
  })
}

export default boot(() => {
  if (typeof window === 'undefined' || !window.MutationObserver) return
  // El observador ya agrupa los cambios de cada ciclo; no se usa
  // requestAnimationFrame porque se pausa cuando la pestaña está en segundo plano.
  // Poner data-label no es un cambio de hijos, así que no vuelve a dispararlo.
  new MutationObserver(etiquetar).observe(document.body, { childList: true, subtree: true })
  etiquetar()
})
