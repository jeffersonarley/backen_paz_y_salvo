import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { useAuthStore } from './authStore'
import { useSolicitudesStore } from './useSolicitudesStore'
import { etiquetaEstado } from '../utils/estados'
import api from '../services/api'

function calcularTiempoRelativo(fecha) {
  if (!fecha) return 'reciente'
  const d = new Date(fecha)
  const dif = Date.now() - d.getTime()
  if (Number.isNaN(dif)) return 'reciente'
  const min = Math.floor(dif / 60000)
  if (min < 1) return 'hace un momento'
  if (min < 60) return `hace ${min} min`
  const hrs = Math.floor(min / 60)
  if (hrs < 24) return `hace ${hrs} h`
  const dias = Math.floor(hrs / 24)
  if (dias === 1) return 'ayer'
  if (dias < 7) return `hace ${dias} días`
  return d.toLocaleDateString('es-CO')
}

const NOMBRES_ROL = { ResponsableArea: 'Responsable de Área', Supervisor: 'Supervisor', Contratista: 'Contratista', Administrador: 'Administrador' }
const nombreRol = (rol) => NOMBRES_ROL[rol] || rol || 'Usuario'

// Aviso para una solicitud según su estado real (ver utils/estados.js) y el rol del lector
const ESTILOS = {
  info: { icono: 'hourglass_top', bg: '#e3f2fd', color: '#1565c0', badgeColor: 'primary' },
  borrador: { icono: 'edit_note', bg: '#f5f5f5', color: '#616161', badgeColor: 'grey-7' },
  firmas: { icono: 'groups', bg: '#fff8e1', color: '#b26a00', badgeColor: 'warning' },
  accion: { icono: 'draw', bg: '#f3e5f5', color: '#6a1b9a', badgeColor: 'purple' },
  rechazo: { icono: 'report_problem', bg: '#ffebee', color: '#c62828', badgeColor: 'negative' },
  listo: { icono: 'verified', bg: '#e8f5e9', color: '#2e7d32', badgeColor: 'positive' },
}

function construirAviso(s, rol) {
  const num = s.numeroContrato || 'N/A'
  const rad = s.numeroSolicitud || num
  const contratista = s.contratista || 'El contratista'
  const obs = s.observacionRechazo || ''
  const badge = etiquetaEstado(s.estado)
  const aviso = (estilo, titulo, descripcion) => ({ ...ESTILOS[estilo], badge, titulo, descripcion })

  if (rol === 'CONTRATISTA') {
    switch (s.estado) {
      case 'Borrador':
        return obs
          ? aviso('rechazo', 'Su supervisor le devolvió la solicitud', `Corrija la solicitud ${rad} (${num}) y vuelva a enviarla: "${obs}".`)
          : aviso('borrador', 'Solicitud en borrador', `Complete la solicitud ${rad} (${num}), adjunte el certificado de Mi Inventario y envíela a su supervisor.`)
      case 'EnProceso':
        return aviso('info', 'En revisión de su supervisor', `Su supervisor está revisando la solicitud ${rad} (${num}).`)
      case 'Pendiente de Firmas':
        return aviso('firmas', 'Las dependencias están firmando', `Su supervisor aprobó la solicitud ${rad} (${num}). Ahora firman las dependencias del formato.`)
      case 'Pendiente de Firma del Contratista':
        return aviso('accion', 'Falta su firma', `Todas las dependencias firmaron la solicitud ${rad} (${num}). Fírmela para cerrar su paz y salvo.`)
      case 'Rechazado':
        return aviso('rechazo', 'Una dependencia rechazó su solicitud', `Corrija la solicitud ${rad} (${num}) y vuelva a enviarla${obs ? `: "${obs}"` : '.'}`)
      case 'Finalizado':
        return aviso('listo', 'Paz y salvo emitido', `Su paz y salvo del contrato ${num} quedó cerrado. Ya puede descargarlo e imprimirlo.`)
      default:
        return aviso('info', `Solicitud ${badge.toLowerCase()}`, `Solicitud ${rad} (${num}).`)
    }
  }

  // Supervisor (o su apoyo de supervisión), Responsable de Área y Administrador
  switch (s.estado) {
    case 'Borrador':
      return null // un borrador solo lo ve su contratista
    case 'EnProceso':
      return s.puedeSupervisar
        ? aviso('accion', 'Solicitud por revisar', `${contratista} envió el contrato ${num}. Revísela y apruébela con su firma o devuélvala.`)
        : aviso('info', 'Solicitud en revisión del supervisor', `El contrato ${num} de ${contratista} está en revisión de su supervisor.`)
    case 'Pendiente de Firmas':
      return rol === 'RESPONSABLE_AREA'
        ? aviso('accion', 'Firma de su área requerida', `El contrato ${num} de ${contratista} espera la firma de su dependencia.`)
        : aviso('firmas', 'En firmas de las dependencias', `El contrato ${num} de ${contratista} está en firmas de las dependencias.`)
    case 'Pendiente de Firma del Contratista':
      return aviso('info', 'Falta la firma del contratista', `Las dependencias firmaron el contrato ${num}. Falta la firma de ${contratista}.`)
    case 'Rechazado':
      return aviso('rechazo', `Rechazo en el contrato ${num}`, `El contrato ${num} de ${contratista} fue rechazado${obs ? `: "${obs}"` : '.'}`)
    case 'Finalizado':
      return aviso('listo', 'Paz y salvo emitido', `El contrato ${num} de ${contratista} completó el trámite.`)
    default:
      return aviso('info', `Contrato ${num}`, `Estado: ${badge}.`)
  }
}

