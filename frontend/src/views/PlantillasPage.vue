<template>
  <q-page class="q-pa-lg">
    <div class="row wrap items-end justify-between q-col-gutter-md q-mb-md">
      <div class="col-12 col-md">
        <div class="text-h4 text-primary text-weight-bold">Plantillas de paz y salvo</div>
        <div class="text-subtitle2 text-grey-7">
          Defina qué dependencias firman cada contrato GCCON-F-088 y quiénes son los responsables
        </div>
      </div>

      <div class="col-12 col-md-auto">
        <q-select
          v-model="plantillaPredeterminada"
          :options="opcionesPlantilla"
          option-label="label"
          emit-value
          map-options
          outlined
          dense
          class="selector-predeterminada"
          label="Plantilla para las nuevas solicitudes"
          :loading="guardandoPredeterminada"
          :disable="guardandoPredeterminada"
          @update:model-value="guardarPredeterminada"
        >
          <template #prepend>
            <q-icon name="tune" color="primary" />
          </template>
        </q-select>
      </div>
    </div>

    <q-banner rounded dense class="bg-blue-1 text-primary q-mb-md">
      <template #avatar>
        <q-icon name="info" color="primary" />
      </template>
      <div class="text-caption">
        La plantilla define qué dependencias firman el paz y salvo y quiénes son los responsables
        autorizados. Las solicitudes nuevas toman la plantilla seleccionada arriba; la de cada
        contrato se ajusta mientras está en su revisión, antes de aprobarla. Al aprobar, las
        casillas de firma se abren con esa plantilla y queda fija. Las plantillas predefinidas no se
        editan: para cambiar dependencias o firmantes de un contrato elija la Plantilla Personalizada.
      </div>
    </q-banner>

    <q-table
      class="tabla-movil"
      title="Contratos a mi cargo"
      :rows="contratos"
      :columns="columns"
      row-key="_id"
      flat
      bordered
      :loading="cargando"
      :pagination="{ rowsPerPage: 10 }"
      no-data-label="No hay contratos asignados"
    >
      <template #body-cell-estado="props">
        <q-td :props="props">
          <q-badge
            :color="colorEstado(props.row.estado)"
            :text-color="textColorEstado(props.row.estado)"
            class="q-pa-xs text-weight-bold"
          >
            {{ etiquetaEstado(props.row.estado) }}
          </q-badge>
        </q-td>
      </template>

      <template #body-cell-plantilla="props">
        <q-td :props="props">
          <q-badge color="teal-1" text-color="teal-9" class="q-pa-xs text-weight-bold">
            {{ nombrePlantilla(props.value) }}
          </q-badge>
        </q-td>
      </template>

      <template #body-cell-acciones="props">
        <q-td :props="props">
          <div class="acciones-fila">
            <q-btn
              v-if="esEditable(props.row)"
              unelevated
              dense
              no-caps
              color="primary"
              icon="tune"
              label="Configurar"
              class="q-px-sm btn-accion-principal"
              @click="abrirPlantilla(props.row, false)"
            >
              <q-tooltip>Elegir la plantilla; la Personalizada ajusta dependencias y responsables</q-tooltip>
            </q-btn>
            <q-btn
              v-else
              outline
              dense
              no-caps
              color="primary"
              icon="visibility"
              label="Ver"
              class="q-px-sm btn-accion-principal"
              @click="abrirPlantilla(props.row, true)"
            >
              <q-tooltip>{{ motivoSoloLectura(props.row) }}</q-tooltip>
            </q-btn>
          </div>
        </q-td>
      </template>
    </q-table>

    <!-- Diálogo de configuración de plantilla y firmantes -->
    <PlantillaContratoDialog
      v-model="dialogo"
      :contrato="contratoSeleccionado"
      :solo-lectura="soloLectura"
      @guardado="cargarContratos"
    />
  </q-page>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useQuasar } from 'quasar'
