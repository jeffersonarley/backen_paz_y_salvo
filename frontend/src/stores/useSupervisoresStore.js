import { defineStore } from 'pinia'
import { ref } from 'vue'
import api from '../services/api'
import { limpiarDocumento, limpiarTelefono } from '../utils/validaciones.js'

// Dependencias del usuario como llegan del servidor; si no trae la lista, la principal
function listaDependencias(u) {
  if (Array.isArray(u.dependencias) && u.dependencias.length) {
    return u.dependencias.map((d) => ({
      id: String(d._id),
      nombre: d.nombre_dependencia,
      activo: d.activo !== false,
    }))
  }
  const principal = u.dependencia_id
  if (!principal) return []
  return [
    {
      id: String(principal._id || principal),
      nombre: principal.nombre_dependencia || u.dependencia || '',
      activo: true,
    },
  ]
}

export const useSupervisoresStore = defineStore('supervisores', () => {
  const supervisores = ref([])
  const cargando = ref(false)
  async function cargarSupervisores() {
    cargando.value = true
    try {
      const resp = await api.get('/usuarios?rol=Supervisor')
      const lista = Array.isArray(resp.data) ? resp.data : resp.data?.usuarios || []
      if (Array.isArray(lista)) {
        // Incluye los desactivados (activo: false): la página los muestra con un interruptor
        const desdeAtlas = lista.map((u, idx) => ({
          _id: (u._id || u.id || `sup_${idx}`).toString(),
          id: (u._id || u.id || `sup_${idx}`).toString(),
          documento: u.documento || '',
          nombre: u.nombre_completo || u.nombre,
          correo: u.correo_institucional || u.correo,
          telefono: u.telefono || '',
          cargo: u.cargo || '',
          // Todas las dependencias por las que responde (la principal primero)
          dependencias: listaDependencias(u),
          dependencia: listaDependencias(u)
            .map((d) => d.nombre)
            .join(', '),
          dependencia_id: u.dependencia_id?._id || u.dependencia_id || null,
          dependencias_ids: listaDependencias(u).map((d) => d.id),
          apoyo_supervision_id:
            u.apoyo_supervision_id?._id || u.apoyo_supervision_id || null,
          apoyo_supervision: u.apoyo_supervision_id?.nombre_completo || '',
          plantilla_predeterminada: u.plantilla_predeterminada || '',
          activo: u.activo !== false,
          password: '',
        }))

        // Solo los supervisores reales de la base de datos
        supervisores.value = desdeAtlas
      }
    } catch (err) {
      console.warn('Cargando supervisores locales:', err.message)
    } finally {
      cargando.value = false
    }
  }

  // Cargar inmediatamente
  cargarSupervisores()

  async function agregar(nuevo) {
    try {
      await api.post('/usuarios', {
        nombre_completo: nuevo.nombre.trim().replace(/\s+/g, ' '),
        correo_institucional: nuevo.correo.trim().toLowerCase(),
        documento: limpiarDocumento(nuevo.documento),
        telefono: limpiarTelefono(nuevo.telefono),
        cargo: nuevo.cargo || 'Supervisor de Contratos',
        dependencias_ids: nuevo.dependencias_ids || [],
        apoyo_supervision_id: nuevo.apoyo_supervision_id || null,
        password: nuevo.password,
        rol: 'Supervisor',
      })
      await cargarSupervisores()
    } catch (err) {
      console.error('Error al guardar supervisor en Atlas:', err)
      throw err
    }
  }

  // Guarda en el servidor y luego recarga desde él: la tabla solo muestra lo que quedó guardado
  async function editar(datos) {
    const id = datos._id || datos.id
    if (!id) throw new Error('No se pudo identificar el supervisor a actualizar.')
    const resp = await api.put(`/usuarios/${id}`, {
      nombre_completo: datos.nombre.trim().replace(/\s+/g, ' '),
      documento: limpiarDocumento(datos.documento),
      correo_institucional: datos.correo.trim().toLowerCase(),
      telefono: limpiarTelefono(datos.telefono),
      // Solo si se escribió una nueva contraseña
      ...(datos.password ? { password: datos.password } : {}),
      cargo: datos.cargo,
      dependencias_ids: datos.dependencias_ids || [],
      apoyo_supervision_id: datos.apoyo_supervision_id || null,
    })
    await cargarSupervisores()
    return resp.data
  }

  // Activa o desactiva la cuenta (nunca la borra) y recarga la lista desde el servidor
  async function cambiarEstado(id, activo) {
    if (!id) throw new Error('No se pudo identificar al supervisor.')
    const resp = await api.patch(`/usuarios/estado/${id}`, { activo: !!activo })
    await cargarSupervisores()
    return resp.data
  }

  return {
    supervisores,
    cargando,
    cargarSupervisores,
    agregar,
    editar,
    cambiarEstado,
  }
})
