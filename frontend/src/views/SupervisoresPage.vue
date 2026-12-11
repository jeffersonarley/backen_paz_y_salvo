<template>
  <q-page class="q-pa-lg">
    <!-- Encabezado -->
    <div class="row wrap items-center justify-between q-col-gutter-md q-mb-lg">
      <div class="col-12 col-md">
        <div class="text-h4 text-primary text-weight-bold">Supervisores</div>
        <div class="text-subtitle2 text-grey-7">
          Supervisores de contratos, sus dependencias y su apoyo de supervisión
        </div>
      </div>
      <div class="col-12 col-md-auto">
        <q-btn
          color="positive"
          icon="add"
          label="Nuevo supervisor"
          unelevated
          @click="nuevoSupervisor"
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
        placeholder="Buscar por nombre, correo, cédula o dependencia"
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

    <!-- Tabla de Supervisores -->
    <q-table
      class="tabla-movil"
      title="Listado de supervisores"
      :rows="filasVisibles"
      :columns="columns"
      :filter="filtro"
      :filter-method="filtrarFilas"
      row-key="id"
      flat
      bordered
      :rows-per-page-options="[10, 25, 50, 0]"
      :pagination="{ rowsPerPage: 25 }"
      :loading="store.cargando"
      no-data-label="No hay supervisores registrados"
      no-results-label="No se encontraron coincidencias"
      wrap-cells
    >
      <template #body-cell-nombre="props">
        <q-td :props="props">
          <div class="text-weight-medium">{{ props.row.nombre }}</div>
          <div class="text-caption text-grey-7">{{ props.row.correo }}</div>
          <div v-if="props.row.documento" class="text-caption text-grey-7">
            Documento: {{ props.row.documento }}
          </div>
        </q-td>
      </template>

      <template #body-cell-dependencia="props">
        <q-td :props="props">
          <div v-if="props.row.dependencias?.length" class="column items-start q-gutter-y-xs">
            <q-badge
              v-for="dep in props.row.dependencias"
              :key="dep.id"
              :color="dep.activo ? 'blue-1' : 'grey-3'"
              :text-color="dep.activo ? 'primary' : 'grey-7'"
              class="text-weight-bold q-pa-xs badge-ajustable"
            >
              <q-icon name="apartment" class="q-mr-xs" />
              {{ dep.nombre }}
              <span v-if="!dep.activo" class="q-ml-xs text-weight-regular">(inactiva)</span>
            </q-badge>
          </div>
          <span v-else class="text-caption text-grey-6">Sin dependencia</span>
        </q-td>
      </template>

      <template #body-cell-apoyo_supervision="props">
        <q-td :props="props">
          <q-badge
            v-if="props.row.apoyo_supervision"
            color="indigo-1"
            text-color="indigo-9"
            class="q-pa-xs text-weight-bold badge-ajustable"
          >
            <q-icon name="support_agent" class="q-mr-xs" />
            {{ props.row.apoyo_supervision }}
          </q-badge>
          <span v-else class="text-caption text-grey-6">Sin apoyo asignado</span>
        </q-td>
      </template>

      <template #body-cell-estado="props">
        <q-td :props="props" class="text-center">
          <q-badge :color="props.row.activo ? 'positive' : 'grey-6'" class="q-pa-xs text-weight-bold">
            {{ props.row.activo ? 'Activo' : 'Inactivo' }}
          </q-badge>
        </q-td>
      </template>

      <template #body-cell-acciones="props">
        <q-td :props="props" style="white-space: nowrap">
          <div class="acciones-fila">
            <q-btn
              flat
              dense
              color="primary"
              icon="edit"
              @click="editarSupervisor(props.row)"
              :aria-label="`Editar a ${props.row.nombre}`"
              class="btn-accion btn-accion--editar"
            >
              <q-tooltip>Editar Supervisor</q-tooltip>
            </q-btn>

            <q-btn
              flat
              dense
              :color="props.row.activo ? 'negative' : 'positive'"
              :icon="props.row.activo ? 'person_off' : 'person_add_alt'"
              :class="props.row.activo ? 'btn-accion--alerta' : 'btn-accion--ver'"
              :aria-label="`${props.row.activo ? 'Desactivar' : 'Activar'} a ${props.row.nombre}`"
              @click="eliminarSupervisor(props.row)"
              class="btn-accion"
            >
              <q-tooltip>{{ props.row.activo ? 'Desactivar' : 'Activar' }} supervisor</q-tooltip>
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
            {{ editando ? 'Editar supervisor' : 'Nuevo supervisor' }}
          </div>
          <q-btn icon="close" flat round dense v-close-popup @click="cancelar" />
        </q-card-section>

        <q-separator />

        <q-form greedy @submit.prevent="guardarSupervisor">
          <q-card-section class="q-gutter-y-sm">
            <q-input
              v-model="supervisor.documento"
              label="Documento de identidad *"
              outlined
              dense
              :rules="reglasDocumento()"
              mask="##########"
              inputmode="numeric"
              hint="Solo números, sin puntos (5 a 10 dígitos)"
            />

            <q-input
              v-model="supervisor.nombre"
              label="Nombre completo *"
              outlined
              dense
              :rules="reglasNombre"
              maxlength="100"
            />

            <q-input
              v-model="supervisor.correo"
              label="Correo electrónico *"
              outlined
              dense
              type="email"
              :rules="reglasCorreo"
              maxlength="100"
            />

            <q-input
              :model-value="supervisor.telefono"
              inputmode="numeric"
              @update:model-value="(v) => ponerTelefono(supervisor, v)"
              :label="editando ? 'Teléfono de contacto' : 'Teléfono de contacto *'"
              outlined
              dense
              :rules="reglasTelefono(() => !editando)"
              type="tel"
              maxlength="20"
              hint="Celular o fijo de 10 dígitos (ej. 3001234567)"
            />

            <q-select
              v-model="supervisor.dependencias_ids"
              :options="opcionesDependenciasForm"
              option-label="label"
              option-value="value"
              emit-value
              map-options
              multiple
              use-chips
              label="Dependencias del supervisor *"
              outlined
              dense
              :rules="[(val) => (Array.isArray(val) && val.length > 0) || 'Elija al menos una dependencia']"
              hint="Puede elegir varias"
            >
              <template #prepend>
                <q-icon name="apartment" color="primary" />
              </template>
            </q-select>

            <q-select
              v-model="supervisor.apoyo_supervision_id"
              :options="opcionesApoyoSinSiMismo"
              option-label="label"
              option-value="value"
              label="Apoyo de supervisión"
              outlined
              dense
              clearable
              emit-value
              map-options
              hint="Persona que revisa y firma en nombre del supervisor"
            >
              <template #prepend>
                <q-icon name="support_agent" color="primary" />
              </template>
            </q-select>

            <q-input
              v-model="supervisor.password"
              :label="editando ? 'Nueva contraseña (opcional)' : 'Contraseña *'"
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
          <span class="text-h6">{{ activarSeleccionado ? 'Activar' : 'Desactivar' }} supervisor</span>
        </q-card-section>

        <q-card-section class="q-pt-none text-body1">
          <template v-if="activarSeleccionado">
            <strong>{{ nombreSupervisorEliminar }}</strong> podrá volver a iniciar sesión.
          </template>
          <template v-else>
            <strong>{{ nombreSupervisorEliminar }}</strong> no podrá iniciar sesión. Su cuenta, sus contratos y sus firmas se conservan. Puede
            volver a activarlo aquí con "Mostrar inactivos".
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
import { useSupervisoresStore } from '../stores/useSupervisoresStore.js'
import { useDependenciasStore } from '../stores/useDependenciasStore.js'
import api from '../services/api'
import {
  reglasDocumento,
  reglasNombre,
  reglasCorreo,
  reglasTelefono,
  ponerTelefono,
  reglasPassword,
} from '../utils/validaciones.js'

