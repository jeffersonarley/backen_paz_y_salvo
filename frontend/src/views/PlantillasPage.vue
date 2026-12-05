<template>
  <q-page class="q-pa-lg">
    <div class="row items-center justify-between q-mb-lg">
      <div>
        <div class="text-h4 text-primary text-weight-bold">Plantillas de Paz y Salvo</div>
        <div class="text-subtitle2 text-grey-7">
          Selecciona la plantilla de dependencias y firmantes que aplica a cada contrato GCCON-F-088
        </div>
      </div>

      <q-select
        v-model="plantillaPredeterminada"
        :options="opcionesPlantilla"
        option-label="label"
        emit-value
        map-options
        outlined
        dense
        style="min-width: 340px"
        label="Plantilla predeterminada (Coordinador)"
        @update:model-value="guardarPredeterminada"
      >
        <template #prepend>
          <q-icon name="tune" color="primary" />
        </template>
      </q-select>
    </div>

    <q-banner rounded dense class="bg-blue-1 text-primary q-mb-md">
      <template #avatar>
        <q-icon name="info" color="primary" />
      </template>
      <div class="text-caption">
        <strong>Plantillas y firmantes:</strong> La plantilla define qué dependencias firman en cada
        contrato y quiénes son los responsables autorizados. Cada contratista verá en su certificado la
        plantilla que usted (como Coordinador/Supervisor) haya seleccionado y configurado.
      </div>
    </q-banner>

    <q-table
      title="Contratos bajo mi coordinación"
      :rows="contratos"
      :columns="columns"
      row-key="_id"
      flat
      bordered
      :loading="cargando"
      no-data-label="No hay contratos asignados"
    >
      <template #body-cell-plantilla="props">
        <q-td :props="props">
          <q-badge color="teal-1" text-color="teal-9" class="q-pa-xs text-weight-bold">
            {{ nombrePlantilla(props.row.plantilla_tipo) }}
          </q-badge>
        </q-td>
      </template>

      <template #body-cell-acciones="props">
        <q-td :props="props">
          <q-btn
            unelevated
            dense
            color="primary"
            icon="assignment_turned_in"
            label="Configurar Plantilla y Firmantes"
            class="q-px-sm text-caption"
            @click="abrirPlantilla(props.row)"
          >
            <q-tooltip>Configurar dependencias aplicables y responsables autorizados</q-tooltip>
          </q-btn>
        </q-td>
      </template>
    </q-table>

    <!-- Diálogo de configuración de plantilla y firmantes -->
    <PlantillaContratoDialog
      v-model="dialogo"
      :contrato="contratoSeleccionado"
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
import { etiquetaEstado } from '../utils/estados'

const $q = useQuasar()
const auth = useAuthStore()

const contratos = ref([])
const cargando = ref(false)
const dialogo = ref(false)
const contratoSeleccionado = ref(null)
const plantillaPredeterminada = ref('COMPLETA')

const columns = [
  { name: 'numero_contrato', label: 'Contrato', field: (row) => row.numero_contrato || row.numeroContrato, align: 'left', sortable: true },
  { name: 'nombre_contratista', label: 'Contratista', field: (row) => row.nombre_contratista || row.contratista, align: 'left', sortable: true },
  { name: 'estado', label: 'Estado', field: 'estado', format: (v) => etiquetaEstado(v), align: 'center', sortable: true },
  { name: 'plantilla', label: 'Plantilla Seleccionada', field: (row) => row.plantilla_tipo || row.plantillaTipo || 'COMPLETA', align: 'left' },
  { name: 'acciones', label: 'Acciones', field: 'acciones', align: 'center' },
]

async function cargarContratos() {
  cargando.value = true
  try {
    const resp = await api.get('/contratos')
    const lista = Array.isArray(resp.data) ? resp.data : resp.data?.contratos || []
    contratos.value = lista
  } catch (err) {
    console.warn('Error al cargar contratos:', err.message)
    contratos.value = []
  } finally {
    cargando.value = false
  }
}

function abrirPlantilla(contrato) {
  contratoSeleccionado.value = contrato
  dialogo.value = true
}

async function guardarPredeterminada(tipo) {
  try {
    await api.put('/plantillas/predeterminada', { plantilla_tipo: tipo }).catch(() => null)
    if (typeof auth.actualizarUsuario === 'function') {
      auth.actualizarUsuario({ plantilla_predeterminada: tipo })
    }
    $q.notify({
      type: 'positive',
      message: 'Plantilla predeterminada del coordinador actualizada.',
    })
  } catch (err) {
    console.warn('Error al guardar plantilla predeterminada:', err)
  }
}

onMounted(() => {
  plantillaPredeterminada.value = auth.usuario?.plantilla_predeterminada || 'COMPLETA'
  cargarContratos()
})
</script>
