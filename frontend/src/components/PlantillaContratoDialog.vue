<template>
  <!-- Configuración de la plantilla (dependencias que firman) y firmantes de un contrato.
       Se usa en la página Plantillas y desde el certificado GCCON-F-088. -->
  <q-dialog
    :model-value="modelValue"
    persistent
    :maximized="$q.screen.lt.sm"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <q-card style="width: 1200px; max-width: 95vw">
      <q-card-section class="row items-start justify-between no-wrap">
        <div class="col">
          <div class="text-h6 text-primary text-weight-bold">
            Plantilla y firmantes — {{ contrato?.numero_contrato || contrato?.numeroContrato }}
          </div>
          <div class="text-caption text-grey-7">
            Contratista: {{ contrato?.nombre_contratista || contrato?.contratista }}
          </div>
        </div>
        <q-btn icon="close" flat round dense :disable="guardando" @click="cerrar" />
      </q-card-section>

      <q-separator />

      <q-card-section>
        <q-banner v-if="soloLectura" rounded dense class="bg-grey-2 text-grey-9 q-mb-md">
          <template #avatar><q-icon name="lock" color="grey-7" /></template>
          {{ textoSoloLectura }}
        </q-banner>
        <q-select
          v-model="tipoSeleccionado"
          :readonly="soloLectura"
          :options="opcionesPlantilla"
          option-label="label"
          emit-value
          map-options
          outlined
          dense
          label="Plantilla que aplica al contrato"
          @update:model-value="alCambiarTipoPlantilla"
          :hint="soloLectura || bloqueada ? '' : 'Active o desactive las dependencias y elija quién firma en cada una'"
          class="q-mb-md"
        />
        <!-- Las plantillas predefinidas no se editan: para cualquier ajuste se usa la Personalizada -->
        <q-banner v-if="!soloLectura && bloqueada" rounded dense class="bg-blue-1 text-blue-10 q-mb-md">
          <template #avatar><q-icon name="lock" color="blue-8" /></template>
          Esta plantilla es predefinida y no se edita: firman sus dependencias con los responsables de
          cada una. Para activar o desactivar dependencias o cambiar quién firma, elija
          <b>Plantilla Personalizada</b>.
        </q-banner>

        <q-table
          class="tabla-movil sin-columna-fija"
          flat
          bordered
          dense
          :rows="filas"
          :columns="columnasVisibles"
          row-key="id_fila"
          :loading="cargando"
          no-data-label="No hay filas de dependencias"
          :pagination="{ rowsPerPage: 15 }"
        >
          <template #body-cell-aplica="props">
            <q-td :props="props">
              <q-toggle
                v-model="props.row.aplica"
                color="positive"
                :disable="bloqueada"
                :label="props.row.aplica ? 'Aplica' : 'N/A'"
              />
            </q-td>
          </template>

          <template #body-cell-encargado="props">
            <q-td :props="props">
              <!-- Almacén no firma: el contratista anexa el reporte de Miinventario -->
              <div v-if="props.row.sin_firma" class="text-caption text-grey-7 row items-center no-wrap">
                <q-icon name="inventory_2" size="14px" class="q-mr-xs" />
                Sin firma: se anexa el reporte de Miinventario
              </div>
              <div
                v-else-if="props.row.encargados && props.row.encargados.length"
                class="column q-gutter-y-xs"
              >
                <div
                  v-for="enc in props.row.encargados"
                  :key="enc.id"
                  class="user-tag row items-center no-wrap cursor-pointer notranslate"
                  translate="no"
                >
                  <div
                    class="user-avatar text-weight-bold notranslate"
                    translate="no"
                    :style="avatarStyle(enc.nombre, enc.rol)"
                  >
                    {{ obtenerIniciales(enc.nombre) }}
                  </div>
                  <span
                    class="user-name text-weight-medium text-grey-9 q-ml-xs notranslate"
                    translate="no"
                  >
                    {{ enc.nombre }}
                  </span>
                  <span
                    v-if="enc.rol === 'Supervisor'"
                    class="user-role-badge q-ml-xs notranslate"
                    translate="no"
                  >
                    Superv.
                  </span>
                  <q-tooltip
                    class="bg-dark text-white shadow-3 notranslate"
                    translate="no"
                    :offset="[4, 4]"
                  >
                    <div class="text-weight-bold notranslate" translate="no">{{ enc.nombre }}</div>
                    <div class="text-caption text-positive notranslate" translate="no">
                      {{ enc.rol === 'Supervisor' ? 'Supervisor' : 'Responsable de Área' }}
                    </div>
                    <div v-if="enc.correo" class="text-caption text-grey-4 notranslate" translate="no">
                      {{ enc.correo }}
                    </div>
                  </q-tooltip>
                </div>
              </div>
              <div v-else class="text-caption text-grey-5 text-italic row items-center">
                <q-icon name="person_off" size="14px" class="q-mr-xs text-grey-4" />
                Sin responsable asignado
              </div>
            </q-td>
          </template>

          <template #body-cell-responsables="props">
            <q-td :props="props">
              <span v-if="props.row.sin_firma" class="text-caption text-grey-6">Sin firmantes</span>
              <q-select
                v-else
                v-model="props.row.responsables"
                :options="opcionesUsuarios"
                option-label="etiqueta"
                option-value="id"
                multiple
                use-chips
                outlined
                dense
                emit-value
                map-options
                :disable="!props.row.aplica"
                placeholder="Seleccione los responsables que firman"
                @update:model-value="actualizarEncargadosDeFila(props.row)"
              >
                <template #prepend>
                  <q-icon name="people" color="primary" />
                </template>
                <template #selected-item="scope">
                  <div
                    class="user-chip-selected row items-center no-wrap q-mr-xs q-my-xs notranslate"
                    translate="no"
                  >
                    <div
                      class="user-avatar text-weight-bold notranslate"
                      translate="no"
                      :style="avatarStyle(scope.opt.nombre, scope.opt.rol)"
                    >
                      {{ obtenerIniciales(scope.opt.nombre) }}
                    </div>
                    <span class="text-weight-medium q-ml-xs user-chip-text notranslate" translate="no">
                      {{ scope.opt.nombre }}
                    </span>
                    <q-icon
                      name="cancel"
                      size="16px"
                      class="cursor-pointer q-ml-xs text-grey-6 hover-delete notranslate"
                      translate="no"
                      @click.stop="scope.removeAtIndex(scope.index)"
                    />
                  </div>
                </template>
              </q-select>
            </q-td>
          </template>
        </q-table>
      </q-card-section>

      <q-separator />

      <q-card-actions align="right" class="q-pa-md">
        <q-btn
          flat
          :label="soloLectura ? 'Cerrar' : 'Cancelar'"
          color="grey-8"
          @click="cerrar"
          :disable="guardando"
        />
        <q-btn
          v-if="!soloLectura"
          unelevated
          color="positive"
          icon="save"
          :label="bloqueada ? 'Guardar plantilla' : 'Guardar plantilla y firmantes'"
          @click="guardarPlantilla"
          :loading="guardando"
          :disable="cargando"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { useQuasar } from 'quasar'
