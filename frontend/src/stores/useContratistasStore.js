import { defineStore } from 'pinia'
import { ref } from 'vue'
import api from '../services/api'
import { limpiarDocumento, limpiarTelefono } from '../utils/validaciones.js'
import { useAuthStore } from './authStore'

// Solo el Supervisor y el Administrador pueden consultar la lista de contratistas
const ROLES_CON_ACCESO = ['SUPERVISOR', 'ADMINISTRADOR']

export const useContratistasStore = defineStore('contratistas', () => {
  const contratistas = ref([])
  const cargando = ref(false)
  async function cargarContratistas() {
    const rol = String(useAuthStore().rolUsuario || '').toUpperCase()
    if (!ROLES_CON_ACCESO.includes(rol)) {
      contratistas.value = []
      return
    }
    cargando.value = true
    try {
      const resp = await api.get('/usuarios?rol=Contratista')
      const lista = Array.isArray(resp.data) ? resp.data : resp.data?.usuarios || []
      if (Array.isArray(lista)) {
        // Incluye los desactivados (activo: false): la página los muestra con un interruptor
        const desdeAtlas = lista.map((u, idx) => ({
          _id: (u._id || u.id || `con_${idx}`).toString(),
          id: (u._id || u.id || `con_${idx}`).toString(),
          documento: u.documento || '',
          nombre: u.nombre_completo || u.nombre,
          correo: u.correo_institucional || u.correo,
          telefono: u.telefono || '',
          cargo: u.cargo || '',
          supervisor: u.supervisor || u.supervisor_id?.nombre_completo || '',
          supervisor_id: u.supervisor_id?._id || u.supervisor_id || null,
          dependencia: u.dependencia || u.dependencia_id?.nombre_dependencia || '',
          dependencia_id: u.dependencia_id?._id || u.dependencia_id || null,
          activo: u.activo !== false,
          // Con solicitudes en revisión no se le puede cambiar el supervisor
          solicitudesEnRevision: u.solicitudes_en_revision || 0,
          // Con solicitudes o firmas la cuenta no se elimina (solo se desactiva)
          tieneHistorial: u.tiene_historial === true,
          password: '',
        }))

        contratistas.value = desdeAtlas
      }
    } catch (err) {
      console.warn('Cargando contratistas locales:', err.message)
    } finally {
      cargando.value = false
    }
  }

  // Cargar inmediatamente
  cargarContratistas()

  async function agregar(nuevoContratista) {
    try {
      await api.post('/usuarios', {
        nombre_completo: nuevoContratista.nombre.trim().replace(/\s+/g, ' '),
        correo_institucional: nuevoContratista.correo.trim().toLowerCase(),
        documento: limpiarDocumento(nuevoContratista.documento),
        telefono: limpiarTelefono(nuevoContratista.telefono),
        cargo: nuevoContratista.cargo || 'Contratista',
        password: nuevoContratista.password,
        rol: 'Contratista',
      })
      await cargarContratistas()
    } catch (err) {
      console.error('Error al guardar contratista en Atlas:', err)
      throw err
    }
  }

  // Guarda en el servidor y luego recarga desde él: la tabla solo muestra lo que quedó guardado
  async function editar(datos) {
    const id = datos._id || datos.id
    if (!id) throw new Error('No se pudo identificar el contratista a actualizar.')
    const resp = await api.put(`/usuarios/${id}`, {
      nombre_completo: datos.nombre.trim().replace(/\s+/g, ' '),
      documento: limpiarDocumento(datos.documento),
      correo_institucional: datos.correo.trim().toLowerCase(),
      telefono: limpiarTelefono(datos.telefono),
      // Solo si se escribió una nueva contraseña
      ...(datos.password ? { password: datos.password } : {}),
      cargo: datos.cargo,
      // Solo lo envía el Administrador (cambio de supervisor)
      ...(datos.supervisor_id !== undefined ? { supervisor_id: datos.supervisor_id } : {}),
    })
    await cargarContratistas()
    return resp.data
  }

  // Activa o desactiva la cuenta (nunca la borra) y recarga la lista desde el servidor
  async function cambiarEstado(id, activo) {
    if (!id) throw new Error('No se pudo identificar al contratista.')
    const resp = await api.patch(`/usuarios/estado/${id}`, { activo: !!activo })
    await cargarContratistas()
    return resp.data
  }

  // Borra la cuenta de un contratista (solo el administrador; el servidor la rechaza si tiene historial)
  async function eliminar(id) {
    if (!id) throw new Error('No se pudo identificar al contratista.')
    const resp = await api.delete(`/usuarios/${id}`)
    await cargarContratistas()
    return resp.data
  }

  return {
    contratistas,
    cargando,
    cargarContratistas,
    agregar,
    editar,
    cambiarEstado,
    eliminar,
  }
})
