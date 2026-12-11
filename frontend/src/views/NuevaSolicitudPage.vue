<template>
  <q-page class="q-pa-md bg-grey-2">
    <div class="row q-col-gutter-md justify-center">
      <div class="col-12 col-md-10 col-lg-8">
        <!-- Encabezado -->
        <div class="row items-center q-mb-md">
          <q-btn
            icon="arrow_back"
            flat
            round
            dense
            color="grey-8"
            class="q-mr-sm"
            aria-label="Volver"
            @click="volver"
          />
          <div>
            <h5 class="text-h5 text-weight-bold q-my-none text-positive">
              Nueva solicitud de paz y salvo
            </h5>
            <div class="text-caption text-grey-7">
              Diligencie la información requerida para el formato GCCON-F-088
            </div>
          </div>
        </div>

        <!-- Formulario Principal -->
        <q-card flat bordered class="q-pa-lg rounded-borders bg-white">
          <q-form greedy @submit.prevent="guardarSolicitud" class="q-gutter-y-sm">
            <!-- Datos del Contrato -->
            <div class="text-subtitle1 text-weight-bold text-grey-8 border-bottom q-pb-xs">
              1. Información del contrato
            </div>

            <q-banner dense rounded class="bg-blue-1 text-primary q-my-xs text-caption">
              <template #avatar>
                <q-icon name="info" color="primary" />
              </template>
              <div>
                <strong>Datos del contrato:</strong> elija la vigencia y escriba el número del contrato en
                SECOP con su fecha; así aparecen en el formato GCCON-F-088. El consecutivo interno lo
                asigna el sistema al guardar.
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
                  label="Consecutivo interno"
                  placeholder="Se asigna al guardar"
                  hint="Lo asigna el sistema"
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
                  readonly
                  label="Nombre del contratista"
                  hint="Tomado de su cuenta"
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
                  readonly
                  label="Identificación / Cédula *"
                  hint="Tomada de su cuenta"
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
                  :model-value="form.telefono"
                  outlined
                  dense
                  type="tel"
                  inputmode="numeric"
                  maxlength="20"
                  label="Teléfono de contacto *"
                  hint="10 dígitos, solo números"
                  @update:model-value="(v) => ponerTelefono(form, v)"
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
                  <strong>Responsable de la dependencia:</strong>
                  {{ responsableDependenciaActual.responsable }}
                  <span v-if="responsableDependenciaActual.correo" class="text-grey-8">
                    ({{ responsableDependenciaActual.correo }})</span
                  >
                </div>
                <div class="text-grey-7 q-mt-xs">
                  Su solicitud va primero a su supervisor para que la apruebe; después firman las
                  dependencias que su supervisor defina en la plantilla del formato.
                </div>
              </q-banner>
            </div>

            <q-input
              v-model="form.objeto"
              outlined
              dense
              type="textarea"
              rows="3"
              maxlength="2000"
              label="Objeto contractual *"
              placeholder="Descripción breve del objeto del contrato"
              :rules="[(val) => !!val || 'El objeto contractual es obligatorio']"
            />

            <!-- Número del contrato en SECOP y fecha en que se firmó (van en el formato GCCON-F-088) -->
            <div class="row q-col-gutter-sm">
              <div class="col-12 col-sm-6">
                <q-input
                  v-model="form.numeroSecop"
                  outlined
                  dense
                  label="Número del contrato en SECOP *"
                  placeholder="CO1.PCCNTR.1234567"
                  hint="Tal como aparece en SECOP II"
                  :rules="reglasSecop"
                  @blur="form.numeroSecop = normalizarSecop(form.numeroSecop)"
                >
                  <template #prepend>
                    <q-icon name="tag" color="primary" />
                  </template>
                </q-input>
              </div>
              <div class="col-12 col-sm-6">
                <q-input
                  v-model="form.fechaContrato"
                  outlined
                  dense
                  readonly
                  label="Fecha del contrato *"
                  stack-label
                  hint="Fecha en que se firmó el contrato"
                  :rules="reglasFechaContrato"
                  @click="popupContrato && popupContrato.show()"
                >
                  <template #append>
                    <q-icon name="event" class="cursor-pointer" color="primary">
                      <q-popup-proxy
                        ref="popupContrato"
                        cover
                        transition-show="scale"
                        transition-hide="scale"
                      >
                        <q-date
                          v-model="form.fechaContrato"
                          no-unset
                          mask="YYYY-MM-DD"
                          :options="opcionesFechaContrato"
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

            <div class="row q-col-gutter-sm">
              <div class="col-12 col-sm-6">
                <q-input
                  v-model="form.fechaInicio"
                  outlined
                  dense
                  readonly
                  label="Fecha de inicio *"
                  stack-label
                  hint="Desde hoy, en días hábiles (lunes a viernes no festivos)"
                  :rules="reglasFechaInicio"
                  @click="abrirCalendario($event, popupInicio)"
                >
                  <template #append>
                    <q-icon name="event" class="cursor-pointer" color="primary">
                      <q-popup-proxy
                        ref="popupInicio"
                        cover
                        transition-show="scale"
                        transition-hide="scale"
                      >
                        <q-date
                          v-model="form.fechaInicio"
                          no-unset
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
                  label="Fecha de terminación *"
                  stack-label
                  :hint="hintFechaFin"
                  :rules="reglasFechaFin"
                  @click="abrirCalendario($event, popupFin)"
                >
                  <template #append>
                    <q-icon name="event" class="cursor-pointer" color="primary">
                      <q-popup-proxy
                        ref="popupFin"
                        cover
                        transition-show="scale"
                        transition-hide="scale"
                      >
                        <q-date
                          v-model="form.fechaFin"
                          no-unset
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
              2. Inventario de bienes a cargo
            </div>
            <q-banner dense rounded class="bg-blue-1 text-primary q-my-xs text-caption">
              <template #avatar>
                <q-icon name="inventory_2" color="primary" />
              </template>
              <div>
                Relacione los bienes devolutivos a su cargo (mínimo uno), con su código de
                inventario, la cantidad y el estado en que los entrega.
              </div>
            </q-banner>

            <InventarioBienes
              ref="inventario"
              v-model="form.bienes"
              :mostrar-error="intentoGuardar"
              :disable="cargando"
            />

            <!-- Asignación de Supervisor -->
            <div class="text-subtitle1 text-weight-bold text-grey-8 border-bottom q-pb-xs q-mt-lg">
              3. Supervisión
            </div>

            <!-- El backend asigna el supervisor que creó la cuenta del contratista
                 (req.usuario.supervisor_id): no se elige aquí. -->
            <q-banner dense rounded class="bg-grey-2 text-grey-9">
              <template #avatar>
                <q-icon name="supervisor_account" color="primary" />
              </template>
              La revisa el supervisor asignado a su cuenta.
            </q-banner>

            <!-- Plantilla de Formato GCCON-F-088: la asigna el Supervisor (Coordinador) -->
            <div class="text-subtitle1 text-weight-bold text-grey-8 border-bottom q-pb-xs q-mt-lg">
              4. Dependencias que firman
            </div>

            <q-banner dense rounded class="bg-blue-1 text-primary">
              <template #avatar>
                <q-icon name="tune" color="primary" />
              </template>
              <div class="text-caption">
                <strong>Plantilla de firmas y dependencias:</strong> la asigna su supervisor y
                aparecerá automáticamente en su certificado GCCON-F-088 con las dependencias que
                apliquen y sus responsables.
              </div>
            </q-banner>

            <!-- Documentos adjuntos -->
            <div class="text-subtitle1 text-weight-bold text-grey-8 border-bottom q-pb-xs q-mt-lg">
              5. Soportes requeridos
            </div>

            <q-banner rounded class="bg-blue-1 text-blue-10 q-mt-sm q-mb-sm">
              <template #avatar><q-icon name="inventory_2" color="primary" /></template>
              <div class="text-weight-medium">
                Certificado de Mi Inventario (obligatorio para enviar)
              </div>
              <div class="text-body2">
                El formato exige generar el reporte en Mi Inventario del SENA con su número de
                documento y anexarlo, garantizando que no tiene elementos a su cargo.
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
              label="Certificado de Mi Inventario (PDF, máx. 3 MB)"
              accept=".pdf,application/pdf"
              hint="Puede adjuntarlo ahora o después desde Solicitudes, antes de enviar la solicitud."
            >
              <template #prepend>
                <q-icon name="attach_file" />
              </template>
            </q-file>

            <!-- Botones de Acción -->
            <div class="row justify-end q-gutter-sm q-mt-xl">
              <q-btn label="Cancelar" flat color="grey-7" @click="volver" />
              <q-btn
                type="submit"
                color="positive"
                icon="save"
                label="Registrar solicitud"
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
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRouter, onBeforeRouteLeave } from 'vue-router'
import { Notify, Dialog } from 'quasar'
import { useSolicitudesStore } from '../stores/useSolicitudesStore.js'
import { useDependenciasStore } from '../stores/useDependenciasStore.js'
import { useAuthStore } from '../stores/authStore.js'
import api from '../services/api'
import { ahoraColombia, esDiaHabil, reglasRangoFechas } from '../utils/rangoFechas.js'
import InventarioBienes from '../components/InventarioBienes.vue'
import {
  reglasSecop,
  normalizarSecop,
  reglasFechaContratoHasta,
  reglasTelefono as reglasTelefonoBase,
  limpiarTelefono,
  ponerTelefono,
} from '../utils/validaciones.js'
import { fechaISOColombia } from '../utils/fechas.js'

