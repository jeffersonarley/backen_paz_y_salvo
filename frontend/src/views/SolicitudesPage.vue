<template>
  <q-page class="q-pa-lg">
    <!-- Encabezado -->
    <div class="row items-center justify-between q-mb-lg">
      <div>
        <div class="text-h4 text-primary text-weight-bold">Solicitudes</div>
        <div class="text-subtitle2 text-grey-7">Gestión de formatos GCCON-F-088</div>
      </div>

      <q-btn
        v-if="esContratista"
        color="positive"
        icon="add"
        label="Nueva Solicitud"
        unelevated
        @click="router.push({ name: 'nueva-solicitud' })"
      />
    </div>

    <!-- Filtro de Búsqueda -->
    <div class="row q-mb-md">
      <q-input
        v-model="filtro"
        outlined
        dense
        clearable
        style="width: 320px"
        placeholder="Buscar solicitud, contrato, contratista..."
      >
        <template #prepend>
          <q-icon name="search" />
        </template>
      </q-input>
    </div>

    <!-- Tabla de Solicitudes -->
    <q-table
      :title="
        esContratista
          ? 'Mis Solicitudes de Paz y Salvo'
          : esSupervisor
            ? 'Solicitudes bajo mi Supervisión'
            : esResponsableArea
              ? 'Solicitudes en Evaluación / Firma de Dependencias'
              : esAdmin
                ? 'Todas las Solicitudes (Administración)'
                : 'Listado de Solicitudes Paz y Salvo'
      "
      :rows="rows"
      :columns="columns"
      :filter="filtro"
      :filter-method="metodoFiltro"
      row-key="id"
      flat
      bordered
      :loading="store.cargando"
      :rows-per-page-options="[10, 25, 50, 0]"
      v-model:pagination="paginationTable"
      no-data-label="No hay solicitudes registradas"
      no-results-label="No se encontraron coincidencias"
    >
      <!-- Celda Número de Solicitud con badge si es recién creada -->
      <template #body-cell-numeroSolicitud="props">
        <q-td :props="props">
          <div class="row items-center no-wrap">
            <span class="text-weight-bold">{{ props.value }}</span>
            <q-badge
              v-if="esRecienCreada(props.row)"
              color="teal-7"
              text-color="white"
              label="Nueva"
              class="q-ml-xs text-caption text-weight-bold"
            />
          </div>
        </q-td>
      </template>

      <!-- Badge de Estado -->
      <template #body-cell-estado="props">
        <q-td :props="props" class="text-center">
          <div class="column items-center q-gutter-xs">
            <q-badge :color="colorEstado(props.row.estado)" class="q-pa-xs text-weight-bold">
              {{ etiquetaEstado(props.row.estado) }}
            </q-badge>

            <!-- Devuelta por el supervisor: vuelve a Borrador con su observación -->
            <q-chip
              v-if="props.row.estado === 'Borrador' && props.row.observaciones_supervisor"
              dense
              size="xs"
              color="orange-1"
              text-color="orange-10"
              icon="undo"
              class="q-ma-none text-weight-medium"
            >
              Devuelta por el supervisor
              <q-tooltip class="bg-grey-9 text-caption" max-width="320px">
                {{ props.row.observaciones_supervisor }}
              </q-tooltip>
            </q-chip>

            <!-- Si está Rechazado / Con Novedad -->
            <template v-if="props.row.estado === 'Rechazado'">
              <!-- Si hay 1 sola área con novedad: píldora pequeña y elegante -->
              <q-chip
                v-if="obtenerNovedadesFila(props.row).length <= 1"
                dense
                size="xs"
                color="red-1"
                text-color="negative"
                icon="warning"
                class="cursor-pointer q-ma-none text-weight-medium"
                clickable
                @click.stop="abrirModalNovedades(props.row)"
              >
                {{
                  obtenerNovedadesFila(props.row)[0]?.dependencia ||
                  props.row.dependencia ||
                  '1 Novedad'
                }}
                <q-tooltip class="bg-grey-9 text-caption">
                  {{
                    obtenerNovedadesFila(props.row)[0]?.motivo ||
                    props.row.observacionRechazo ||
                    'Clic para ver detalle de la novedad'
                  }}
                </q-tooltip>
              </q-chip>

              <!-- Si hay 2 o más áreas: se resume limpiamente sin amontonar la tabla -->
              <q-chip
                v-else
                dense
                size="xs"
                color="red-2"
                text-color="negative"
                icon="report_problem"
                class="cursor-pointer q-ma-none text-weight-bold"
                clickable
                @click.stop="abrirModalNovedades(props.row)"
              >
                {{ obtenerNovedadesFila(props.row).length }} áreas pendientes
                <q-tooltip class="bg-grey-9 text-caption">
                  <div class="text-weight-bold text-negative q-mb-xs">
                    Áreas con novedades pendientes:
                  </div>
                  <div v-for="(nov, i) in obtenerNovedadesFila(props.row)" :key="i">
                    • <strong>{{ nov.dependencia }}:</strong> {{ nov.motivo }}
                  </div>
                  <div class="text-caption text-italic q-mt-xs text-amber-3">
                    Clic para abrir detalle
                  </div>
                </q-tooltip>
              </q-chip>
            </template>
          </div>
        </q-td>
      </template>

      <!-- Columna de Acciones -->
      <template #body-cell-acciones="props">
        <q-td :props="props" class="q-gutter-xs text-center">
          <q-btn
            v-if="puedeFirmar"
            flat
            round
            dense
            :color="props.row.estado === 'Rechazado' ? 'grey-6' : 'positive'"
            :icon="props.row.estado === 'Rechazado' ? 'block' : 'draw'"
            @click="irAFirmar(props.row)"
          >
            <q-tooltip>{{
              props.row.estado === 'Rechazado'
                ? 'Firma bloqueada: Solicitud rechazada por novedades'
                : 'Firmar / Pegar Firma'
            }}</q-tooltip>
          </q-btn>

          <q-btn
            flat
            round
            dense
            color="red-7"
            icon="picture_as_pdf"
            @click="verCertificado(props.row)"
          >
            <q-tooltip>Ver Certificado PDF</q-tooltip>
          </q-btn>

          <q-btn
            v-if="esContratista && ESTADOS_EDITABLES.includes(props.row.estado)"
            flat
            round
            dense
            color="primary"
            icon="edit"
            @click="editarSolicitud(props.row)"
          >
            <q-tooltip>Editar (en Borrador o tras un rechazo)</q-tooltip>
          </q-btn>
          <q-btn
            v-if="esContratista && ESTADOS_EDITABLES.includes(props.row.estado)"
            flat
            round
            dense
            :color="props.row.tieneCertificado ? 'teal' : 'orange-8'"
            icon="inventory_2"
            @click="abrirCertificado(props.row)"
          >
            <q-tooltip>{{
              props.row.tieneCertificado
                ? 'Certificado de Mi Inventario adjunto (clic para reemplazarlo)'
                : 'Falta el certificado de Mi Inventario: adjúntelo antes de enviar'
            }}</q-tooltip>
          </q-btn>
          <q-btn
            v-else-if="props.row.tieneCertificado"
            flat
            round
            dense
            color="teal"
            icon="inventory_2"
            @click="verCertificadoInventario(props.row)"
          >
            <q-tooltip>Ver certificado de Mi Inventario</q-tooltip>
          </q-btn>
          <q-btn
            v-if="esContratista && ESTADOS_EDITABLES.includes(props.row.estado)"
            flat
            round
            dense
            color="positive"
            icon="send"
            :loading="enviandoId === props.row._id"
            @click="enviarSolicitud(props.row)"
          >
            <q-tooltip>Enviar a revisión del supervisor</q-tooltip>
          </q-btn>

          <!-- Evaluación del Supervisor (manual 5.1) -->
          <q-btn
            v-if="esMiContrato(props.row) && ESTADOS_EVALUABLES.includes(props.row.estado)"
            flat
            round
            dense
            color="positive"
            icon="task_alt"
            :loading="evaluandoId === props.row._id"
            @click="aprobarSolicitud(props.row)"
          >
            <q-tooltip>Aprobar y enviar a firma de las dependencias</q-tooltip>
          </q-btn>
          <q-btn
            v-if="esMiContrato(props.row) && ESTADOS_DEVOLVIBLES.includes(props.row.estado)"
            flat
            round
            dense
            color="negative"
            icon="undo"
            :loading="evaluandoId === props.row._id"
            @click="devolverSolicitud(props.row)"
          >
            <q-tooltip>Devolver al contratista con observación (vuelve a Borrador)</q-tooltip>
          </q-btn>
        </q-td>
      </template>
    </q-table>

    <!-- Diálogo Formulario -->
    <q-dialog v-model="dialogo" persistent>
      <q-card style="min-width: 550px; max-width: 90vw">
        <q-card-section class="row items-center justify-between">
          <div class="text-h6 text-primary text-weight-bold">
            {{ editando ? 'Editar Solicitud' : 'Nueva Solicitud' }}
          </div>
          <q-btn icon="close" flat round dense v-close-popup @click="cancelar" />
        </q-card-section>

        <q-separator />

        <q-form ref="formRef" @submit.prevent="guardarSolicitud">
          <q-card-section class="q-gutter-y-sm">
            <!-- Número de Solicitud (Consecutivo automático institucional) -->
            <q-input
              outlined
              dense
              v-model="solicitud.numeroSolicitud"
              label="Número de Radicado / Solicitud *"
              readonly
              hint="Radicado oficial generado automáticamente por el sistema"
              :rules="[(val) => !!val || 'El número de solicitud es obligatorio']"
            >
              <template #prepend>
                <q-icon name="tag" color="grey-7" />
              </template>
            </q-input>

            <!-- Contratista (Selección del catálogo de contratistas supervisados) -->
            <q-select
              outlined
              dense
              v-model="solicitud.contratista"
              label="Contratista *"
              :options="opcionesContratistas"
              option-label="etiqueta"
              option-value="nombre"
              emit-value
              map-options
              use-input
              fill-input
              hide-selected
              input-debounce="0"
              new-value-mode="add-unique"
              @update:model-value="onSeleccionarContratista"
              :rules="[(val) => !!val || 'El nombre del contratista es obligatorio']"
              hint="Seleccione un contratista registrado o ingrese uno nuevo"
            >
              <template #prepend>
                <q-icon name="person" color="primary" />
              </template>
            </q-select>

            <div class="row q-col-gutter-sm">
              <div class="col-12 col-sm-6">
                <!-- Identificación del Contratista -->
                <q-input
                  outlined
                  dense
                  v-model="solicitud.identificacion"
                  label="Identificación / Cédula *"
                  hint="Cédula requerida para GCCON-F-088"
                  :rules="[(val) => !!val || 'La identificación es obligatoria']"
                >
                  <template #prepend>
                    <q-icon name="badge" color="primary" />
                  </template>
                </q-input>
              </div>
              <div class="col-12 col-sm-6">
                <!-- Número de Contrato (Varía por año/vigencia) -->
                <q-input
                  outlined
                  dense
                  v-model="solicitud.numeroContrato"
                  label="Número de Contrato (por año) *"
                  :rules="[
                    (val) => !!val || 'El número de contrato es obligatorio',
                    (val) => validarNumeroContratoUnico(val),
                  ]"
                  @update:model-value="alCambiarNumeroContrato"
                  hint="Ej. CNT-2026-056 (cada contrato debe ser único)"
                >
                  <template #prepend>
                    <q-icon name="description" color="primary" />
                  </template>
                </q-input>
              </div>
            </div>

            <!-- Dependencia -->
            <q-select
              outlined
              dense
              v-model="solicitud.dependencia"
              label="Dependencia *"
              :options="opcionesDependencias"
              option-label="nombre"
              option-value="nombre"
              emit-value
              map-options
              use-input
              fill-input
              hide-selected
              input-debounce="0"
              new-value-mode="add-unique"
              @update:model-value="onSeleccionarDependencia"
              :rules="[(val) => !!val || 'La dependencia es obligatoria']"
              hint="Área institucional que validará bienes y paz y salvo"
            >
              <template #prepend>
                <q-icon name="business" color="primary" />
              </template>
            </q-select>

            <!-- Responsable de Área -->
            <q-input
              outlined
              dense
              v-model="solicitud.responsable"
              label="Responsable de Área Asignado *"
              :rules="[(val) => !!val || 'El responsable es obligatorio']"
              hint="Funcionario al que va dirigida la solicitud para firma"
            >
              <template #prepend>
                <q-icon name="badge" color="primary" />
              </template>
            </q-input>

            <q-input
              outlined
              dense
              type="date"
              v-model="solicitud.fecha"
              label="Fecha *"
              stack-label
              :rules="[(val) => !!val || 'La fecha es obligatoria']"
            />
          </q-card-section>

          <q-card-actions align="right" class="q-pa-md">
            <q-btn flat label="Cancelar" color="grey-8" @click="cancelar" />
            <q-btn unelevated type="submit" color="positive" label="Guardar" />
          </q-card-actions>
        </q-form>
      </q-card>
    </q-dialog>

    <!-- Diálogo Detalle de Novedades por Dependencia (Multi-Área) -->
    <q-dialog v-model="dialogoNovedades">
      <q-card style="min-width: 480px; max-width: 95vw" class="rounded-borders">
        <q-card-section class="row items-center bg-red-1 text-negative q-py-sm">
          <q-avatar
            icon="report_problem"
            color="negative"
            text-color="white"
            size="md"
            class="q-mr-sm"
          />
          <div>
            <div class="text-subtitle1 text-weight-bold">
              Novedades Reportadas por Dependencia ({{ novedadesSeleccionadas.length }})
            </div>
            <div class="text-caption text-grey-8">
              {{
                solicitudSeleccionadaNovedad?.numeroSolicitud ||
                solicitudSeleccionadaNovedad?.numeroContrato
              }}
              — {{ solicitudSeleccionadaNovedad?.contratista }}
            </div>
          </div>
          <q-space />
          <q-btn icon="close" flat round dense v-close-popup />
        </q-card-section>

        <q-card-section class="q-pa-md">
          <q-banner rounded dense class="bg-amber-1 text-brown-9 q-mb-md border-amber">
            <template #avatar>
              <q-icon name="info" color="warning" />
            </template>
            <div class="text-caption">
              <strong>Procedimiento de Subsanación:</strong> El contratista solo debe acudir a las
              dependencias relacionadas a continuación para subsanar los requerimientos. Las
              aprobaciones y firmas de las demás áreas permanecen intactas y válidas.
            </div>
          </q-banner>

          <q-list bordered separator class="rounded-borders">
            <q-item v-for="(nov, idx) in novedadesSeleccionadas" :key="idx" class="q-py-md">
              <q-item-section avatar top>
                <q-avatar color="red-1" text-color="negative" icon="apartment" />
              </q-item-section>
              <q-item-section>
                <div class="row items-center justify-between">
                  <span class="text-subtitle2 text-weight-bold text-dark">{{
                    nov.dependencia
                  }}</span>
                  <q-badge color="negative" class="text-weight-bold q-px-xs"
                    >Pendiente de Subsanar</q-badge
                  >
                </div>
                <div class="text-body2 text-grey-9 q-mt-xs">
                  <strong>Novedad / Observación:</strong> {{ nov.motivo }}
                </div>
                <div v-if="nov.responsable" class="text-caption text-grey-7 q-mt-xs">
                  Responsable a cargo: {{ nov.responsable }}
                </div>
              </q-item-section>
            </q-item>
          </q-list>
        </q-card-section>

        <q-card-actions align="right" class="q-pa-md bg-grey-1">
          <q-btn flat label="Cerrar" color="grey-8" v-close-popup />
          <q-btn
            unelevated
            color="primary"
            icon="picture_as_pdf"
            label="Ver Certificado GCCON-F-088"
            @click="verCertificado(solicitudSeleccionadaNovedad)"
            v-close-popup
          />
        </q-card-actions>
      </q-card>
    </q-dialog>
    <!-- Aprobación del supervisor: firma la fila 14 del formato -->
    <q-dialog v-model="dialogoAprobar" persistent>
      <q-card style="width: 640px; max-width: 95vw">
        <q-card-section>
          <div class="text-h6 text-weight-bold text-primary">Aprobar y firmar</div>
          <div class="text-body2 text-grey-8">
            Contrato {{ filaAprobar?.numeroContrato }} · {{ filaAprobar?.contratista }}. Su firma queda en la
            fila 14 del formato (Supervisor del contrato) y se abren las firmas de las dependencias.
          </div>
        </q-card-section>
        <q-card-section class="q-pt-none">
          <FirmaCanvas ref="canvasAprobarRef" />
        </q-card-section>
        <q-card-actions align="right" class="q-pa-md">
          <q-btn flat label="Cancelar" color="grey-8" v-close-popup />
          <q-btn
            unelevated
            color="positive"
            icon="task_alt"
            label="Firmar y aprobar"
            :loading="evaluandoId === filaAprobar?._id"
            @click="confirmarAprobacion"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <!-- Certificado de Mi Inventario (fila ALMACÉN E INVENTARIOS) -->
    <q-dialog v-model="dialogoCertificado">
      <q-card style="width: 560px; max-width: 95vw">
        <q-card-section>
          <div class="text-h6 text-weight-bold text-primary">Certificado de Mi Inventario</div>
          <div class="text-caption text-grey-7">Contrato {{ filaCertificado?.numeroContrato }}</div>
        </q-card-section>
        <q-card-section class="q-pt-none">
          <ol class="q-pl-md q-my-none text-body2">
            <li>Ingrese a Mi Inventario del SENA con el botón de abajo.</li>
            <li>Escriba su número de documento y genere el certificado de inventario.</li>
            <li>Descárguelo en PDF y adjúntelo aquí. Debe mostrar que no tiene elementos a su cargo.</li>
          </ol>
          <q-btn
            outline
            no-caps
            color="primary"
            icon="open_in_new"
            label="Abrir Mi Inventario (miinventario.sena.edu.co)"
            class="q-mt-md full-width"
            href="https://miinventario.sena.edu.co/Inicio.aspx"
            target="_blank"
            rel="noopener noreferrer"
          />
          <q-file
            v-model="archivoCertificado"
            outlined
            dense
            accept=".pdf,application/pdf"
            max-file-size="5242880"
            label="Certificado en PDF (máx. 5 MB)"
            class="q-mt-md"
            @rejected="$q.notify({ type: 'warning', message: 'Solo se acepta un PDF de máximo 5 MB.' })"
          >
            <template #prepend><q-icon name="picture_as_pdf" /></template>
          </q-file>
          <div v-if="filaCertificado?.tieneCertificado" class="text-caption text-teal q-mt-sm">
            Ya hay un certificado adjunto. Si sube otro, lo reemplaza.
            <a href="#" @click.prevent="verCertificadoInventario(filaCertificado)">Ver el actual</a>
          </div>
        </q-card-section>
        <q-card-actions align="right" class="q-pa-md">
          <q-btn flat label="Cerrar" color="grey-8" v-close-popup />
          <q-btn
            unelevated
            color="primary"
            icon="upload"
            label="Adjuntar"
            :disable="!archivoCertificado"
            :loading="subiendoCertificado"
            @click="guardarCertificado"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useQuasar } from 'quasar'
