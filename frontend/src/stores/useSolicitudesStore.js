import { defineStore } from 'pinia'
import { ref } from 'vue'
import api from '../services/api'
import { fechaISOColombia } from '../utils/fechas.js'

/*
 * Store de solicitudes (contratos GCCON-F-088).
 * Fuente de verdad: el backend (MongoDB). No se usa localStorage/sessionStorage
 * para persistir datos del trámite; solo se mantiene el estado en memoria y se
 * sincroniza con la API.
 *
 * Flujo lineal (backend):
 *   Contratista crea (Borrador) -> Supervisor evalúa (aprueba -> Pendiente de
 *   Firmas / devuelve -> Borrador con observación) -> Áreas firman (todas ->
 *   Pendiente de Firma del Contratista; un rechazo -> Rechazado, el supervisor
 *   puede devolverlo a Borrador o re-aprobarlo) -> Contratista firma -> Finalizado.
 */

// Convierte un contrato del backend en el objeto canónico que consumen las vistas.
function mapearContrato(c, idx) {
  const num = c.numero_contrato || `CNT-${idx + 1}`
  const nom = c.nombre_contratista || c.contratista || c.usuario?.nombre_completo || 'Contratista'
  const dep =
    c.dependencia?.nombre_dependencia || (typeof c.dependencia === 'string' ? c.dependencia : '')
  const sup = c.supervisor?.nombre_completo || c.supervisor?.nombre || ''

  // Día de creación en hora de Colombia (en UTC, después de las 7 p. m. ya sería el día siguiente)
  const fch = fechaISOColombia(c.createdAt) || fechaISOColombia()

  const trazabilidad = Array.isArray(c.trazabilidad) ? c.trazabilidad : []
  const rechazos = trazabilidad.filter((t) => t.estado === 'Rechazado' && t.observacion_rechazo)

  // Marca de la vuelta actual del trámite: cambia en cada envío, rechazo o aprobación del
  // supervisor, aunque el estado se repita (p. ej. un segundo rechazo o un reenvío)
  const estado = c.estado || 'Borrador'
  let cicloAviso = null
  if (estado === 'Rechazado') {
    cicloAviso = rechazos.reduce((max, t) => {
      const f = t.fecha_firma || t.fecha || ''
      return f > max ? f : max
    }, '')
  } else if (['Pendiente de Firmas', 'Pendiente de Firma del Contratista', 'Finalizado'].includes(estado)) {
    cicloAviso = c.fecha_firma_supervisor || null
  } else {
    cicloAviso = c.fecha_envio || null
  }

  return {
    _id: c._id,
    id: c._id || num,
    numeroContrato: num,
    contrato: num,
    numeroSolicitud: `SOL-${String(num).replace(/\D/g, '').slice(-4).padStart(4, '0') || String(idx + 1).padStart(4, '0')}`,
    contratista: nom,
    nombreContratista: nom,
    nombre_contratista: nom,
    identificacion:
      c.identificacion_contratista || c.usuario?.documento || c.usuario?.identificacion || '',
    documentoContratista:
      c.identificacion_contratista || c.usuario?.documento || c.usuario?.identificacion || '',
    correo: c.correo_contratista || c.usuario?.correo_institucional || '',
    telefono: c.telefono || '',
    dependencia: dep,
    dependencia_id: c.dependencia?._id || c.dependencia || null,
    responsable: sup,
    supervisor: sup,
    supervisor_id: c.supervisor?._id || c.supervisor || null,
    // Lo calcula el servidor: el coordinador asignado o su apoyo de supervisión
    puedeSupervisar: c.puede_supervisar === true,
    comoApoyoSupervision: c.como_apoyo_supervision === true,
    // El coordinador le pidió a su apoyo que la atienda: { apoyo: { nombre_completo }, nota, fecha }
    atencionApoyo: c.atencion_apoyo || null,
    coordinadorCasillaPendiente: c.coordinador_casilla_pendiente === true,
    // Al usuario (responsable o coordinador) le falta firmar una casilla propia
    miCasillaPendiente: c.mi_casilla_pendiente === true,
    // Rango vigente en que el coordinador no está disponible: { desde, hasta } (AAAA-MM-DD)
    supervisorNoDisponible: c.supervisor_no_disponible || null,
    estado,
    cicloAviso: cicloAviso || null,
    fecha: fch,
    fechaSolicitud: fch,
    createdAt: c.createdAt || new Date().toISOString(),
    updatedAt: c.updatedAt || new Date().toISOString(),
    bienes: Array.isArray(c.bienes) ? c.bienes : [],
    ciudad: c.ciudad || 'San Gil',
    regional: c.regional || 'Santander',
    direccion: c.direccion_oficina || c.direccion || dep,
    objeto: c.objeto_contractual || '',
    objeto_contractual: c.objeto_contractual || '',
    numero_secop: c.numero_secop || '',
    fecha_contrato: c.fecha_contrato || null,
    fecha_inicio: c.fecha_inicio || null,
    fecha_fin: c.fecha_fin || null,
    causalTerminacion: c.causal_terminacion || 'LIQUIDACION_MUTUO_ACUERDO',
    clasificacion: c.clasificacion || 'Publica',
    valorObligacionesPendientes: c.valor_obligaciones_pendientes || '',
    plantilla_tipo: c.plantilla_tipo || 'COMPLETA',
    observacionRechazo:
      c.observaciones_supervisor ||
      c.observacion_rechazo ||
      (rechazos.length ? rechazos[rechazos.length - 1].observacion_rechazo : ''),
    observaciones_supervisor: c.observaciones_supervisor || null,
    // Bienes que el área marcó como pendientes de devolver en el último rechazo
    bienesFaltantes:
      c.estado === 'Rechazado' && rechazos.length
        ? rechazos[rechazos.length - 1].bienes_faltantes || []
        : [],
    firmas: Array.isArray(c.firmas) ? c.firmas : trazabilidad,
    trazabilidad,
    // Certificado de Mi Inventario adjunto (fila ALMACÉN E INVENTARIOS del formato)
    tieneCertificado: !!c.tiene_adjunto,
  }
}