import api from '../services/api'
import { opcionesPlantilla, plantillaEditable } from '../utils/plantillasContrato.js'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  // Contrato a configurar: { _id, numero_contrato, nombre_contratista, plantilla_tipo }
  contrato: { type: Object, default: null },
  // Solo consulta: la solicitud ya pasó la aprobación del supervisor y el servidor no deja cambiarla
  soloLectura: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue', 'guardado'])

const $q = useQuasar()

const cargando = ref(false)
const guardando = ref(false)
const tipoSeleccionado = ref('COMPLETA')
const filas = ref([])
const opcionesUsuarios = ref([])
let usuariosCargados = false

const columnasFilas = [
  { name: 'aplica', label: 'Firma requerida', field: 'aplica', align: 'center' },
  { name: 'dependenciaSimple', label: 'Dependencia GCCON-F-088', field: 'dependenciaSimple', align: 'left' },
  { name: 'encargado', label: 'Responsable al frente (Firma autorizada)', field: 'encargado', align: 'left' },
  { name: 'responsables', label: 'Editar persona encargada', field: 'responsables', align: 'left' },
]
// La plantilla se cambia durante la revisión del supervisor: el aviso explica qué hacer según el estado
const textoSoloLectura = computed(() => {
  const estado = props.contrato?.estado
  if (estado === 'Rechazado') {
    return 'Un área rechazó la solicitud: el contratista debe corregirla y reenviarla. La plantilla se ajusta cuando vuelva a su revisión, antes de aprobarla.'
  }
  return 'La solicitud ya fue aprobada por el supervisor: la plantilla y los firmantes solo se pueden consultar.'
})
// Solo la Plantilla Personalizada se edita; las predefinidas se consultan
const bloqueada = computed(() => props.soloLectura || !plantillaEditable(tipoSeleccionado.value))
const columnasVisibles = computed(() =>
  bloqueada.value ? columnasFilas.filter((c) => c.name !== 'responsables') : columnasFilas,
)

