<template>
  <q-page class="dashboard q-pa-md q-pa-md-lg">
    <!-- Encabezado -->
    <div class="encabezado row items-center q-col-gutter-md q-mb-lg">
      <div class="col-12 col-md">
        <div class="text-caption text-grey-7">{{ fechaActual }}</div>
        <div class="text-h5 text-weight-bold text-grey-9 q-mt-xs">
          {{ saludo }}, {{ primerNombre }}
        </div>
        <div class="row items-center q-gutter-sm q-mt-xs">
          <q-chip dense square color="primary" text-color="white" :icon="perfil.icono" class="q-ml-none">
            {{ perfil.rol }}
          </q-chip>
          <span class="text-body2 text-grey-7">{{ perfil.resumen }}</span>
        </div>
      </div>
      <div v-if="accionPrincipal" class="col-12 col-md-auto">
        <q-btn
          unelevated
          color="primary"
          :icon="accionPrincipal.icono"
          :label="accionPrincipal.label"
          :to="accionPrincipal.to"
          class="full-width"
        />
      </div>
    </div>

    <q-banner v-if="error" rounded class="bg-red-1 text-negative q-mb-md">
      <template #avatar><q-icon name="cloud_off" /></template>
      {{ error }}
      <template #action>
        <q-btn flat color="negative" label="Reintentar" @click="cargar" />
      </template>
    </q-banner>

    <!-- Coordinador con un periodo de no disponible en curso: su apoyo atiende sus solicitudes -->
    <q-banner v-if="miAusencia" rounded class="bg-deep-orange-1 text-deep-orange-10 q-mb-md">
      <template #avatar><q-icon name="event_busy" color="deep-orange" /></template>
      <span class="text-weight-bold">Está marcado como no disponible hasta el {{ aDMY(miAusencia.hasta) }}.</span>
      Mientras tanto sus solicitudes las atiende su apoyo de supervisión, que también firma en su nombre las casillas que usted tenga pendientes.
      <template #action>
        <q-btn flat color="deep-orange-10" label="Cambiarlo en Mi perfil" :to="{ name: 'perfil' }" />
      </template>
    </q-banner>

    <!-- Métricas del rol -->
    <div class="row q-col-gutter-md">
      <div v-for="t in tarjetas" :key="t.titulo" class="col-12 col-sm-6" :class="claseColumna">
        <DashboardCard v-bind="t" :cargando="cargando" />
      </div>
    </div>

    <div class="row q-col-gutter-lg q-mt-sm">
      <!-- Columna principal -->
      <div class="col-12 col-lg-8">
        <!-- Contratista: progreso de su solicitud actual -->
        <q-card v-if="esContratista" flat bordered class="panel q-mb-lg">
          <q-card-section class="row items-center justify-between">
            <div>
              <div class="text-subtitle1 text-weight-bold text-grey-9">Mi trámite de paz y salvo</div>
              <div v-if="solicitudActual" class="text-caption text-grey-7">
                Contrato {{ solicitudActual.numero_contrato }} · creado el
                {{ formatearFecha(solicitudActual.createdAt) }}
              </div>
            </div>
            <q-chip
              v-if="solicitudActual"
              :color="colorEstado(solicitudActual.estado)"
              :text-color="textColorEstado(solicitudActual.estado)"
              dense
            >
              {{ etiquetaEstado(solicitudActual.estado) }}
            </q-chip>
          </q-card-section>
          <q-separator />

          <q-card-section v-if="cargando">
            <q-skeleton type="rect" height="90px" />
          </q-card-section>

          <q-card-section v-else-if="!solicitudActual" class="text-center q-py-xl">
            <q-icon name="post_add" size="52px" color="grey-5" />
            <div class="text-body1 q-mt-sm">Aún no ha registrado su solicitud de paz y salvo.</div>
            <div class="text-caption text-grey-7 q-mb-md">
              Registre su contrato e inventario para que su supervisor la revise.
            </div>
            <q-btn unelevated color="primary" icon="add" label="Crear solicitud" :to="{ name: 'nueva-solicitud' }" />
          </q-card-section>

          <template v-else>
            <q-card-section v-if="plazoVencido(solicitudActual)" class="q-pb-none">
              <q-banner rounded dense class="bg-red-1 text-negative">
                <template #avatar><q-icon name="event_busy" /></template>
                <div class="text-weight-medium">
                  Plazo vencido: la fecha de terminación ({{ aDMY(solicitudActual.fecha_fin) }}) ya pasó.
                </div>
                <div class="text-body2">
                  {{
                    ['Borrador', 'Rechazado'].includes(solicitudActual.estado)
                      ? 'Actualice la fecha de inicio y la de terminación antes de enviarla.'
                      : 'El trámite sigue; su supervisor puede ampliar el plazo.'
                  }}
                </div>
              </q-banner>
            </q-card-section>
            <q-card-section>
              <div class="pasos">
                <div
                  v-for="(p, i) in pasosContratista"
                  :key="p.titulo"
                  class="paso"
                  :class="{ 'paso--hecho': i < pasoActual, 'paso--actual': i === pasoActual }"
                >
                  <div class="paso-icono">
                    <q-icon :name="i < pasoActual ? 'check' : p.icono" size="20px" />
                  </div>
                  <div class="paso-titulo">{{ p.titulo }}</div>
                  <div v-if="p.detalle" class="paso-detalle">{{ p.detalle }}</div>
                </div>
              </div>
            </q-card-section>

            <q-card-section class="q-pt-none">
              <q-banner rounded :class="siguientePaso.clase">
                <template #avatar><q-icon :name="siguientePaso.icono" /></template>
                <div class="text-weight-medium">{{ siguientePaso.titulo }}</div>
                <div class="text-body2">{{ siguientePaso.texto }}</div>
                <BienesFaltantes
                  v-if="siguientePaso.bienesFaltantes"
                  :bienes="siguientePaso.bienesFaltantes"
                  class="q-mt-sm"
                />
                <template v-if="siguientePaso.accion" #action>
                  <q-btn
                    v-if="siguientePaso.accion.to"
                    flat
                    color="primary"
                    :icon="siguientePaso.accion.icono"
                    :label="siguientePaso.accion.label"
                    :to="siguientePaso.accion.to"
                  />
                  <q-btn
                    v-if="siguientePaso.envio"
                    unelevated
                    color="positive"
                    icon="send"
                    label="Enviar a revisión"
                    :loading="enviando"
                    @click="enviarARevision(solicitudActual)"
                  />
                </template>
              </q-banner>
            </q-card-section>
          </template>
        </q-card>

        <!-- Bandeja de tareas del rol -->
        <q-card v-if="!esContratista" flat bordered class="panel q-mb-lg">
          <q-card-section class="row items-center justify-between">
            <div>
              <div class="text-subtitle1 text-weight-bold text-grey-9">{{ bandeja.titulo }}</div>
              <div class="text-caption text-grey-7">{{ bandeja.subtitulo }}</div>
            </div>
            <q-btn flat dense no-caps color="primary" :label="bandeja.verTodo.label" :to="bandeja.verTodo.to" />
          </q-card-section>
          <q-separator />

          <q-card-section v-if="cargando">
            <q-skeleton v-for="n in 3" :key="n" type="rect" height="48px" class="q-mb-sm" />
          </q-card-section>

          <q-card-section v-else-if="bandeja.items.length === 0" class="text-center q-py-xl text-grey-7">
            <q-icon name="task_alt" size="48px" color="positive" />
            <div class="q-mt-sm">{{ bandeja.vacio }}</div>
          </q-card-section>

          <q-list v-else separator>
            <q-item v-for="item in bandeja.items" :key="item.id">
              <q-item-section avatar>
                <q-avatar :icon="item.icono" :color="item.color" text-color="white" size="40px" />
              </q-item-section>
              <q-item-section>
                <q-item-label class="text-weight-medium">{{ item.titulo }}</q-item-label>
                <q-item-label caption>{{ item.detalle }}</q-item-label>
              </q-item-section>
              <q-item-section side>
                <q-btn
                  unelevated
                  dense
                  no-caps
                  color="primary"
                  class="q-px-sm"
                  :label="item.accion"
                  :to="item.to"
                />
              </q-item-section>
            </q-item>
          </q-list>
        </q-card>

        <!-- Actividad reciente -->
        <q-card v-if="recientes.length" flat bordered class="panel">
          <q-card-section class="row items-center justify-between">
            <div class="text-subtitle1 text-weight-bold text-grey-9">{{ esContratista ? 'Mis solicitudes' : 'Actividad reciente' }}</div>
            <q-btn flat dense no-caps color="primary" label="Ver solicitudes" :to="{ name: 'solicitudes' }" />
          </q-card-section>
          <q-separator />
          <q-list separator>
            <q-item v-for="c in recientes" :key="c._id" clickable :to="{ name: 'certificado-pdf', query: { codigo: c._id } }">
              <q-item-section>
                <q-item-label class="text-weight-medium">{{ c.nombre_contratista || 'Contratista' }}</q-item-label>
                <q-item-label caption>
                  Contrato {{ c.numero_contrato }} · {{ nombreDependencia(c) }} · {{ formatearFecha(c.updatedAt || c.createdAt) }}
                </q-item-label>
              </q-item-section>
              <q-item-section side>
                <q-chip :color="colorEstado(c.estado)" :text-color="textColorEstado(c.estado)" dense size="sm">
                  {{ etiquetaEstado(c.estado) }}
                </q-chip>
              </q-item-section>
            </q-item>
          </q-list>
        </q-card>
      </div>

      <!-- Columna lateral -->
      <div class="col-12 col-lg-4">
        <!-- Distribución por estado (Administrador y Supervisor) -->
        <q-card v-if="distribucion.total > 0" flat bordered class="panel q-mb-lg">
          <q-card-section>
            <div class="text-subtitle1 text-weight-bold text-grey-9">Solicitudes por estado</div>
            <div class="text-caption text-grey-7">{{ distribucion.total }} en total</div>
          </q-card-section>
          <q-card-section class="q-pt-none">
            <div class="barra">
              <div
                v-for="d in distribucion.partes"
                :key="d.estado"
                class="barra-parte"
                :class="`bg-${d.color}`"
                :style="{ width: `${d.porcentaje}%` }"
                :title="`${d.etiqueta}: ${d.cantidad}`"
              />
            </div>
            <q-list dense class="q-mt-sm">
              <q-item v-for="d in distribucion.partes" :key="d.estado" class="q-px-none">
                <q-item-section avatar style="min-width: 22px">
                  <span class="punto" :class="`bg-${d.color}`" />
                </q-item-section>
                <q-item-section>{{ d.etiqueta }}</q-item-section>
                <q-item-section side class="text-weight-bold text-grey-9">{{ d.cantidad }}</q-item-section>
              </q-item>
            </q-list>
          </q-card-section>
        </q-card>

        <!-- Accesos rápidos del rol -->
        <q-card flat bordered class="panel q-mb-lg">
          <q-card-section>
            <div class="text-subtitle1 text-weight-bold text-grey-9">Accesos rápidos</div>
          </q-card-section>
          <q-list separator>
            <q-item v-for="a in accesos" :key="a.label" clickable :to="a.to">
              <q-item-section avatar>
                <q-icon :name="a.icono" color="primary" />
              </q-item-section>
              <q-item-section>
                <q-item-label>{{ a.label }}</q-item-label>
                <q-item-label caption>{{ a.descripcion }}</q-item-label>
              </q-item-section>
              <q-item-section side><q-icon name="chevron_right" /></q-item-section>
            </q-item>
          </q-list>
        </q-card>

        <!-- Qué hace este rol -->
        <q-card flat bordered class="panel">
          <q-card-section>
            <div class="text-subtitle1 text-weight-bold text-grey-9">Su papel en el trámite</div>
          </q-card-section>
          <q-card-section class="q-pt-none">
            <ol class="funciones">
              <li v-for="f in perfil.funciones" :key="f">{{ f }}</li>
            </ol>
          </q-card-section>
        </q-card>
      </div>
    </div>
  </q-page>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useQuasar } from 'quasar'
