<template>
  <q-page class="q-pa-lg">
    <!-- Encabezado -->
    <div class="row wrap items-center justify-between q-col-gutter-md q-mb-lg">
      <div class="col-12 col-md">
        <div class="text-h4 text-primary text-weight-bold">Contratistas</div>
        <div class="text-subtitle2 text-grey-7">
          {{
            esSupervisor
              ? 'Contratistas a su cargo en el formato GCCON-F-088'
              : 'Cada supervisor registra a sus contratistas; aquí puede editarlos o cambiarles el supervisor'
          }}
        </div>
      </div>
      <div v-if="esSupervisor" class="col-12 col-md-auto">
        <q-btn
          color="positive"
          icon="add"
          label="Nuevo contratista"
          unelevated
          @click="nuevoContratista"
        />
      </div>
    </div>

    <!-- Filtro de Búsqueda -->
    <div class="row items-center q-mb-md">
      <q-input
        v-model="filtro"
        outlined
        dense
        clearable
        style="width: 360px; max-width: 100%"
        :placeholder="
          esSupervisor
            ? 'Buscar por nombre, correo, cédula o teléfono'
            : 'Buscar por nombre, correo, cédula o supervisor'
        "
      >
        <template #prepend>
          <q-icon name="search" />
        </template>
      </q-input>
      <!-- Desactivar no borra la cuenta: queda aquí como Inactivo y se puede volver a activar -->
      <q-toggle
        v-model="mostrarInactivos"
        color="grey-7"
        class="q-ml-md"
        :label="`Mostrar inactivos (${totalInactivos})`"
        :disable="totalInactivos === 0"
      />
    </div>

    <!-- Tabla de Contratistas -->
    <q-table
      class="tabla-movil"
      title="Listado de contratistas"
      :rows="filasVisibles"
      :columns="columnasVisibles"
      :filter="filtro"
      :filter-method="filtrarFilas"
      row-key="id"
      wrap-cells
      flat
      bordered
      :rows-per-page-options="[10, 25, 50, 0]"
      :pagination="{ rowsPerPage: 25 }"
      :loading="store.cargando"
      no-data-label="No hay contratistas registrados"
      no-results-label="No se encontraron coincidencias"
    >
      <template #body-cell-nombre="props">
        <q-td :props="props">
          <div class="text-weight-medium">{{ props.row.nombre }}</div>
          <div class="text-caption text-grey-7">
            {{ props.row.correo
            }}<span v-if="props.row.documento"> · C.C. {{ props.row.documento }}</span>
          </div>
        </q-td>
      </template>

      <template #body-cell-numeroContrato="props">
        <q-td :props="props">
          <q-badge
            v-if="ultimaSolicitud(props.row)"
            color="blue-1"
            text-color="primary"
            class="text-weight-bold q-pa-xs"
          >
            <q-icon name="description" class="q-mr-xs" />
            {{ ultimaSolicitud(props.row).numero_contrato }}
            <q-tooltip>Número asignado por el sistema a su última solicitud enviada</q-tooltip>
          </q-badge>
          <span v-else class="text-caption text-grey-6">Sin solicitudes enviadas</span>
        </q-td>
      </template>

      <template #body-cell-supervisor="props">
        <q-td :props="props">
          <q-badge
            v-if="props.row.supervisor"
            color="teal-1"
            text-color="teal-9"
            class="text-weight-bold q-pa-xs"
          >
            <q-icon name="person" class="q-mr-xs" />
            {{ props.row.supervisor }}
          </q-badge>
          <q-badge v-else color="red-1" text-color="negative" class="text-weight-bold q-pa-xs">
            <q-icon name="warning" class="q-mr-xs" />
            Sin supervisor
            <q-tooltip>Sin supervisor no puede crear solicitudes: asígnele uno en Editar</q-tooltip>
          </q-badge>
        </q-td>
      </template>

      <template #body-cell-dependencia="props">
        <q-td :props="props">
          <q-badge
            v-if="props.value"
            color="purple-1"
            text-color="purple-9"
            class="text-weight-bold q-pa-xs"
          >
            <q-icon name="apartment" class="q-mr-xs" />
            {{ props.value }}
          </q-badge>
          <span v-else class="text-caption text-grey-6">—</span>
        </q-td>
      </template>

      <template #body-cell-estado="props">
        <q-td :props="props" class="text-center">
          <q-badge
            :color="props.row.activo ? 'positive' : 'grey-6'"
            class="q-pa-xs text-weight-bold"
          >
            {{ props.row.activo ? 'Activo' : 'Inactivo' }}
          </q-badge>
        </q-td>
      </template>

      <template #body-cell-acciones="props">
        <q-td :props="props" class="text-no-wrap">
          <div class="acciones-fila">
            <q-btn
              flat
              dense
              color="primary"
              icon="edit"
              @click="editarContratista(props.row)"
              :aria-label="`Editar a ${props.row.nombre}`"
              class="btn-accion btn-accion--editar"
            >
              <q-tooltip>Editar Contratista</q-tooltip>
            </q-btn>

            <q-btn
              flat
              dense
              :color="props.row.activo ? 'negative' : 'positive'"
              :icon="props.row.activo ? 'person_off' : 'person_add_alt'"
              :class="props.row.activo ? 'btn-accion--alerta' : 'btn-accion--ver'"
              :aria-label="`${props.row.activo ? 'Desactivar' : 'Activar'} a ${props.row.nombre}`"
              @click="eliminarContratista(props.row)"
              class="btn-accion"
            >
              <q-tooltip>{{ props.row.activo ? 'Desactivar' : 'Activar' }} contratista</q-tooltip>
            </q-btn>

            <q-btn
              v-if="esAdmin && props.row.activo === false && !props.row.tieneHistorial"
              flat
              dense
              color="negative"
              icon="delete_forever"
              :aria-label="`Eliminar la cuenta de ${props.row.nombre}`"
              @click="eliminarCuenta(props.row)"
              class="btn-accion btn-accion--alerta"
            >
              <q-tooltip>Eliminar la cuenta (no tiene solicitudes ni firmas)</q-tooltip>
            </q-btn>
          </div>
        </q-td>
      </template>
    </q-table>

    <!-- Diálogo Formulario Creación / Edición -->
    <q-dialog v-model="dialogo" persistent>
      <q-card style="width: 560px; max-width: 95vw">
        <q-card-section class="row items-center justify-between no-wrap">
          <div class="text-h6 text-primary text-weight-bold">
            {{ editando ? 'Editar contratista' : 'Nuevo contratista' }}
          </div>
          <q-btn icon="close" flat round dense v-close-popup @click="cancelar" />
        </q-card-section>

        <q-separator />

        <q-form greedy @submit.prevent="guardarContratista">
          <q-card-section class="q-gutter-y-sm">
            <q-input
              v-model="contratista.documento"
              label="Documento de identidad *"
              outlined
              dense
              :rules="reglasDocumento()"
              mask="##########"
              inputmode="numeric"
              hint="Solo números, sin puntos (5 a 10 dígitos)"
            />

            <q-input
              v-model="contratista.nombre"
              label="Nombre completo *"
              outlined
              dense
              :rules="reglasNombre"
              maxlength="100"
            />

            <!-- El número de contrato no se escribe aquí: el sistema lo asigna (consecutivo por vigencia)
                 cada vez que el contratista crea una solicitud -->
            <q-banner rounded dense class="bg-grey-2 text-grey-8 q-mb-xs">
              <template #avatar>
                <q-icon name="description" color="primary" />
              </template>
              <div class="text-caption">
                <strong>Número de contrato:</strong> lo asigna el sistema automáticamente cuando el
                contratista crea su solicitud (CNT-{{ new Date().getFullYear() }}-001, 002, ...).
                <span v-if="ultimaSolicitud(contratista)">
                  Última solicitud:
                  <strong>{{ ultimaSolicitud(contratista).numero_contrato }}</strong
                  >.
                </span>
              </div>
            </q-banner>

            <!-- Asignación de Supervisor y Dependencia por Defecto -->
            <div v-if="esSupervisor" class="q-py-xs">
              <q-banner rounded dense class="bg-blue-1 text-primary border-blue q-mb-xs">
                <template #avatar>
                  <q-icon name="verified_user" color="primary" />
                </template>
                <div class="text-caption">
                  <strong>Supervisor a cargo:</strong> {{ contratista.supervisor || miNombre
                  }}<br />
                  <strong>Dependencias del supervisor:</strong>
                  {{ dependenciaDeSupervisor(contratista.supervisor_id) || '—' }}
                </div>
              </q-banner>
            </div>
            <div v-else class="row q-col-gutter-sm">
              <div class="col-12 col-md-6">
                <q-select
                  v-model="contratista.supervisor_id"
                  :options="opcionesSupervisores"
                  label="Supervisor asignado *"
                  outlined
                  dense
                  emit-value
                  map-options
                  :rules="[(val) => !!val || 'El supervisor es obligatorio']"
                  :disable="supervisorBloqueado"
                  :hint="
                    supervisorBloqueado
                      ? `Tiene ${contratista.solicitudesEnRevision} solicitud(es) en revisión: espere a que su supervisor las apruebe o las devuelva`
                      : supervisorActualInactivo
                        ? 'Su supervisor está inactivo: asigne otro para que sus solicitudes no se detengan'
                        : 'Sus borradores y solicitudes por corregir pasan al nuevo supervisor'
                  "
                >
                  <template #prepend>
                    <q-icon name="person" color="primary" />
                  </template>
                </q-select>
              </div>
              <div class="col-12 col-md-6">
                <q-input
                  :model-value="dependenciaDeSupervisor(contratista.supervisor_id) || '—'"
                  label="Dependencias del supervisor"
                  outlined
                  dense
                  readonly
                >
                  <template #prepend>
                    <q-icon name="apartment" color="primary" />
                  </template>
                </q-input>
              </div>
            </div>

            <q-input
              v-model="contratista.correo"
              label="Correo electrónico *"
              outlined
              dense
              type="email"
              :rules="reglasCorreo"
              maxlength="100"
            />

            <q-input
              :model-value="contratista.telefono"
              inputmode="numeric"
              @update:model-value="(v) => ponerTelefono(contratista, v)"
              :label="editando ? 'Teléfono de contacto' : 'Teléfono de contacto *'"
              outlined
              dense
              :rules="reglasTelefono(() => !editando)"
              type="tel"
              maxlength="20"
              hint="Celular o fijo de 10 dígitos (ej. 3001234567)"
            />

            <q-input
              v-model="contratista.password"
              :label="editando ? 'Nueva contraseña (opcional)' : 'Contraseña de acceso *'"
              :type="mostrarPassword ? 'text' : 'password'"
              outlined
              dense
              hint="Mínimo 8 caracteres, con mayúscula, minúscula, número y carácter especial"
              @focus="avisarRequisitosPassword"
              :rules="reglasPassword(() => !editando)"
              autocomplete="new-password"
            >
              <template #append>
                <q-icon
                  :name="mostrarPassword ? 'visibility_off' : 'visibility'"
                  class="cursor-pointer"
                  @click="mostrarPassword = !mostrarPassword"
                />
              </template>
            </q-input>

            <!-- Banner de error si falla la validación en backend (sin cerrar planilla) -->
            <div v-if="errorFormulario" class="q-mt-sm">
              <q-banner rounded dense class="bg-red-1 text-negative text-caption">
                <template #avatar>
                  <q-icon name="error_outline" color="negative" />
                </template>
                {{ errorFormulario }}
              </q-banner>
            </div>
          </q-card-section>

          <q-card-actions align="right" class="q-pa-md">
            <q-btn flat label="Cancelar" color="grey-8" @click="cancelar" :disable="guardando" />
            <q-btn unelevated type="submit" color="positive" label="Guardar" :loading="guardando" />
          </q-card-actions>
        </q-form>
      </q-card>
    </q-dialog>

    <!-- Diálogo Confirmar Desactivar / Activar (nunca borra la cuenta) -->
    <q-dialog v-model="dialogoEliminar">
      <q-card style="width: 440px; max-width: 95vw">
        <q-card-section class="row items-center no-wrap">
          <q-avatar
            :icon="activarSeleccionado ? 'person_add_alt' : 'person_off'"
            :color="activarSeleccionado ? 'positive' : 'negative'"
            text-color="white"
            class="q-mr-sm"
          />
          <span class="text-h6"
            >{{ activarSeleccionado ? 'Activar' : 'Desactivar' }} contratista</span
          >
        </q-card-section>

        <q-card-section class="q-pt-none text-body1">
          <template v-if="activarSeleccionado">
            <strong>{{ nombreContratistaEliminar }}</strong> podrá volver a iniciar sesión.
          </template>
          <template v-else>
            <strong>{{ nombreContratistaEliminar }}</strong> no podrá iniciar sesión. Su cuenta y
            sus solicitudes se conservan. Puede volver a activarlo aquí con "Mostrar inactivos".
          </template>
        </q-card-section>

        <q-card-actions align="right">
          <q-btn flat label="Cancelar" color="grey-8" v-close-popup />
          <q-btn
            unelevated
            :color="activarSeleccionado ? 'positive' : 'negative'"
            :label="activarSeleccionado ? 'Activar' : 'Desactivar'"
            :loading="cambiandoEstado"
            @click="confirmarEliminar"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useQuasar } from 'quasar'