async function cargarUsuarios() {
  const opciones = []
  const vistos = new Set()
  // /usuarios/firmantes: Responsables de Área y Supervisores activos. También responde al apoyo de
  // supervisión, que ajusta plantillas pero no tiene acceso a la lista de usuarios.
  for (const rol of ['ResponsableArea', 'Supervisor']) {
    try {
      const resp = await api.get(`/usuarios/firmantes?rol=${rol}`)
      const lista = Array.isArray(resp.data) ? resp.data : resp.data?.usuarios || []
      lista.forEach((u) => {
        const id = String(u._id || u.id || '')
        if (!id || vistos.has(id)) return
        vistos.add(id)
        const nombre = u.nombre_completo || u.nombre || 'Usuario'
        const etiqueta = `${nombre} — ${rol === 'Supervisor' ? 'Supervisor' : 'Responsable de Área'}`
        opciones.push({
          id,
          value: id,
          label: etiqueta,
          etiqueta,
          nombre,
          correo: u.correo_institucional || u.correo || '',
          rol: u.rol,
        })
      })
    } catch {
      // continuar con los que se pudieron cargar
    }
  }
  opcionesUsuarios.value = opciones
  usuariosCargados = true
}

// El apoyo de supervisión (Responsable de Área) no puede listar usuarios: se usan como opciones
// los responsables que ya trae la plantilla (con su nombre), para que no aparezcan sin etiqueta.
function completarOpcionesDesdeFilas(filasList) {
  const vistos = new Set(opcionesUsuarios.value.map((u) => String(u.id)))
  const extra = []
  ;(filasList || []).forEach((fila) => {
    ;(fila.responsables || []).forEach((r) => {
      const id = String(r?.id || r?._id || '')
      if (!id || typeof r !== 'object' || vistos.has(id)) return
      vistos.add(id)
      const nombre = r.nombre || r.nombre_completo || 'Usuario'
      const etiqueta = `${nombre} — ${r.rol === 'Supervisor' ? 'Supervisor' : 'Responsable de Área'}`
      extra.push({ id, value: id, label: etiqueta, etiqueta, nombre, correo: r.correo || '', rol: r.rol })
    })
  })
  if (extra.length) opcionesUsuarios.value = [...opcionesUsuarios.value, ...extra]
}

// Responsables visibles de cada fila (persona encargada de firmar esa dependencia)
function calcularEncargados(filasList) {
  const opciones = new Map(opcionesUsuarios.value.map((u) => [String(u.id), u]))
  return (filasList || []).map((fila) => {
    const ids = (fila.responsables || []).map((r) => String(r.id || r._id || r)).filter(Boolean)
    const nombres = (fila.nombres || []).filter(Boolean)
    const encargados = ids.map((id, i) => {
      const opcion = opciones.get(id)
      return {
        id,
        nombre: opcion?.nombre || nombres[i] || id,
        correo: opcion?.correo || '',
        rol: opcion?.rol,
      }
    })
    return { ...fila, encargados }
  })
}

