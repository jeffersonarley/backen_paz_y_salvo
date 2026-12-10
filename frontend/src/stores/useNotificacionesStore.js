import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { useAuthStore } from './authStore'
import { useSolicitudesStore } from './useSolicitudesStore'
import { etiquetaEstado } from '../utils/estados'
import { plazoVencido, aDMY } from '../utils/rangoFechas.js'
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
// El administrador ve las cuentas creadas en estos últimos días
const DIAS_CUENTAS_NUEVAS = 7

// Aviso para una solicitud según su estado real (ver utils/estados.js) y el rol del lector
const ESTILOS = {
  info: { icono: 'hourglass_top', bg: '#e3f2fd', color: '#1565c0', badgeColor: 'primary' },
  borrador: { icono: 'edit_note', bg: '#f5f5f5', color: '#616161', badgeColor: 'grey-7' },
  firmas: { icono: 'groups', bg: '#fff8e1', color: '#b26a00', badgeColor: 'warning' },
  accion: { icono: 'draw', bg: '#f3e5f5', color: '#6a1b9a', badgeColor: 'purple' },
  rechazo: { icono: 'report_problem', bg: '#ffebee', color: '#c62828', badgeColor: 'negative' },
  listo: { icono: 'verified', bg: '#e8f5e9', color: '#2e7d32', badgeColor: 'positive' },
}

// Si la fecha de terminación ya pasó, el aviso lo dice (el trámite sigue)
function construirAviso(s, rol) {
  const base = construirAvisoSegunEstado(s, rol)
  if (!base || !plazoVencido(s)) return base
  return {
    ...base,
    descripcion: `${base.descripcion} Plazo vencido el ${aDMY(s.fecha_fin)}.`,
  }
}

