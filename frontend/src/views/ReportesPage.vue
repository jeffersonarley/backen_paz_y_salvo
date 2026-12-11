<template>
  <q-page class="q-pa-lg">
    <!-- Encabezado -->
    <div class="row wrap items-center justify-between q-col-gutter-md q-mb-lg">
      <div class="col-12 col-md">
        <div class="text-h4 text-primary text-weight-bold">Reportes</div>
        <div class="text-subtitle2 text-grey-7">
          {{
            esAdmin
              ? 'Estado de todas las solicitudes de paz y salvo del sistema'
              : 'Estado de las solicitudes de paz y salvo de sus contratistas'
          }}
        </div>
      </div>
      <div class="col-12 col-md-auto row" style="gap: 8px">
        <q-btn
          outline
          color="primary"
          icon="download"
          label="Exportar CSV"
          :disable="!filtradas.length"
          @click="exportarCsv"
        >
          <q-tooltip>Descarga el detalle con los filtros aplicados</q-tooltip>
        </q-btn>
        <q-btn outline color="primary" icon="refresh" label="Actualizar" :loading="cargando" @click="cargar" />
      </div>
    </div>

    <q-banner v-if="error" rounded dense class="bg-red-1 text-negative q-mb-md">
      <template #avatar><q-icon name="error_outline" color="negative" /></template>
      {{ error }}
    </q-banner>

    <!-- Filtros -->
    <q-card flat bordered class="q-pa-md q-mb-lg">
      <div class="row q-col-gutter-md items-center">
        <div class="col-12 col-sm-6 col-md-3">
          <q-select
            v-model="periodo"
            :options="opcionesPeriodo"
            emit-value
            map-options
            outlined
            dense
            label="Solicitudes creadas"
          >
            <template #prepend><q-icon name="event" /></template>
          </q-select>
        </div>
        <template v-if="periodo === 'rango'">
          <div class="col-6 col-sm-3 col-md-2 col-fecha">
            <q-input
              v-model="desde"
              type="date"
              outlined
              dense
              stack-label
              label="Desde"
              :max="hasta || hoy"
              :error="rangoInvertido"
              error-message="Debe ser anterior o igual a «Hasta»"
            />
          </div>
          <div class="col-6 col-sm-3 col-md-2 col-fecha">
            <q-input
              v-model="hasta"
              type="date"
              outlined
              dense
              stack-label
              label="Hasta"
              :min="desde || undefined"
              :max="hoy"
            />
          </div>
        </template>
        <div v-if="esAdmin" class="col-12 col-sm-6 col-md-3">
          <q-select
            v-model="supervisor"
            :options="opcionesSupervisor"
            emit-value
            map-options
            clearable
            outlined
            dense
            label="Supervisor"
          >
            <template #prepend><q-icon name="supervisor_account" /></template>
          </q-select>
        </div>
        <div class="col-auto">
          <q-btn flat dense color="grey-8" icon="filter_alt_off" :disable="!hayFiltros" @click="limpiarFiltros">
            <q-tooltip>Quitar filtros</q-tooltip>
          </q-btn>
        </div>
      </div>
      <div v-if="estadoFiltro" class="q-mt-sm">
        <q-chip
          removable
          dense
          :color="colorEstado(estadoFiltro)"
          :text-color="textColorEstado(estadoFiltro)"
          @remove="estadoFiltro = null"
        >
          Estado: {{ etiquetaEstado(estadoFiltro) }}
        </q-chip>
      </div>
    </q-card>

    <!-- Indicadores -->
    <div class="row q-col-gutter-md q-mb-lg">
      <div v-for="t in tarjetas" :key="t.titulo" class="col-12 col-sm-6 col-md-4 col-xl-2">
        <q-card flat bordered class="full-height">
          <q-card-section class="row items-center no-wrap">
            <div class="col">
              <div class="text-caption text-grey-7 text-weight-medium">{{ t.titulo }}</div>
              <div class="text-h4 text-weight-bold" :class="`text-${t.color}`">{{ t.valor }}</div>
              <div class="text-caption text-grey-6">{{ t.detalle }}</div>
            </div>
            <q-avatar :color="`${t.color}`" text-color="white" :icon="t.icono" size="44px" class="q-ml-sm" />
          </q-card-section>
        </q-card>
      </div>
    </div>

    <div class="row q-col-gutter-lg q-mb-lg">
      <!-- Distribución por estado -->
      <div class="col-12 col-md-6">
        <q-card flat bordered class="full-height">
          <q-card-section>
            <div class="text-h6 text-weight-bold">Solicitudes por estado</div>
            <div class="text-caption text-grey-7">Haga clic en un estado para ver solo esas solicitudes</div>
          </q-card-section>
          <q-separator />
          <q-card-section>
            <div v-if="!porEstado.length" class="text-grey-6 text-center q-pa-md">Sin solicitudes en este periodo.</div>
            <div
              v-for="e in porEstado"
              :key="e.estado"
              class="q-mb-md cursor-pointer barra-fila"
              :class="{ 'barra-activa': estadoFiltro === e.estado }"
              @click="estadoFiltro = estadoFiltro === e.estado ? null : e.estado"
            >
              <div class="row items-center justify-between q-mb-xs">
                <span class="text-body2 text-weight-medium">{{ etiquetaEstado(e.estado) }}</span>
                <span class="text-body2">
                  <strong>{{ e.cantidad }}</strong>
                  <span class="text-grey-6">&nbsp;· {{ e.porcentaje }}%</span>
                </span>
              </div>
              <q-linear-progress
                :value="e.cantidad / maxEstado"
                :color="colorEstado(e.estado)"
                track-color="grey-3"
                size="10px"
                rounded
              />
            </div>
          </q-card-section>
        </q-card>
      </div>

      <!-- Firmas pendientes por área -->
      <div class="col-12 col-md-6">
        <q-card flat bordered class="full-height">
          <q-card-section>
            <div class="text-h6 text-weight-bold">Firmas pendientes por área</div>
            <div class="text-caption text-grey-7">
              Dependencias que aún deben firmar solicitudes en la etapa "Pendiente de Firmas"
            </div>
          </q-card-section>
          <q-separator />
          <q-card-section>
            <div v-if="!pendientesPorArea.length" class="text-grey-6 text-center q-pa-md">
              <q-icon name="task_alt" color="positive" size="md" class="q-mb-xs" /><br />
              No hay firmas pendientes.
            </div>
            <div v-for="a in pendientesPorArea" :key="a.area" class="q-mb-md">
              <div class="row items-center justify-between q-mb-xs">
                <span class="text-body2 text-weight-medium">{{ a.area }}</span>
                <span class="text-body2">
                  <strong>{{ a.cantidad }}</strong>
                  <span class="text-grey-6">&nbsp;{{ a.cantidad === 1 ? 'solicitud' : 'solicitudes' }}</span>
                </span>
              </div>
              <q-linear-progress
                :value="a.cantidad / maxPendientes"
                color="warning"
                track-color="grey-3"
                size="10px"
                rounded
              />
            </div>
          </q-card-section>
        </q-card>
      </div>
    </div>

    <!-- Resumen por supervisor (solo Administrador) -->
    <q-card v-if="esAdmin" flat bordered class="q-mb-lg">
      <q-card-section>
        <div class="text-h6 text-weight-bold">Resumen por supervisor</div>
      </q-card-section>
      <q-separator />
      <q-table
        class="tabla-movil sin-columna-fija"
        :rows="porSupervisor"
        :columns="columnasSupervisor"
        row-key="nombre"
        flat
        wrap-cells
        hide-bottom
        :pagination="{ rowsPerPage: 0, sortBy: 'total', descending: true }"
        no-data-label="Sin solicitudes en este periodo."
      />
    </q-card>

    <!-- Detalle -->
    <q-card flat bordered>
      <q-card-section class="row items-center justify-between q-col-gutter-sm">
        <div class="col-12 col-sm">
          <div class="text-h6 text-weight-bold">Detalle de solicitudes</div>
          <div class="text-caption text-grey-7">
            {{ filtradas.length }} {{ filtradas.length === 1 ? 'solicitud' : 'solicitudes' }}
          </div>
        </div>
        <div class="col-12 col-sm-auto">
          <q-input
            v-model="buscar"
            outlined
            dense
            clearable
            style="width: 300px; max-width: 100%"
            placeholder="Buscar contrato, contratista o dependencia"
          >
            <template #prepend><q-icon name="search" /></template>
          </q-input>
        </div>
      </q-card-section>
      <q-separator />
      <q-table
        class="tabla-movil sin-columna-fija"
        :rows="filtradas"
        :columns="columnasDetalle"
        :filter="buscar"
        :filter-method="filtrarDetalle"
        :loading="cargando"
        row-key="id"
        flat
        wrap-cells
        :rows-per-page-options="[10, 25, 50, 0]"
        :pagination="{ rowsPerPage: 10, sortBy: 'creada', descending: true }"
        no-data-label="Sin solicitudes en este periodo."
        no-results-label="No se encontraron coincidencias"
      >
        <template #body-cell-contratista="props">
          <q-td :props="props">
            <div class="text-weight-medium">{{ props.row.contratista }}</div>
            <div class="text-caption text-grey-7">Contrato {{ props.row.numeroContrato }}</div>
          </q-td>
        </template>
        <template #body-cell-estado="props">
          <q-td :props="props">
            <q-badge
              :color="colorEstado(props.row.estado)"
              :text-color="textColorEstado(props.row.estado)"
              class="q-pa-xs text-weight-bold"
            >
              {{ etiquetaEstado(props.row.estado) }}
            </q-badge>
            <div v-if="plazoVencido(props.row)" class="q-mt-xs">
              <q-chip dense size="xs" color="red-1" text-color="negative" icon="event_busy" class="q-ma-none text-weight-bold">
                Plazo vencido
                <q-tooltip class="bg-grey-9 text-caption">
                  La fecha de terminación ({{ aDMY(props.row.fecha_fin) }}) ya pasó
                </q-tooltip>
              </q-chip>
            </div>
          </q-td>
        </template>
        <template #body-cell-firmas="props">
          <q-td :props="props">
            <span v-if="props.row.firmasTotal">
              {{ props.row.firmasAprobadas }} / {{ props.row.firmasTotal }}
            </span>
            <span v-else class="text-grey-6">—</span>
          </q-td>
        </template>
      </q-table>
    </q-card>
  </q-page>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useQuasar } from 'quasar'