// Fecha del contrato: hasta hoy (hora de Colombia)
const hoyContrato = fechaISOColombia()
const reglasFechaContrato = reglasFechaContratoHasta(hoyContrato)
// En el calendario solo se pueden elegir días hasta hoy (q-date usa AAAA/MM/DD)
const opcionesFechaContrato = (dia) => dia <= hoyContrato.replace(/-/g, '/')
const popupContrato = ref(null)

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
  numeroSecop: '',
  fechaContrato: '',
  fechaInicio: '',
  fechaFin: '',
  supervisor: null,
  plantillaTipo: 'COMPLETA',
  adjunto: null,
  bienes: [],
})

const inventario = ref(null)

// Datos que escribió el contratista (los que se llenan solos desde su cuenta no cuentan). Al salir
// sin registrar se pide confirmación para no perderlos; después de registrar ya no se pregunta.
const registrada = ref(false)
const hayDatosSinGuardar = computed(() => {
  const f = form.value
  const bienEscrito = (f.bienes || []).some(
    (b) => String(b?.descripcion || '').trim() || String(b?.codigo_inventario || '').trim(),
  )
  const escrito =
    String(f.objeto || '').trim() ||
    f.numeroSecop ||
    f.fechaContrato ||
    f.fechaInicio ||
    f.fechaFin ||
    f.dependencia ||
    f.adjunto ||
    bienEscrito
  return !registrada.value && !!escrito
})