export const useNotificacionesStore = defineStore('notificaciones', () => {
  const notificaciones = ref([])
  const cargando = ref(false)
  const leidasSet = ref(new Set())

  const auth = useAuthStore()
  const solicitudesStore = useSolicitudesStore()

  function cargarLeidasDeStorage() {
    try {
      const uId = auth.usuario?.id || auth.usuario?._id || auth.usuario?.correo || 'default'
      const guardadas = JSON.parse(localStorage.getItem(`notifs_leidas_${uId}`) || '[]')
      leidasSet.value = new Set(guardadas)
    } catch {
      leidasSet.value = new Set()
    }
  }

  function guardarLeidasEnStorage() {
    try {
      const uId = auth.usuario?.id || auth.usuario?._id || auth.usuario?.correo || 'default'
      localStorage.setItem(`notifs_leidas_${uId}`, JSON.stringify([...leidasSet.value]))
    } catch {
      /* noop */
    }
  }

  const totalNoLeidas = computed(() => {
    return notificaciones.value.filter((n) => !n.leida).length
  })

  async function cargarNotificaciones() {
    cargando.value = true
    cargarLeidasDeStorage()

    try {
      if (solicitudesStore.cargarSolicitudes && (!solicitudesStore.solicitudes || solicitudesStore.solicitudes.length === 0)) {
        await solicitudesStore.cargarSolicitudes()
      }

      const solicitudes = solicitudesStore.solicitudes || []
      const rol = (auth.rolUsuario || '').toUpperCase()
      const lista = []

      // 1. El servidor ya entrega a cada rol solo las solicitudes que le corresponden
      // 2. Un aviso por solicitud, según su estado real y el rol de quien lo lee
      solicitudes.forEach((s) => {
        const aviso = construirAviso(s, rol)
        if (!aviso) return
        const fecha = s.updatedAt || s.createdAt || new Date().toISOString()
        // El id cambia con el estado: un cambio de estado vuelve a aparecer como nuevo
        const notifId = `${s._id}_${s.estado}_${s.observacionRechazo ? 'obs' : 'ok'}`
        lista.push({
          id: notifId,
          ...aviso,
          cuando: calcularTiempoRelativo(fecha),
          timestamp: new Date(fecha).getTime() || 0,
          solicitud: s,
          leida: leidasSet.value.has(notifId),
        })
      })

      // 3. Si es Administrador, agregar alertas de usuarios del sistema
      if (rol === 'ADMINISTRADOR') {
        try {
          const respU = await api.get('/usuarios')
          const usuarios = Array.isArray(respU.data) ? respU.data : respU.data?.usuarios || []
          usuarios.slice(0, 5).forEach((usr) => {
            const uNotifId = `usr_${usr._id || usr.correo}`
            lista.push({
              id: uNotifId,
              icono: 'person_add',
              bg: '#ede7f6',
              color: '#512da8',
              badge: nombreRol(usr.rol),
              badgeColor: 'deep-purple-7',
              titulo: 'Usuario registrado',
              descripcion: `Cuenta activa de ${usr.nombre_completo || usr.nombre} (${nombreRol(usr.rol)}).`,
              cuando: calcularTiempoRelativo(usr.createdAt),
              timestamp: new Date(usr.createdAt || 0).getTime(),
              leida: leidasSet.value.has(uNotifId),
            })
          })
        } catch {
          /* noop */
        }
      }

      // Ordenar: primero no leídas, luego por fecha más reciente
      lista.sort((a, b) => {
        if (!a.leida && b.leida) return -1
        if (a.leida && !b.leida) return 1
        return (b.timestamp || 0) - (a.timestamp || 0)
      })

      notificaciones.value = lista
    } catch (err) {
      console.error('Error cargando notificaciones:', err)
    } finally {
      cargando.value = false
    }
  }

  function marcarLeida(id) {
    if (!id) return
    leidasSet.value.add(id)
    guardarLeidasEnStorage()
    const item = notificaciones.value.find((n) => n.id === id)
    if (item) item.leida = true
  }

  function marcarTodasLeidas() {
    notificaciones.value.forEach((n) => {
      leidasSet.value.add(n.id)
      n.leida = true
    })
    guardarLeidasEnStorage()
  }

  return {
    notificaciones,
    cargando,
    totalNoLeidas,
    cargarNotificaciones,
    marcarLeida,
    marcarTodasLeidas,
  }
})
