<template>
  <q-page class="q-pa-lg">
    <!-- Encabezado -->
    <div class="row wrap items-center justify-between q-col-gutter-md q-mb-lg">
      <div class="col-12 col-md">
        <div class="text-h4 text-primary text-weight-bold">Auditoría</div>
        <div class="text-subtitle2 text-grey-7">
          Registro de las acciones realizadas en el sistema: quién, qué y cuándo
        </div>
      </div>
      <div class="col-12 col-md-auto">
        <q-btn
          color="primary"
          icon="refresh"
          label="Actualizar"
          outline
          :loading="cargando"
          @click="cargar"
        />
      </div>
    </div>

    <!-- Filtros -->
    <q-card flat bordered class="q-pa-md q-mb-md">
      <div class="row q-col-gutter-md items-start">
        <div class="col-12 col-md-4">
          <q-input
            v-model="filtroTexto"
            outlined
            dense
            clearable
            placeholder="Buscar por usuario, correo, contrato o detalle"
          >
            <template #prepend>
              <q-icon name="search" />
            </template>
          </q-input>
        </div>
        <div class="col-12 col-sm-6 col-md-3">
          <q-select
            v-model="filtroAccion"
            outlined
            dense
            clearable
            :options="opcionesAccion"
            emit-value
            map-options
            label="Acción"
            @update:model-value="cargar"
          />
        </div>
        <div class="col-6 col-sm-3 col-md-2 col-fecha">
          <q-input
            v-model="desde"
            type="date"
            outlined
            dense
            stack-label
            label="Desde"
            :max="hasta || hoy"
            @update:model-value="cargar"
          />
        </div>
        <div class="col-6 col-sm-3 col-md-2 col-fecha">
          <q-input
            v-model="hasta"
            type="date"
            outlined
            dense
            stack-label
            label="Hasta"
            :min="desde || undefined"
            :max="hoy"
            @update:model-value="cargar"
          />
        </div>
        <div class="col-12 col-md-1 flex items-center justify-end">
          <q-btn
            flat
            dense
            color="grey-8"
            icon="filter_alt_off"
            :disable="!hayFiltros"
            @click="limpiarFiltros"
          >
            <q-tooltip>Quitar filtros</q-tooltip>
          </q-btn>
        </div>
      </div>
      <div class="text-caption text-grey-7 q-mt-sm">
        {{ filasFiltradas.length }} {{ filasFiltradas.length === 1 ? 'registro' : 'registros' }}
        <span v-if="registros.length >= LIMITE">
          · Se muestran los {{ LIMITE }} más recientes; use las fechas para ver registros anteriores.
        </span>
      </div>
    </q-card>

    <q-table
      class="tabla-movil sin-columna-fija"
      :rows="filasFiltradas"
      :columns="columnas"
      :loading="cargando"
      row-key="id"
      flat
      bordered
      wrap-cells
      :rows-per-page-options="[25, 50, 100, 0]"
      :pagination="{ rowsPerPage: 25 }"
      no-data-label="No hay registros de auditoría para estos filtros"
    >
      <template #body-cell-fecha="props">
        <q-td :props="props" style="white-space: nowrap">
          <div class="text-weight-medium">{{ props.row.fechaTexto }}</div>
          <div class="text-caption text-grey-7">{{ props.row.horaTexto }}</div>
        </q-td>
      </template>

      <template #body-cell-usuario="props">
        <q-td :props="props">
          <template v-if="props.row.usuario">
            <div class="text-weight-medium">{{ props.row.usuario }}</div>
            <div class="text-caption text-grey-7">
              {{ props.row.rol }}<span v-if="props.row.correo"> · {{ props.row.correo }}</span>
            </div>
          </template>
          <span v-else class="text-caption text-grey-6">Sistema</span>
        </q-td>
      </template>

      <template #body-cell-accion="props">
        <q-td :props="props">
          <q-badge :color="props.row.color" class="q-pa-xs text-weight-bold">
            <q-icon :name="props.row.icono" class="q-mr-xs" />
            {{ props.row.accionTexto }}
          </q-badge>
        </q-td>
      </template>

      <template #body-cell-detalle="props">
        <q-td :props="props">
          <div v-for="(d, i) in props.row.detalle" :key="i" class="text-body2">
            <span class="text-grey-7">{{ d.etiqueta }}:</span> {{ d.valor }}
          </div>
          <span v-if="!props.row.detalle.length" class="text-caption text-grey-6">—</span>
        </q-td>
      </template>
    </q-table>
  </q-page>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useQuasar } from 'quasar'
