<template>
  <q-page class="q-pa-md bg-grey-2">
    <div class="row q-col-gutter-md justify-center">
      <div class="col-12 col-md-10 col-lg-8">
        <!-- Encabezado -->
        <div class="row items-center q-mb-md">
          <q-btn icon="arrow_back" flat round dense color="grey-8" to="/app" class="q-mr-sm" />
          <div>
            <h5 class="text-h5 text-weight-bold q-my-none text-positive">
              Nueva Solicitud de Paz y Salvo
            </h5>
            <div class="text-caption text-grey-7">
              Diligencie la información requerida para el formato GCCON-F-088
            </div>
          </div>
        </div>

        <!-- Formulario Principal -->
        <q-card flat bordered class="q-pa-lg rounded-borders bg-white">
          <q-form @submit.prevent="guardarSolicitud" class="q-gutter-y-sm">
            <!-- Datos del Contrato -->
            <div class="text-subtitle1 text-weight-bold text-grey-8 border-bottom q-pb-xs">
              1. Información del Contrato
            </div>

            <q-banner dense rounded class="bg-blue-1 text-primary q-my-xs text-caption">
              <template #avatar>
                <q-icon name="info" color="primary" />
              </template>
              <div>
                <strong>Vigencia y Contrato Anual:</strong> Seleccione el año de vigencia. El número de contrato lo asigna el sistema de forma consecutiva al guardar la solicitud. Verifique su identificación para el certificado oficial GCCON-F-088.
              </div>
            </q-banner>

            <div class="row q-col-gutter-sm">
              <div class="col-12 col-sm-3">
                <q-select
                  v-model="form.vigencia"
                  outlined
                  dense
                  label="Vigencia / Año *"
                  :options="opcionesVigencia"
                  @update:model-value="alCambiarVigencia"
                  hint="Año fiscal del contrato"
                  :rules="[(val) => !!val || 'Seleccione la vigencia']"
                >
                  <template #prepend>
                    <q-icon name="calendar_today" color="primary" />
                  </template>
                </q-select>
              </div>
              <div class="col-12 col-sm-3">
                <q-input
                  v-model="form.numeroContrato"
                  outlined
                  dense
                  readonly
                  label="Número de Contrato"
                  placeholder="Se asigna al guardar"
                  hint="Consecutivo asignado por el sistema"
                >
                  <template #prepend>
                    <q-icon name="description" color="primary" />
                  </template>
                </q-input>
              </div>
              <div class="col-12 col-sm-3">
                <q-input
                  v-model="form.contratista"
                  outlined
                  dense
                  label="Nombre del Contratista *"
                  placeholder="Nombre completo"
                  :rules="[(val) => !!val || 'El nombre es obligatorio']"
                >
                  <template #prepend>
                    <q-icon name="person" color="primary" />
                  </template>
                </q-input>
              </div>
              <div class="col-12 col-sm-3">
                <q-input
                  v-model="form.identificacion"
                  outlined
                  dense
                  label="Identificación / Cédula *"
                  placeholder="Ej. 1098765432"
                  hint="Cédula para GCCON-F-088"
                  :rules="[(val) => !!val || 'La identificación es obligatoria']"
                >
                  <template #prepend>
                    <q-icon name="badge" color="primary" />
                  </template>
                </q-input>
              </div>
            </div>

            <div class="row q-col-gutter-sm">
              <div class="col-12 col-sm-8">
                <q-select
                  v-model="form.dependencia"
                  outlined
                  dense
                  label="Dependencia / Centro *"
                  hint="Dependencia principal de adscripción. Un único trámite valida todas las áreas del formato GCCON-F-088."
                  :options="opcionesDependencias"
                  option-label="nombre"
                  option-value="id"
                  emit-value
                  map-options
                  :rules="[(val) => !!val || 'Seleccione la dependencia']"
                >
                  <template #prepend>
                    <q-icon name="apartment" color="primary" />
                  </template>
                </q-select>
              </div>
              <div class="col-12 col-sm-4">
                <q-input
                  v-model="form.telefono"
                  outlined
                  dense
                  type="tel"
                  maxlength="15"
                  label="Teléfono de Contacto *"
                  hint="Mínimo 10 dígitos, solo números"
                  :rules="reglasTelefono"
                >
                  <template #prepend>
                    <q-icon name="phone" color="primary" />
                  </template>
                </q-input>
              </div>
            </div>

            <!-- Mostrar el Responsable de Área al que va dirigida la solicitud -->
            <div v-if="responsableDependenciaActual" class="q-mt-xs q-mb-md">
              <q-banner dense rounded class="bg-blue-1 text-primary text-caption">
                <template #avatar>
                  <q-icon name="supervised_user_circle" color="primary" />
                </template>
                <div>
                  <strong>Responsable de Área:</strong>
                  {{ responsableDependenciaActual.responsable }}
                  <span v-if="responsableDependenciaActual.correo" class="text-grey-8">
                    ({{ responsableDependenciaActual.correo }})</span
                  >
                </div>
                <div class="text-grey-7 q-mt-xs">
                  Esta solicitud irá dirigida a este Responsable de Área para la validación de
                  bienes y firma de paz y salvo.
                </div>
              </q-banner>
            </div>

            <q-input
              v-model="form.objeto"
              outlined
              dense
              type="textarea"
              rows="3"
              label="Objeto Contractual *"
              placeholder="Descripción breve del objeto del contrato"
              :rules="[(val) => !!val || 'El objeto contractual es obligatorio']"
            />

            <div class="row q-col-gutter-sm">
              <div class="col-12 col-sm-6">
                <q-input
                  v-model="form.fechaInicio"
                  outlined
                  dense
                  readonly
                  label="Fecha de Inicio *"
                  stack-label
                  hint="De lunes a viernes"
                  :rules="reglasFechaInicio"
                >
                  <template #append>
                    <q-icon name="event" class="cursor-pointer" color="primary">
                      <q-popup-proxy cover transition-show="scale" transition-hide="scale">
                        <q-date
                          v-model="form.fechaInicio"
                          mask="YYYY-MM-DD"
                          :options="opcionesFechaInicio"
                          today-btn
                        >
                          <div class="row items-center justify-end">
                            <q-btn v-close-popup label="Listo" color="primary" flat />
                          </div>
                        </q-date>
                      </q-popup-proxy>
                    </q-icon>
                  </template>
                </q-input>
              </div>
              <div class="col-12 col-sm-6">
                <q-input
                  v-model="form.fechaFin"
                  outlined
                  dense
                  readonly
                  label="Fecha de Terminación *"
                  stack-label
                  :hint="hintFechaFin"
                  :rules="reglasFechaFin"
                >
                  <template #append>
                    <q-icon name="event" class="cursor-pointer" color="primary">
                      <q-popup-proxy cover transition-show="scale" transition-hide="scale">
                        <q-date
                          v-model="form.fechaFin"
                          mask="YYYY-MM-DD"
                          :options="opcionesFechaFin"
                          today-btn
                        >
                          <div class="row items-center justify-end">
                            <q-btn v-close-popup label="Listo" color="primary" flat />
                          </div>
                        </q-date>
                      </q-popup-proxy>
                    </q-icon>
                  </template>
                </q-input>
              </div>
            </div>

            <!-- Inventario de Bienes -->
            <div class="text-subtitle1 text-weight-bold text-grey-8 border-bottom q-pb-xs q-mt-lg">
              2. Inventario de Bienes a Cargo
            </div>
            <q-banner dense rounded class="bg-blue-1 text-primary q-my-xs text-caption">
              <template #avatar>
                <q-icon name="inventory_2" color="primary" />
              </template>
              <div>
                Relacione los bienes devolutivos a cargo del contratista (mínimo uno). Cada bien
                debe tener descripción y código de inventario.
              </div>
            </q-banner>

            <q-list v-if="form.bienes.length" bordered class="rounded-borders q-mb-sm">
              <q-item v-for="(b, i) in form.bienes" :key="i" dense>
                <q-item-section avatar>
                  <q-icon name="inventory_2" color="primary" />
                </q-item-section>
                <q-item-section>
                  <q-item-label>{{ b.descripcion }}</q-item-label>
                  <q-item-label caption>Código: {{ b.codigo_inventario }}</q-item-label>
                </q-item-section>
                <q-item-section side>
                  <q-btn
                    flat
                    round
                    dense
                    color="negative"
                    icon="delete"
                    @click="form.bienes.splice(i, 1)"
                  />
                </q-item-section>
              </q-item>
            </q-list>

            <div class="row q-col-gutter-sm">
              <div class="col-12 col-sm-5">
                <q-input
                  v-model="bienNuevo.descripcion"
                  outlined
                  dense
                  label="Descripción del bien"
                  placeholder="Ej. Portátil Lenovo ThinkPad"
                  @keyup.enter="agregarBien"
                />
              </div>
              <div class="col-12 col-sm-4">
                <q-input
                  v-model="bienNuevo.codigo_inventario"
                  outlined
                  dense
                  label="Código de inventario / placa"
                  placeholder="Ej. INV-TIC-1042"
                  @keyup.enter="agregarBien"
                />
              </div>
              <div class="col-12 col-sm-3">
                <q-btn
                  color="primary"
                  icon="add"
                  label="Agregar bien"
                  unelevated
                  class="full-width"
                  @click="agregarBien"
                />
              </div>
            </div>
            <div v-if="!form.bienes.length" class="text-caption text-negative q-mt-xs">
              Debe agregar al menos un bien al inventario.
            </div>

            <!-- Asignación de Supervisor -->
            <div class="text-subtitle1 text-weight-bold text-grey-8 border-bottom q-pb-xs q-mt-lg">
              3. Asignación de Supervisión
            </div>

            <!-- El backend asigna el supervisor que creó la cuenta del contratista
                 (req.usuario.supervisor_id): no se elige aquí. -->
            <q-banner dense rounded class="bg-grey-2 text-grey-9">
              <template #avatar>
                <q-icon name="supervisor_account" color="primary" />
              </template>
              Su solicitud será evaluada por el supervisor asignado a su cuenta (quien la creó).
            </q-banner>

            <!-- Plantilla de Formato GCCON-F-088: la asigna el Supervisor (Coordinador) -->
            <div class="text-subtitle1 text-weight-bold text-grey-8 border-bottom q-pb-xs q-mt-lg">
              4. Plantilla de Dependencias (GCCON-F-088)
            </div>

            <q-banner dense rounded class="bg-blue-1 text-primary">
              <template #avatar>
                <q-icon name="tune" color="primary" />
              </template>
              <div class="text-caption">
                <strong>Plantilla de firmas y dependencias:</strong> es asignada por tu
                Supervisor (Coordinador) y aparecerá automáticamente en tu certificado GCCON-F-088
                con las dependencias que apliquen y sus responsables.
              </div>
            </q-banner>

            <!-- Documentos adjuntos -->
            <div class="text-subtitle1 text-weight-bold text-grey-8 border-bottom q-pb-xs q-mt-lg">
              5. Soportes Requeridos
            </div>

            <q-banner rounded class="bg-blue-1 text-blue-10 q-mt-sm q-mb-sm">
              <template #avatar><q-icon name="inventory_2" color="primary" /></template>
              <div class="text-weight-medium">Certificado de Mi Inventario (obligatorio para enviar)</div>
              <div class="text-body2">
                El formato exige generar el reporte en Mi Inventario del SENA con su número de documento y
                anexarlo, garantizando que no tiene elementos a su cargo.
              </div>
              <template #action>
                <q-btn
                  flat
                  no-caps
                  color="primary"
                  icon="open_in_new"
                  label="Abrir Mi Inventario"
                  href="https://miinventario.sena.edu.co/Inicio.aspx"
                  target="_blank"
                  rel="noopener noreferrer"
                />
              </template>
            </q-banner>
            <q-file
              v-model="form.adjunto"
              outlined
              dense
              label="Certificado de Mi Inventario (PDF, máx. 5 MB)"
              accept=".pdf,application/pdf"
              hint="Puede adjuntarlo ahora o después desde Solicitudes, antes de enviar la solicitud."
            >
              <template #prepend>
                <q-icon name="attach_file" />
              </template>
            </q-file>

            <!-- Botones de Acción -->
            <div class="row justify-end q-gutter-sm q-mt-xl">
              <q-btn label="Cancelar" flat color="grey-7" to="/app" />
              <q-btn
                type="submit"
                color="positive"
                icon="save"
                label="Registrar Solicitud"
                unelevated
                :loading="cargando"
              />
            </div>
          </q-form>
        </q-card>
      </div>
    </div>
  </q-page>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { Notify, Dialog } from 'quasar'