import { useContratistasStore } from '../stores/useContratistasStore.js'
import { useSupervisoresStore } from '../stores/useSupervisoresStore.js'
import { useAuthStore } from '../stores/authStore.js'
import api from '../services/api'
import {
  reglasDocumento,
  reglasNombre,
  reglasCorreo,
  reglasTelefono,
  ponerTelefono,
  reglasPassword,
  CARACTER_ESPECIAL,
} from '../utils/validaciones.js'

// Instancia de los Stores
const store = useContratistasStore()
const supervisoresStore = useSupervisoresStore()
const auth = useAuthStore()
const $q = useQuasar()

const esSupervisor = computed(() => auth.rolUsuario === 'SUPERVISOR')
const esAdmin = computed(() => auth.rolUsuario === 'ADMINISTRADOR')
const miNombre = computed(() => auth.usuario?.nombre || auth.usuario?.nombre_completo || '')
const miId = computed(() => String(auth.usuario?.id || auth.usuario?._id || ''))

// Dependencia de un supervisor (el contratista trabaja en la de su supervisor)
function dependenciaDeSupervisor(id) {
  if (!id) return ''
  const sup = (supervisoresStore.supervisores || []).find((s) => String(s._id) === String(id))
  return sup?.dependencia || ''
}

function filtrarFilas(filas, termino) {
  const t = String(termino || '')
    .toLowerCase()
    .trim()
  if (!t) return filas
  return filas.filter((f) =>
    [
      f.nombre,
      f.correo,
      f.documento,
      f.telefono,
      f.supervisor,
      dependenciaDeSupervisor(f.supervisor_id),
    ]
      .join(' ')
      .toLowerCase()
      .includes(t),
  )
}