import DashboardCard from '../components/DashboardCard.vue'
import BienesFaltantes from '../components/BienesFaltantes.vue'
import api from '../services/api'
import { useAuthStore } from '../stores/authStore'
import { etiquetaEstado, colorEstado, textColorEstado, compararEstados, ORDEN_TRAMITE } from '../utils/estados'
import { plazoVencido, aDMY } from '../utils/rangoFechas.js'
import { fechaISOColombia } from '../utils/fechas.js'

const auth = useAuthStore()
const $q = useQuasar()
const rol = computed(() => auth.rolUsuario)
const esAdmin = computed(() => rol.value === 'ADMINISTRADOR')
const esSupervisor = computed(() => rol.value === 'SUPERVISOR')
const esResponsable = computed(() => rol.value === 'RESPONSABLE_AREA')
const esContratista = computed(() => rol.value === 'CONTRATISTA')

const cargando = ref(true)
const error = ref('')
const contratos = ref([])
const usuarios = ref([])
const dependencias = ref([])
const pendientes = ref([])
const historial = ref([])

const lista = (data, clave) => (Array.isArray(data) ? data : data?.[clave] || [])
// Periodo de no disponible del coordinador, si está en curso: { desde, hasta }
const miAusencia = ref(null)

// Solo se consulta lo que cada rol puede ver en el servidor
async function cargar() {
  cargando.value = true
  error.value = ''
  const peticiones = {}
  if (!esResponsable.value) peticiones.contratos = api.get('/contratos')
  if (esAdmin.value || esSupervisor.value) peticiones.usuarios = api.get('/usuarios')
  if (esAdmin.value) peticiones.dependencias = api.get('/dependencias')
  if (esResponsable.value) {
    peticiones.pendientes = api.get('/firmas/pendientes')
    peticiones.historial = api.get('/firmas/historial')
    // Si apoya a un coordinador en la supervisión, también revisa sus solicitudes
    peticiones.apoyo = api.get('/contratos')
  }
  // El Supervisor que responde por una dependencia del formato también firma casillas
  if (esSupervisor.value) peticiones.pendientes = api.get('/firmas/pendientes')
  // Y su propio periodo de no disponible (aviso arriba)
  if (esSupervisor.value && auth.usuario?.id) peticiones.yo = api.get(`/usuarios/${auth.usuario.id}`)

  const claves = Object.keys(peticiones)
  const resultados = await Promise.allSettled(Object.values(peticiones))
  let fallos = 0
  resultados.forEach((r, i) => {
    const clave = claves[i]
    if (r.status !== 'fulfilled') {
      // La consulta de apoyo es opcional: sin área ni coordinador apoyado el servidor responde 403
      if (clave !== 'apoyo' && clave !== 'yo') fallos++
      return
    }
    if (clave === 'yo') {
      const nd = r.value.data?.no_disponible
      const hoy = fechaISOColombia()
      miAusencia.value = nd?.desde && nd.desde <= hoy && hoy <= nd.hasta ? nd : null
    }
    if (clave === 'apoyo') {
      const deApoyo = lista(r.value.data, 'contratos')
      porRevisarApoyo.value = deApoyo.filter(
        (c) => c.puede_supervisar === true && c.estado === 'EnProceso',
      )
      apoyaA.value = [
        ...new Set(
          deApoyo
            .filter((c) => c.como_apoyo_supervision && c.supervisor?.nombre_completo)
            .map((c) => c.supervisor.nombre_completo),
        ),
      ]
    }
    if (clave === 'contratos') {
      const todos = lista(r.value.data, 'contratos')
      // Supervisor: los indicadores son de los contratos que él supervisa
      const miId = String(auth.usuario?.id || auth.usuario?._id || '')
      // (y los del coordinador al que apoya en la supervisión)
      contratos.value = esSupervisor.value
        ? todos.filter(
            (c) => c.puede_supervisar === true || String(c.supervisor?._id || c.supervisor || '') === miId,
          )
        : todos
    }
    if (clave === 'usuarios') usuarios.value = lista(r.value.data, 'usuarios')
    if (clave === 'dependencias') dependencias.value = lista(r.value.data, 'dependencias')
    if (clave === 'pendientes') pendientes.value = lista(r.value.data, 'pendientes')
    if (clave === 'historial') historial.value = lista(r.value.data, 'historial')
  })
  if (fallos > 0) error.value = 'No se pudo cargar parte de la información del servidor.'
  cargando.value = false
}