import { useSolicitudesStore } from '../stores/useSolicitudesStore'
import { useAuthStore } from '../stores/authStore'
import { etiquetaEstado, colorEstado, textColorEstado, compararEstados, ordenColumnaEstado, ORDEN_TRAMITE } from '../utils/estados'
import { plazoVencido, aDMY } from '../utils/rangoFechas.js'

const $q = useQuasar()
const auth = useAuthStore()
const solicitudesStore = useSolicitudesStore()

const esAdmin = computed(() => String(auth.usuario?.rol || '').toUpperCase().includes('ADMIN'))

const EN_TRAMITE = ['EnProceso', 'Pendiente de Firmas', 'Pendiente de Firma del Contratista']

const zona = 'America/Bogota'
const diaColombia = (fecha) => new Intl.DateTimeFormat('en-CA', { timeZone: zona }).format(new Date(fecha))
const hoy = diaColombia(Date.now())
const fmtFecha = new Intl.DateTimeFormat('es-CO', { timeZone: zona, day: '2-digit', month: 'short', year: 'numeric' })

const cargando = ref(false)
const error = ref('')

async function cargar() {
  cargando.value = true
  error.value = ''
  try {
    // El servidor entrega a cada rol solo las solicitudes que le corresponden
    await solicitudesStore.cargarSolicitudes()
  } catch {
    error.value = 'No se pudieron cargar los reportes. Intente de nuevo con el botón Actualizar.'
  } finally {
    cargando.value = false
  }
}
onMounted(cargar)