import { useSolicitudesStore } from '../stores/useSolicitudesStore.js'
import { useDependenciasStore } from '../stores/useDependenciasStore.js'
import { useAuthStore } from '../stores/authStore.js'
import api from '../services/api'

const router = useRouter()
const store = useSolicitudesStore()
const dependenciasStore = useDependenciasStore()
const auth = useAuthStore()
const cargando = ref(false)

const anioActual = new Date().getFullYear()
const opcionesVigencia = ref(['2024', '2025', '2026', '2027', '2028'])

const form = ref({
  vigencia: String(anioActual),
  numeroContrato: '', // lo asigna el servidor; aquí solo se muestra la vista previa
  contratista: auth.usuario?.nombre || '',
  identificacion: auth.usuario?.documento || auth.usuario?.identificacion || '',
  telefono: auth.usuario?.telefono || '',
  dependencia: null,
  objeto: '',
  fechaInicio: '',
  fechaFin: '',
  supervisor: null,
  plantillaTipo: 'COMPLETA',
  adjunto: null,
  bienes: [],
})

const bienNuevo = ref({ descripcion: '', codigo_inventario: '' })

function agregarBien() {
  const descripcion = (bienNuevo.value.descripcion || '').trim()
  const codigo = (bienNuevo.value.codigo_inventario || '').trim()
  if (!descripcion || !codigo) {
    Notify.create({
      type: 'warning',
      message: 'Complete la descripción y el código del bien.',
    })
    return
  }
  form.value.bienes.push({ descripcion, codigo_inventario: codigo })
  bienNuevo.value = { descripcion: '', codigo_inventario: '' }
}


