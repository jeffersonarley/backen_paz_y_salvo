import { defineStore } from 'pinia'
import { ref } from 'vue'
import api from '../services/api'
import { limpiarDocumento, limpiarTelefono } from '../utils/validaciones.js'

export const useSupervisoresStore = defineStore('supervisores', () => {
  const supervisores = ref([])
  const cargando = ref(false)
  async function cargarSupervisores() {
    cargando.value = true
    try {
      const resp = await api.get('/usuarios?rol=Supervisor')
      const lista = Array.isArray(resp.data) ? resp.data : resp.data?.usuarios || []
      if (Array.isArray(lista)) {
        // Los desactivados no se listan (la cuenta se conserva para sus contratos)
        const desdeAtlas = lista.filter((u) => u.activo !== false).map((u, idx) => ({
          _id: (u._id || u.id || `sup_${idx}`).toString(),
          id: (u._id || u.id || `sup_${idx}`).toString(),
          documento: u.documento || '',
          nombre: u.nombre_completo || u.nombre,
          correo: u.correo_institucional || u.correo,
          telefono: u.telefono || '',
          cargo: u.cargo || '',
          dependencia:
            u.dependencia_id?.nombre_dependencia || u.dependencia || '',
          dependencia_id: u.dependencia_id?._id || u.dependencia_id || null,
          apoyo_supervision_id:
            u.apoyo_supervision_id?._id || u.apoyo_supervision_id || null,
          apoyo_supervision: u.apoyo_supervision_id?.nombre_completo || '',
          plantilla_predeterminada: u.plantilla_predeterminada || '',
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
        dependencia_id: nuevo.dependencia_id || null,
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
    await api.put(`/usuarios/${id}`, {
      nombre_completo: datos.nombre.trim().replace(/\s+/g, ' '),
      documento: limpiarDocumento(datos.documento),
      correo_institucional: datos.correo.trim().toLowerCase(),
      telefono: limpiarTelefono(datos.telefono),
      // Solo si se escribió una nueva contraseña
      ...(datos.password ? { password: datos.password } : {}),
      cargo: datos.cargo,
      dependencia_id: datos.dependencia_id || null,
      apoyo_supervision_id: datos.apoyo_supervision_id || null,
    })
    await cargarSupervisores()
  }

  // Desactiva la cuenta (no la borra) y recarga la lista desde el servidor
  async function desactivar(id) {
    if (!id) throw new Error('No se pudo identificar el supervisor.')
    await api.patch(`/usuarios/estado/${id}`, { activo: false })
    await cargarSupervisores()
  }

  return {
    supervisores,
    cargando,
    cargarSupervisores,
    agregar,
    editar,
    desactivar,
  }
})