// ---------- Filtros ----------
const opcionesPeriodo = [
  { label: 'Todo el tiempo', value: 'todo' },
  { label: 'Últimos 30 días', value: '30' },
  { label: 'Este mes', value: 'mes' },
  { label: 'Este año', value: 'anio' },
  { label: 'Rango de fechas…', value: 'rango' },
]
const periodo = ref('todo')
const desde = ref('')
const hasta = ref('')
const supervisor = ref(null)
const estadoFiltro = ref(null)
const buscar = ref('')

const hayFiltros = computed(() => periodo.value !== 'todo' || !!supervisor.value || !!estadoFiltro.value)

function limpiarFiltros() {
  periodo.value = 'todo'
  desde.value = ''
  hasta.value = ''
  supervisor.value = null
  estadoFiltro.value = null
}

// Una fecha escrita a mano puede saltarse el mínimo/máximo del calendario
const rangoInvertido = computed(
  () => periodo.value === 'rango' && !!desde.value && !!hasta.value && desde.value > hasta.value,
)

// Límites del periodo como días AAAA-MM-DD de Colombia
const limites = computed(() => {
  if (periodo.value === '30') {
    return { desde: diaColombia(Date.now() - 29 * 86400000), hasta: hoy }
  }
  if (periodo.value === 'mes') return { desde: `${hoy.slice(0, 7)}-01`, hasta: hoy }
  if (periodo.value === 'anio') return { desde: `${hoy.slice(0, 4)}-01-01`, hasta: hoy }
  if (periodo.value === 'rango') return { desde: desde.value || null, hasta: hasta.value || null }
  return { desde: null, hasta: null }
})