// Al cerrar sesión (a mano o por inactividad) no se pregunta: el cierre no se puede detener
let confirmacionSalida = null
onBeforeRouteLeave((to) => {
  if (!hayDatosSinGuardar.value || to.name === 'login') return true
  return new Promise((resolve) => {
    confirmacionSalida = Dialog.create({
      title: '¿Salir sin registrar?',
      message: 'La solicitud aún no se ha registrado. Si sale ahora se perderán los datos que escribió.',
      cancel: { label: 'Seguir editando', flat: true },
      ok: { label: 'Salir sin guardar', color: 'negative', flat: true },
      persistent: true,
    })
      .onOk(() => resolve(true))
      .onCancel(() => resolve(false))
  })
})
// Si la sesión se cierra con la pregunta abierta, la vista se desmonta: no dejar el diálogo encima
onBeforeUnmount(() => confirmacionSalida?.hide())

// Volver y Cancelar regresan a la vista de donde llegó (Solicitudes o el inicio)
function volver() {
  if (window.history.state?.back?.startsWith('/app')) router.back()
  else router.push({ name: 'solicitudes' })
}

// Los avisos de "falta un bien" solo aparecen después de intentar registrar
const intentoGuardar = ref(false)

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
const telefonoValido = (val) => /^\d{10}$/.test(limpiarTelefono(val))
const reglasTelefono = reglasTelefonoBase()

const {
  opcionesFechaInicio,
  opcionesFechaFin,
  hintFechaFin: textoHintFechaFin,
  reglasFechaInicio,
  reglasFechaFin,
} = reglasRangoFechas(
  () => form.value.fechaInicio,
  () => form.value.fechaFin,
)
const hintFechaFin = computed(textoHintFechaFin)