onMounted(cargar)

// Paso del contratista: enviar su solicitud (Borrador o Rechazado) al supervisor
const enviando = ref(false)
function enviarARevision(c) {
  if (!c?._id) return
  $q.dialog({
    title: 'Enviar a revisión',
    message: `¿Enviar la solicitud del contrato ${c.numero_contrato} a su supervisor? Mientras la revisa no podrá modificarla.`,
    cancel: { label: 'Cancelar', flat: true },
    ok: { label: 'Enviar', color: 'positive', unelevated: true, icon: 'send' },
    persistent: true,
  }).onOk(async () => {
    enviando.value = true
    try {
      const r = await api.put(`/contratos/${c._id}/enviar`)
      $q.notify({ type: 'positive', message: r.data?.mensaje || 'Solicitud enviada a su supervisor.' })
      await cargar()
    } catch (e) {
      $q.notify({ type: 'negative', message: e.response?.data?.mensaje || 'No se pudo enviar la solicitud.' })
    } finally {
      enviando.value = false
    }
  })
}

// ---------- Utilidades ----------
const formatearFecha = (f) =>
  f ? new Date(f).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'

const nombreDependencia = (c) =>
  c?.dependencia?.nombre_dependencia || (typeof c?.dependencia === 'string' ? c.dependencia : 'Sin dependencia')