// ---------- Datos normalizados ----------
const todas = computed(() =>
  (solicitudesStore.solicitudes || []).map((s) => {
    // Todas las casillas cuentan en el total: las que un rechazo canceló también se requerían
    // (antes una solicitud rechazada de 11 áreas salía "0 / 1")
    const firmas = s.firmas || []
    return {
      id: s._id || s.id,
      numeroContrato: s.numeroContrato,
      contratista: s.contratista,
      dependencia: s.dependencia || '',
      supervisor: s.supervisor || 'Sin supervisor',
      supervisorId: String(s.supervisor_id || ''),
      estado: s.estado || 'Borrador',
      fecha_fin: s.fecha_fin || null,
      creada: s.createdAt,
      dia: diaColombia(s.createdAt),
      actualizada: s.updatedAt,
      firmas,
      firmasTotal: firmas.length,
      firmasAprobadas: firmas.filter((f) => f.estado === 'Aprobado').length,
    }
  }),
)

// Filtros de periodo y supervisor (las gráficas usan estas; el detalle aplica además el estado)
const enPeriodo = computed(() => {
  const { desde: d, hasta: h } = limites.value
  return todas.value.filter(
    (s) =>
      (!d || s.dia >= d) &&
      (!h || s.dia <= h) &&
      (!supervisor.value || s.supervisorId === supervisor.value),
  )
})

const filtradas = computed(() =>
  enPeriodo.value.filter((s) => !estadoFiltro.value || s.estado === estadoFiltro.value),
)

const opcionesSupervisor = computed(() => {
  const mapa = new Map()
  todas.value.forEach((s) => s.supervisorId && mapa.set(s.supervisorId, s.supervisor))
  return [...mapa.entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'es'))
})

// ---------- Indicadores ----------
const pct = (n, total) => (total ? Math.round((n / total) * 100) : 0)