// Última solicitud enviada de cada contratista (los borradores solo los ve el contratista)
const ultimaPorContratista = ref(new Map())
async function cargarSolicitudes() {
  try {
    const { data } = await api.get('/contratos')
    const lista = Array.isArray(data) ? data : data?.contratos || []
    const mapa = new Map()
    // El servidor las entrega de la más reciente a la más antigua
    for (const c of lista) {
      const id = String(c.usuario?._id || c.usuario || '')
      if (id && !mapa.has(id)) mapa.set(id, c)
    }
    ultimaPorContratista.value = mapa
  } catch (e) {
    console.warn('No se pudieron cargar las solicitudes de los contratistas:', e.message)
  }
}
const ultimaSolicitud = (fila) =>
  ultimaPorContratista.value.get(String(fila?._id || fila?.id || ''))

onMounted(async () => {
  cargarSolicitudes()
  store.cargarContratistas()
  if (supervisoresStore.cargarSupervisores) {
    await supervisoresStore.cargarSupervisores()
  }
})

// Solo supervisores activos; el actual se conserva aunque esté inactivo (marcado) para que el
// selector no muestre un id y se pueda guardar sin cambiarlo
// Con solicitudes en revisión no se cambia el supervisor (salvo que el actual esté inactivo)
const supervisorBloqueado = computed(
  () =>
    editando.value &&
    (contratista.value?.solicitudesEnRevision || 0) > 0 &&
    !supervisorActualInactivo.value,
)
const supervisorActualInactivo = computed(() => {
  const actual = String(contratista.value?.supervisor_id || '')
  return (supervisoresStore.supervisores || []).find((s) => String(s._id) === actual && !s.activo)
})
const opcionesSupervisores = computed(() => [
  ...(supervisoresStore.supervisores || [])
    .filter((s) => s.activo)
    .map((s) => ({
      label: s.dependencia ? `${s.nombre} (${s.dependencia})` : s.nombre,
      value: s._id,
    })),
  ...(supervisorActualInactivo.value
    ? [
        {
          label: `${supervisorActualInactivo.value.nombre} (inactivo)`,
          value: supervisorActualInactivo.value._id,
        },
      ]
    : []),
])