import api from '../services/api'

const $q = useQuasar()
const LIMITE = 1000

// Nombre legible, color e ícono de cada acción registrada por el servidor
const ACCIONES = {
  CREAR_USUARIO: ['Creó un usuario', 'positive', 'person_add'],
  ACTUALIZAR_USUARIO: ['Editó un usuario', 'primary', 'manage_accounts'],
  ACTIVAR_USUARIO: ['Activó un usuario', 'positive', 'person_add_alt'],
  DESACTIVAR_USUARIO: ['Desactivó un usuario', 'grey-7', 'person_off'],
  ELIMINAR_USUARIO: ['Eliminó un usuario', 'negative', 'person_remove'],
  RESTAURAR_USUARIO: ['Restauró un usuario', 'positive', 'restore'],
  UNIR_CUENTAS: ['Unió cuentas', 'deep-purple', 'merge'],
  ELIMINAR_CUENTA_ANTERIOR: ['Eliminó cuenta anterior', 'negative', 'person_remove'],
  CREAR_DEPENDENCIA: ['Creó una dependencia', 'positive', 'domain_add'],
  ACTUALIZAR_DEPENDENCIA: ['Editó una dependencia', 'primary', 'business'],
  ACTIVAR_DEPENDENCIA: ['Activó una dependencia', 'positive', 'business'],
  DESACTIVAR_DEPENDENCIA: ['Desactivó una dependencia', 'grey-7', 'domain_disabled'],
  ASIGNAR_RESPONSABLE: ['Asignó un responsable', 'primary', 'how_to_reg'],
  ACTUALIZAR_RESPONSABLES_DEPENDENCIA: ['Cambió responsables de dependencia', 'primary', 'how_to_reg'],
  CREAR_CONTRATO: ['Creó una solicitud', 'positive', 'note_add'],
  ACTUALIZAR_DATOS_FORMATO: ['Editó datos de la solicitud', 'primary', 'edit_note'],
  ACTUALIZAR_FORMATO: ['Editó el formato', 'primary', 'edit_note'],
  ELIMINAR_BIEN: ['Quitó un bien del inventario', 'orange-8', 'inventory_2'],
  ACTUALIZAR_BIENES: ['Editó el inventario', 'primary', 'inventory_2'],
  AMPLIAR_PLAZO: ['Amplió el plazo', 'deep-orange', 'event_repeat'],
  PEDIR_APOYO_SUPERVISION: ['Pidió a su apoyo atender la solicitud', 'deep-orange', 'support_agent'],
  RETIRAR_PEDIDO_APOYO: ['Retomó la solicitud', 'grey-7', 'assignment_return'],
  MARCAR_NO_DISPONIBLE: ['Se marcó como no disponible', 'deep-orange', 'event_busy'],
  QUITAR_NO_DISPONIBLE: ['Volvió a estar disponible', 'positive', 'event_available'],
  ELEGIR_APOYO_SUPERVISION: ['Eligió su apoyo de supervisión', 'primary', 'support_agent'],
  REASIGNAR_SOLICITUDES: ['Reasignó solicitudes', 'deep-purple', 'swap_horiz'],
  SUBIR_ADJUNTO: ['Subió un adjunto', 'primary', 'attach_file'],
  ENVIAR_A_REVISION: ['Envió a revisión', 'blue-7', 'send'],
  APROBAR_CONTRATO: ['Aprobó la solicitud', 'positive', 'task_alt'],
  RECHAZAR_CONTRATO: ['Devolvió la solicitud', 'negative', 'undo'],
  CANCELAR_CONTRATO: ['Canceló la solicitud', 'negative', 'cancel'],
  APROBAR_FIRMA: ['Firmó por su área', 'positive', 'draw'],
  RECHAZAR_FIRMA: ['Rechazó la firma del área', 'negative', 'block'],
  FIRMAS_AREAS_COMPLETADAS: ['Firmas de áreas completas', 'teal', 'done_all'],
  FIRMAR_CONTRATISTA: ['Firmó el contratista', 'positive', 'draw'],
  FINALIZAR_CONTRATO: ['Paz y salvo emitido', 'positive', 'verified'],
  ACTUALIZAR_PLANTILLA_CONTRATO: ['Configuró plantilla de solicitud', 'primary', 'tune'],
  ACTUALIZAR_PLANTILLA_PREDETERMINADA: ['Cambió plantilla predeterminada', 'primary', 'tune'],
  REINICIO_DATOS: ['Reinicio de datos', 'negative', 'restart_alt'],
}