export const useSolicitudesStore = defineStore('solicitudes', () => {
  const solicitudes = ref([])
  const cargando = ref(false)
  // Motivo por el que no se pudo cargar la lista (p. ej. un responsable sin dependencia asignada)
  const errorCarga = ref('')

  async function cargarSolicitudes() {
    cargando.value = true
    try {
      const resp = await api.get('/contratos')
      const lista = Array.isArray(resp.data) ? resp.data : resp.data?.contratos || []
      solicitudes.value = (Array.isArray(lista) ? lista : []).map(mapearContrato)
      errorCarga.value = ''
    } catch (err) {
      console.warn('No se pudieron cargar las solicitudes:', err.message)
      solicitudes.value = []
      errorCarga.value = err.response?.data?.mensaje || err.mensaje || 'No se pudieron cargar las solicitudes.'
    } finally {
      cargando.value = false
    }
  }

  // Carga inicial (idempotente)
  cargarSolicitudes()

  // Crea un contrato en el backend. Devuelve el _id del contrato creado.
  // Payload esperado (contrato contractual del backend):
  //   { numero, telefono, dependencia, bienes, objeto_contractual?, fecha_inicio?, fecha_fin? }
  async function agregarSolicitud(payload) {
    const numero = (
      payload.numero ||
      payload.numeroContrato ||
      payload.numero_contrato ||
      ''
    ).trim()
    const telefono = (payload.telefono || '').trim()
    const dependencia = payload.dependencia || payload.dependencia_id || ''
    const bienes = Array.isArray(payload.bienes) ? payload.bienes : []

    const resp = await api.post('/contratos', {
      // El número lo asigna el servidor; solo se envía si viene explícito
      ...(numero ? { numero } : {}),
      vigencia: payload.vigencia || undefined,
      telefono,
      dependencia,
      bienes,
      objeto_contractual: payload.objeto_contractual || payload.objeto || null,
      numero_secop: payload.numero_secop || undefined,
      fecha_contrato: payload.fecha_contrato || undefined,
      fecha_inicio: payload.fecha_inicio || payload.fechaInicio || null,
      fecha_fin: payload.fecha_fin || payload.fechaFin || null,
    })

    const contratoId = resp.data?.contrato?._id || null

    // Datos del formato GCCON-F-088 que elige el contratista: el servidor solo acepta estos tres
    // (la cédula, el nombre y la regional los toma de su cuenta y del trámite)
    if (contratoId) {
      const datosFormato = {
        causal_terminacion: payload.causalTerminacion,
        clasificacion: payload.clasificacion,
        ciudad: payload.ciudad,
      }
      const tieneDatos = Object.values(datosFormato).some(
        (v) => v !== undefined && v !== null && v !== '',
      )
      if (tieneDatos) {
        try {
          await api.put(`/contratos/${contratoId}/formato`, datosFormato)
        } catch (e) {
          console.warn('No se pudieron guardar los datos del formato:', e.message)
        }
      }
    }

    await cargarSolicitudes()
    return contratoId
  }

  // Actualiza un contrato en Borrador o Rechazado: datos contractuales.
  // Solo se envían los campos presentes, para no pisar datos del formato con valores por defecto
  // (la ciudad, la clasificación y la causal se eligen desde el certificado).
  async function actualizarSolicitud(idBusqueda, datos) {
    const item = solicitudes.value.find(
      (s) =>
        String(s._id || '') === String(idBusqueda || '') ||
        String(s.id || '') === String(idBusqueda || '') ||
        String(s.numeroContrato || '') === String(idBusqueda || ''),
    )
    const idParaApi = (item && (item._id || item.id)) || idBusqueda
    if (!idParaApi) return null

    const soloDefinidos = (obj) =>
      Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined))

    // 1. Datos contractuales (el número de contrato lo asigna el sistema y no se envía)
    await api.put(
      `/contratos/${idParaApi}`,
      soloDefinidos({
        telefono: datos.telefono,
        dependencia: datos.dependencia || datos.dependencia_id || undefined,
        objeto_contractual: datos.objeto_contractual ?? datos.objeto,
        numero_secop: datos.numero_secop,
        fecha_contrato: datos.fecha_contrato,
        fecha_inicio: datos.fecha_inicio,
        fecha_fin: datos.fecha_fin,
        // Inventario completo (si se envía, reemplaza los bienes del contrato)
        bienes: Array.isArray(datos.bienes) ? datos.bienes : undefined,
      }),
    )

    // La cédula del formato no se envía: el servidor la toma de la cuenta del contratista

    await cargarSolicitudes()
    return item
  }

  // Los cambios de estado NO se hacen por aquí: el estado evoluciona por el flujo
  // (evaluación del supervisor, firma de áreas y firma del contratista). Se conserva
  // para compatibilidad con vistas antiguas, aplicando solo en memoria sin inventar estados.
  function cambiarEstado(idBusqueda, nuevoEstado, motivo = '') {
    const item = solicitudes.value.find(
      (s) =>
        String(s._id || '') === String(idBusqueda || '') ||
        String(s.id || '') === String(idBusqueda || '') ||
        String(s.numeroContrato || '') === String(idBusqueda || ''),
    )
    if (item) {
      item.estado = nuevoEstado
      if (motivo) item.observacionRechazo = motivo
    }
    return item
  }

  // Evaluación del Supervisor (manual de usuario 5.1):
  //   aprobado=true  -> Pendiente de Firmas (abre un casillero por dependencia activa)
  //   aprobado=false -> vuelve a Borrador con la observación para que el contratista corrija
  // Al aprobar, el supervisor firma la fila 14 del formato (firmaSupervisor: data URL PNG)
  async function evaluarSolicitud(
    contratoId,
    aprobado,
    observaciones = '',
    firmaSupervisor = null,
  ) {
    const resp = await api.put(`/contratos/evaluar/${contratoId}`, {
      aprobado,
      observaciones_supervisor: aprobado ? undefined : observaciones,
      firma_supervisor: aprobado ? firmaSupervisor : undefined,
    })
    await cargarSolicitudes()
    return resp.data
  }

  // Supervisor, su apoyo o el administrador amplían la fecha de terminación (máx. 1 mes desde hoy)
  async function ampliarPlazo(contratoId, fechaFin, motivo = '') {
    const resp = await api.put(`/contratos/${contratoId}/plazo`, {
      fecha_fin: fechaFin,
      motivo: motivo || undefined,
    })
    await cargarSolicitudes()
    return resp.data
  }

  // El coordinador le pide a su apoyo de supervisión que atienda la revisión (le llega un correo)
  async function pedirApoyo(contratoId, nota = '') {
    const resp = await api.put(`/contratos/${contratoId}/apoyo`, { nota: nota || undefined })
    await cargarSolicitudes()
    return resp.data
  }

  // El coordinador retoma la solicitud que le había pedido a su apoyo
  async function retirarPedidoApoyo(contratoId) {
    const resp = await api.delete(`/contratos/${contratoId}/apoyo`)
    await cargarSolicitudes()
    return resp.data
  }

  // Certificado de Mi Inventario (PDF, máx. 3 MB): lo adjunta el contratista antes de enviar
  async function subirCertificado(contratoId, archivo) {
    const base64 = await new Promise((resolve, reject) => {
      const lector = new FileReader()
      lector.onload = () => resolve(String(lector.result).split(',').pop())
      lector.onerror = () => reject(new Error('No se pudo leer el archivo.'))
      lector.readAsDataURL(archivo)
    })
    const resp = await api.post(`/contratos/${contratoId}/adjunto`, {
      nombre: archivo.name || 'certificado-miinventario.pdf',
      archivo_base64: base64,
    })
    await cargarSolicitudes()
    return resp.data
  }

  // Descarga el certificado adjunto y lo abre en otra pestaña
  async function descargarCertificado(contratoId) {
    const resp = await api.get(`/contratos/${contratoId}/adjunto`, { responseType: 'blob' })
    const url = URL.createObjectURL(new Blob([resp.data], { type: 'application/pdf' }))
    window.open(url, '_blank', 'noopener')
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  }

  // Trámite lineal: el contratista envía su solicitud (Borrador/Rechazado) al supervisor -> EnProceso
  async function enviarSolicitud(contratoId) {
    const resp = await api.put(`/contratos/${contratoId}/enviar`)
    await cargarSolicitudes()
    return resp.data
  }

  // Dictamen de rechazo de un área (RF-008): registra el rechazo en el backend.
  // dependenciaId: casilla que se rechaza (quien responde por varias dependencias elige cuál)
  async function rechazarSolicitudConDictamen(
    idBusqueda,
    observacion,
    bienesFaltantes = [],
    dependenciaId = null,
  ) {
    const item = solicitudes.value.find(
      (s) =>
        String(s._id || '') === String(idBusqueda || '') ||
        String(s.id || '') === String(idBusqueda || '') ||
        String(s.numeroContrato || '') === String(idBusqueda || ''),
    )
    const contratoId = (item && (item._id || item.id)) || idBusqueda
    if (!contratoId) return item

    await api.post('/firmas/procesar', {
      contratoId,
      accion: 'Rechazar',
      observacion_rechazo: observacion,
      // El servidor guarda cuáles faltan (descripción y código) para mostrárselos al contratista
      bienes_faltantes: bienesFaltantes.map((b) => String(b._id || b.id || '')).filter(Boolean),
      ...(dependenciaId ? { dependencia_id: dependenciaId } : {}),
    })

    await cargarSolicitudes()
    if (item) {
      item.estado = 'Rechazado'
      item.observacionRechazo = observacion
      item.bienesFaltantes = bienesFaltantes
    }
    return item
  }

  async function eliminarSolicitud(idBusqueda) {
    const item = solicitudes.value.find(
      (s) =>
        String(s._id || '') === String(idBusqueda || '') ||
        String(s.id || '') === String(idBusqueda || '') ||
        String(s.numeroContrato || '') === String(idBusqueda || ''),
    )
    if (!item) return null
    await api.delete(`/contratos/${item._id || item.id}`)
    await cargarSolicitudes()
    return item
  }

  function obtenerSolicitudPorId(id) {
    return solicitudes.value.find(
      (s) =>
        String(s.id || '') === String(id || '') ||
        String(s.numeroSolicitud || '') === String(id || '') ||
        String(s.numeroContrato || '') === String(id || '') ||
        String(s._id || '') === String(id || ''),
    )
  }

  function obtenerPorCodigo(codigo) {
    if (!codigo) return null
    const c = String(codigo).toLowerCase()
    return solicitudes.value.find(
      (s) =>
        (s.id && String(s.id).toLowerCase() === c) ||
        (s._id && String(s._id).toLowerCase() === c) ||
        (s.numeroSolicitud && String(s.numeroSolicitud).toLowerCase() === c) ||
        (s.numeroContrato && String(s.numeroContrato).toLowerCase() === c) ||
        (s.contrato && String(s.contrato).toLowerCase() === c),
    )
  }

  return {
    solicitudes,
    cargando,
    errorCarga,
    cargarSolicitudes,
    agregarSolicitud,
    actualizarSolicitud,
    cambiarEstado,
    eliminarSolicitud,
    rechazarSolicitudConDictamen,
    evaluarSolicitud,
    ampliarPlazo,
    pedirApoyo,
    retirarPedidoApoyo,
    enviarSolicitud,
    subirCertificado,
    descargarCertificado,
    obtenerSolicitudPorId,
    obtenerPorCodigo,
  }
})
