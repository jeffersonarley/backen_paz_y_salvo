<template>
  <q-page class="q-pa-lg">
    <!-- Encabezado -->
    <div class="row wrap items-center justify-between q-col-gutter-md q-mb-lg">
      <div class="col-12 col-md">
        <div class="text-h4 text-primary text-weight-bold">Responsables de área</div>
        <div class="text-subtitle2 text-grey-7">
          Personas que revisan y firman el paz y salvo en nombre de cada dependencia
        </div>
        <div v-if="!esAdministrador" class="text-caption text-grey-7 q-mt-xs">
          Puede crear, editar y desactivar responsables. En los que creó otra persona, el correo y
          la contraseña solo los cambia quien lo creó o el administrador.
        </div>
      </div>
      <div class="col-12 col-md-auto">
        <q-btn
          color="positive"
          icon="add"
          label="Nuevo responsable"
          unelevated
          @click="nuevoResponsable"
        />
      </div>
    </div>

    <!-- Filtro de búsqueda -->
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

    <q-table
      class="tabla-movil"
      title="Listado de responsables de área"
      :rows="filasVisibles"
      :columns="columnas"
      :filter="filtro"
      :filter-method="filtrarFilas"
      :loading="cargando"
      row-key="id"
      flat
      bordered
      wrap-cells
      :rows-per-page-options="[10, 25, 50, 0]"
      :pagination="{ rowsPerPage: 25 }"
      no-data-label="No hay responsables de área registrados"
      no-results-label="No se encontraron coincidencias"
    >
      <template #body-cell-nombre="props">
        <q-td :props="props">
          <div class="text-weight-medium">{{ props.row.nombre }}</div>
          <div class="text-caption text-grey-7">
            {{ props.row.correo }}<span v-if="props.row.documento"> · C.C. {{ props.row.documento }}</span>
          </div>
        </q-td>
      </template>

      <template #body-cell-dependencias="props">
        <q-td :props="props">
          <div v-if="props.row.dependencias.length" class="row q-gutter-xs">
            <q-badge
              v-for="dep in props.row.dependencias"
              :key="dep.id"
              :color="dep.activa ? 'blue-1' : 'grey-3'"
              :text-color="dep.activa ? 'primary' : 'grey-7'"
              class="text-weight-bold q-pa-xs"
            >
              <q-icon name="apartment" class="q-mr-xs" />
              {{ dep.nombre }}<span v-if="!dep.activa">&nbsp;(inactiva)</span>
            </q-badge>
          </div>
          <span v-else class="text-caption text-grey-6">Sin dependencia a cargo</span>
        </q-td>
      </template>

      <template #body-cell-apoyo="props">
        <q-td :props="props">
          <div v-if="props.row.apoyoDe.length" class="row q-gutter-xs">
            <q-badge
              v-for="sup in props.row.apoyoDe"
              :key="sup"
              color="indigo-1"
              text-color="indigo-9"
              class="q-pa-xs text-weight-bold"
            >
              <q-icon name="support_agent" class="q-mr-xs" />
              {{ sup }}
            </q-badge>
          </div>
          <span v-else class="text-caption text-grey-6">—</span>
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
              :aria-label="`Editar a ${props.row.nombre}`"
              @click="editarResponsable(props.row)"
              class="btn-accion btn-accion--editar"
            >
              <q-tooltip>Editar responsable</q-tooltip>
            </q-btn>
            <q-btn
              flat
              dense
              :color="props.row.activo ? 'negative' : 'positive'"
              :icon="props.row.activo ? 'person_off' : 'person_add_alt'"
              :class="props.row.activo ? 'btn-accion--alerta' : 'btn-accion--ver'"
              :aria-label="`${props.row.activo ? 'Desactivar' : 'Activar'} a ${props.row.nombre}`"
              @click="pedirCambioEstado(props.row)"
              class="btn-accion"
            >
              <q-tooltip>{{ props.row.activo ? 'Desactivar' : 'Activar' }} responsable</q-tooltip>
            </q-btn>
          </div>
        </q-td>
      </template>
    </q-table>

    <!-- Formulario de creación / edición -->
    <q-dialog v-model="dialogo" persistent>
      <q-card style="width: 560px; max-width: 95vw">
        <q-card-section class="row items-center justify-between no-wrap">
          <div class="text-h6 text-primary text-weight-bold">
            {{ editando ? 'Editar responsable de área' : 'Nuevo responsable de área' }}
          </div>
          <q-btn icon="close" flat round dense @click="cancelar" :disable="guardando" />
        </q-card-section>

        <q-separator />

        <q-form greedy @submit.prevent="guardar">
          <q-card-section class="q-gutter-y-sm">
            <q-input
              v-model="form.documento"
              label="Documento de identidad *"
              outlined
              dense
              mask="##########"
              inputmode="numeric"
              hint="Solo números, sin puntos (5 a 10 dígitos)"
              :rules="reglasDocumento()"
            />

            <q-input
              v-model="form.nombre"
              label="Nombre completo *"
              outlined
              dense
              maxlength="100"
              :rules="reglasNombre"
            />

            <q-input
              v-model="form.correo"
              label="Correo electrónico *"
              outlined
              dense
              type="email"
              maxlength="100"
              :readonly="soloDatosBasicos"
              :hint="soloDatosBasicos ? textoSoloDatosBasicos : undefined"
              :rules="reglasCorreo"
            />

            <q-input
              :model-value="form.telefono"
              inputmode="numeric"
              @update:model-value="(v) => ponerTelefono(form, v)"
              :label="editando ? 'Teléfono de contacto' : 'Teléfono de contacto *'"
              outlined
              dense
              type="tel"
              maxlength="20"
              hint="Celular o fijo de 10 dígitos (ej. 3001234567)"
              :rules="reglasTelefono(() => !editando)"
            />

            <q-select
              v-model="form.dependencias_ids"
              :options="opcionesDependencias"
              option-label="label"
              option-value="value"
              emit-value
              map-options
              multiple
              use-chips
              label="Dependencias a cargo *"
              outlined
              dense
              :rules="[(val) => (Array.isArray(val) && val.length > 0) || 'Elija al menos una dependencia']"
              hint="Puede elegir varias"
            >
              <template #prepend>
                <q-icon name="apartment" color="primary" />
              </template>
            </q-select>

            <q-input
              v-if="!soloDatosBasicos"
              v-model="form.password"
              :label="editando ? 'Nueva contraseña (opcional)' : 'Contraseña *'"
              :type="mostrarPassword ? 'text' : 'password'"
              outlined
              dense
              autocomplete="new-password"
              hint="Mínimo 8 caracteres, con mayúscula, minúscula, número y carácter especial"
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

    <!-- Confirmar Desactivar / Activar (nunca borra la cuenta) -->
    <q-dialog v-model="dialogoEstado">
      <q-card style="width: 440px; max-width: 95vw">
        <q-card-section class="row items-center no-wrap">
          <q-avatar
            :icon="activarSeleccionado ? 'person_add_alt' : 'person_off'"
            :color="activarSeleccionado ? 'positive' : 'negative'"
            text-color="white"
            class="q-mr-sm"
          />
          <span class="text-h6">{{ activarSeleccionado ? 'Activar' : 'Desactivar' }} responsable</span>
        </q-card-section>

        <q-card-section class="q-pt-none text-body1">
          <template v-if="activarSeleccionado">
            <strong>{{ seleccionado?.nombre }}</strong> podrá volver a iniciar sesión.
          </template>
          <template v-else>
            <strong>{{ seleccionado?.nombre }}</strong> no podrá iniciar sesión. Su cuenta y sus firmas se
            conservan. Puede volver a activarlo aquí con "Mostrar inactivos".
          </template>
        </q-card-section>

        <q-card-actions align="right">
          <q-btn flat label="Cancelar" color="grey-8" v-close-popup />
          <q-btn
            unelevated
            :color="activarSeleccionado ? 'positive' : 'negative'"
            :label="activarSeleccionado ? 'Activar' : 'Desactivar'"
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
import { useAuthStore } from '../stores/authStore'
import {
  reglasDocumento,
  reglasNombre,
  reglasCorreo,
  reglasTelefono,
  ponerTelefono,
  reglasPassword,
  limpiarDocumento,
  limpiarTelefono,
} from '../utils/validaciones.js'