import { useRouter } from 'vue-router'
import { useSolicitudesStore } from '../stores/useSolicitudesStore.js'
import { useContratistasStore } from '../stores/useContratistasStore.js'
import { useDependenciasStore } from '../stores/useDependenciasStore.js'
import { useAuthStore } from '../stores/authStore.js'
import { etiquetaEstado, colorEstado } from '../utils/estados'
import FirmaCanvas from '../components/FirmaCanvas.vue'

const $q = useQuasar()
const router = useRouter()
const store = useSolicitudesStore()
const contratistasStore = useContratistasStore()
const dependenciasStore = useDependenciasStore()
const auth = useAuthStore()

onMounted(async () => {
  if (store.cargarSolicitudes) {
    store.cargarSolicitudes()
  }
  if (contratistasStore.cargarContratistas) {
    await contratistasStore.cargarContratistas()
  }
  if (dependenciasStore.cargarDependencias) {
    await dependenciasStore.cargarDependencias()
  }
})

const opcionesContratistas = computed(() => {
  return (contratistasStore.contratistas || []).map((c) => ({
    nombre: c.nombre,
    numeroContrato: c.numeroContrato || '',
    etiqueta: `${c.nombre} (${c.numeroContrato || 'Sin contrato'})`,
  }))
})

function onSeleccionarContratista(val) {
  if (!val) return
  const nombreContratista = typeof val === 'object' ? val.nombre : val
  solicitud.value.contratista = nombreContratista

  const encontrado = (contratistasStore.contratistas || []).find(
    (c) => c.nombre.toLowerCase().trim() === String(nombreContratista).toLowerCase().trim(),
  )
  if (encontrado) {
    if (encontrado.documento) {
      solicitud.value.documentoContratista = encontrado.documento
      solicitud.value.identificacion = encontrado.documento
    }
    if (encontrado.numeroContrato) {
      solicitud.value.numeroContrato = editando.value
        ? encontrado.numeroContrato
        : obtenerSiguienteNumeroContrato(encontrado.numeroContrato)
      if (!editando.value) {
        solicitud.value.numeroSolicitud = `SOL-${String(solicitud.value.numeroContrato).replace(/\D/g, '').slice(-4).padStart(4, '0')}`
      }
    }
    // Si no es un supervisor imponiendo su área, cargar la dependencia y supervisor por defecto del contratista
    if (auth.rolUsuario !== 'SUPERVISOR') {
      if (encontrado.dependencia) {
        solicitud.value.dependencia = encontrado.dependencia
      }
      if (encontrado.supervisor) {
        solicitud.value.responsable = encontrado.supervisor
      }
    }
  } else if (typeof val === 'object' && val.numeroContrato) {
    solicitud.value.numeroContrato = editando.value
      ? val.numeroContrato
      : obtenerSiguienteNumeroContrato(val.numeroContrato)
    if (!editando.value) {
      solicitud.value.numeroSolicitud = `SOL-${String(solicitud.value.numeroContrato).replace(/\D/g, '').slice(-4).padStart(4, '0')}`
    }
  }
}