const textoAccion = (a) =>
  ACCIONES[a]?.[0] ||
  String(a || 'Acción')
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/^./, (c) => c.toUpperCase())

const opcionesAccion = Object.keys(ACCIONES)
  .map((k) => ({ label: ACCIONES[k][0], value: k }))
  .sort((a, b) => a.label.localeCompare(b.label, 'es'))

const ROLES = {
  Administrador: 'Administrador',
  Supervisor: 'Supervisor',
  ResponsableArea: 'Responsable de Área',
  Contratista: 'Contratista',
}

// Fechas en hora de Colombia
const zona = 'America/Bogota'
const fmtFecha = new Intl.DateTimeFormat('es-CO', { timeZone: zona, day: '2-digit', month: 'short', year: 'numeric' })
const fmtHora = new Intl.DateTimeFormat('es-CO', { timeZone: zona, hour: 'numeric', minute: '2-digit', second: '2-digit' })
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: zona }).format(new Date())

// ---------- Datos ----------
const registros = ref([])
const usuarios = ref(new Map())
const dependencias = ref(new Map())
const contratos = ref(new Map())
const cargando = ref(false)

const filtroTexto = ref('')
const filtroAccion = ref(null)
const desde = ref('')
const hasta = ref('')
const hayFiltros = computed(() => !!(filtroTexto.value || filtroAccion.value || desde.value || hasta.value))

const lista = (data, clave) => (Array.isArray(data) ? data : data?.[clave] || [])
const idDe = (v) => String(v?._id || v?.id || v || '')

// Nombres para traducir los identificadores de los detalles (si falla, se muestran sin traducir)
async function cargarCatalogos() {
  const [u, d, c] = await Promise.allSettled([
    api.get('/usuarios'),
    api.get('/dependencias'),
    api.get('/contratos'),
  ])
  if (u.status === 'fulfilled') {
    usuarios.value = new Map(lista(u.value.data, 'usuarios').map((x) => [idDe(x), x.nombre_completo]))
  }
  if (d.status === 'fulfilled') {
    dependencias.value = new Map(
      lista(d.value.data, 'dependencias').map((x) => [idDe(x), x.nombre_dependencia]),
    )
  }
  if (c.status === 'fulfilled') {
    contratos.value = new Map(
      lista(c.value.data, 'contratos').map((x) => [
        idDe(x),
        [x.numero_contrato, x.nombre_contratista].filter(Boolean).join(' — '),
      ]),
    )
  }
}

async function cargar() {
  if (desde.value && hasta.value && desde.value > hasta.value) {
    $q.notify({ type: 'warning', message: 'La fecha "Desde" debe ser anterior o igual a "Hasta".' })
    return
  }
  cargando.value = true
  try {
    const params = { limite: LIMITE }
    if (filtroAccion.value) params.accion = filtroAccion.value
    if (desde.value) params.desde = desde.value
    if (hasta.value) params.hasta = hasta.value
    const resp = await api.get('/auditoria', { params })
    registros.value = lista(resp.data, 'auditoria')
  } catch (err) {
    registros.value = []
    $q.notify({
      type: 'negative',
      message: err.response?.data?.mensaje || 'No se pudo cargar la auditoría.',
    })
  } finally {
    cargando.value = false
  }
}

function limpiarFiltros() {
  filtroTexto.value = ''
  filtroAccion.value = null
  desde.value = ''
  hasta.value = ''
  cargar()
}

onMounted(async () => {
  await Promise.all([cargarCatalogos(), cargar()])
})

// ---------- Detalles legibles ----------
const nombreUsuario = (id) => usuarios.value.get(idDe(id)) || 'Usuario no disponible'
const nombreDependencia = (id) => dependencias.value.get(idDe(id)) || 'Dependencia no disponible'
// El administrador no ve los borradores; una solicitud cancelada ya no existe
const nombreContrato = (id) => contratos.value.get(idDe(id)) || 'Solicitud en borrador o cancelada'
// 'YYYY-MM-DD' (o fecha ISO) -> 'DD/MM/YYYY'
const fechaDMY = (v) => String(v || '').slice(0, 10).split('-').reverse().join('/')
const siNo = (v) => (v ? 'Sí' : 'No')