// El calendario se abre al tocar cualquier parte del campo (no solo el ícono), lo natural en celular
const popupInicio = ref(null)
const popupFin = ref(null)
function abrirCalendario(evento, popup) {
  if (evento.target?.closest?.('.q-field__append')) return
  popup?.show()
}

// Lunes a viernes no festivos de 8:00 a. m. a 6:00 p. m. (el servidor también lo valida)
const enHorarioOficina = () => {
  const ahora = ahoraColombia()
  const hora = ahora.getUTCHours()
  return esDiaHabil(ahora.toISOString().slice(0, 10)) && hora >= 8 && hora < 18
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
  // El teléfono no viene en la sesión: se toma de la cuenta del contratista si la tiene
  if (!form.value.telefono && auth.usuario?.id) {
    api
      .get(`/usuarios/${auth.usuario.id}`)
      .then(({ data }) => {
        const tel = (data?.usuario || data)?.telefono
        if (tel && !form.value.telefono) form.value.telefono = tel
      })
      .catch(() => {})
  }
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
  const telefono = limpiarTelefono(form.value.telefono)

  if (!telefonoValido(telefono)) {
    Notify.create({
      type: 'warning',
      message: 'El teléfono de contacto debe tener 10 dígitos (solo números, sin el indicativo +57).',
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
  intentoGuardar.value = true
  // Si dejó un bien escrito sin pulsar "Agregar bien", se agrega al registrar
  if (inventario.value && !inventario.value.confirmarPendiente()) {
    Notify.create({
      type: 'warning',
      message:
        inventario.value.mensaje ||
        'Complete el bien que está escribiendo (descripción, código y cantidad) o bórrelo.',
    })
    return
  }
  if (!form.value.bienes.length) {
    Notify.create({ type: 'warning', message: 'Agregue al menos un bien al inventario.' })
    return
  }

  cargando.value = true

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
      cantidad: b.cantidad || 1,
      estado_bien: b.estado_bien || 'Bueno',
    })),
    objeto_contractual: form.value.objeto || '',
    numero_secop: normalizarSecop(form.value.numeroSecop),
    fecha_contrato: form.value.fechaContrato || null,
    fecha_inicio: form.value.fechaInicio || null,
    fecha_fin: form.value.fechaFin || null,
    // Datos del formato GCCON-F-088 que elige el contratista (PUT /:id/formato). La cédula y el
    // nombre los pone el servidor desde su cuenta; la ciudad (San Gil por defecto), la clasificación
    // y la causal se cambian en "Editar Formato" del certificado.
    causalTerminacion: 'LIQUIDACION_MUTUO_ACUERDO',
    clasificacion: 'Publica',
    plantillaTipo: form.value.plantillaTipo || 'COMPLETA',
    supervisor: supId || null,
  }

  try {
    const contratoId = await store.agregarSolicitud(nuevaSolicitud)
    registrada.value = true

    // Subir el adjunto PDF (máx. 3 MB) al contrato recién creado (RF-06 / T13)
    let certificadoSubido = false
    if (contratoId && form.value.adjunto) {
      try {
        if (form.value.adjunto.size > 3 * 1024 * 1024) {
          Notify.create({
            type: 'warning',
            message: 'El adjunto supera 3 MB. No se subió; la solicitud sí quedó registrada.',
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
          'La solicitud quedó en Borrador. Podrá enviarla a su supervisor en horario de oficina: lunes a viernes no festivos, de 8:00 a. m. a 6:00 p. m.',
        position: 'top-right',
        timeout: 8000,
      })
      router.push({ name: 'solicitudes' })
    } else if (contratoId && !certificadoSubido) {
      Notify.create({
        type: 'info',
        message: 'Ahora adjunte el certificado de Mi Inventario para poder enviarla a su supervisor.',
        position: 'top-right',
        timeout: 6000,
      })
      // Abre de una vez el diálogo para adjuntarlo
      router.push({ name: 'solicitudes', state: { adjuntar: contratoId } })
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
            Notify.create({
              type: 'positive',
              message: r?.mensaje || 'Solicitud enviada.',
              position: 'top-right',
            })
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
      message:
        err.response?.data?.mensaje || 'Error al registrar la solicitud: ' + (err.message || ''),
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