const $q = useQuasar()
const auth = useAuthStore()
// El Administrador gestiona todos los responsables; el Supervisor ve todos (los asigna a
// dependencias y plantillas) pero solo edita o desactiva los que él creó (lo valida el backend).
const esAdministrador = computed(() => auth.tienePermiso(['ADMINISTRADOR']))
const miId = computed(() => String(auth.usuario?.id || auth.usuario?._id || ''))

const responsables = ref([])
const supervisores = ref([])
const dependencias = ref([])
const cargando = ref(false)

const idDe = (v) => String(v?._id || v?.id || v || '')

async function cargar() {
  cargando.value = true
  try {
    const [resp, sup, deps] = await Promise.all([
      api.get('/usuarios?rol=ResponsableArea'),
      api.get('/usuarios?rol=Supervisor'),
      api.get('/dependencias'),
    ])
    const lista = (r) => (Array.isArray(r.data) ? r.data : r.data?.usuarios || r.data?.dependencias || [])
    responsables.value = lista(resp)
    supervisores.value = lista(sup)
    dependencias.value = lista(deps)
  } catch (err) {
    $q.notify({
      type: 'negative',
      message: err.response?.data?.mensaje || 'No se pudieron cargar los responsables de área.',
    })
  } finally {
    cargando.value = false
  }
}