const CAMPOS = {
  usuario_creado: ['Usuario', nombreUsuario],
  usuario_modificado: ['Usuario', nombreUsuario],
  usuario_afectado: ['Usuario', nombreUsuario],
  usuario_restaurado: ['Usuario', nombreUsuario],
  usuario_eliminado: ['Usuario', (v, d) => d.nombre || nombreUsuario(v)],
  responsable_id: ['Responsable', nombreUsuario],
  responsables: ['Responsables', (v) => (Array.isArray(v) ? v.map(nombreUsuario).join(', ') || 'Ninguno' : '')],
  rol: ['Rol', (v) => ROLES[v] || v],
  correo_institucional: ['Correo', (v) => v],
  correo: ['Correo', (v) => v],
  dependencia_id: ['Dependencia', nombreDependencia],
  area_id: ['Área', nombreDependencia],
  contrato_id: ['Solicitud', nombreContrato],
  numero_contrato: ['Contrato N.º', (v) => v],
  nuevo_estado: ['Estado', (v) => (v ? 'Activa' : 'Inactiva')],
  activo: ['Estado', (v) => (v ? 'Activa' : 'Inactiva')],
  estado: ['Estado', (v) => v],
  estado_previo: ['Estado anterior', (v) => v],
  observaciones_supervisor: ['Observación', (v) => v],
  observacion_rechazo: ['Motivo', (v) => v],
  // Códigos de los bienes que el área marcó como pendientes de devolver al rechazar
  bienes_faltantes: ['Bienes pendientes', (v) => (Array.isArray(v) ? v.join(', ') : '')],
  casilleros_abiertos: ['Áreas que deben firmar', (v) => v],
  correo_enviado: ['Correo enviado', siNo],
  como_apoyo_de: ['Como apoyo de', nombreUsuario],
  // Firma o rechazo del apoyo de supervisión en nombre de un coordinador
  en_nombre_de: ['En nombre de', (v, d) => d.nombre_en_nombre_de || nombreUsuario(v)],
  nombre: ['Archivo', (v, d, a) => (a === 'SUBIR_ADJUNTO' ? v : null)],
  plantilla_tipo: ['Tipo', (v) => v],
  contratista: ['Contratista', nombreUsuario],
  supervisor_anterior: ['Supervisor anterior', nombreUsuario],
  supervisor_nuevo: ['Supervisor nuevo', nombreUsuario],
  total: ['Cantidad', (v) => v],
  fecha_fin_anterior: ['Terminación anterior', (v) => fechaDMY(v)],
  fecha_fin_nueva: ['Nueva terminación', (v) => fechaDMY(v)],
  motivo: ['Motivo', (v) => v],
}

function detalleLegible(accion, d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return []
  const salida = []
  for (const [clave, valor] of Object.entries(d)) {
    if (valor === undefined || valor === null || valor === '') continue
    const campo = CAMPOS[clave]
    if (!campo) continue // identificadores internos (hash, tamaños, etc.) no se muestran
    const texto = campo[1](valor, d, accion)
    if (texto === null || texto === undefined || texto === '') continue
    salida.push({ etiqueta: campo[0], valor: String(texto) })
  }
  return salida
}

const filas = computed(() =>
  registros.value.map((r) => {
    const fecha = new Date(r.createdAt || r.fecha || Date.now())
    const u = r.usuario_id && typeof r.usuario_id === 'object' ? r.usuario_id : null
    const [, color, icono] = ACCIONES[r.accion] || [null, 'grey-7', 'history']
    return {
      id: idDe(r),
      fecha,
      fechaTexto: fmtFecha.format(fecha),
      horaTexto: fmtHora.format(fecha),
      usuario: u?.nombre_completo || (r.usuario_id ? 'Usuario no disponible' : ''),
      correo: u?.correo_institucional || '',
      rol: ROLES[u?.rol] || u?.rol || '',
      accion: r.accion,
      accionTexto: textoAccion(r.accion),
      color,
      icono,
      detalle: detalleLegible(r.accion, r.detalles),
    }
  }),
)

const filasFiltradas = computed(() => {
  const t = String(filtroTexto.value || '').toLowerCase().trim()
  if (!t) return filas.value
  return filas.value.filter((f) =>
    [f.usuario, f.correo, f.rol, f.accionTexto, ...f.detalle.map((d) => d.valor)]
      .join(' ')
      .toLowerCase()
      .includes(t),
  )
})

const columnas = [
  { name: 'fecha', label: 'Fecha y hora', field: (r) => r.fecha.getTime(), align: 'left', sortable: true },
  { name: 'usuario', label: 'Realizado por', field: 'usuario', align: 'left', sortable: true },
  { name: 'accion', label: 'Acción', field: 'accionTexto', align: 'left', sortable: true },
  { name: 'detalle', label: 'Detalle', field: 'detalle', align: 'left' },
]
</script>