const store = useSupervisoresStore()
const dependenciasStore = useDependenciasStore()
const $q = useQuasar()

onMounted(async () => {
  // Los stores cargan una sola vez: se recargan para no mostrar dependencias o apoyos ya cambiados
  // desde Dependencias o Responsables
  store.cargarSupervisores()
  if (dependenciasStore.cargarDependencias) {
    await dependenciasStore.cargarDependencias()
  }
  await cargarOpcionesApoyo()
})

const opcionesDependencias = computed(() => {
  return (dependenciasStore.dependencias || [])
    .filter((d) => d.estado !== 'Inactiva')
    .map((d) => ({
      label: d.nombre,
      value: d._id || d.id,
    }))
})

// En el formulario también aparecen las dependencias inactivas que ya tiene (para no perderlas)
const opcionesDependenciasForm = computed(() => {
  const activas = opcionesDependencias.value
  const propias = (supervisor.value.dependencias || [])
    .filter((d) => !activas.some((o) => o.value === d.id))
    .map((d) => ({ label: `${d.nombre} (inactiva)`, value: d.id }))
  return [...activas, ...propias]
})

// Candidatos para el apoyo de supervisión (responsables de área y coordinadores)
const opcionesApoyo = ref([])

async function cargarOpcionesApoyo() {
  const opciones = []
  const vistos = new Set()
  for (const rol of ['ResponsableArea', 'Supervisor']) {
    try {
      const resp = await api.get(`/usuarios?rol=${rol}`)
      const lista = Array.isArray(resp.data) ? resp.data : resp.data?.usuarios || []
      lista.forEach((u) => {
        const id = String(u._id || u.id || '')
        if (!id || vistos.has(id)) return
        vistos.add(id)
        const nombre = u.nombre_completo || u.nombre || 'Usuario'
        opciones.push({
          label: `${nombre} — ${rol === 'Supervisor' ? 'Supervisor' : 'Responsable de Área'}`,
          value: id,
        })
      })
    } catch {
      // se continua con los roles disponibles
    }
  }
  opcionesApoyo.value = opciones
}