const contar = (estados) => contratos.value.filter((c) => estados.includes(c.estado)).length

const firmasAreas = (c) => {
  const t = (c.trazabilidad || []).filter((x) => x.estado !== 'Cancelado')
  return { firmadas: t.filter((x) => x.estado === 'Aprobado').length, total: t.length }
}

// Devuelto por el supervisor: vuelve a Borrador con una observación
const esDevuelto = (c) => c.estado === 'Borrador' && !!c.observaciones_supervisor

const normRol = (r) => String(r || '').toUpperCase().replace(/[\s_-]+/g, '')
const usuariosActivos = computed(() => usuarios.value.filter((u) => u.activo !== false))
const contarRol = (clave) => usuariosActivos.value.filter((u) => normRol(u.rol).includes(clave)).length

// ---------- Encabezado ----------
const primerNombre = computed(() => String(auth.usuario?.nombre || 'Usuario').split(' ')[0])
// Hora y fecha de Colombia, aunque el equipo tenga otra zona horaria
const saludo = computed(() => {
  const h = Number(
    new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Bogota' }).format(
      new Date(),
    ),
  )
  if (h < 12) return 'Buenos días'
  if (h < 19) return 'Buenas tardes'
  return 'Buenas noches'
})
// "Sábado, 5 de diciembre de 2026": solo la primera letra en mayúscula
const fechaActual = (() => {
  const texto = new Date().toLocaleDateString('es-CO', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'America/Bogota',
  })
  return texto.charAt(0).toUpperCase() + texto.slice(1)
})()

const PERFILES = {
  ADMINISTRADOR: {
    rol: 'Administrador',
    icono: 'admin_panel_settings',
    resumen: 'Gestiona supervisores, responsables de área y dependencias, y consulta la auditoría.',
    funciones: [
      'Registra los supervisores y los responsables de área, y revisa a todos los contratistas.',
      'Configura las dependencias que deben firmar el paz y salvo y asigna sus responsables.',
      'Hace seguimiento a todas las solicitudes, genera reportes y consulta la auditoría de acciones.',
    ],
  },
  SUPERVISOR: {
    rol: 'Supervisor',
    icono: 'supervisor_account',
    resumen: 'Revisa y aprueba las solicitudes de sus contratistas y firma por sus dependencias.',
    funciones: [
      'Registra a sus contratistas y define la plantilla de dependencias que deben firmar.',
      'Revisa cada solicitud que le envía el contratista: al aprobarla firma como supervisor del contrato y se abren las firmas de las áreas; si algo falta, la devuelve con una observación.',
      'Firma las casillas de las dependencias a su cargo y hace seguimiento a las demás áreas hasta que el contratista firma.',
    ],
  },
  RESPONSABLE_AREA: {
    rol: 'Responsable de Área',
    icono: 'draw',
    resumen: 'Verifica que el contratista esté a paz y salvo con su área y firma.',
    funciones: [
      'Recibe las solicitudes aprobadas por el supervisor que requieren la firma de su área.',
      'Verifica bienes, documentos o pendientes del contratista con su dependencia.',
      'Firma la casilla de su área o la rechaza indicando el motivo.',
    ],
  },
  CONTRATISTA: {
    rol: 'Contratista',
    icono: 'badge',
    resumen: 'Registra su solicitud y firma el paz y salvo al final.',
    funciones: [
      'Registra los datos de su contrato y el inventario a su cargo, y envía la solicitud a su supervisor.',
      'Si se la devuelven o un área la rechaza, corrige y la vuelve a enviar.',
      'Cuando todas las áreas firman, firma usted y descarga su paz y salvo.',
    ],
  },
}
// Coordinadores a los que apoya en la supervisión (según las solicitudes que puede revisar por ellos)
const apoyaA = ref([])
const perfil = computed(() => {
  const base = PERFILES[rol.value] || PERFILES.CONTRATISTA
  if (!esResponsable.value || !apoyaA.value.length) return base
  return {
    ...base,
    funciones: [
      ...base.funciones,
      `Como apoyo de supervisión de ${apoyaA.value.join(' y ')}, revisa las solicitudes de sus contratistas: las aprueba firmando la fila 14 o las devuelve con una observación (la plantilla se ajusta durante la revisión, antes de aprobar).`,
    ],
  }
})

// ---------- Contratista ----------
const solicitudActual = computed(() => contratos.value[0] || null)

const ORDEN_ESTADOS = {
  Borrador: 0,
  Rechazado: 0,
  EnProceso: 1,
  'Pendiente de Firmas': 2,
  'Pendiente de Firma del Contratista': 3,
  Finalizado: 5,
}
const pasoActual = computed(() => ORDEN_ESTADOS[solicitudActual.value?.estado] ?? 0)