onMounted(cargar)

// Filas de la tabla: dependencias a cargo (según la dependencia) y supervisores a quienes apoya
const filas = computed(() =>
  responsables.value.map((u) => {
    const id = idDe(u)
    const aCargo = dependencias.value
      .filter((d) => {
        const ids = (d.responsables_ids || []).map(idDe)
        return ids.includes(id) || idDe(d.responsable_id) === id
      })
      .map((d) => ({ id: idDe(d), nombre: d.nombre_dependencia, activa: d.activo !== false }))
      .sort((a, b) => (a.id === idDe(u.dependencia_id) ? -1 : b.id === idDe(u.dependencia_id) ? 1 : 0))
    const apoyoDe = supervisores.value
      .filter((s) => idDe(s.apoyo_supervision_id) === id)
      .map((s) => s.nombre_completo)
    return {
      id,
      nombre: u.nombre_completo || '',
      correo: u.correo_institucional || '',
      documento: u.documento || '',
      telefono: u.telefono || '',
      dependencia_id: idDe(u.dependencia_id) || null,
      dependencias: aCargo,
      apoyoDe,
      activo: u.activo !== false,
      // El correo y la contraseña solo los cambia quien lo creó o el administrador
      esSuyo: esAdministrador.value || idDe(u.supervisor_id) === miId.value,
      creadoPor: u.supervisor_id?.nombre_completo || '',
    }
  }),
)

const mostrarInactivos = ref(false)
const totalInactivos = computed(() => filas.value.filter((f) => !f.activo).length)
const filasVisibles = computed(() => filas.value.filter((f) => mostrarInactivos.value || f.activo))

const filtro = ref('')
function filtrarFilas(rows, termino) {
  const t = String(termino || '').toLowerCase().trim()
  if (!t) return rows
  return rows.filter((f) =>
    [f.nombre, f.correo, f.documento, f.telefono, ...f.dependencias.map((d) => d.nombre), ...f.apoyoDe]
      .join(' ')
      .toLowerCase()
      .includes(t),
  )
}

const columnas = [
  { name: 'nombre', label: 'Nombre', field: 'nombre', align: 'left', sortable: true },
  {
    name: 'dependencias',
    label: 'Dependencias a cargo',
    field: (row) => row.dependencias.map((d) => d.nombre).join(', '),
    align: 'left',
    sortable: true,
  },
  {
    name: 'apoyo',
    label: 'Apoyo de supervisión de',
    field: (row) => row.apoyoDe.join(', '),
    align: 'left',
  },
  { name: 'telefono', label: 'Teléfono', field: 'telefono', align: 'left' },
  {
    name: 'estado',
    label: 'Estado',
    field: (row) => (row.activo ? 'Activo' : 'Inactivo'),
    align: 'center',
    sortable: true,
  },
  { name: 'acciones', label: 'Acciones', field: 'acciones', align: 'center' },
]

// Solo dependencias activas (y las que ya tiene el responsable, aunque estén inactivas)
const opcionesDependencias = computed(() =>
  dependencias.value
    .filter((d) => d.activo !== false || (form.value.dependencias_ids || []).includes(idDe(d)))
    .map((d) => ({
      label: d.activo !== false ? d.nombre_dependencia : `${d.nombre_dependencia} (inactiva)`,
      value: idDe(d),
    })),
)