// El apoyo no puede ser el mismo supervisor (el servidor también lo rechaza)
const opcionesApoyoSinSiMismo = computed(() =>
  opcionesApoyo.value.filter((o) => !editando.value || o.value !== String(supervisor.value._id || '')),
)

function filtrarFilas(filas, termino) {
  const t = String(termino || '').toLowerCase().trim()
  if (!t) return filas
  return filas.filter((f) =>
    [f.nombre, f.correo, f.documento, f.telefono, f.dependencia, f.apoyo_supervision]
      .join(' ')
      .toLowerCase()
      .includes(t),
  )
}

const filtro = ref('')
const dialogo = ref(false)
const dialogoEliminar = ref(false)
const cambiandoEstado = ref(false)
const activarSeleccionado = computed(() => supervisorSeleccionadoEliminar.value?.activo === false)
// Los inactivos se conservan; se ven con el interruptor "Mostrar inactivos"
const mostrarInactivos = ref(false)
const totalInactivos = computed(() => (store.supervisores || []).filter((f) => !f.activo).length)
const filasVisibles = computed(() =>
  (store.supervisores || []).filter((f) => mostrarInactivos.value || f.activo),
)
const documentoEliminar = ref('')
const supervisorSeleccionadoEliminar = ref(null)

const nombreSupervisorEliminar = computed(() => {
  if (supervisorSeleccionadoEliminar.value) {
    return (
      supervisorSeleccionadoEliminar.value.nombre ||
      supervisorSeleccionadoEliminar.value.nombre_completo ||
      documentoEliminar.value ||
      'el supervisor'
    )
  }
  const s = store.supervisores.find(
    (item) => item.documento === documentoEliminar.value || item._id === documentoEliminar.value,
  )
  return s?.nombre || s?.nombre_completo || documentoEliminar.value || 'el supervisor'
})
const editando = ref(false)
const indiceEditar = ref(null)
const mostrarPassword = ref(false)
const guardando = ref(false)
const errorFormulario = ref('')