const pasosContratista = computed(() => {
  const c = solicitudActual.value
  const f = c ? firmasAreas(c) : { firmadas: 0, total: 0 }
  // Al rechazar un área, las casillas que faltaban se cancelan: en Rechazado el conteo no
  // reflejaría cuántas áreas firman (decía "0 de 1"), así que solo se muestra durante las firmas
  const conConteo = ['Pendiente de Firmas', 'Pendiente de Firma del Contratista', 'Finalizado'].includes(c?.estado)
  return [
    { titulo: 'Registro y envío', icono: 'edit_note' },
    { titulo: 'Aprobación del supervisor', icono: 'how_to_reg' },
    {
      titulo: 'Firmas de las áreas',
      icono: 'groups',
      detalle: conConteo && f.total ? `${f.firmadas} de ${f.total}` : '',
    },
    { titulo: 'Su firma', icono: 'draw' },
    { titulo: 'Paz y salvo', icono: 'verified' },
  ]
})

const siguientePaso = computed(() => {
  const c = solicitudActual.value
  if (!c) return {}
  const ver = { name: 'certificado-pdf', query: { codigo: c._id } }
  if (esDevuelto(c)) {
    return {
      clase: 'bg-orange-1 text-orange-10',
      icono: 'report',
      titulo: 'Su supervisor devolvió la solicitud',
      texto: `${c.observaciones_supervisor} — Corríjala y vuelva a enviarla.`,
      accion: {
        label: 'Corregir',
        icono: 'edit',
        to: { name: 'solicitudes', state: { editar: c._id } },
      },
      envio: !!c.tiene_adjunto,
    }
  }
  if (c.estado === 'Rechazado') {
    const motivo = (c.trazabilidad || []).find((t) => t.estado === 'Rechazado')
    return {
      clase: 'bg-red-1 text-negative',
      icono: 'block',
      titulo: `Rechazada${motivo?.area ? ` por ${motivo.area}` : ''}`,
      bienesFaltantes: motivo?.bienes_faltantes || [],
      texto: `${motivo?.observacion_rechazo || 'El área reportó una novedad.'} — Resuelva la novedad, corrija si es necesario y vuelva a enviarla. Las áreas que ya firmaron conservan su firma si no cambia el inventario.`,
      accion: {
        label: 'Corregir',
        icono: 'edit',
        to: { name: 'solicitudes', state: { editar: c._id } },
      },
      envio: !!c.tiene_adjunto,
    }
  }
  if (c.estado === 'Pendiente de Firmas') {
    const f = firmasAreas(c)
    return {
      clase: 'bg-amber-1 text-brown-9',
      icono: 'hourglass_top',
      titulo: 'Las áreas están revisando su solicitud',
      texto: `Han firmado ${f.firmadas} de ${f.total} dependencias. Le avisaremos cuando le toque firmar.`,
      accion: { label: 'Ver avance', icono: 'visibility', to: ver },
    }
  }
  if (c.estado === 'Pendiente de Firma del Contratista') {
    return {
      clase: 'bg-purple-1 text-purple-9',
      icono: 'draw',
      titulo: 'Es su turno de firmar',
      texto: 'Todas las dependencias firmaron. Firme el formato para obtener su paz y salvo.',
      accion: { label: 'Firmar ahora', icono: 'draw', to: { name: 'certificado-pdf', query: { codigo: c._id, firmar: '1' } } },
    }
  }
  if (c.estado === 'Finalizado') {
    return {
      clase: 'bg-green-1 text-positive',
      icono: 'verified',
      titulo: 'Su paz y salvo está listo',
      texto: 'El trámite terminó. Puede ver y descargar el documento firmado.',
      accion: { label: 'Ver paz y salvo', icono: 'picture_as_pdf', to: ver },
    }
  }
  if (c.estado === 'EnProceso') {
    return {
      clase: 'bg-blue-grey-1 text-blue-grey-9',
      icono: 'schedule',
      titulo: 'En revisión de su supervisor',
      texto: 'Su supervisor debe aprobarla para enviarla a las áreas. Mientras tanto no se puede modificar.',
      accion: { label: 'Ver solicitud', icono: 'visibility', to: ver },
    }
  }
  return {
    clase: 'bg-blue-1 text-blue-9',
    icono: 'edit_note',
    titulo: 'Su solicitud está en borrador',
    texto: c.tiene_adjunto
      ? 'Revise que los datos y el inventario estén completos y envíela a su supervisor.'
      : 'Falta adjuntar el certificado de Mi Inventario. Después envíela a su supervisor.',
    accion: c.tiene_adjunto
      ? { label: 'Revisar datos', icono: 'edit', to: { name: 'solicitudes', state: { editar: c._id } } }
      : { label: 'Adjuntar certificado', icono: 'inventory_2', to: { name: 'solicitudes', state: { adjuntar: c._id } } },
    envio: !!c.tiene_adjunto,
  }
})

// ---------- Tarjetas por rol ----------
// Solicitudes sin finalizar cuya fecha de terminación ya pasó (solo se muestra si hay alguna)
const vencidas = computed(() => contratos.value.filter((c) => plazoVencido(c)))
const tarjetaPlazoVencido = computed(() =>
  vencidas.value.length
    ? [
        {
          titulo: 'Plazo vencido',
          cantidad: vencidas.value.length,
          icono: 'event_busy',
          color: 'negative',
          descripcion: 'Sin finalizar y con la terminación ya pasada',
          to: { name: 'solicitudes' },
        },
      ]
    : [],
)