const opcionesDependencias = computed(() => {
  return (dependenciasStore.dependencias || [])
    .filter((d) => d.estado !== 'Inactiva')
    .map((d) => ({
      nombre: d.nombre,
      responsable: d.responsable,
      correo: d.correo,
    }))
})

function onSeleccionarDependencia(val) {
  if (!val) return
  if (typeof val === 'object') {
    solicitud.value.dependencia = val.nombre
    if (val.responsable) {
      solicitud.value.responsable = val.responsable
    }
  } else if (typeof val === 'string') {
    solicitud.value.dependencia = val
    const encontrada = dependenciasStore.dependencias.find(
      (d) => d.nombre.toLowerCase().trim() === val.toLowerCase().trim(),
    )
    if (encontrada?.responsable) {
      solicitud.value.responsable = encontrada.responsable
    }
  }
}

const puedeFirmar = computed(() => auth.tienePermiso(['RESPONSABLE_AREA']))

const esContratista = computed(() => auth.tienePermiso(['CONTRATISTA']))
const esSupervisor = computed(() => auth.tienePermiso(['SUPERVISOR']))
// El Supervisor también ve solicitudes de otros supervisores donde firma por una dependencia:
// aprobar o devolver solo aplica a las que él supervisa, o a las del coordinador al que apoya
// en la supervisión (puedeSupervisar lo calcula el servidor)
const esMiContrato = (fila) =>
  fila?.puedeSupervisar === true ||
  (esSupervisor.value &&
    String(fila?.supervisor_id?._id || fila?.supervisor_id || '') ===
      String(auth.usuario?.id || auth.usuario?._id || ''))