import api from '../services/api'
import { useAuthStore } from '../stores/authStore.js'
import PlantillaContratoDialog from '../components/PlantillaContratoDialog.vue'
import { opcionesPlantilla, nombrePlantilla } from '../utils/plantillasContrato.js'
import { etiquetaEstado, colorEstado, textColorEstado, compararEstados, ordenColumnaEstado } from '../utils/estados'

const $q = useQuasar()
const auth = useAuthStore()

const contratos = ref([])
const cargando = ref(false)
const dialogo = ref(false)
const contratoSeleccionado = ref(null)
const soloLectura = ref(false)
const plantillaPredeterminada = ref('COMPLETA')
const guardandoPredeterminada = ref(false)

// Igual que el servidor (utils/flujo.js): la plantilla se ajusta durante la revisión del
// supervisor, antes de aprobar. Al aprobar, las casillas se abren con ella y queda fija.
const ESTADOS_EDITABLES = ['EnProceso']
const motivoSoloLectura = (contrato) =>
  contrato.estado === 'Rechazado'
    ? 'Rechazada por un área: el contratista debe corregirla y reenviarla'
    : 'La solicitud ya fue aprobada: la plantilla solo se puede consultar'
const esEditable = (contrato) => ESTADOS_EDITABLES.includes(contrato.estado)

const columns = [
  { name: 'numero_contrato', label: 'Contrato', field: (row) => row.numero_contrato || row.numeroContrato, align: 'left', sortable: true },
  { name: 'nombre_contratista', label: 'Contratista', field: (row) => row.nombre_contratista || row.contratista, align: 'left', sortable: true },
  { name: 'estado', label: 'Estado', field: 'estado', format: (v) => etiquetaEstado(v), align: 'center', sortable: true, sort: ordenColumnaEstado },
  { name: 'plantilla', label: 'Plantilla', field: (row) => row.plantilla_tipo || row.plantillaTipo || 'COMPLETA', align: 'left' },
  { name: 'acciones', label: 'Acciones', field: 'acciones', align: 'center' },
]

async function cargarContratos() {
  cargando.value = true
  try {
    const resp = await api.get('/contratos')
    const lista = Array.isArray(resp.data) ? resp.data : resp.data?.contratos || []
    // Las que están en revisión (las únicas cuya plantilla se ajusta) van primero; dentro de cada
    // estado, las más recientes
    contratos.value = [...lista].sort(
      (a, b) => compararEstados(a.estado, b.estado) || new Date(b.createdAt || 0) - new Date(a.createdAt || 0),
    )
  } catch (err) {
    console.warn('Error al cargar contratos:', err.message)
    contratos.value = []
  } finally {
    cargando.value = false
  }
}

function abrirPlantilla(contrato, verSolo) {
  contratoSeleccionado.value = contrato
  soloLectura.value = verSolo
  dialogo.value = true
}

async function guardarPredeterminada(tipo) {
  const anterior = auth.usuario?.plantilla_predeterminada || 'COMPLETA'
  guardandoPredeterminada.value = true
  try {
    await api.put('/plantillas/predeterminada', { plantilla_tipo: tipo })
    if (typeof auth.actualizarUsuario === 'function') {
      auth.actualizarUsuario({ plantilla_predeterminada: tipo })
    }
    $q.notify({
      type: 'positive',
      message: `Las nuevas solicitudes usarán la plantilla "${nombrePlantilla(tipo)}".`,
    })
  } catch (err) {
    plantillaPredeterminada.value = anterior
    $q.notify({
      type: 'negative',
      message: err.response?.data?.mensaje || 'No se pudo guardar la plantilla predeterminada.',
    })
  } finally {
    guardandoPredeterminada.value = false
  }
}

onMounted(() => {
  plantillaPredeterminada.value = auth.usuario?.plantilla_predeterminada || 'COMPLETA'
  cargarContratos()
})
</script>

<style scoped>
.selector-predeterminada {
  width: 400px;
  max-width: 100%;
}
</style>