const tarjetas = computed(() => {
  if (esAdmin.value) {
    return [
      { titulo: 'Supervisores', cantidad: contarRol('SUPER'), icono: 'supervisor_account', to: { name: 'supervisores' } },
      { titulo: 'Responsables de Área', cantidad: contarRol('RESPONSABLE'), icono: 'how_to_reg', to: { name: 'responsables' } },
      { titulo: 'Contratistas', cantidad: contarRol('CONTRAT'), icono: 'badge', to: { name: 'contratistas' } },
      { titulo: 'Dependencias', cantidad: dependencias.value.length, icono: 'business', to: { name: 'dependencias' } },
      { titulo: 'En firmas', cantidad: contar(['Pendiente de Firmas', 'Pendiente de Firma del Contratista']), icono: 'draw', color: 'warning', to: { name: 'solicitudes' } },
      { titulo: 'Paz y salvo emitidos', cantidad: contar(['Finalizado']), icono: 'verified', color: 'positive', to: { name: 'reportes' } },
      ...tarjetaPlazoVencido.value,
    ]
  }
  if (esSupervisor.value) {
    return [
      { titulo: 'Por revisar', cantidad: porRevisar.value.length, icono: 'rate_review', color: 'warning', descripcion: 'Esperan su aprobación', to: { name: 'solicitudes' } },
      ...(pendientes.value.length
        ? [{ titulo: 'Por firmar (sus dependencias)', cantidad: pendientes.value.length, icono: 'draw', color: 'warning', descripcion: 'Casillas de las dependencias a su cargo', to: { name: 'firmas' } }]
        : []),
      { titulo: 'En firmas de áreas', cantidad: contar(['Pendiente de Firmas']), icono: 'groups', to: { name: 'solicitudes' } },
      {
        titulo: 'Esperando al contratista',
        cantidad: contar(['Pendiente de Firma del Contratista', 'Rechazado']) + contratos.value.filter(esDevuelto).length,
        icono: 'draw',
        color: 'purple',
        descripcion: 'Correcciones, novedades de áreas o su firma final',
        to: { name: 'solicitudes' },
      },
      { titulo: 'Finalizados', cantidad: contar(['Finalizado']), icono: 'verified', color: 'positive', to: { name: 'reportes' } },
      ...tarjetaPlazoVencido.value,
    ]
  }
  if (esResponsable.value) {
    const aprobadas = historial.value.filter((h) => h.estado === 'Aprobado').length
    const rechazadas = historial.value.filter((h) => h.estado === 'Rechazado').length
    return [
      { titulo: 'Por firmar', cantidad: pendientes.value.length, icono: 'draw', color: 'warning', descripcion: 'Casillas de su área pendientes', to: { name: 'firmas' } },
      { titulo: 'Firmadas', cantidad: aprobadas, icono: 'task_alt', color: 'positive', to: { name: 'solicitudes' } },
      { titulo: 'Rechazadas', cantidad: rechazadas, icono: 'block', color: 'negative', to: { name: 'solicitudes' } },
    ]
  }
  // Contratista
  return [
    { titulo: 'Mis solicitudes', cantidad: contratos.value.length, icono: 'assignment', to: { name: 'solicitudes' } },
    // En trámite: enviadas y sin finalizar (un borrador aún no se ha enviado al supervisor)
    { titulo: 'En trámite', cantidad: contratos.value.filter((c) => !['Borrador', 'Finalizado'].includes(c.estado)).length, icono: 'hourglass_top', color: 'warning', to: { name: 'solicitudes' } },
    { titulo: 'Paz y salvo emitidos', cantidad: contar(['Finalizado']), icono: 'verified', color: 'positive', to: { name: 'solicitudes' } },
  ]
})

const claseColumna = computed(() => {
  const n = tarjetas.value.length
  if (n >= 5) return 'col-md-4 col-lg'
  if (n === 4) return 'col-md-3'
  return 'col-md-4'
})

// ---------- Bandeja de tareas ----------
const porRevisar = computed(() => contratos.value.filter((c) => c.estado === 'EnProceso'))
// Responsable de Área que apoya a un coordinador: solicitudes de ese coordinador por revisar
const porRevisarApoyo = ref([])
// Quién la atiende: el coordinador pudo pedírsela a su apoyo o no estar disponible
const notaAtencion = (c) => {
  const coordinador = c.supervisor?.nombre_completo || 'el coordinador'
  if (c.atencion_apoyo) {
    return c.como_apoyo_supervision
      ? ` · ${coordinador} le pidió que la atienda usted`
      : ` · se la pidió a ${c.atencion_apoyo.apoyo?.nombre_completo || 'su apoyo'}`
  }
  if (c.supervisor_no_disponible && c.como_apoyo_supervision) {
    return ` · ${coordinador} no está disponible hasta el ${aDMY(c.supervisor_no_disponible.hasta)}: le corresponde a usted`
  }
  return c.como_apoyo_supervision ? ` (apoyo de ${coordinador})` : ''
}
const itemRevisar = (c) => {
  const leToca = c.como_apoyo_supervision && (c.atencion_apoyo || c.supervisor_no_disponible)
  const delegada = !c.como_apoyo_supervision && c.atencion_apoyo
  return {
    id: c._id,
    icono: leToca || delegada ? 'support_agent' : 'rate_review',
    color: leToca ? 'deep-orange' : delegada ? 'grey-6' : 'warning',
    titulo: c.nombre_contratista || 'Contratista',
    detalle: `Contrato ${c.numero_contrato} · enviada el ${formatearFecha(c.updatedAt)}${
      delegada ? '' : ' · espera su aprobación'
    }${notaAtencion(c)}`,
    accion: 'Revisar',
    to: { name: 'certificado-pdf', query: { codigo: c._id } },
  }
}

