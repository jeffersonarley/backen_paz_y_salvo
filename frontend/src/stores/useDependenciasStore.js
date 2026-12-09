import { defineStore } from 'pinia'
import { ref } from 'vue'
import api from '../services/api'

export const useDependenciasStore = defineStore('dependencias', () => {
  const dependencias = ref([])
  const cargando = ref(false)

  const normalizarResponsable = (r) => ({
    id: String(r?._id || r?.id || ''),
    nombre: r?.nombre_completo || r?.nombre || 'Responsable',
    correo: r?.correo_institucional || r?.correo || '',
    rol: r?.rol || '',
    // Cuenta desactivada: ya no puede firmar
    activo: r?.activo !== false,
  })

  async function cargarDependencias() {
    cargando.value = true
    try {
      const resp = await api.get('/dependencias')
      const lista = Array.isArray(resp.data) ? resp.data : resp.data?.dependencias || []
      if (Array.isArray(lista)) {
        const desdeAtlas = lista.map((d, idx) => {
          const responsables = Array.isArray(d.responsables_ids)
            ? d.responsables_ids.map(normalizarResponsable).filter((r) => r.id)
            : []
          const principal = d.responsable_id ? normalizarResponsable(d.responsable_id) : null
          const todos = [...responsables]
          if (principal && !todos.some((r) => r.id === principal.id)) {
            todos.unshift(principal)
          }
          return {
            _id: d._id?.toString() || `dep_${idx}`,
            id: d._id?.toString() || `dep_${idx}`,
            _idReal: d._id?.toString() || null,
            codigo: d.codigo || `DEP-${String(idx + 1).padStart(2, '0')}`,
            nombre: d.nombre_dependencia || d.nombre || 'Área Dependencia',
            responsables: todos,
            responsable: todos[0]?.nombre || 'Sin responsable asignado',
            responsable_id: todos[0]?.id || null,
            correo: todos[0]?.correo || '',
            estado: d.activo === false ? 'Inactiva' : 'Activa',
            // Almacén: no tiene casilla de firma (se anexa el reporte de Mi Inventario)
            sinFirma: d.sin_firma === true,
          }
        })

        // Si la API responde, se muestran solo las dependencias reales (sin datos de ejemplo)
        dependencias.value = desdeAtlas
      }
    } catch (err) {
      console.warn('Cargando dependencias locales en fallback:', err.message)
    } finally {
      cargando.value = false
    }
  }

  // Cargar inmediatamente
  cargarDependencias()

  async function agregar(nuevaDependencia) {
    const idsResponsables = (nuevaDependencia.responsables || [])
      .map((r) => r?.id || r)
      .filter(Boolean)

    try {
      await api.post('/dependencias', {
        nombre_dependencia: nuevaDependencia.nombre || nuevaDependencia.nombre_dependencia,
        codigo: nuevaDependencia.codigo,
        responsable_ids: idsResponsables,
        correo: nuevaDependencia.correo,
        activo: nuevaDependencia.estado !== 'Inactivo' && nuevaDependencia.estado !== 'Inactiva',
      })
      await cargarDependencias()
      return { ok: true }
    } catch (err) {
      // Sin respaldo local: si el servidor no la guardó, no se muestra como creada
      console.warn('No se pudo registrar la dependencia:', err.message)
      return { ok: false, mensaje: err.response?.data?.mensaje || err.message }
    }
  }

  async function editar(indiceOId, datosActualizados) {
    // La vista envía el id real de la base de datos; se acepta también la posición en la lista
    let indice = -1
    if (typeof indiceOId === 'number') {
      indice = indiceOId
    } else if (indiceOId) {
      const id = String(indiceOId)
      indice = dependencias.value.findIndex(
        (item) => String(item._idReal || item._id || item.id) === id,
      )
    }
    if (indice > -1 && indice < dependencias.value.length) {
      const actual = dependencias.value[indice]
      dependencias.value[indice] = { ...actual, ...datosActualizados }

      const idAtlas = actual?._idReal || actual?._id || actual?.id
      if (idAtlas && idAtlas.length === 24) {
        try {
          const { data: dataDep } = await api.put(`/dependencias/${idAtlas}`, {
            nombre_dependencia:
              datosActualizados.nombre || datosActualizados.nombre_dependencia || actual.nombre,
            activo:
              datosActualizados.estado !== 'Inactivo' && datosActualizados.estado !== 'Inactiva',
          })

          const idsResponsables = (datosActualizados.responsables || [])
            .map((r) => r?.id || r)
            .filter(Boolean)

          const { data: dataResp } = await api.put(`/dependencias/${idAtlas}/responsables`, {
            responsable_ids: idsResponsables,
          })

          await cargarDependencias()
          // Avisos del servidor (firmas pendientes al desactivar o al quedar sin responsables)
          const aviso = [dataDep?.aviso, dataResp?.aviso].filter(Boolean).join(' ')
          return { ok: true, aviso }
        } catch (err) {
          console.warn('Error al editar dependencia en Atlas:', err.message)
          await cargarDependencias()
          return { ok: false, mensaje: err.response?.data?.mensaje || err.message }
        }
      }
      return { ok: true }
    }
    return { ok: false }
  }

  async function eliminar(codigoOId) {
    // Se busca primero por el id real de la base de datos: el "codigo" es un indice
    // de la tabla y puede cambiar de posicion al recargar (podria alternar otra dependencia)
    const dep = dependencias.value.find(
      (item) =>
        item._id === codigoOId ||
        item.id === codigoOId ||
        (codigoOId && item._id?.toString() === String(codigoOId)) ||
        item.codigo === codigoOId,
    )
    if (!dep) return { ok: false, mensaje: 'No se encontró la dependencia a actualizar.' }

    const nuevoEstado =
      dep.estado === 'Inactiva' || dep.estado === 'Inactivo' ? 'Activa' : 'Inactiva'
    dep.estado = nuevoEstado
    const idAtlas = dep?._idReal || dep?._id || dep?.id

    if (idAtlas && idAtlas.length === 24) {
      try {
        // Solo cambia el estado (nunca se borra la dependencia): se indica el estado deseado
        // en lugar de "alternar", para que un doble clic no deshaga el cambio
        const { data } = await api.put(`/dependencias/${idAtlas}`, {
          activo: nuevoEstado === 'Activa',
        })
        await cargarDependencias()
        return { ok: true, aviso: data?.aviso }
      } catch (err) {
        console.warn('Error al actualizar estado de dependencia en Atlas:', err.message)
        await cargarDependencias()
        return { ok: false, mensaje: err.response?.data?.mensaje || err.message }
      }
    }

    await cargarDependencias()
    return { ok: true }
  }

  return {
    dependencias,
    cargando,
    cargarDependencias,
    agregar,
    editar,
    eliminar,
  }
})
