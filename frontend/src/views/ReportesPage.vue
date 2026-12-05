<template>
  <q-page class="q-pa-lg">
    <div class="row items-center justify-between q-mb-lg">
      <div class="text-h4 text-weight-bold text-grey-9">Reportes</div>
      <q-btn flat round icon="refresh" color="primary" @click="cargar" :loading="cargando">
        <q-tooltip>Actualizar reportes</q-tooltip>
      </q-btn>
    </div>

    <q-banner v-if="error" rounded dense class="bg-red-1 text-negative q-mb-md">
      <template #avatar><q-icon name="error_outline" color="negative" /></template>
      {{ error }}
    </q-banner>

    <!-- Tarjetas de métricas -->
    <div class="row q-col-gutter-lg q-mb-xl">
      <div v-for="card in tarjetas" :key="card.titulo" class="col-12 col-sm-6 col-md-3">
        <q-card flat bordered class="bg-white q-pa-md shadow-1 rounded-borders">
          <div class="text-grey-7 text-subtitle2">{{ card.titulo }}</div>
          <div class="text-h3 text-weight-bold q-mt-xs" :class="card.color || 'text-grey-9'">
            {{ card.cantidad }}
          </div>
        </q-card>
      </div>
    </div>

    <!-- Tabla: Contratos por estado -->
    <q-card flat bordered class="bg-white shadow-1 rounded-borders">
      <q-card-section class="text-h6 text-weight-bold text-grey-9">
        Contratos por estado
      </q-card-section>
      <q-separator />
      <q-card-section class="q-pa-none">
        <q-table
          :rows="rows"
          :columns="columns"
          row-key="estado"
          flat
          hide-bottom
          :loading="cargando"
          no-data-label="Sin contratos registrados en el sistema."
          :pagination="{ rowsPerPage: 0 }"
        >
          <template v-slot:body-cell-estado="props">
            <q-td :props="props">
              <q-badge
                :color="colorEstado(props.row.estadoReal)"
                :text-color="textColorEstado(props.row.estadoReal)"
                class="q-pa-xs text-weight-bold"
              >
                {{ props.value }}
              </q-badge>
            </q-td>
          </template>
          <template v-slot:body-cell-cantidad="props">
            <q-td :props="props">
              <span class="text-weight-bold text-body1 text-grey-9">{{ props.value }}</span>
            </q-td>
          </template>
        </q-table>
      </q-card-section>
    </q-card>
  </q-page>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useSolicitudesStore } from '../stores/useSolicitudesStore'
import { etiquetaEstado, colorEstado, textColorEstado } from '../utils/estados'

// Orden del trámite (los demás estados van al final)
const ORDEN_ESTADOS = [
  'Borrador',
  'EnProceso',
  'Pendiente de Firmas',
  'Pendiente de Firma del Contratista',
  'Rechazado',
  'Finalizado',
]

const solicitudesStore = useSolicitudesStore()
const rows = ref([])
const cargando = ref(false)
const error = ref('')

const columns = [
  { name: 'estado', label: 'Estado', field: 'estado', align: 'left', sortable: true },
  { name: 'cantidad', label: 'Cantidad', field: 'cantidad', align: 'center', sortable: true },
]

const tarjetas = ref([
  { titulo: 'Total contratos', cantidad: 0, color: 'text-grey-9' },
  { titulo: 'Paz y salvo emitidos', cantidad: 0, color: 'text-positive' },
  { titulo: 'En trámite', cantidad: 0, color: 'text-primary' },
  { titulo: 'Rechazados', cantidad: 0, color: 'text-negative' },
])

onMounted(cargar)

async function cargar() {
  cargando.value = true
  error.value = ''
  try {
    // El servidor entrega a cada rol solo los contratos que le corresponden
    await solicitudesStore.cargarSolicitudes()
    const lista = solicitudesStore.solicitudes || []

    const conteo = new Map()
    let finalizados = 0
    let enTramite = 0
    let rechazados = 0
    lista.forEach((c) => {
      const estado = c.estado || 'Borrador'
      if (estado === 'Finalizado') finalizados++
      else if (estado === 'Rechazado') rechazados++
      else enTramite++
      conteo.set(estado, (conteo.get(estado) || 0) + 1)
    })

    tarjetas.value[0].cantidad = lista.length
    tarjetas.value[1].cantidad = finalizados
    tarjetas.value[2].cantidad = enTramite
    tarjetas.value[3].cantidad = rechazados

    const posicion = (e) => (ORDEN_ESTADOS.includes(e) ? ORDEN_ESTADOS.indexOf(e) : 99)
    rows.value = [...conteo.entries()]
      .sort(([a], [b]) => posicion(a) - posicion(b))
      .map(([estadoReal, cantidad]) => ({ estado: etiquetaEstado(estadoReal), estadoReal, cantidad }))
  } catch (err) {
    console.error('Error cargando métricas en Reportes:', err)
    error.value = 'No se pudieron cargar los reportes. Intente de nuevo con el botón Actualizar.'
  } finally {
    cargando.value = false
  }
}
</script>