const bandeja = computed(() => {
  if (esResponsable.value) {
    return {
      titulo: 'Solicitudes que esperan su firma',
      subtitulo: 'Verifique con su área y firme o rechace la casilla.',
      vacio: 'No tiene firmas pendientes. ¡Todo al día!',
      verTodo: { label: 'Ir a Firmas', to: { name: 'firmas' } },
      items: [...porRevisarApoyo.value.map(itemRevisar), ...pendientes.value.slice(0, 8).map((p) => {
        const c = p.contrato_id || {}
        return {
          id: p._id,
          icono: 'draw',
          color: 'warning',
          titulo: c.nombre_contratista || 'Contratista',
          detalle: `Contrato ${c.numero_contrato || '—'} · ${p.area_id?.nombre_dependencia || 'Su área'} · desde ${formatearFecha(p.createdAt)}`,
          accion: 'Firmar',
          to: { name: 'firmas', query: { codigo: c._id || c } },
        }
      })],
    }
  }

  if (esSupervisor.value) {
    // Indica si se la pidió a su apoyo (o si él es el apoyo y le toca atenderla)
    const revisar = porRevisar.value.map(itemRevisar)
    const enFirmas = contratos.value
      .filter((c) => c.estado === 'Pendiente de Firmas')
      .map((c) => {
        const f = firmasAreas(c)
        return {
          id: c._id,
          icono: 'groups',
          color: 'primary',
          titulo: c.nombre_contratista || 'Contratista',
          detalle: `Contrato ${c.numero_contrato} · ${f.firmadas} de ${f.total} áreas firmaron`,
          accion: 'Seguimiento',
          to: { name: 'firmas', query: { codigo: c._id } },
        }
      })
    // Rechazadas por un área: esperan la corrección del contratista (las devueltas por el
    // supervisor vuelven a Borrador y solo las ve el contratista hasta que las reenvía)
    const detenidos = contratos.value
      .filter((c) => c.estado === 'Rechazado')
      .map((c) => {
        const area = (c.trazabilidad || []).find((t) => t.estado === 'Rechazado')?.area
        return {
          id: c._id,
          icono: 'report',
          color: 'negative',
          titulo: c.nombre_contratista || 'Contratista',
          detalle: `Contrato ${c.numero_contrato} · rechazada${area ? ` por ${area}` : ' por un área'} · esperando al contratista`,
          accion: 'Ver',
          to: { name: 'certificado-pdf', query: { codigo: c._id } },
        }
      })
    // Casillas de las dependencias a su cargo (p. ej. Secretaría General, Coordinación Académica)
    const porFirmar = pendientes.value.map((p) => ({
      id: p._id,
      icono: 'draw',
      color: 'warning',
      titulo: p.contrato_id?.nombre_contratista || 'Contratista',
      detalle: `Contrato ${p.contrato_id?.numero_contrato || ''} · firmar la casilla de ${p.area_id?.nombre_dependencia || 'su dependencia'}`,
      accion: 'Firmar',
      to: { name: 'certificado-pdf', query: { codigo: p.contrato_id?._id || p.contrato_id } },
    }))
    return {
      titulo: 'Requieren su atención',
      subtitulo: 'Solicitudes por aprobar, casillas por firmar, rechazadas y trámites en firmas de áreas.',
      vacio: 'No hay solicitudes pendientes de revisión.',
      verTodo: { label: 'Ver solicitudes', to: { name: 'solicitudes' } },
      items: [...revisar, ...porFirmar, ...detenidos, ...enFirmas].slice(0, 8),
    }
  }

  // Administrador: trámites detenidos (rechazados por un área) y los que esperan firmas
  const atencion = contratos.value
    .filter((c) => c.estado === 'Rechazado' || c.estado === 'Pendiente de Firmas')
    .slice(0, 8)
    .map((c) => {
      const f = firmasAreas(c)
      const detenido = c.estado === 'Rechazado'
      return {
        id: c._id,
        icono: detenido ? 'report' : 'groups',
        color: detenido ? 'negative' : 'warning',
        titulo: c.nombre_contratista || 'Contratista',
        detalle: `Contrato ${c.numero_contrato} · ${
          detenido ? 'rechazado por un área' : `${f.firmadas} de ${f.total} áreas firmaron`
        } · Supervisor: ${c.supervisor?.nombre_completo || 'sin asignar'}`,
        accion: 'Ver',
        to: { name: 'certificado-pdf', query: { codigo: c._id } },
      }
    })
  return {
    titulo: 'Trámites que requieren seguimiento',
    subtitulo: 'Solicitudes rechazadas o en firmas de áreas.',
    vacio: 'No hay trámites detenidos.',
    verTodo: { label: 'Ver solicitudes', to: { name: 'solicitudes' } },
    items: atencion,
  }
})

const recientes = computed(() => (esResponsable.value ? [] : contratos.value.slice(0, esContratista.value ? 5 : 6)))

// ---------- Distribución por estado ----------
const distribucion = computed(() => {
  if (!(esAdmin.value || esSupervisor.value)) return { total: 0, partes: [] }
  const conteo = {}
  for (const c of contratos.value) {
    const e = c.estado || 'Borrador'
    conteo[e] = (conteo[e] || 0) + 1
  }
  const total = contratos.value.length
  const partes = Object.keys(conteo)
    .sort((a, b) => compararEstados(a, b, ORDEN_TRAMITE))
    .map((estado) => ({
      estado,
      etiqueta: etiquetaEstado(estado),
      color: colorEstado(estado),
      cantidad: conteo[estado],
      porcentaje: total ? (conteo[estado] / total) * 100 : 0,
    }))
  return { total, partes }
})