const dialogo = ref(false)
const dialogoEliminar = ref(false)
const cambiandoEstado = ref(false)
const activarSeleccionado = computed(() => contratistaSeleccionadoEliminar.value?.activo === false)
// Los inactivos se conservan; se ven con el interruptor "Mostrar inactivos"
const mostrarInactivos = ref(false)
const totalInactivos = computed(() => (store.contratistas || []).filter((f) => !f.activo).length)
const filasVisibles = computed(() =>
  (store.contratistas || []).filter((f) => mostrarInactivos.value || f.activo),
)
const documentoEliminar = ref('')
const contratistaSeleccionadoEliminar = ref(null)

const nombreContratistaEliminar = computed(() => {
  if (contratistaSeleccionadoEliminar.value) {
    return (
      contratistaSeleccionadoEliminar.value.nombre ||
      contratistaSeleccionadoEliminar.value.nombre_completo ||
      documentoEliminar.value ||
      'el contratista'
    )
  }
  const c = store.contratistas.find(
    (item) => item.documento === documentoEliminar.value || item._id === documentoEliminar.value,
  )
  return c?.nombre || c?.nombre_completo || documentoEliminar.value || 'el contratista'
})
const editando = ref(false)
const indiceEditar = ref(null)
const filtro = ref('')
const mostrarPassword = ref(false)
const guardando = ref(false)
const errorFormulario = ref('')