// Convierte las filas que devuelve el servidor al formato que usa la tabla
function prepararFilas(rawFilas) {
  completarOpcionesDesdeFilas(rawFilas)
  return calcularEncargados(
    rawFilas.map((fila) => ({
      ...fila,
      responsables: (fila.responsables || []).map((r) => String(r.id || r._id || r)),
      aplica: fila.aplica !== false,
    })),
  )
}

// Evita que una respuesta tardía (otra plantilla elegida después) reemplace las filas
let consultaActual = 0

// tipo: vista previa de otra plantilla (el servidor calcula sus dependencias y firmantes)
async function cargarPlantilla(tipo = null) {
  const contrato = props.contrato
  if (!contrato) return
  const consulta = ++consultaActual
  cargando.value = true
  guardando.value = false
  try {
    if (!usuariosCargados) await cargarUsuarios()
    const idContrato = contrato._id || contrato.id
    let resp = null
    if (idContrato) {
      const params = tipo ? { tipo } : undefined
      resp = await api.get(`/contratos/${idContrato}/plantilla`, { params }).catch(() => null)
    }
    if (!resp && !tipo) {
      resp = await api.get('/plantillas/filas').catch(() => null)
    }
    if (consulta !== consultaActual) return

    if (!tipo) {
      tipoSeleccionado.value =
        resp?.data?.tipo || resp?.data?.plantilla_tipo || contrato.plantilla_tipo || 'COMPLETA'
    }
    const rawFilas = Array.isArray(resp?.data?.filas) ? resp.data.filas : []
    if (!rawFilas.length) {
      $q.notify({ type: 'negative', message: 'No se pudo cargar la plantilla. Intente de nuevo.' })
    }
    filas.value = prepararFilas(rawFilas)
  } finally {
    if (consulta === consultaActual) cargando.value = false
  }
}

// Se carga cada vez que se abre el diálogo
watch(
  () => props.modelValue,
  (abierto) => {
    if (abierto) cargarPlantilla()
  },
  { immediate: true },
)

// Las predefinidas se muestran tal como firman (dependencias y responsables del servidor).
// La Personalizada trae lo que el contrato ya tenía guardado; si es nueva para el contrato,
// parte de las filas que se están viendo y se ajusta a mano.
function alCambiarTipoPlantilla(nuevoTipo) {
  if (plantillaEditable(nuevoTipo) && props.contrato?.plantilla_tipo !== nuevoTipo) return
  cargarPlantilla(nuevoTipo)
}

function actualizarEncargadosDeFila(fila) {
  const opciones = new Map(opcionesUsuarios.value.map((u) => [String(u.id), u]))
  const ids = (fila.responsables || []).map((r) => String(r.id || r._id || r)).filter(Boolean)
  fila.encargados = ids.map((id) => {
    const opcion = opciones.get(id)
    return { id, nombre: opcion?.nombre || id, correo: opcion?.correo || '', rol: opcion?.rol }
  })
}