const tarjetas = computed(() => {
  const lista = enPeriodo.value
  const total = lista.length
  const contar = (estados) => lista.filter((s) => estados.includes(s.estado)).length
  const emitidas = lista.filter((s) => s.estado === 'Finalizado')
  const dias = emitidas
    .map((s) => (new Date(s.actualizada) - new Date(s.creada)) / 86400000)
    .filter((d) => Number.isFinite(d) && d >= 0)
  const promedio = dias.length ? Math.round(dias.reduce((a, b) => a + b, 0) / dias.length) : null
  const enTramite = contar(EN_TRAMITE)
  const rechazadas = contar(['Rechazado'])
  const vencidas = lista.filter((s) => plazoVencido(s)).length
  return [
    { titulo: 'Solicitudes', valor: total, detalle: 'Enviadas por los contratistas', icono: 'assignment', color: 'primary' },
    { titulo: 'En trámite', valor: enTramite, detalle: `${pct(enTramite, total)}% del total`, icono: 'pending_actions', color: 'warning' },
    { titulo: 'Rechazadas por un área', valor: rechazadas, detalle: `${pct(rechazadas, total)}% del total`, icono: 'block', color: 'negative' },
    { titulo: 'Paz y salvo emitidos', valor: emitidas.length, detalle: `${pct(emitidas.length, total)}% del total`, icono: 'verified', color: 'positive' },
    {
      titulo: 'Plazo vencido',
      valor: vencidas,
      detalle: 'Sin finalizar y con la terminación ya pasada',
      icono: 'event_busy',
      color: vencidas ? 'negative' : 'grey-6',
    },
    {
      titulo: 'Tiempo promedio',
      valor: promedio === null ? '—' : `${promedio} ${promedio === 1 ? 'día' : 'días'}`,
      detalle: 'De la creación al paz y salvo',
      icono: 'schedule',
      color: 'teal',
    },
  ]
})

const porEstado = computed(() => {
  const conteo = new Map()
  enPeriodo.value.forEach((s) => conteo.set(s.estado, (conteo.get(s.estado) || 0) + 1))
  const total = enPeriodo.value.length
  return [...conteo.entries()]
    .sort(([a], [b]) => compararEstados(a, b, ORDEN_TRAMITE))
    .map(([estado, cantidad]) => ({ estado, cantidad, porcentaje: pct(cantidad, total) }))
})
const maxEstado = computed(() => Math.max(1, ...porEstado.value.map((e) => e.cantidad)))

const pendientesPorArea = computed(() => {
  const conteo = new Map()
  enPeriodo.value
    .filter((s) => s.estado === 'Pendiente de Firmas')
    .forEach((s) =>
      s.firmas
        .filter((f) => f.estado === 'Pendiente')
        .forEach((f) => {
          const area = f.area_id?.nombre_dependencia || f.nombre_area || 'Dependencia sin nombre'
          conteo.set(area, (conteo.get(area) || 0) + 1)
        }),
    )
  return [...conteo.entries()]
    .map(([area, cantidad]) => ({ area, cantidad }))
    .sort((a, b) => b.cantidad - a.cantidad || a.area.localeCompare(b.area, 'es'))
})
const maxPendientes = computed(() => Math.max(1, ...pendientesPorArea.value.map((a) => a.cantidad)))

const porSupervisor = computed(() => {
  const mapa = new Map()
  enPeriodo.value.forEach((s) => {
    // Los borradores solo los ve su contratista (el servidor no los envía): no hay columna para ellos
    const fila = mapa.get(s.supervisor) || { nombre: s.supervisor, total: 0, tramite: 0, rechazadas: 0, emitidas: 0 }
    fila.total++
    if (EN_TRAMITE.includes(s.estado)) fila.tramite++
    else if (s.estado === 'Rechazado') fila.rechazadas++
    else if (s.estado === 'Finalizado') fila.emitidas++
    mapa.set(s.supervisor, fila)
  })
  return [...mapa.values()]
})

