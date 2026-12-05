<template>
  <q-page class="q-pa-lg">
    <!-- Encabezado -->
    <div class="row items-center justify-between q-mb-lg">
      <div>
        <div class="text-h4 text-primary text-weight-bold">Gestión de Usuarios</div>
        <div class="text-subtitle2 text-grey-7">
          Administración de cuentas y roles del sistema GCCON-F-088
        </div>
      </div>

      <q-btn color="positive" icon="add" label="Nuevo Usuario" unelevated @click="nuevoUsuario" />
    </div>

    <!-- Filtro de Búsqueda -->
    <div class="row items-center q-gutter-md q-mb-md">
      <q-input
        v-model="filtro"
        outlined
        dense
        clearable
        style="width: 320px"
        placeholder="Buscar por documento, nombre o correo..."
      >
        <template #prepend>
          <q-icon name="search" />
        </template>
      </q-input>
      <q-toggle
        v-model="mostrarInactivos"
        color="grey-7"
        :label="`Mostrar inactivos (${totalInactivos})`"
        :disable="totalInactivos === 0"
      />
    </div>

    <!-- Tabla de Usuarios -->
    <q-table
      title="Listado de Usuarios"
      :rows="filasVisibles"
      :columns="columns"
      :filter="filtro"
      row-key="id"
      flat
      bordered
      :rows-per-page-options="[10, 25, 50, 0]"
      :pagination="{ rowsPerPage: 25 }"
      no-data-label="No hay usuarios registrados"
      no-results-label="No se encontraron coincidencias"
    >
      <template #body-cell-rol="props">
        <q-td :props="props">
          <q-badge
            :color="
              props.row.rol === 'Administrador'
                ? 'purple'
                : props.row.rol === 'Supervisor'
                  ? 'indigo'
                  : props.row.rol === 'Responsable de Área'
                    ? 'teal'
                    : 'blue-grey'
            "
            class="q-pa-xs text-weight-bold"
          >
            {{ props.row.rol }}
          </q-badge>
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
        <q-td :props="props">
          <q-btn flat round dense color="primary" icon="edit" @click="editarUsuario(props.row)">
            <q-tooltip>Editar Usuario</q-tooltip>
          </q-btn>

          <!-- Desactivar no borra nada: la cuenta y su historial se conservan y se puede reactivar -->
          <q-btn
            flat
            round
            dense
            :color="props.row.activo ? 'negative' : 'positive'"
            :icon="props.row.activo ? 'person_off' : 'person_add_alt'"
            @click="pedirCambioEstado(props.row)"
          >
            <q-tooltip>{{ props.row.activo ? 'Desactivar usuario' : 'Activar usuario' }}</q-tooltip>
          </q-btn>
        </q-td>
      </template>
    </q-table>

    <!-- Diálogo Formulario Creación / Edición -->
    <q-dialog v-model="dialogo" persistent>
      <q-card style="width: 560px; max-width: 95vw">
        <q-card-section class="row items-center justify-between">
          <div class="text-h6 text-primary text-weight-bold">
            {{ editando ? 'Editar Usuario' : 'Nuevo Usuario' }}
          </div>
          <q-btn icon="close" flat round dense v-close-popup @click="cancelar" />
        </q-card-section>

        <q-separator />

        <q-form @submit.prevent="guardarUsuario">
          <q-card-section class="q-gutter-y-sm">
            <q-input
              v-model="usuario.documento"
              :label="editando ? 'Documento de Identidad' : 'Documento de Identidad *'"
              outlined
              dense
              maxlength="20"
              hint="Cédula sin puntos (5 a 15 números o letras)"
              :rules="reglasDocumento(() => !editando)"
            />

            <q-input
              v-model="usuario.nombre"
              label="Nombre Completo *"
              outlined
              dense
              maxlength="100"
              :rules="reglasNombre"
            />

            <q-input
              v-model="usuario.correo"
              label="Correo Electrónico *"
              outlined
              dense
              type="email"
              maxlength="100"
              :rules="reglasCorreo"
            />

            <q-input
              v-model="usuario.telefono"
              :label="editando ? 'Teléfono' : 'Teléfono *'"
              outlined
              dense
              type="tel"
              maxlength="20"
              hint="Celular o fijo de 10 dígitos (ej. 3001234567)"
              :rules="reglasTelefono(() => !editando)"
            />

            <!-- El Administrador solo puede crear supervisores o pasar una cuenta a Supervisor
                 (los contratistas y responsables de área los registra cada supervisor) -->
            <q-select
              v-model="usuario.rol"
              :options="opcionesRol"
              label="Rol de Usuario *"
              outlined
              dense
              :readonly="!editando"
              :hint="
                editando
                  ? 'Solo se puede cambiar a Supervisor'
                  : 'Los contratistas y responsables de área los registra cada supervisor'
              "
              :rules="[(val) => !!val || 'Debe seleccionar un rol']"
            />

            <q-input
              v-model="usuario.password"
              :label="editando ? 'Nueva Contraseña (Opcional)' : 'Contraseña *'"
              :type="mostrarPassword ? 'text' : 'password'"
              outlined
              dense
              autocomplete="new-password"
              hint="Mínimo 8 caracteres, con mayúscula, minúscula y número"
              @focus="avisarRequisitosPassword"
              :rules="reglasPassword(() => !editando)"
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

    <!-- Diálogo Confirmar Desactivar / Activar -->
    <q-dialog v-model="dialogoEstado">
      <q-card style="min-width: 350px; max-width: 460px">
        <q-card-section class="row items-center no-wrap">
          <q-avatar
            :icon="usuarioEstado?.activo ? 'person_off' : 'person_add_alt'"
            :color="usuarioEstado?.activo ? 'negative' : 'positive'"
            text-color="white"
            class="q-mr-sm"
          />
          <span class="text-h6">
            {{ usuarioEstado?.activo ? 'Desactivar usuario' : 'Activar usuario' }}
          </span>
        </q-card-section>

        <q-card-section class="q-pt-none text-body1">
          <template v-if="usuarioEstado?.activo">
            <strong>{{ usuarioEstado?.nombre }}</strong> no podrá iniciar sesión. Su cuenta y su
            historial (firmas, solicitudes y dependencias a cargo) se conservan y puede volver a
            activarla cuando quiera.
          </template>
          <template v-else>
            <strong>{{ usuarioEstado?.nombre }}</strong> podrá volver a iniciar sesión.
          </template>
        </q-card-section>

        <q-card-actions align="right">
          <q-btn flat label="Cancelar" color="grey-8" v-close-popup />
          <q-btn
            unelevated
            :color="usuarioEstado?.activo ? 'negative' : 'positive'"
            :label="usuarioEstado?.activo ? 'Desactivar' : 'Activar'"
            :loading="cambiandoEstado"
            @click="confirmarCambioEstado"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useQuasar } from 'quasar'