const contratista = ref({
  documento: '',
  nombre: '',
  numeroContrato: '',
  supervisor: '',
  supervisor_id: null,
  correo: '',
  telefono: '',
  password: '',
})

function avisarRequisitosPassword() {
  $q.notify({
    type: 'info',
    icon: 'lock',
    message:
      'Requisitos de la contraseña: mínimo 8 caracteres, al menos una mayúscula, una minúscula, un número y un carácter especial (! @ # . - _).',
    position: 'top',
    timeout: 4000,
  })
}

const columns = [
  {
    name: 'nombre',
    label: 'Nombre',
    field: 'nombre',
    align: 'left',
    sortable: true,
  },
  {
    name: 'numeroContrato',
    label: 'Última solicitud',
    field: (row) => ultimaSolicitud(row)?.numero_contrato || '',
    align: 'left',
    sortable: true,
  },
  {
    name: 'supervisor',
    label: 'Supervisor',
    field: (row) => row.supervisor || '',
    align: 'left',
    sortable: true,
  },
  {
    name: 'dependencia',
    label: 'Dependencia',
    field: (row) => dependenciaDeSupervisor(row.supervisor_id),
    align: 'left',
    sortable: true,
  },
  {
    name: 'telefono',
    label: 'Teléfono',
    field: 'telefono',
    format: (v) => v || '—',
    align: 'left',
    sortable: true,
  },
  {
    name: 'estado',
    label: 'Estado',
    field: (row) => (row.activo ? 'Activo' : 'Inactivo'),
    align: 'center',
    sortable: true,
  },
  {
    name: 'acciones',
    label: 'Acciones',
    field: 'acciones',
    align: 'center',
  },
]