const columnasSupervisor = [
  { name: 'nombre', label: 'Supervisor', field: 'nombre', align: 'left', sortable: true },
  { name: 'total', label: 'Total', field: 'total', align: 'center', sortable: true },
  { name: 'tramite', label: 'En trámite', field: 'tramite', align: 'center', sortable: true },
  { name: 'rechazadas', label: 'Rechazadas', field: 'rechazadas', align: 'center', sortable: true },
  { name: 'emitidas', label: 'Paz y salvo', field: 'emitidas', align: 'center', sortable: true },
  {
    name: 'avance',
    label: '% emitido',
    field: (r) => pct(r.emitidas, r.total),
    format: (v) => `${v}%`,
    align: 'center',
    sortable: true,
  },
]

// ---------- Detalle ----------
const columnasDetalle = computed(() => [
  { name: 'contratista', label: 'Contratista', field: 'contratista', align: 'left', sortable: true },
  { name: 'dependencia', label: 'Dependencia', field: 'dependencia', align: 'left', sortable: true },
  ...(esAdmin.value
    ? [{ name: 'supervisor', label: 'Supervisor', field: 'supervisor', align: 'left', sortable: true }]
    : []),
  { name: 'estado', label: 'Estado', field: (r) => etiquetaEstado(r.estado), align: 'left', sortable: true, sort: ordenColumnaEstado },
  { name: 'firmas', label: 'Firmas de áreas', field: 'firmasAprobadas', align: 'center' },
  {
    name: 'creada',
    label: 'Creada',
    field: (r) => new Date(r.creada).getTime(),
    format: (v) => fmtFecha.format(new Date(v)),
    align: 'left',
    sortable: true,
  },
  {
    name: 'actualizada',
    label: 'Último cambio',
    field: (r) => new Date(r.actualizada).getTime(),
    format: (v) => fmtFecha.format(new Date(v)),
    align: 'left',
    sortable: true,
  },
])

function filtrarDetalle(filas, termino) {
  const t = String(termino || '').toLowerCase().trim()
  if (!t) return filas
  return filas.filter((f) =>
    [f.numeroContrato, f.contratista, f.dependencia, f.supervisor, etiquetaEstado(f.estado)]
      .join(' ')
      .toLowerCase()
      .includes(t),
  )
}

// ---------- Exportar ----------
// Separador ";" (Excel en español) y BOM para que las tildes se vean bien.
// Los valores que empiezan con = + - @ se anteponen con ' para que Excel no los ejecute como fórmulas.
function celda(valor) {
  let v = String(valor ?? '')
  if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`
  return `"${v.replace(/"/g, '""')}"`
}

function exportarCsv() {
  const filas = filtrarDetalle(filtradas.value, buscar.value)
  const encabezado = ['Contrato', 'Contratista', 'Dependencia', 'Supervisor', 'Estado', 'Firmas aprobadas', 'Firmas requeridas', 'Creada', 'Último cambio']
  const lineas = filas.map((f) =>
    [
      f.numeroContrato,
      f.contratista,
      f.dependencia,
      f.supervisor,
      etiquetaEstado(f.estado),
      f.firmasAprobadas,
      f.firmasTotal,
      diaColombia(f.creada),
      diaColombia(f.actualizada),
    ]
      .map(celda)
      .join(';'),
  )
  const csv = '﻿' + [encabezado.map(celda).join(';'), ...lineas].join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `reporte-paz-y-salvo-${hoy}.csv`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
  $q.notify({ type: 'positive', message: filas.length === 1 ? 'Se exportó 1 solicitud.' : `Se exportaron ${filas.length} solicitudes.` })
}
</script>

<style scoped>
.barra-fila {
  padding: 6px 8px;
  border-radius: 6px;
  transition: background-color 0.15s;
}
.barra-fila:hover {
  background: rgba(0, 0, 0, 0.04);
}
.barra-activa {
  background: rgba(57, 169, 0, 0.1);
}
</style>