function construirAvisoSegunEstado(s, rol) {
  const num = s.numeroContrato || 'N/A'
  const rad = s.numeroSolicitud || num
  const contratista = s.contratista || 'El contratista'
  const obs = s.observacionRechazo || ''
  const badge = etiquetaEstado(s.estado)
  // destino: adónde lleva el clic, solo cuando hay algo que hacer allí; los avisos informativos no redirigen
  const aviso = (estilo, titulo, descripcion, destino = null) => ({ ...ESTILOS[estilo], badge, titulo, descripcion, destino })

  if (rol === 'CONTRATISTA') {
    switch (s.estado) {
      case 'Borrador':
        return obs
          ? aviso('rechazo', 'Su supervisor le devolvió la solicitud', `Corrija la solicitud ${rad} (${num}) y vuelva a enviarla. Motivo: "${obs}"`, 'certificado')
          : aviso('borrador', 'Solicitud en borrador', `Complete la solicitud ${rad} (${num}), adjunte el certificado de Mi Inventario y envíela a su supervisor.`, 'certificado')
      case 'EnProceso':
        return aviso('info', 'En revisión de su supervisor', `Su supervisor está revisando la solicitud ${rad} (${num}).`)
      case 'Pendiente de Firmas':
        return aviso('firmas', 'Las dependencias están firmando', `Su supervisor aprobó la solicitud ${rad} (${num}). Ahora firman las dependencias del formato.`)
      case 'Pendiente de Firma del Contratista':
        return aviso('accion', 'Falta su firma', `Todas las dependencias firmaron la solicitud ${rad} (${num}). Fírmela para cerrar su paz y salvo.`, 'firmar-contratista')
      case 'Rechazado':
        return aviso('rechazo', 'Una dependencia rechazó su solicitud', `Corrija la solicitud ${rad} (${num}) y vuelva a enviarla${obs ? `: "${obs}"` : '.'}`, 'certificado')
      case 'Finalizado':
        return aviso('listo', 'Paz y salvo emitido', `Su paz y salvo del contrato ${num} quedó cerrado. Ya puede descargarlo e imprimirlo.`, 'certificado')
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
        ? aviso('accion', 'Solicitud por revisar', `${contratista} envió el contrato ${num}. Revísela y apruébela con su firma o devuélvala.`, 'certificado')
        : aviso('info', 'Solicitud en revisión del supervisor', `El contrato ${num} de ${contratista} está en revisión de su supervisor.`)
    case 'Pendiente de Firmas':
      // La firma solo se le pide a quien aún tiene una casilla propia pendiente
      if (s.miCasillaPendiente) {
        return aviso('accion', 'Firma de su área requerida', `El contrato ${num} de ${contratista} espera la firma de su dependencia.`, 'firmas')
      }
      // Sin casilla propia pendiente (ya firmó, o la ve como apoyo de supervisión): solo informa
      return aviso('firmas', 'En firmas de las dependencias', `El contrato ${num} de ${contratista} está en firmas de las dependencias.`)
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

const MAX_IDS_GUARDADOS = 1000
// Las notificaciones se eliminan solas pasados estos días desde su fecha
export const DIAS_VIGENCIA_NOTIFICACIONES = 7

export const useNotificacionesStore = defineStore('notificaciones', () => {
  const notificaciones = ref([])
  const cargando = ref(false)
  const leidasSet = ref(new Set())
  // Las que el usuario eliminó: no vuelven a salir (una nueva vuelta del trámite trae otro id)
  const eliminadasSet = ref(new Set())

  const auth = useAuthStore()
  const solicitudesStore = useSolicitudesStore()

  const claveUsuario = () =>
    auth.usuario?.id || auth.usuario?._id || auth.usuario?.correo || 'default'

  function leerIds(nombre) {
    try {
      const guardadas = JSON.parse(localStorage.getItem(`${nombre}_${claveUsuario()}`) || '[]')
      return new Set(Array.isArray(guardadas) ? guardadas : [])
    } catch {
      return new Set()
    }
  }

  function guardarIds(nombre, set) {
    try {
      // Cada vuelta de un trámite agrega un id: se guardan solo los más recientes
      const ids = [...set].slice(-MAX_IDS_GUARDADOS)
      localStorage.setItem(`${nombre}_${claveUsuario()}`, JSON.stringify(ids))
    } catch {
      /* noop */
    }
  }

  function cargarLeidasDeStorage() {
    leidasSet.value = leerIds('notifs_leidas')
    eliminadasSet.value = leerIds('notifs_eliminadas')
  }

  function guardarLeidasEnStorage() {
    guardarIds('notifs_leidas', leidasSet.value)
  }

  const totalNoLeidas = computed(() => {
    return notificaciones.value.filter((n) => !n.leida).length
  })

  const totalLeidas = computed(() => notificaciones.value.filter((n) => n.leida).length)

  async function cargarNotificaciones() {
    cargando.value = true
    cargarLeidasDeStorage()

    try {
      // Siempre se consultan de nuevo: con la lista guardada en memoria, «Actualizar» no traía
      // los cambios y, tras cambiar de cuenta sin recargar, se veían avisos de la cuenta anterior
      if (solicitudesStore.cargarSolicitudes) await solicitudesStore.cargarSolicitudes()

      const solicitudes = solicitudesStore.solicitudes || []
      const rol = (auth.rolUsuario || '').toUpperCase()
      const lista = []

      // 1. El servidor ya entrega a cada rol solo las solicitudes que le corresponden
      // 2. Un aviso por solicitud, según su estado real y el rol de quien lo lee
      solicitudes.forEach((s) => {
        const aviso = construirAviso(s, rol)
        if (!aviso) return
        // Fecha del aviso: la del último cambio (o la del rechazo, que se guarda en la casilla)
        const cambio = s.updatedAt || s.createdAt || new Date().toISOString()
        const fecha =
          s.cicloAviso && new Date(s.cicloAviso).getTime() > new Date(cambio).getTime()
            ? s.cicloAviso
            : cambio
        // El id cambia con el estado y con cada vuelta del trámite (reenvío, nuevo rechazo o nueva
        // aprobación): un aviso que se repite vuelve a aparecer como nuevo
        const ciclo = s.cicloAviso ? `_${new Date(s.cicloAviso).getTime() || s.cicloAviso}` : ''
        const notifId = `${s._id}_${s.estado}_${s.observacionRechazo ? 'obs' : 'ok'}${ciclo}`
        lista.push({
          id: notifId,
          ...aviso,
          cuando: calcularTiempoRelativo(fecha),
          timestamp: new Date(fecha).getTime() || 0,
          solicitud: s,
          leida: leidasSet.value.has(notifId),
        })
      })

      // 3. Administrador: cuentas creadas en los últimos días (las más recientes primero, sin
      // incluir la propia). Es un aviso informativo: no lleva a ninguna parte.
      if (rol === 'ADMINISTRADOR') {
        try {
          const respU = await api.get('/usuarios')
          const usuarios = Array.isArray(respU.data) ? respU.data : respU.data?.usuarios || []
          const propio = String(auth.usuario?.id || auth.usuario?._id || '')
          const desde = Date.now() - DIAS_CUENTAS_NUEVAS * 24 * 60 * 60 * 1000
          usuarios
            .filter((usr) => String(usr._id) !== propio && new Date(usr.createdAt || 0).getTime() >= desde)
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
            .slice(0, 10)
            .forEach((usr) => {
              const uNotifId = `usr_${usr._id || usr.correo_institucional}`
              const inactiva = usr.activo === false
              lista.push({
                id: uNotifId,
                icono: 'person_add',
                bg: '#ede7f6',
                color: '#512da8',
                badge: nombreRol(usr.rol),
                badgeColor: 'deep-purple-7',
                titulo: 'Cuenta nueva',
                descripcion: `Se creó la cuenta de ${usr.nombre_completo || usr.nombre} (${nombreRol(usr.rol)})${inactiva ? '; hoy está inactiva' : ''}.`,
                destino: null,
                cuando: calcularTiempoRelativo(usr.createdAt),
                timestamp: new Date(usr.createdAt || 0).getTime(),
                leida: leidasSet.value.has(uNotifId),
              })
            })
        } catch {
          /* noop */
        }
      }

      // Fuera las eliminadas por el usuario y las que pasaron los días de vigencia
      const limite = Date.now() - DIAS_VIGENCIA_NOTIFICACIONES * 24 * 60 * 60 * 1000
      const vigentes = lista.filter(
        (n) => !eliminadasSet.value.has(n.id) && !(n.timestamp > 0 && n.timestamp < limite),
      )

      // Ordenar: primero no leídas, luego por fecha más reciente
      vigentes.sort((a, b) => {
        if (!a.leida && b.leida) return -1
        if (a.leida && !b.leida) return 1
        return (b.timestamp || 0) - (a.timestamp || 0)
      })

      notificaciones.value = vigentes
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

  // Quita de la lista las notificaciones ya leídas; devuelve cuántas se eliminaron
  function eliminarLeidas() {
    const leidas = notificaciones.value.filter((n) => n.leida)
    if (!leidas.length) return 0
    leidas.forEach((n) => eliminadasSet.value.add(n.id))
    guardarIds('notifs_eliminadas', eliminadasSet.value)
    notificaciones.value = notificaciones.value.filter((n) => !n.leida)
    return leidas.length
  }

  return {
    notificaciones,
    cargando,
    totalNoLeidas,
    totalLeidas,
    cargarNotificaciones,
    marcarLeida,
    marcarTodasLeidas,
    eliminarLeidas,
  }
})