// Para el Supervisor todos son suyos: sobran las columnas de supervisor y dependencia
const columnasVisibles = computed(() =>
  esSupervisor.value
    ? columns.filter((c) => !['supervisor', 'dependencia'].includes(c.name))
    : columns,
)

async function guardarContratista() {
  errorFormulario.value = ''
  const lista = store.contratistas

  if (!editando.value) {
    const existeDocumento = lista.some((item) => item.documento === contratista.value.documento)

    if (existeDocumento) {
      errorFormulario.value = 'Ya existe un contratista registrado con ese documento.'
      $q.notify({
        type: 'negative',
        message: 'Ya existe un contratista registrado con ese documento.',
        position: 'top',
      })
      return
    }

    if (!contratista.value.password) {
      const msg = 'La contraseña es obligatoria.'
      errorFormulario.value = msg
      $q.notify({ type: 'warning', message: msg, position: 'top', timeout: 4000 })
      return
    }

    if (contratista.value.password.length < 8) {
      const msg = 'La contraseña debe tener mínimo 8 caracteres.'
      errorFormulario.value = msg
      $q.notify({ type: 'warning', message: msg, position: 'top', timeout: 4000 })
      return
    }

    if (!/[A-Z]/.test(contratista.value.password)) {
      const msg = 'La contraseña debe incluir al menos una letra mayúscula.'
      errorFormulario.value = msg
      $q.notify({ type: 'warning', message: msg, position: 'top', timeout: 4000 })
      return
    }

    if (!/[a-z]/.test(contratista.value.password)) {
      const msg = 'La contraseña debe incluir al menos una letra minúscula.'
      errorFormulario.value = msg
      $q.notify({ type: 'warning', message: msg, position: 'top', timeout: 4000 })
      return
    }

    if (!/[0-9]/.test(contratista.value.password)) {
      const msg = 'La contraseña debe incluir al menos un número.'
      errorFormulario.value = msg
      $q.notify({ type: 'warning', message: msg, position: 'top', timeout: 4000 })
      return
    }

    if (!CARACTER_ESPECIAL.test(contratista.value.password)) {
      const msg = 'La contraseña debe incluir al menos un carácter especial (! @ # . - _).'
      errorFormulario.value = msg
      $q.notify({ type: 'warning', message: msg, position: 'top', timeout: 4000 })
      return
    }
  }

  guardando.value = true
  try {
    if (editando.value) {
      // Se guarda primero en el servidor; si falla, el error se muestra y el diálogo sigue abierto
      const { supervisor_id: supervisorId, ...datos } = contratista.value
      const r = await store.editar(
        esSupervisor.value ? datos : { ...datos, supervisor_id: supervisorId },
      )
      $q.notify({
        type: 'positive',
        message: 'Contratista actualizado correctamente.',
        caption: r?.solicitudes_reasignadas
          ? `${r.solicitudes_reasignadas} solicitud(es) sin firmar pasaron al nuevo supervisor.`
          : undefined,
      })
    } else {
      await store.agregar({ ...contratista.value })
      $q.notify({
        type: 'positive',
        message: 'Contratista registrado correctamente.',
      })
    }
    // Solo cerramos la planilla cuando la operación tiene éxito
    limpiarFormulario()
  } catch (err) {
    const mensajeError =
      err.response?.data?.mensaje ||
      err.mensaje ||
      'Error al guardar contratista en la base de datos.'
    errorFormulario.value = mensajeError
    $q.notify({
      type: 'negative',
      message: mensajeError,
      position: 'top',
    })
    // No se llama a limpiarFormulario() para que la ventana permanezca abierta con los datos
  } finally {
    guardando.value = false
  }
}