const supervisor = ref({
  documento: '',
  nombre: '',
  correo: '',
  telefono: '',
  dependencia: '',
  dependencia_id: null,
  dependencias: [],
  dependencias_ids: [],
  apoyo_supervision_id: null,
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
    name: 'dependencia',
    label: 'Dependencias',
    field: (row) => row.dependencia || '',
    align: 'left',
    sortable: true,
  },
  {
    name: 'apoyo_supervision',
    label: 'Apoyo de supervisión',
    field: 'apoyo_supervision',
    align: 'left',
    sortable: true,
  },
  {
    name: 'telefono',
    label: 'Teléfono',
    field: 'telefono',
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

async function guardarSupervisor() {
  errorFormulario.value = ''

  if (!editando.value) {
    const existeDocumento = store.supervisores.some(
      (item) => item.documento === supervisor.value.documento,
    )

    if (existeDocumento) {
      errorFormulario.value = 'Ya existe un supervisor registrado con ese documento.'
      $q.notify({
        type: 'negative',
        message: 'Ya existe un supervisor registrado con ese documento.',
        position: 'top',
      })
      return
    }

    if (!supervisor.value.password) {
      const msg = 'La contraseña es obligatoria.'
      errorFormulario.value = msg
      $q.notify({ type: 'warning', message: msg, position: 'top', timeout: 4000 })
      return
    }

    if (supervisor.value.password.length < 8) {
      const msg = 'La contraseña debe tener mínimo 8 caracteres.'
      errorFormulario.value = msg
      $q.notify({ type: 'warning', message: msg, position: 'top', timeout: 4000 })
      return
    }

    if (!/[A-Z]/.test(supervisor.value.password)) {
      const msg = 'La contraseña debe incluir al menos una letra mayúscula.'
      errorFormulario.value = msg
      $q.notify({ type: 'warning', message: msg, position: 'top', timeout: 4000 })
      return
    }

    if (!/[a-z]/.test(supervisor.value.password)) {
      const msg = 'La contraseña debe incluir al menos una letra minúscula.'
      errorFormulario.value = msg
      $q.notify({ type: 'warning', message: msg, position: 'top', timeout: 4000 })
      return
    }

    if (!/[0-9]/.test(supervisor.value.password)) {
      const msg = 'La contraseña debe incluir al menos un número.'
      errorFormulario.value = msg
      $q.notify({ type: 'warning', message: msg, position: 'top', timeout: 4000 })
      return
    }
  }

  guardando.value = true
  try {
    if (editando.value) {
      // Se guarda primero en el servidor; si falla, el error se muestra y el diálogo sigue abierto
      const r = await store.editar({ ...supervisor.value })
      $q.notify({
        type: 'positive',
        message: 'Supervisor actualizado correctamente.',
      })
      if (r?.aviso) {
        $q.notify({ type: 'warning', message: r.aviso, timeout: 9000, icon: 'warning' })
      }
    } else {
      await store.agregar({ ...supervisor.value })
      $q.notify({
        type: 'positive',
        message: 'Supervisor registrado correctamente.',
      })
    }
    // Solo cerramos la planilla cuando la operación tiene éxito
    limpiarFormulario()
  } catch (err) {
    const mensajeError =
      err.response?.data?.mensaje ||
      err.mensaje ||
      'Error al guardar supervisor en la base de datos.'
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

function nuevoSupervisor() {
  limpiarFormulario()
  dialogo.value = true
}

function editarSupervisor(fila) {
  supervisor.value = {
    ...fila,
    dependencia_id: fila.dependencia_id || null,
    dependencias: [...(fila.dependencias || [])],
    dependencias_ids: [...(fila.dependencias_ids || [])],
    apoyo_supervision_id: fila.apoyo_supervision_id || null,
    password: '',
  }


  editando.value = true
  errorFormulario.value = ''
  dialogo.value = true
}

function eliminarSupervisor(item) {
  if (typeof item === 'object' && item !== null) {
    supervisorSeleccionadoEliminar.value = item
    documentoEliminar.value = item._id || item.documento || ''
  } else {
    documentoEliminar.value = item
    supervisorSeleccionadoEliminar.value =
      store.supervisores.find((s) => s._id === item || s.documento === item) || null
  }
  dialogoEliminar.value = true
}

async function confirmarEliminar() {
  const nombre = nombreSupervisorEliminar.value
  const id = supervisorSeleccionadoEliminar.value?._id || documentoEliminar.value
  const activar = activarSeleccionado.value
  cambiandoEstado.value = true
  try {
    // Solo cambia el estado en el servidor: la cuenta y su historial se conservan
    const r = await store.cambiarEstado(id, activar)
    $q.notify({
      type: activar ? 'positive' : 'info',
      message: `Supervisor "${nombre}" ${activar ? 'activado' : 'desactivado'}.`,
    })
    if (r?.aviso) {
      $q.notify({ type: 'warning', message: r.aviso, timeout: 9000, icon: 'warning' })
    }
    documentoEliminar.value = ''
    supervisorSeleccionadoEliminar.value = null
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

function cancelar() {
  limpiarFormulario()
}

function limpiarFormulario() {
  supervisor.value = {
    documento: '',
    nombre: '',
    correo: '',
    telefono: '',
    dependencia: '',
    dependencia_id: null,
    dependencias: [],
    dependencias_ids: [],
    apoyo_supervision_id: null,
    password: '',
  }
  errorFormulario.value = ''
  dialogo.value = false
  editando.value = false
  indiceEditar.value = null
  mostrarPassword.value = false
}
</script>

<style scoped>
.badge-ajustable {
  white-space: normal;
  text-align: left;
}
</style>