const esResponsableArea = computed(() => auth.tienePermiso(['RESPONSABLE_AREA']))
const esAdmin = computed(() => auth.tienePermiso(['ADMINISTRADOR']))

function normalizarTexto(txt) {
  return (txt || '')
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

const formRef = ref(null)
const filtro = ref('')
const dialogo = ref(false)
const paginationTable = ref({
  page: 1,
  rowsPerPage: 25,
  sortBy: null,
  descending: false,
})

function esRecienCreada(row) {
  if (!row) return false
  if (row.recienCreada) return true
  try {
    const con = normalizarTexto(row.numeroContrato || row.contrato)
    const sol = normalizarTexto(row.numeroSolicitud || row.solicitud)
    const id = normalizarTexto(row._id || row.id)
    const creadas = JSON.parse(sessionStorage.getItem('solicitudes_creadas_sesion') || '[]')
    return creadas.some((c) => {
      const nc = normalizarTexto(c)
      return nc && (nc === con || nc === sol || nc === id)
    })
  } catch {
    return false
  }
}

function ordenarPorMasReciente(lista) {
  let creadasOrden = []
  try {
    creadasOrden = JSON.parse(sessionStorage.getItem('solicitudes_creadas_orden') || '[]')
  } catch {
    creadasOrden = []
  }

  const mapaTs = new Map()
  creadasOrden.forEach((item, index) => {
    const c = typeof item === 'string' ? item : item?.clave
    const t = typeof item === 'object' && item?.ts ? item.ts : Date.now() - index * 1000
    if (c) mapaTs.set(normalizarTexto(c), t)
  })

  return [...lista].sort((a, b) => {
    const aCon = normalizarTexto(a.numeroContrato || a.contrato)
    const aSol = normalizarTexto(a.numeroSolicitud || a.solicitud)
    const aId = normalizarTexto(a._id || a.id)

    const bCon = normalizarTexto(b.numeroContrato || b.contrato)
    const bSol = normalizarTexto(b.numeroSolicitud || b.solicitud)
    const bId = normalizarTexto(b._id || b.id)

    const aRecienteTs =
      (a.recienCreada && a.timestampCreacion) ||
      mapaTs.get(aCon) ||
      mapaTs.get(aSol) ||
      mapaTs.get(aId) ||
      (esRecienCreada(a) ? 1 : 0)

    const bRecienteTs =
      (b.recienCreada && b.timestampCreacion) ||
      mapaTs.get(bCon) ||
      mapaTs.get(bSol) ||
      mapaTs.get(bId) ||
      (esRecienCreada(b) ? 1 : 0)

    // Si uno fue recién creado en sesión y el otro no:
    if (aRecienteTs && !bRecienteTs) return -1
    if (!aRecienteTs && bRecienteTs) return 1
    if (aRecienteTs && bRecienteTs && aRecienteTs !== bRecienteTs) {
      return bRecienteTs - aRecienteTs
    }

    // Ordenar por fecha o createdAt más reciente
    const fA = new Date(a.createdAt || a.fechaSolicitud || a.fecha || 0).getTime()
    const fB = new Date(b.createdAt || b.fechaSolicitud || b.fecha || 0).getTime()
    if (fB !== fA) return fB - fA

    return 0
  })
}

const editando = ref(false)
const codigoEditar = ref(null)
const dialogoNovedades = ref(false)
const solicitudSeleccionadaNovedad = ref(null)
const novedadesSeleccionadas = ref([])

function obtenerNovedadesFila(fila) {
  if (!fila) return []
  if (Array.isArray(fila.novedades) && fila.novedades.length > 0) {
    return fila.novedades
  }
  if (Array.isArray(fila.firmas)) {
    const rechazadas = fila.firmas.filter((f) => f.estado === 'Rechazado' || f.rechazada)
    if (rechazadas.length > 0) {
      return rechazadas.map((f) => ({
        dependencia: f.dependenciaNombre || f.dependencia || 'Área',
        motivo:
          f.observacion ||
          f.motivo ||
          fila.observacionRechazo ||
          'Requerimiento pendiente de entrega',
        responsable: f.responsable || '',
      }))
    }
  }
  if (Array.isArray(fila.dependenciasRechazo) && fila.dependenciasRechazo.length > 0) {
    return fila.dependenciasRechazo.map((d) =>
      typeof d === 'string'
        ? {
            dependencia: d,
            motivo: fila.observacionRechazo || 'Requerimiento pendiente de entrega',
            responsable: '',
          }
        : d,
    )
  }
  if (fila.dependenciaRechazo || (fila.estado === 'Rechazado' && fila.observacionRechazo)) {
    return [
      {
        dependencia: fila.dependenciaRechazo || fila.dependencia || 'Área Evaluadora',
        motivo:
          fila.observacionRechazo ||
          fila.observaciones_supervisor ||
          'Requerimiento o bienes pendientes de entrega',
        responsable: fila.responsable || '',
      },
    ]
  }
  return []
}

function abrirModalNovedades(fila) {
  solicitudSeleccionadaNovedad.value = fila
  novedadesSeleccionadas.value = obtenerNovedadesFila(fila)
  dialogoNovedades.value = true
}

const rows = computed(() => {
  const lista = store.solicitudes || []
  if (!auth.usuario) return ordenarPorMasReciente(lista)

  const rol = (auth.rolUsuario || '').toUpperCase()

  // 1. Si es CONTRATISTA: Solo debe ver sus propias solicitudes
  if (rol === 'CONTRATISTA') {
    const u = auth.usuario
    const miNombre = normalizarTexto(u.nombre || u.nombre_completo)
    const miDocumento = String(u.documento || u.identificacion || '').trim()
    const miCorreo = normalizarTexto(u.correo || u.correo_institucional)
    const miContrato = normalizarTexto(u.numeroContrato || u.contrato)
    const miId = String(u.id || u._id || '').trim()

    let creadasSesion = []
    try {
      const claveUser = String(u.id || u._id || u.correo || 'default').trim()
      creadasSesion = JSON.parse(sessionStorage.getItem(`solicitudes_creadas_${claveUser}`) || '[]')
    } catch {
      creadasSesion = []
    }
    const setCreadas = new Set(creadasSesion.map((x) => normalizarTexto(x)))

    const filtradas = lista.filter((s) => {
      const con = normalizarTexto(s.numeroContrato || s.contrato)
      const sol = normalizarTexto(s.numeroSolicitud || s.solicitud)
      const id = normalizarTexto(s._id || s.id)
      const nom = normalizarTexto(s.contratista || s.nombreContratista || s.nombre_contratista)
      const doc = String(s.documentoContratista || s.identificacion || s.documento || '').trim()
      const cor = normalizarTexto(s.correo || s.correoContratista)
      const conId = String(s.contratista_id || s.usuario_id || s.usuario?._id || s.usuario || s.creadoPorUsuario || '').trim()

      // Si fue creada por este mismo contratista en esta sesión:
      if (setCreadas.has(con) || setCreadas.has(sol) || setCreadas.has(id)) {
        return true
      }

      // Si pertenece a este contratista:
      if (miDocumento && doc && miDocumento === doc) return true
      if (miId && conId && miId === conId) return true
      if (miCorreo && cor && miCorreo === cor) return true
      if (miContrato && con && (miContrato === con || con.includes(miContrato))) return true
      if (miNombre && nom && (nom.includes(miNombre) || miNombre.includes(nom))) return true

      return false
    })
    return ordenarPorMasReciente(filtradas)
  }

  // 2. Si es SUPERVISOR: Solo debe ver las solicitudes asignadas a su supervisión
  if (rol === 'SUPERVISOR') {
    const u = auth.usuario
    const miNombre = normalizarTexto(u.nombre || u.nombre_completo)
    const miCorreo = normalizarTexto(u.correo || u.correo_institucional)
    const miId = String(u.id || u._id || '').trim()

    const filtradas = lista.filter((s) => {
      // Las suyas y las del coordinador al que apoya (el servidor ya filtró)
      if (s.puedeSupervisar) return true
      const resp = normalizarTexto(s.responsable || s.supervisor)
      const supId = String(s.supervisor_id || s.supervisor?._id || '').trim()
      const cor = normalizarTexto(s.correoSupervisor || s.correo_supervisor)

      // Coincidencia directa por nombre, correo o ID de supervisor
      if (miNombre && resp && (resp.includes(miNombre) || miNombre.includes(resp))) return true
      if (miCorreo && cor && miCorreo === cor) return true
      if (miId && supId && miId === supId) return true

      // Coincidencia a través de los contratistas asignados a este supervisor
      const nomCont = normalizarTexto(s.contratista || s.nombreContratista || s.nombre_contratista)
      const matchCont = (contratistasStore.contratistas || []).find((c) => {
        const nc = normalizarTexto(c.nombre)
        return nc && (nc.includes(nomCont) || nomCont.includes(nc))
      })
      if (matchCont?.supervisor) {
        const supDeCont = normalizarTexto(matchCont.supervisor)
        if (miNombre && supDeCont && (supDeCont.includes(miNombre) || miNombre.includes(supDeCont))) {
          return true
        }
      }

      return false
    })
    return ordenarPorMasReciente(filtradas)
  }

  // 3. Si es RESPONSABLE_AREA: ve solicitudes de su área / pendientes de firma
  if (rol === 'RESPONSABLE_AREA') {
    const u = auth.usuario
    const miDep = normalizarTexto(u.dependencia)
    if (miDep) {
      const filtradas = lista.filter((s) => {
        // Las del coordinador al que apoya en la supervisión
        if (s.puedeSupervisar) return true
        const dep = normalizarTexto(s.dependencia)
        if (dep && (dep.includes(miDep) || miDep.includes(dep))) return true
        if (Array.isArray(s.firmas)) {
          return s.firmas.some((f) => {
            const nomF = normalizarTexto(f.dependenciaNombre || f.dependencia)
            return nomF && (nomF.includes(miDep) || miDep.includes(nomF))
          })
        }
        return false
      })
      if (filtradas.length > 0) return ordenarPorMasReciente(filtradas)
    }
    return ordenarPorMasReciente(lista)
  }

  // 4. Si es ADMINISTRADOR: ve todas las solicitudes
  return ordenarPorMasReciente(lista)
})

const solicitud = ref({
  numeroSolicitud: '',
  numeroContrato: '',
  contratista: '',
  identificacion: '',
  documentoContratista: '',
  dependencia: '',
  responsable: '',
  fecha: new Date().toISOString().substring(0, 10),
  estado: 'En revisión',
  observacionRechazo: '',
})

const columns = [
  {
    name: 'numeroSolicitud',
    label: 'Solicitud',
    field: (row) => row.numeroSolicitud || row.solicitud || row.codigo || row.id || 'N/A',
    align: 'left',
    sortable: true,
  },
  {
    name: 'numeroContrato',
    label: 'Contrato',
    field: (row) => row.numeroContrato || row.contrato || row.numero_contrato || 'N/A',
    align: 'left',
    sortable: true,
  },
  {
    name: 'contratista',
    label: 'Contratista',
    field: (row) =>
      row.contratista ||
      row.nombreContratista ||
      row.nombre_contratista ||
      row.usuario?.nombre_completo ||
      row.usuario?.nombre ||
      'Contratista',
    align: 'left',
    sortable: true,
  },
  {
    name: 'dependencia',
    label: 'Dependencia',
    field: (row) =>
      row.dependencia?.nombre_dependencia ||
      row.dependencia ||
      row.nombreDependencia ||
      'Gestión Tecnológica',
    align: 'left',
    sortable: true,
  },
  {
    name: 'estado',
    label: 'Estado',
    field: (row) => etiquetaEstado(row.estado),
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

function metodoFiltro(filas, termino) {
  const t = (termino || '').toLowerCase().trim()
  if (!t) return filas
  return filas.filter((r) => {
    const texto = [
      r.numeroSolicitud,
      r.solicitud,
      r.codigo,
      r.id,
      r.numeroContrato,
      r.contrato,
      r.contratista,
      r.nombreContratista,
      r.dependencia,
      r.responsable,
      r.documentoContratista,
      r.estado,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return texto.includes(t)
  })
}

// Trámite lineal (coincide con backend/src/utils/flujo.js):
//   el contratista edita y envía en Borrador o Rechazado; el supervisor aprueba lo que está
//   En revisión (EnProceso) y puede devolver lo que está en revisión o en firmas.
const ESTADOS_EDITABLES = ['Borrador', 'Rechazado']
const ESTADOS_EVALUABLES = ['EnProceso']
const ESTADOS_DEVOLVIBLES = ['EnProceso', 'Pendiente de Firmas']
const evaluandoId = ref(null)
const enviandoId = ref(null)

function enviarSolicitud(fila) {
  if (!fila.tieneCertificado) {
    $q.notify({
      type: 'warning',
      message: 'Antes de enviar, adjunte el certificado de Mi Inventario.',
    })
    abrirCertificado(fila)
    return
  }
  $q.dialog({
    title: 'Enviar a revisión',
    message: `¿Enviar la solicitud del contrato ${fila.numeroContrato} a su supervisor? Mientras la revisa no podrá modificarla.`,
    cancel: { label: 'Cancelar', flat: true },
    ok: { label: 'Enviar', color: 'positive', unelevated: true, icon: 'send' },
    persistent: true,
  }).onOk(async () => {
    enviandoId.value = fila._id
    try {
      const r = await store.enviarSolicitud(fila._id)
      $q.notify({ type: 'positive', message: r?.mensaje || 'Solicitud enviada a su supervisor.' })
    } catch (e) {
      $q.notify({ type: 'negative', message: e.response?.data?.mensaje || 'No se pudo enviar la solicitud.' })
    } finally {
      enviandoId.value = null
    }
  })
}

// El supervisor aprueba firmando la fila 14 del formato
const dialogoAprobar = ref(false)
const filaAprobar = ref(null)
const canvasAprobarRef = ref(null)

function aprobarSolicitud(fila) {
  filaAprobar.value = fila
  dialogoAprobar.value = true
}

async function confirmarAprobacion() {
  const fila = filaAprobar.value
  const firma = canvasAprobarRef.value?.exportarBase64?.()
  if (!firma) {
    $q.notify({ type: 'warning', message: 'Dibuje, pegue o cargue su firma para aprobar.' })
    return
  }
  evaluandoId.value = fila._id
  try {
    const r = await store.evaluarSolicitud(fila._id, true, '', firma)
    dialogoAprobar.value = false
    $q.notify({ type: 'positive', message: r?.mensaje || 'Solicitud aprobada y firmada.' })
  } catch (e) {
    $q.notify({ type: 'negative', message: e.response?.data?.mensaje || 'No se pudo aprobar la solicitud.' })
  } finally {
    evaluandoId.value = null
  }
}

// Certificado de Mi Inventario
const dialogoCertificado = ref(false)
const filaCertificado = ref(null)
const archivoCertificado = ref(null)
const subiendoCertificado = ref(false)

function abrirCertificado(fila) {
  filaCertificado.value = fila
  archivoCertificado.value = null
  dialogoCertificado.value = true
}

async function guardarCertificado() {
  if (!archivoCertificado.value || !filaCertificado.value) return
  subiendoCertificado.value = true
  try {
    await store.subirCertificado(filaCertificado.value._id, archivoCertificado.value)
    dialogoCertificado.value = false
    $q.notify({ type: 'positive', message: 'Certificado adjuntado. Ya puede enviar la solicitud a revisión.' })
  } catch (e) {
    $q.notify({ type: 'negative', message: e.response?.data?.mensaje || 'No se pudo adjuntar el certificado.' })
  } finally {
    subiendoCertificado.value = false
  }
}

async function verCertificadoInventario(fila) {
  try {
    await store.descargarCertificado(fila._id)
  } catch {
    $q.notify({ type: 'negative', message: 'No se pudo abrir el certificado de Mi Inventario.' })
  }
}

function devolverSolicitud(fila) {
  $q.dialog({
    title: 'Devolver al contratista',
    message: `Indique el motivo. La solicitud del contrato ${fila.numeroContrato} volverá a Borrador para que el contratista la corrija.`,
    prompt: {
      model: '',
      type: 'textarea',
      isValid: (v) => !!v && v.trim().length > 0 && v.length <= 1000,
    },
    cancel: { label: 'Cancelar', flat: true },
    ok: { label: 'Devolver', color: 'negative', unelevated: true },
    persistent: true,
  }).onOk(async (observacion) => {
    evaluandoId.value = fila._id
    try {
      const r = await store.evaluarSolicitud(fila._id, false, observacion.trim())
      $q.notify({ type: 'warning', message: r?.mensaje || 'Solicitud devuelta a Borrador.' })
    } catch (e) {
      $q.notify({ type: 'negative', message: e.response?.data?.mensaje || 'No se pudo devolver la solicitud.' })
    } finally {
      evaluandoId.value = null
    }
  })
}

function irAFirmar(fila) {
  if (!auth.tienePermiso(['RESPONSABLE_AREA'])) {
    $q.notify({
      type: 'warning',
      message:
        'La evaluación y firma de dependencias está reservada exclusivamente para los Responsables de Área.',
      icon: 'lock',
    })
    return
  }
  if (fila.estado === 'Rechazado') {
    $q.dialog({
      title: 'Firma No Habilitada',
      message: `Esta solicitud se encuentra en estado RECHAZADO por las dependencias.

Motivo: "${fila.observacionRechazo || fila.observaciones_supervisor || 'Presenta novedades o bienes pendientes por subsanar.'}"

¿Desea ingresar a la pantalla de detalle para revisar las observaciones reportadas?`,
      color: 'negative',
      icon: 'block',
      ok: {
        label: 'Ver detalle y novedades',
        color: 'negative',
        unelevated: true,
      },
      cancel: {
        label: 'Cerrar',
        flat: true,
        color: 'grey-8',
      },
    }).onOk(() => {
      const codigo =
        fila.numeroSolicitud ||
        fila.solicitud ||
        fila.codigo ||
        fila.numeroContrato ||
        fila.contrato
      router.push({
        name: 'firmas',
        query: { codigo: codigo },
      })
    })
    return
  }
  const codigo =
    fila._id || fila.numeroContrato
  router.push({
    name: 'firmas',
    query: { codigo: codigo },
  })
}

function verCertificado(fila) {
  // El certificado carga todos sus datos desde el servidor a partir del _id
  router.push({
    name: 'certificado-pdf',
    query: { codigo: fila._id || fila.numeroContrato },
  })
}

async function guardarSolicitud() {
  if (formRef.value) {
    const esValido = await formRef.value.validate()
    if (!esValido) return
  }

  const iden = (solicitud.value.identificacion || solicitud.value.documentoContratista || '').trim()
  const datos = { ...solicitud.value, identificacion: iden, documentoContratista: iden }

  try {
    if (editando.value) {
      // Solo se confirma cuando el servidor guarda (contrato en Borrador o Rechazado)
      await store.actualizarSolicitud(codigoEditar.value, datos)
      $q.notify({ type: 'positive', message: 'Solicitud actualizada correctamente.', timeout: 2500 })
    } else {
      await store.agregarSolicitud(datos)
      paginationTable.value.page = 1
      filtro.value = ''
      $q.notify({ type: 'positive', message: 'Solicitud registrada correctamente.', timeout: 2500 })
    }
    limpiarFormulario()
  } catch (err) {
    $q.notify({
      type: 'negative',
      message: err.response?.data?.mensaje || 'No se pudo guardar la solicitud en el servidor.',
      timeout: 4000,
    })
  }
}

function editarSolicitud(fila) {
  const codigoExistente =
    fila._id ||
    fila.numeroSolicitud ||
    fila.solicitud ||
    fila.codigo ||
    fila.numeroContrato ||
    fila.contrato ||
    ''

  solicitud.value = {
    _id: fila._id,
    numeroSolicitud: fila.numeroSolicitud || fila.solicitud || fila.codigo || codigoExistente,
    numeroContrato: fila.numeroContrato || fila.contrato || '',
    contratista: fila.contratista || fila.nombreContratista || '',
    identificacion: fila.identificacion || fila.documentoContratista || fila.documento || '',
    ciudad: !fila.ciudad || fila.ciudad === 'Ibagué' ? 'San Gil' : fila.ciudad,
    regional: !fila.regional || fila.regional === 'Tolima' ? 'Santander' : fila.regional,
    direccion: (fila.direccion || fila.dependencia || fila.nombreDependencia || '').replace(
      /\s*\/\s*Contratista/i,
      '',
    ),
    fechaContrato:
      fila.fechaContrato ||
      (fila.contrato && fila.contrato.includes('/') ? fila.contrato : '18/09/2026'),
    causalTerminacion: fila.causalTerminacion || 'LIQUIDACION_MUTUO_ACUERDO',
    clasificacion: fila.clasificacion || 'Publica',
    dependencia: fila.dependencia || fila.nombreDependencia || '',
    responsable: fila.responsable || fila.supervisor || '',
    fecha: fila.fecha || new Date().toISOString().substring(0, 10),
    estado: fila.estado || 'En revisión',
    observacionRechazo: fila.observacionRechazo || fila.observaciones_supervisor || '',
  }

  codigoEditar.value = codigoExistente
  editando.value = true
  dialogo.value = true
}

function obtenerSiguienteNumeroContrato(baseContrato) {
  const existentes = new Set(
    (store.solicitudes || []).map((s) =>
      String(s.numeroContrato || s.contrato || '').toUpperCase().trim(),
    ),
  )

  if (baseContrato && !existentes.has(String(baseContrato).toUpperCase().trim())) {
    return String(baseContrato).trim()
  }

  let maxNum = 0
  for (const c of existentes) {
    const match = c.match(/CNT-2026-(\d+)/i)
    if (match) {
      const n = parseInt(match[1], 10)
      if (n > maxNum && n < 9000) maxNum = n
    }
  }
  let siguiente = Math.max(maxNum + 1, 56)
  while (existentes.has(`CNT-2026-${String(siguiente).padStart(3, '0')}`)) {
    siguiente++
  }
  return `CNT-2026-${String(siguiente).padStart(3, '0')}`
}

function alCambiarNumeroContrato(val) {
  if (!editando.value && val) {
    const digitos = String(val).replace(/\D/g, '').slice(-4).padStart(4, '0')
    solicitud.value.numeroSolicitud = `SOL-${digitos || '2026'}`
  }
}

function validarNumeroContratoUnico(val) {
  if (editando.value) return true
  if (!val) return true
  const numNormalizado = String(val).trim().toUpperCase()
  const existe = (store.solicitudes || []).some((s) => {
    const c = String(s.numeroContrato || s.contrato || '').trim().toUpperCase()
    return c === numNormalizado
  })
  if (existe) {
    return `El contrato "${val}" ya tiene una solicitud registrada. Ingrese un número diferente (ej. nueva vigencia o consecutivo).`
  }
  return true
}

function cancelar() {
  limpiarFormulario()
}

function limpiarFormulario() {
  solicitud.value = {
    numeroSolicitud: '',
    numeroContrato: '',
    contratista: '',
    identificacion: '',
    documentoContratista: '',
    dependencia: '',
    responsable: '',
    fecha: new Date().toISOString().substring(0, 10),
    estado: 'En revisión',
    observacionRechazo: '',
  }
  dialogo.value = false
  editando.value = false
  codigoEditar.value = null
  if (formRef.value) {
    formRef.value.resetValidation()
  }
}
</script>

<style scoped>
.banner {
  display: flex;
  align-items: center;
  gap: 10px;
  border-radius: 8px;
  padding: 14px 18px;
  font-weight: 600;
  margin-bottom: 18px;
}

.banner-exito {
  background: #e8f5e9;
  color: #2e7d32;
  border: 1px solid #c8e6c9;
}

.banner-error {
  background: #fdecea;
  color: #c62828;
  border: 1px solid #f5c6c0;
}

.campo {
  margin-bottom: 16px;
}

.campo label {
  display: block;
  font-size: 13px;
  font-weight: 700;
  color: #444;
  margin-bottom: 6px;
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 48px 24px;
}

.empty-titulo {
  color: #d32f2f;
  font-size: 22px;
  font-weight: 700;
  margin-top: 12px;
}

.empty-msj {
  color: #6b7280;
  font-size: 16px;
  margin-top: 8px;
  max-width: 440px;
}
</style>