// ---------- Acción principal y accesos ----------
const accionPrincipal = computed(() => {
  // Con una solicitud en curso la acción está en «Mi trámite»; solo se ofrece crear otra si no hay ninguna abierta
  if (esContratista.value) {
    const enCurso = solicitudActual.value && solicitudActual.value.estado !== 'Finalizado'
    return enCurso ? null : { label: 'Nueva solicitud', icono: 'add', to: { name: 'nueva-solicitud' } }
  }
  if (esResponsable.value) return { label: 'Ir a firmar', icono: 'draw', to: { name: 'firmas' } }
  if (esSupervisor.value) return { label: 'Revisar solicitudes', icono: 'rate_review', to: { name: 'solicitudes' } }
  if (esAdmin.value) return { label: 'Ver auditoría', icono: 'history', to: { name: 'auditoria' } }
  return null
})

const ACCESOS = {
  ADMINISTRADOR: [
    { label: 'Supervisores', descripcion: 'Supervisores y su dependencia', icono: 'supervisor_account', to: { name: 'supervisores' } },
    { label: 'Responsables de Área', descripcion: 'Quienes firman por cada dependencia', icono: 'how_to_reg', to: { name: 'responsables' } },
    { label: 'Dependencias', descripcion: 'Áreas que firman y sus responsables', icono: 'business', to: { name: 'dependencias' } },
    { label: 'Plantillas', descripcion: 'Dependencias que firman por tipo', icono: 'tune', to: { name: 'plantillas' } },
    { label: 'Reportes', descripcion: 'Estadísticas y exportación', icono: 'bar_chart', to: { name: 'reportes' } },
    { label: 'Auditoría', descripcion: 'Quién hizo qué y cuándo', icono: 'history', to: { name: 'auditoria' } },
  ],
  SUPERVISOR: [
    { label: 'Solicitudes', descripcion: 'Aprobar o devolver', icono: 'assignment', to: { name: 'solicitudes' } },
    { label: 'Contratistas', descripcion: 'Registrar y editar sus contratistas', icono: 'badge', to: { name: 'contratistas' } },
    { label: 'Plantillas', descripcion: 'Qué dependencias deben firmar', icono: 'tune', to: { name: 'plantillas' } },
    { label: 'Firmas', descripcion: 'Firmar sus casillas y ver el avance', icono: 'draw', to: { name: 'firmas' } },
    { label: 'Reportes', descripcion: 'Estado de sus contratistas', icono: 'bar_chart', to: { name: 'reportes' } },
  ],
  RESPONSABLE_AREA: [
    { label: 'Firmas', descripcion: 'Firmar o rechazar casillas', icono: 'draw', to: { name: 'firmas' } },
    { label: 'Solicitudes', descripcion: 'Trámites donde participa su área', icono: 'assignment', to: { name: 'solicitudes' } },
    { label: 'Mi perfil', descripcion: 'Datos y contraseña', icono: 'person', to: { name: 'perfil' } },
  ],
  CONTRATISTA: [
    { label: 'Mis solicitudes', descripcion: 'Estado de su trámite', icono: 'assignment', to: { name: 'solicitudes' } },
    { label: 'Notificaciones', descripcion: 'Avisos del trámite', icono: 'notifications', to: { name: 'notificaciones' } },
    { label: 'Mi perfil', descripcion: 'Datos y contraseña', icono: 'person', to: { name: 'perfil' } },
  ],
}
const accesos = computed(() => ACCESOS[rol.value] || ACCESOS.CONTRATISTA)
</script>

<style scoped>
.dashboard {
  background: #f6f8f5;
}

.panel {
  border-radius: 14px;
  background: #fff;
}

/* Pasos del trámite del contratista */
.pasos {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 8px;
  position: relative;
}
.paso {
  text-align: center;
  position: relative;
  color: #9e9e9e;
}
.paso:not(:last-child)::after {
  content: '';
  position: absolute;
  top: 20px;
  left: calc(50% + 24px);
  right: calc(-50% + 24px);
  height: 3px;
  border-radius: 2px;
  background: #e0e0e0;
}
.paso--hecho:not(:last-child)::after {
  background: #39a900;
}
.paso-icono {
  width: 42px;
  height: 42px;
  margin: 0 auto 6px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #eeeeee;
  color: #9e9e9e;
}
.paso--hecho .paso-icono {
  background: #39a900;
  color: #fff;
}
.paso--actual .paso-icono {
  background: #fff;
  color: #39a900;
  box-shadow: 0 0 0 3px #39a900;
}
.paso--hecho,
.paso--actual {
  color: #333;
}
.paso-titulo {
  font-size: 0.8rem;
  font-weight: 600;
  line-height: 1.2;
}
.paso-detalle {
  font-size: 0.75rem;
  color: #757575;
}
@media (max-width: 599px) {
  .pasos {
    grid-template-columns: 1fr;
    text-align: left;
  }
  .paso {
    display: flex;
    align-items: center;
    gap: 12px;
    text-align: left;
  }
  .paso-icono {
    margin: 0;
    flex: 0 0 42px;
  }
  .paso:not(:last-child)::after {
    display: none;
  }
}

/* Distribución por estado */
.barra {
  display: flex;
  height: 14px;
  border-radius: 7px;
  overflow: hidden;
  background: #eeeeee;
}
.barra-parte {
  height: 100%;
}
.punto {
  display: inline-block;
  width: 12px;
  height: 12px;
  border-radius: 50%;
}

.funciones {
  margin: 0;
  padding-left: 20px;
  color: #555;
}
.funciones li {
  margin-bottom: 8px;
}
</style>