// ---------- Formulario ----------
const vacio = () => ({
  id: null,
  documento: '',
  nombre: '',
  correo: '',
  telefono: '',
  dependencias_ids: [],
  password: '',
  esSuyo: true,
  creadoPor: '',
})
const form = ref(vacio())
// Supervisor editando un responsable que creó otra persona: no cambia correo ni contraseña
const soloDatosBasicos = computed(() => editando.value && !form.value.esSuyo)
const textoSoloDatosBasicos = computed(() =>
  form.value.creadoPor
    ? `El correo y la contraseña los cambia ${form.value.creadoPor} (quien lo creó) o el administrador`
    : 'El correo y la contraseña los cambia el administrador',
)
const original = ref(null)
const dialogo = ref(false)
const editando = ref(false)
const guardando = ref(false)
const mostrarPassword = ref(false)
const errorFormulario = ref('')

function nuevoResponsable() {
  form.value = vacio()
  original.value = null
  editando.value = false
  errorFormulario.value = ''
  mostrarPassword.value = false
  dialogo.value = true
}

function editarResponsable(fila) {
  form.value = {
    id: fila.id,
    documento: fila.documento,
    nombre: fila.nombre,
    correo: fila.correo,
    telefono: fila.telefono,
    // La principal primero; luego las demás por las que responde
    dependencias_ids: [
      ...new Set([fila.dependencia_id, ...fila.dependencias.map((d) => d.id)].filter(Boolean)),
    ],
    password: '',
    esSuyo: fila.esSuyo,
    creadoPor: fila.creadoPor,
  }
  original.value = { ...form.value, dependencias_ids: [...form.value.dependencias_ids] }
  editando.value = true
  errorFormulario.value = ''
  mostrarPassword.value = false
  dialogo.value = true
}

function cancelar() {
  dialogo.value = false
  errorFormulario.value = ''
}

async function guardar() {
  errorFormulario.value = ''
  guardando.value = true
  const f = form.value
  const datos = {
    nombre_completo: f.nombre.trim().replace(/\s+/g, ' '),
    correo_institucional: f.correo.trim().toLowerCase(),
    documento: limpiarDocumento(f.documento),
    telefono: limpiarTelefono(f.telefono),
    dependencias_ids: f.dependencias_ids,
  }
  try {
    if (editando.value) {
      // Solo se envían las dependencias si cambiaron: deja de ser responsable de las que se quitan
      if (f.dependencias_ids.join() === original.value.dependencias_ids.join()) delete datos.dependencias_ids
      if (f.password && !soloDatosBasicos.value) datos.password = f.password
      if (soloDatosBasicos.value) delete datos.correo_institucional
      const { data } = await api.patch(`/usuarios/${f.id}`, datos)
      $q.notify({ type: 'positive', message: `Responsable "${datos.nombre_completo}" actualizado.` })
      if (data?.aviso) {
        $q.notify({ type: 'warning', message: data.aviso, timeout: 9000, icon: 'warning' })
      }
    } else {
      await api.post('/usuarios', { ...datos, rol: 'ResponsableArea', password: f.password })
      $q.notify({ type: 'positive', message: `Responsable "${datos.nombre_completo}" creado.` })
    }
    dialogo.value = false
    await cargar()
  } catch (err) {
    const e = err.response?.data
    errorFormulario.value =
      e?.mensaje || e?.errores?.[0]?.msg || 'No se pudo guardar el responsable. Intente de nuevo.'
  } finally {
    guardando.value = false
  }
}

// ---------- Activar / Desactivar ----------
const dialogoEstado = ref(false)
const seleccionado = ref(null)
const cambiandoEstado = ref(false)
const activarSeleccionado = computed(() => seleccionado.value?.activo === false)

function pedirCambioEstado(fila) {
  seleccionado.value = fila
  dialogoEstado.value = true
}

async function confirmarCambioEstado() {
  const fila = seleccionado.value
  if (!fila) return
  const activar = !fila.activo
  cambiandoEstado.value = true
  try {
    const { data: r } = await api.patch(`/usuarios/estado/${fila.id}`, { activo: activar })
    $q.notify({
      type: activar ? 'positive' : 'info',
      message: `Responsable "${fila.nombre}" ${activar ? 'activado' : 'desactivado'}.`,
    })
    if (r?.aviso) {
      $q.notify({ type: 'warning', message: r.aviso, timeout: 9000, icon: 'warning' })
    }
    dialogoEstado.value = false
    await cargar()
  } catch (err) {
    $q.notify({
      type: 'negative',
      message: err.response?.data?.mensaje || 'No se pudo cambiar el estado en el servidor.',
    })
  } finally {
    cambiandoEstado.value = false
  }
}
</script>