function nuevoContratista() {
  limpiarFormulario()
  // Solo el Supervisor registra contratistas: quedan a su cargo
  contratista.value.supervisor = miNombre.value
  contratista.value.supervisor_id = miId.value
  dialogo.value = true
}

function editarContratista(fila) {
  contratista.value = {
    ...fila,
    numeroContrato: fila.numeroContrato || '',
    supervisor_id: fila.supervisor_id ? String(fila.supervisor_id) : null,
    password: '',
  }
  editando.value = true
  errorFormulario.value = ''
  dialogo.value = true
}

function eliminarContratista(item) {
  if (typeof item === 'object' && item !== null) {
    contratistaSeleccionadoEliminar.value = item
    documentoEliminar.value = item._id || item.documento || ''
  } else {
    documentoEliminar.value = item
    contratistaSeleccionadoEliminar.value =
      store.contratistas.find((c) => c._id === item || c.documento === item) || null
  }
  dialogoEliminar.value = true
}

async function confirmarEliminar() {
  const nombre = nombreContratistaEliminar.value
  const id = contratistaSeleccionadoEliminar.value?._id || documentoEliminar.value
  const activar = activarSeleccionado.value
  cambiandoEstado.value = true
  try {
    // Solo cambia el estado en el servidor: la cuenta y su historial se conservan
    const r = await store.cambiarEstado(id, activar)
    $q.notify({
      type: activar ? 'positive' : 'info',
      message: `Contratista "${nombre}" ${activar ? 'activado' : 'desactivado'}.`,
    })
    if (r?.aviso) {
      $q.notify({ type: 'warning', message: r.aviso, timeout: 9000, icon: 'warning' })
    }
    documentoEliminar.value = ''
    contratistaSeleccionadoEliminar.value = null
    dialogoEliminar.value = false
  } catch (err) {
    $q.notify({
      type: 'negative',
      message: err.response?.data?.mensaje || 'No se pudo cambiar el estado en el servidor.',
    })
  } finally {
    cambiandoEstado.value = false
  }
}

// Eliminar de verdad una cuenta inactiva (solo el administrador). El servidor la rechaza si tiene
// solicitudes, firmas o usuarios vinculados: en ese caso se queda desactivada.
function eliminarCuenta(item) {
  const nombre = item?.nombre || item?.nombre_completo || 'el contratista'
  $q.dialog({
    title: 'Eliminar cuenta',
    message: `Se eliminará la cuenta de «${nombre}». Esta acción no se puede deshacer. Solo se permite si la cuenta no tiene solicitudes ni otro historial.`,
    cancel: { flat: true, label: 'Cancelar', color: 'grey-8' },
    ok: { unelevated: true, label: 'Eliminar', color: 'negative' },
    persistent: true,
  }).onOk(async () => {
    try {
      await store.eliminar(item._id)
      $q.notify({ type: 'positive', message: `Se eliminó la cuenta de ${nombre}.` })
    } catch (err) {
      $q.notify({
        type: 'negative',
        message: err.response?.data?.mensaje || 'No se pudo eliminar la cuenta.',
        timeout: 9000,
      })
    }
  })
}

function cancelar() {
  limpiarFormulario()
}

function limpiarFormulario() {
  contratista.value = {
    documento: '',
    nombre: '',
    numeroContrato: '',
    supervisor: '',
    supervisor_id: null,
    correo: '',
    telefono: '',
    password: '',
  }
  errorFormulario.value = ''
  dialogo.value = false
  editando.value = false
  indiceEditar.value = null
  mostrarPassword.value = false
}
</script>