async function guardarPlantilla() {
  const idContrato = props.contrato?._id || props.contrato?.id
  if (!idContrato) return
  guardando.value = true
  try {
    const payload = { plantilla_tipo: tipoSeleccionado.value }
    // Solo la Personalizada envía sus filas: las predefinidas firman con sus responsables
    if (plantillaEditable(tipoSeleccionado.value)) {
      payload.filas = filas.value.map((fila) => ({
        id_fila: fila.id_fila || fila.id,
        id: fila.id_fila || fila.id,
        dependencia_id: fila.dependencia_id,
        dependenciaSimple: fila.dependenciaSimple,
        dependencia_nombre: fila.dependencia_nombre || fila.dependenciaSimple,
        responsables: fila.responsables || [],
        encargados: fila.encargados || [],
        aplica: fila.aplica !== false,
        marca: fila.aplica !== false ? 'X' : 'N/A',
      }))
    }
    // Si el servidor rechaza el cambio, el error llega al catch y no se informa éxito
    await api.put(`/contratos/${idContrato}/plantilla`, payload)
    $q.notify({
      type: 'positive',
      message: 'Plantilla y firmantes guardados. El certificado muestra las dependencias que firman.',
      icon: 'check_circle',
    })
    emit('guardado', { plantilla_tipo: tipoSeleccionado.value })
    emit('update:modelValue', false)
  } catch (err) {
    $q.notify({
      type: 'negative',
      message: err.response?.data?.mensaje || 'No se pudo guardar la plantilla.',
    })
  } finally {
    guardando.value = false
  }
}

function cerrar() {
  emit('update:modelValue', false)
}

function obtenerIniciales(nombre) {
  if (!nombre) return 'U'
  const limpio = String(nombre).replace(/^(lic\.|ing\.|dr\.|dra\.|sr\.|sra\.|abg\.)\s+/i, '').trim()
  const partes = limpio.split(/\s+/).filter(Boolean)
  if (!partes.length) return 'U'
  if (partes.length === 1) return partes[0].substring(0, 2).toUpperCase()
  return (partes[0][0] + partes[1][0]).toUpperCase()
}

function avatarStyle(nombre, rol) {
  if (rol === 'Supervisor') {
    return { backgroundColor: '#e0e7ff', color: '#3730a3', border: '1px solid #c7d2fe' }
  }
  const palettes = [
    { bg: '#e8f5e9', text: '#1b5e20', border: '#c8e6c9' }, // Verde SENA suave
    { bg: '#e0f2fe', text: '#0369a1', border: '#bae6fd' }, // Celeste cielo
    { bg: '#fef3c7', text: '#92400e', border: '#fde68a' }, // Ámbar dorado
    { bg: '#f3e8ff', text: '#6b21a8', border: '#e9d5ff' }, // Púrpura elegante
    { bg: '#ffe4e6', text: '#9f1239', border: '#fecdd3' }, // Rosa suave
    { bg: '#f1f5f9', text: '#334155', border: '#cbd5e1' }, // Gris pizarra
  ]
  let hash = 0
  const str = String(nombre || 'X')
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash)
  }
  const color = palettes[Math.abs(hash) % palettes.length]
  return { backgroundColor: color.bg, color: color.text, border: `1px solid ${color.border}` }
}
</script>

<style scoped>
.user-tag {
  display: inline-flex;
  align-items: center;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 18px;
  padding: 3px 10px 3px 4px;
  max-width: fit-content;
  transition: all 0.2s ease;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
}

.user-tag:hover {
  background: #ffffff;
  border-color: #cbd5e1;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.08);
  transform: translateY(-1px);
}

.user-avatar {
  width: 22px;
  height: 22px;
  min-width: 22px;
  max-width: 22px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  letter-spacing: -0.3px;
  flex-shrink: 0;
  overflow: hidden;
  text-overflow: clip;
  white-space: nowrap;
  user-select: none;
  line-height: 1;
}

.user-name {
  font-size: 12.5px;
  line-height: 1.2;
  color: #1e293b;
  white-space: nowrap;
}

.user-role-badge {
  font-size: 9.5px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: 6px;
  background: #e0e7ff;
  color: #3730a3;
  line-height: 1.2;
  border: 1px solid #c7d2fe;
}

.user-chip-selected {
  background: #f1f5f9;
  border: 1px solid #cbd5e1;
  border-radius: 16px;
  padding: 2px 6px 2px 3px;
}

.user-chip-text {
  font-size: 12px;
  color: #1e293b;
}

.hover-delete:hover {
  color: #dc2626 !important;
}
</style>