import api from '../services/api'
import {
  reglasDocumento,
  reglasNombre,
  reglasCorreo,
  reglasTelefono,
  reglasPassword,
  limpiarDocumento,
  limpiarTelefono,
} from '../utils/validaciones.js'

const $q = useQuasar()

const columns = [
  {
    name: 'documento',
    label: 'Documento',
    field: 'documento',
    format: (v) => v || '—',
    align: 'left',
    sortable: true,
  },
  {
    name: 'nombre',
    label: 'Nombre',
    field: 'nombre',
    align: 'left',
    sortable: true,
  },
  {
    name: 'correo',
    label: 'Correo',
    field: 'correo',
    align: 'left',
    sortable: true,
  },
  {
    name: 'rol',
    label: 'Rol',
    field: 'rol',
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

const rows = ref([])
// Las cuentas desactivadas se ocultan salvo que se pida verlas
const mostrarInactivos = ref(false)
const totalInactivos = computed(() => rows.value.filter((u) => !u.activo).length)
const filasVisibles = computed(() =>
  mostrarInactivos.value ? rows.value : rows.value.filter((u) => u.activo),
)
const filtro = ref('')
const dialogo = ref(false)
const dialogoEstado = ref(false)
const usuarioEstado = ref(null)
const cambiandoEstado = ref(false)
const editando = ref(false)
const indiceEditar = ref(null)
const mostrarPassword = ref(false)
const cargando = ref(false)
const guardando = ref(false)
const errorFormulario = ref('')

// Lo que el servidor permite al Administrador (ROLES_CREABLES_POR_ROL): crear o pasar a Supervisor
const opcionesRol = computed(() => {
  if (!editando.value) return ['Supervisor']
  const actual = rows.value[indiceEditar.value]?.rol
  return [...new Set([actual, 'Supervisor'].filter(Boolean))]
})

const usuario = ref({
  documento: '',
  nombre: '',
  correo: '',
  telefono: '',
  rol: '',
  password: '',
})

function avisarRequisitosPassword() {
  $q.notify({
    type: 'info',
    icon: 'lock',
    message:
      'Requisitos de la contraseña: mínimo 8 caracteres, al menos una mayúscula, una minúscula y un número.',
    position: 'top',
    timeout: 4000,
  })
}

function normalizarRolParaBackend(rolUI) {
  if (rolUI === 'Responsable de Área') return 'ResponsableArea'
  return rolUI || 'Contratista'
}

function normalizarRolParaUI(rolBackend) {
  if (rolBackend === 'ResponsableArea' || rolBackend === 'RESPONSABLE_AREA')
    return 'Responsable de Área'
  if (rolBackend === 'ADMINISTRADOR') return 'Administrador'
  if (rolBackend === 'SUPERVISOR') return 'Supervisor'
  if (rolBackend === 'CONTRATISTA') return 'Contratista'
  return rolBackend || 'Contratista'
}


async function cargarUsuarios() {
  cargando.value = true
  try {
    const resp = await api.get('/usuarios')
    const lista = Array.isArray(resp.data) ? resp.data : resp.data?.usuarios || []
    if (Array.isArray(lista)) {
      rows.value = lista.map((u, idx) => ({
        id: (u._id || u.id || `usr_${idx}`).toString(),
        documento: u.documento || '',
        nombre: u.nombre_completo || u.nombre || '—',
        correo: u.correo_institucional || u.correo || '—',
        telefono: u.telefono || '',
        rol: normalizarRolParaUI(u.rol),
        activo: u.activo !== false,
      }))
    }
  } catch (err) {
    console.warn('Error al cargar usuarios desde Atlas:', err)
  } finally {
    cargando.value = false
  }
}

onMounted(() => {
  cargarUsuarios()
})

async function guardarUsuario() {
  errorFormulario.value = ''
  const rolBackend = normalizarRolParaBackend(usuario.value.rol)

  if (!editando.value) {
    const doc = (usuario.value.documento || '').trim()
    const existeDocumento = doc && rows.value.some((item) => item.documento === doc)

    if (existeDocumento) {
      errorFormulario.value = 'Ya existe un usuario registrado con ese documento.'
      $q.notify({
        type: 'negative',
        message: 'Ya existe un usuario registrado con ese documento.',
      })
      return
    }

    if (!usuario.value.password) {
      const msg = 'La contraseña es obligatoria.'
      errorFormulario.value = msg
      $q.notify({
        type: 'warning',
        message: msg,
        position: 'top',
        timeout: 4000,
      })
      return
    }

    if (usuario.value.password.length < 8) {
      const msg = 'La contraseña debe tener mínimo 8 caracteres.'
      errorFormulario.value = msg
      $q.notify({
        type: 'warning',
        message: msg,
        position: 'top',
        timeout: 4000,
      })
      return
    }

    if (!/[A-Z]/.test(usuario.value.password)) {
      const msg = 'La contraseña debe incluir al menos una letra mayúscula.'
      errorFormulario.value = msg
      $q.notify({
        type: 'warning',
        message: msg,
        position: 'top',
        timeout: 4000,
      })
      return
    }

    if (!/[a-z]/.test(usuario.value.password)) {
      const msg = 'La contraseña debe incluir al menos una letra minúscula.'
      errorFormulario.value = msg
      $q.notify({
        type: 'warning',
        message: msg,
        position: 'top',
        timeout: 4000,
      })
      return
    }

    if (!/[0-9]/.test(usuario.value.password)) {
      const msg = 'La contraseña debe incluir al menos un número.'
      errorFormulario.value = msg
      $q.notify({
        type: 'warning',
        message: msg,
        position: 'top',
        timeout: 4000,
      })
      return
    }
  }

  guardando.value = true
  try {
    if (editando.value) {
      const uEditado = rows.value[indiceEditar.value]
      if (uEditado?.id) {
        const rolCambio = usuario.value.rol !== uEditado.rol
        await api.patch(`/usuarios/${uEditado.id}`, {
          nombre_completo: usuario.value.nombre.trim().replace(/\s+/g, ' '),
          correo_institucional: usuario.value.correo.trim().toLowerCase(),
          documento: limpiarDocumento(usuario.value.documento),
          telefono: limpiarTelefono(usuario.value.telefono),
          ...(rolCambio ? { rol: rolBackend } : {}),
          ...(usuario.value.password ? { password: usuario.value.password } : {}),
        })
      }
      $q.notify({
        type: 'positive',
        message: 'Usuario actualizado correctamente.',
      })
    } else {
      // Guardar en MongoDB Atlas
      await api.post('/usuarios', {
        nombre_completo: usuario.value.nombre.trim().replace(/\s+/g, ' '),
        correo_institucional: usuario.value.correo.trim().toLowerCase(),
        documento: limpiarDocumento(usuario.value.documento),
        telefono: limpiarTelefono(usuario.value.telefono),
        rol: rolBackend,
        password: usuario.value.password,
      })

      $q.notify({
        type: 'positive',
        message: 'Usuario registrado exitosamente.',
      })
    }

    await cargarUsuarios()
    // Solo cerramos la planilla si la operación fue 100% exitosa
    limpiarFormulario()
  } catch (err) {
    console.error('Error al guardar en MongoDB Atlas:', err)
    const mensajeError =
      err.response?.data?.mensaje || err.mensaje || 'Error al guardar usuario en base de datos.'
    errorFormulario.value = mensajeError
    $q.notify({
      type: 'negative',
      message: mensajeError,
    })
    // No se limpia el formulario: los datos permanecen en pantalla para que el usuario los ajuste
  } finally {
    guardando.value = false
  }
}

function nuevoUsuario() {
  limpiarFormulario()
  usuario.value.rol = 'Supervisor'
  dialogo.value = true
}

function editarUsuario(fila) {
  usuario.value = { ...fila, password: '' }
  indiceEditar.value = rows.value.findIndex((item) => item.id === fila.id)
  editando.value = true
  errorFormulario.value = ''
  dialogo.value = true
}

function pedirCambioEstado(fila) {
  usuarioEstado.value = fila
  dialogoEstado.value = true
}

async function confirmarCambioEstado() {
  const fila = usuarioEstado.value
  if (!fila?.id) return
  const activar = !fila.activo
  cambiandoEstado.value = true
  try {
    await api.patch(`/usuarios/estado/${fila.id}`, { activo: activar })
    $q.notify({
      type: activar ? 'positive' : 'info',
      message: `Usuario "${fila.nombre}" ${activar ? 'activado' : 'desactivado'}.`,
    })
    dialogoEstado.value = false
    await cargarUsuarios()
  } catch (err) {
    $q.notify({
      type: 'negative',
      message: err.response?.data?.mensaje || 'No se pudo cambiar el estado del usuario.',
    })
  } finally {
    cambiandoEstado.value = false
  }
}

function cancelar() {
  limpiarFormulario()
}

function limpiarFormulario() {
  usuario.value = {
    documento: '',
    nombre: '',
    correo: '',
    telefono: '',
    rol: '',
    password: '',
  }
  errorFormulario.value = ''
  dialogo.value = false
  editando.value = false
  indiceEditar.value = null
  mostrarPassword.value = false
}
</script>