// Vista previa del número consecutivo que asignará el servidor para la vigencia elegida
async function cargarSiguienteNumero() {
  try {
    const { data } = await api.get('/contratos/siguiente-numero', {
      params: { vigencia: form.value.vigencia },
    })
    form.value.numeroContrato = data?.numero || ''
  } catch (e) {
    console.warn('No se pudo consultar el siguiente número de contrato:', e.message)
    form.value.numeroContrato = ''
  }
}

function alCambiarVigencia(nuevoAnio) {
  form.value.vigencia = String(nuevoAnio)
  cargarSiguienteNumero()
}

// ---- Validaciones: teléfono, fechas (días hábiles) y horario de oficina (hora de Colombia) ----
const telefonoLimpio = (val) => String(val || '').replace(/[\s-]/g, '')
const telefonoValido = (val) => /^\+?\d{10,15}$/.test(telefonoLimpio(val))
const reglasTelefono = [
  (val) => !!String(val || '').trim() || 'El teléfono es obligatorio',
  (val) => telefonoValido(val) || 'Mínimo 10 dígitos, solo números',
]

// Fecha y hora actuales en Colombia (UTC-5), expresadas en los campos UTC de un Date
const ahoraColombia = () => new Date(Date.now() - 5 * 60 * 60 * 1000)
const hoyISO = () => ahoraColombia().toISOString().slice(0, 10)
// q-date entrega las fechas como 'YYYY/MM/DD'
const aISO = (fecha) => String(fecha || '').replace(/\//g, '-').slice(0, 10)
const esFinDeSemana = (fecha) => {
  const dia = new Date(`${aISO(fecha)}T12:00:00Z`).getUTCDay()
  return dia === 0 || dia === 6
}

// Duración entre inicio y terminación: mínimo 15 días, máximo 1 mes calendario (el servidor también lo valida)
const DURACION_MINIMA_DIAS = 15
const sumarDias = (dia, dias) => {
  const d = new Date(`${aISO(dia)}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}
// Mismo día del mes siguiente; si no existe (31 de enero) se usa el último día de ese mes
const sumarUnMes = (dia) => {
  const [anio, mes, d] = aISO(dia).split('-').map(Number)
  const ultimoDia = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate()
  return new Date(Date.UTC(anio, mes, Math.min(d, ultimoDia), 12)).toISOString().slice(0, 10)
}
const finMinimo = (inicio) => sumarDias(inicio, DURACION_MINIMA_DIAS)
const finMaximo = (inicio) => sumarUnMes(inicio)
// ¿La terminación cae dentro del rango permitido para ese inicio?
const inicioCompatible = (inicio, fin) =>
  !fin || (aISO(fin) >= finMinimo(inicio) && aISO(fin) <= finMaximo(inicio))

const opcionesFechaInicio = (fecha) => !esFinDeSemana(fecha) && inicioCompatible(fecha, form.value.fechaFin)
const opcionesFechaFin = (fecha) =>
  !esFinDeSemana(fecha) &&
  aISO(fecha) >= hoyISO() &&
  (!form.value.fechaInicio || inicioCompatible(form.value.fechaInicio, fecha))

const hintFechaFin = computed(() =>
  form.value.fechaInicio
    ? `Entre el ${finMinimo(form.value.fechaInicio)} y el ${finMaximo(form.value.fechaInicio)}, de lunes a viernes`
    : 'De 15 días a 1 mes después del inicio, de lunes a viernes',
)

const reglasFechaInicio = [
  (val) => !!val || 'Seleccione la fecha inicial',
  (val) => !esFinDeSemana(val) || 'No puede ser sábado ni domingo',
]
const reglasFechaFin = [
  (val) => !!val || 'Seleccione la fecha final',
  (val) => !esFinDeSemana(val) || 'No puede ser sábado ni domingo',
  (val) => aISO(val) >= hoyISO() || 'No puede ser un día pasado',
  (val) =>
    !form.value.fechaInicio || aISO(val) >= form.value.fechaInicio || 'Debe ser posterior al inicio',
  (val) =>
    !form.value.fechaInicio ||
    aISO(val) >= finMinimo(form.value.fechaInicio) ||
    `Mínimo ${DURACION_MINIMA_DIAS} días después del inicio`,
  (val) =>
    !form.value.fechaInicio ||
    aISO(val) <= finMaximo(form.value.fechaInicio) ||
    'Máximo 1 mes después del inicio',
]

// Lunes a viernes de 8:00 a. m. a 6:00 p. m. (el servidor también lo valida)
const enHorarioOficina = () => {
  const ahora = ahoraColombia()
  const dia = ahora.getUTCDay()
  const hora = ahora.getUTCHours()
  return dia >= 1 && dia <= 5 && hora >= 8 && hora < 18
}

const opcionesDependencias = computed(() =>
  dependenciasStore.dependencias
    .filter((d) => d.estado !== 'Inactiva')
    .map((d) => ({
      id: d._idReal || d._id || d.id,
      nombre: d.nombre || d.nombre_dependencia,
    })),
)

const dependenciaSeleccionada = computed(() =>
  dependenciasStore.dependencias.find(
    (d) =>
      (d._idReal || d._id || d.id) === form.value.dependencia ||
      d.id === form.value.dependencia ||
      (d.nombre || d.nombre_dependencia) === form.value.dependencia,
  ),
)


const responsableDependenciaActual = computed(() => {
  const encontrada = dependenciaSeleccionada.value
  if (encontrada && (encontrada.responsable || encontrada.responsable_id)) {
    const nom =
      encontrada.responsable ||
      encontrada.responsable_id?.nombre_completo ||
      encontrada.responsable_id?.nombre ||
      'Responsable Asignado'
    const correo =
      encontrada.correo ||
      encontrada.responsable_id?.correo_institucional ||
      encontrada.responsable_id?.correo ||
      ''
    return {
      responsable: nom,
      correo: correo,
    }
  }
  return null
})

onMounted(async () => {
  if (!form.value.contratista && auth.usuario?.nombre) {
    form.value.contratista = auth.usuario.nombre
  }
  if (!form.value.identificacion && (auth.usuario?.documento || auth.usuario?.identificacion)) {
    form.value.identificacion = auth.usuario?.documento || auth.usuario?.identificacion
  }
  cargarSiguienteNumero()
  try {
    await dependenciasStore.cargarDependencias()
  } catch (err) {
    console.warn('Carga de listas para nueva solicitud:', err.message)
  }
})

function leerArchivoBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'))
    reader.readAsDataURL(file)
  })
}

async function guardarSolicitud() {
  const telefono = telefonoLimpio(form.value.telefono)

  if (!telefonoValido(telefono)) {
    Notify.create({
      type: 'warning',
      message: 'El teléfono de contacto debe tener mínimo 10 dígitos (solo números).',
    })
    return
  }
  const errorFecha = [
    ...reglasFechaInicio.map((r) => r(form.value.fechaInicio)),
    ...reglasFechaFin.map((r) => r(form.value.fechaFin)),
  ].find((r) => r !== true)
  if (errorFecha) {
    Notify.create({ type: 'warning', message: errorFecha })
    return
  }
  if (!form.value.dependencia) {
    Notify.create({ type: 'warning', message: 'Seleccione la dependencia.' })
    return
  }
  if (!form.value.bienes.length) {
    Notify.create({ type: 'warning', message: 'Agregue al menos un bien al inventario.' })
    return
  }

  cargando.value = true

  const docContratista = (
    form.value.identificacion ||
    auth.usuario?.documento ||
    auth.usuario?.identificacion ||
    ''
  ).trim()
  const supId =
    typeof form.value.supervisor === 'object' ? form.value.supervisor?.id : form.value.supervisor

  // Payload alineado con el backend (POST /contratos): numero, telefono, dependencia, bienes
  // El número de contrato lo asigna el servidor (consecutivo de la vigencia)
  const nuevaSolicitud = {
    vigencia: form.value.vigencia,
    telefono,
    dependencia: form.value.dependencia, // ObjectId de la dependencia
    bienes: form.value.bienes.map((b) => ({
      descripcion: b.descripcion,
      codigo_inventario: b.codigo_inventario,
    })),
    objeto_contractual: form.value.objeto || '',
    fecha_inicio: form.value.fechaInicio || null,
    fecha_fin: form.value.fechaFin || null,
    // Datos del formato GCCON-F-088 (se guardan vía PUT /:id/formato)
    identificacion: docContratista,
    documentoContratista: docContratista,
    // Ciudad y regional: San Gil / Santander por defecto (editables en "Editar Formato" del certificado)
    direccion: form.value.dependencia
      ? dependenciaSeleccionada.value?.nombre || ''
      : '',
    causalTerminacion: 'LIQUIDACION_MUTUO_ACUERDO',
    clasificacion: 'Publica',
    plantillaTipo: form.value.plantillaTipo || 'COMPLETA',
    supervisor: supId || null,
  }

  try {
    const contratoId = await store.agregarSolicitud(nuevaSolicitud)

    // Subir el adjunto PDF (máx. 5 MB) al contrato recién creado (RF-06 / T13)
    let certificadoSubido = false
    if (contratoId && form.value.adjunto) {
      try {
        if (form.value.adjunto.size > 5 * 1024 * 1024) {
          Notify.create({
            type: 'warning',
            message: 'El adjunto supera 5 MB. No se subió; la solicitud sí quedó registrada.',
            position: 'top-right',
          })
        } else {
          const base64 = await leerArchivoBase64(form.value.adjunto)
          await api.post(`/contratos/${contratoId}/adjunto`, {
            nombre: form.value.adjunto.name || 'certificado-miinventario.pdf',
            archivo_base64: base64,
          })
          certificadoSubido = true
        }
      } catch (e) {
        console.warn('No se pudo subir el adjunto:', e.message)
        Notify.create({
          type: 'warning',
          message: 'La solicitud se creó, pero el adjunto no se pudo subir.',
          position: 'top-right',
        })
      }
    }

    Notify.create({
      type: 'positive',
      message: 'Solicitud guardada como borrador.',
      position: 'top-right',
    })

    // Siguiente paso del trámite: enviarla al supervisor (ahora o después desde Solicitudes).
    // Sin el certificado de Mi Inventario no se puede enviar todavía.
    if (contratoId && certificadoSubido && !enHorarioOficina()) {
      Notify.create({
        type: 'info',
        message:
          'La solicitud quedó en Borrador. Podrá enviarla a su supervisor en horario de oficina: lunes a viernes, de 8:00 a. m. a 6:00 p. m.',
        position: 'top-right',
        timeout: 8000,
      })
      router.push({ name: 'solicitudes' })
    } else if (contratoId && !certificadoSubido) {
      Notify.create({
        type: 'info',
        message: 'Para enviarla a su supervisor, adjunte el certificado de Mi Inventario desde Solicitudes.',
        position: 'top-right',
        timeout: 6000,
      })
      router.push({ name: 'solicitudes' })
    } else if (contratoId) {
      Dialog.create({
        title: '¿Enviar a su supervisor?',
        message:
          'La solicitud quedó en Borrador. Envíela a revisión cuando esté completa; mientras el supervisor la revisa no podrá modificarla.',
        cancel: { label: 'Más tarde', flat: true },
        ok: { label: 'Enviar ahora', color: 'positive', unelevated: true, icon: 'send' },
        persistent: true,
      })
        .onOk(async () => {
          try {
            const r = await store.enviarSolicitud(contratoId)
            Notify.create({ type: 'positive', message: r?.mensaje || 'Solicitud enviada.', position: 'top-right' })
          } catch (e) {
            Notify.create({
              type: 'negative',
              message: e.response?.data?.mensaje || 'No se pudo enviar. Hágalo desde Solicitudes.',
              position: 'top-right',
            })
          }
          router.push({ name: 'solicitudes' })
        })
        .onCancel(() => router.push({ name: 'solicitudes' }))
    } else {
      router.push({ name: 'solicitudes' })
    }
  } catch (err) {
    console.error('Error al registrar solicitud:', err)
    Notify.create({
      type: 'negative',
      message: err.response?.data?.mensaje || 'Error al registrar la solicitud: ' + (err.message || ''),
      position: 'top-right',
    })
  } finally {
    cargando.value = false
  }
}
</script>

<style scoped>
.border-bottom {
  border-bottom: 2px solid #e0e0e0;
}
</style>
