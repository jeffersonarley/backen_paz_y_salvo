<template>
  <q-page class="q-pa-lg">
    <div class="text-h4 text-primary text-weight-bold">Mi perfil</div>
    <div class="text-subtitle2 text-grey-7 q-mb-lg">Sus datos en el sistema y el cambio de contraseña</div>

    <!-- Tarjeta de identidad -->
    <q-card flat bordered class="q-mb-lg">
      <q-card-section class="row items-center no-wrap q-gutter-md">
        <q-avatar size="64px" color="primary" text-color="white" class="text-weight-bold">
          {{ iniciales }}
        </q-avatar>
        <div class="col">
          <q-skeleton v-if="cargando" type="text" width="220px" />
          <div v-else class="text-h6 text-weight-bold" style="overflow-wrap: anywhere; line-height: 1.3">{{ perfil.nombre || '—' }}</div>
          <div class="text-body2 text-grey-7" style="overflow-wrap: anywhere">{{ perfil.correo }}</div>
          <div class="q-mt-xs row q-gutter-xs">
            <q-badge color="primary" class="q-pa-xs text-weight-bold">
              <q-icon :name="iconoRol" class="q-mr-xs" />{{ rolLegible }}
            </q-badge>
            <q-badge :color="perfil.activo ? 'positive' : 'grey-6'" class="q-pa-xs text-weight-bold">
              {{ perfil.activo ? 'Cuenta activa' : 'Cuenta inactiva' }}
            </q-badge>
          </div>
        </div>
      </q-card-section>
    </q-card>

    <div class="row q-col-gutter-lg">
      <!-- Información -->
      <div class="col-12 col-md-6">
        <q-card flat bordered class="full-height">
          <q-card-section>
            <div class="text-h6 text-weight-bold">Información personal</div>
          </q-card-section>
          <q-separator />
          <q-list separator>
            <q-item v-for="d in datos" :key="d.etiqueta">
              <q-item-section avatar>
                <q-icon :name="d.icono" color="primary" />
              </q-item-section>
              <q-item-section>
                <q-item-label caption>{{ d.etiqueta }}</q-item-label>
                <q-item-label v-if="cargando"><q-skeleton type="text" width="60%" /></q-item-label>
                <q-item-label v-else :class="{ 'text-grey-6': !d.valor }">
                  {{ d.valor || d.vacio || 'No registrado' }}
                </q-item-label>
                <q-item-label v-if="d.extra" caption>{{ d.extra }}</q-item-label>
              </q-item-section>
            </q-item>
          </q-list>
          <q-card-section class="text-caption text-grey-7">
            <q-icon name="info" class="q-mr-xs" />
            {{ avisoCambios }}
          </q-card-section>
        </q-card>
      </div>

      <!-- Cambiar contraseña -->
      <div class="col-12 col-md-6">
        <q-card flat bordered class="full-height">
          <q-card-section>
            <div class="text-h6 text-weight-bold">Cambiar contraseña</div>
            <div class="text-caption text-grey-7">
              Al cambiarla se cierran las sesiones abiertas en otros equipos; aquí sigue conectado.
            </div>
          </q-card-section>
          <q-separator />
          <q-form greedy ref="formulario" @submit.prevent="actualizarPassword">
            <q-card-section class="q-gutter-y-sm">
              <q-input
                v-model="claves.actual"
                label="Contraseña actual"
                outlined
                dense
                :type="tipo('a')"
                autocomplete="current-password"
                :disable="procesando"
                :rules="[(v) => !!v || 'Escriba su contraseña actual']"
              >
                <template #append>
                  <q-btn
                    flat
                    round
                    dense
                    :icon="ojo('a')"
                    :aria-label="visibles.a ? 'Ocultar contraseña' : 'Mostrar contraseña'"
                    @click="toggle('a')"
                  />
                </template>
              </q-input>
              <q-input
                v-model="claves.nueva"
                label="Nueva contraseña"
                outlined
                dense
                :type="tipo('n')"
                autocomplete="new-password"
                maxlength="128"
                :disable="procesando"
                :rules="[
                  (v) => !!v || 'Escriba la nueva contraseña',
                  () => requisitos.every((r) => r.ok) || 'La contraseña no cumple los requisitos',
                  (v) => v !== claves.actual || 'Debe ser diferente de la actual',
                ]"
              >
                <template #append>
                  <q-btn
                    flat
                    round
                    dense
                    :icon="ojo('n')"
                    :aria-label="visibles.n ? 'Ocultar contraseña' : 'Mostrar contraseña'"
                    @click="toggle('n')"
                  />
                </template>
              </q-input>

              <q-input
                v-model="claves.confirmar"
                label="Confirmar nueva contraseña"
                outlined
                dense
                :type="tipo('c')"
                autocomplete="new-password"
                :disable="procesando"
                :rules="[
                  (v) => !!v || 'Confirme la nueva contraseña',
                  (v) => v === claves.nueva || 'Las contraseñas no coinciden',
                ]"
              >
                <template #append>
                  <q-btn
                    flat
                    round
                    dense
                    :icon="ojo('c')"
                    :aria-label="visibles.c ? 'Ocultar contraseña' : 'Mostrar contraseña'"
                    @click="toggle('c')"
                  />
                </template>
              </q-input>

              <!-- Requisitos en vivo (los mismos que valida el servidor) -->
              <RequisitosPassword
                :password="claves.nueva"
                :confirmar="claves.confirmar"
                :actual="claves.actual"
              />
            </q-card-section>
            <q-card-actions align="right" class="q-pa-md">
              <q-btn
                unelevated
                type="submit"
                color="primary"
                icon="lock_reset"
                label="Actualizar contraseña"
                :loading="procesando"
              />
            </q-card-actions>
          </q-form>
        </q-card>
      </div>
    </div>

    <!-- Coordinador: elige quién lo apoya en la supervisión -->
    <q-card v-if="rolNormalizado === 'Supervisor' && !cargando" flat bordered class="q-mt-lg">
      <q-card-section>
        <div class="row items-center no-wrap">
          <q-icon name="support_agent" color="primary" size="sm" class="q-mr-sm" />
          <div class="text-h6 text-weight-bold">Apoyo de supervisión</div>
        </div>
        <div class="text-caption text-grey-7">
          La persona que lo apoya puede ver sus solicitudes, revisarlas, aprobarlas con su firma o devolverlas, y
          atenderlas cuando usted no pueda. Puede ser un Responsable de Área u otro coordinador.
        </div>
      </q-card-section>
      <q-separator />
      <q-card-section>
        <div class="row q-col-gutter-md items-start">
          <div class="col-12 col-sm">
            <q-select
              v-model="apoyoElegido"
              :options="opcionesApoyo"
              option-value="_id"
              option-label="nombre_completo"
              emit-value
              map-options
              clearable
              use-input
              input-debounce="0"
              outlined
              dense
              label="Su apoyo de supervisión"
              :loading="cargandoCandidatos"
              @filter="filtrarCandidatos"
              @clear="apoyoElegido = null"
            >
              <template #option="scope">
                <q-item v-bind="scope.itemProps">
                  <q-item-section>
                    <q-item-label>{{ scope.opt.nombre_completo }}</q-item-label>
                    <q-item-label caption>
                      {{ scope.opt.rol === 'Supervisor' ? 'Coordinador' : 'Responsable de Área' }}
                      <span v-if="scope.opt.dependencia"> · {{ scope.opt.dependencia }}</span>
                    </q-item-label>
                  </q-item-section>
                </q-item>
              </template>
              <template #no-option>
                <q-item><q-item-section class="text-grey-7">Nadie coincide con la búsqueda</q-item-section></q-item>
              </template>
            </q-select>
            <div class="text-caption text-grey-7 q-mt-xs">
              {{
                cambioDeApoyo
                  ? apoyoElegido
                    ? 'Se le avisará por correo a la persona elegida' +
                      (perfil.apoyo ? ` y a ${perfil.apoyo.nombre_completo}` : '') +
                      '.'
                    : `Quedará sin apoyo. Se le avisará a ${perfil.apoyo?.nombre_completo}.`
                  : perfil.apoyo
                    ? perfil.apoyo.correo_institucional
                    : 'Todavía no tiene apoyo de supervisión.'
              }}
            </div>
          </div>
          <div class="col-12 col-sm-auto">
            <q-btn
              unelevated
              color="primary"
              icon="save"
              label="Guardar"
              :disable="!cambioDeApoyo"
              :loading="guardandoApoyo"
              @click="guardarApoyo"
            />
          </div>
        </div>
      </q-card-section>
    </q-card>

    <!-- Coordinador: fechas en que no está disponible; mientras tanto su apoyo atiende sus solicitudes -->
    <q-card v-if="rolNormalizado === 'Supervisor' && !cargando" flat bordered class="q-mt-lg">
      <q-card-section>
        <div class="row items-center no-wrap">
          <q-icon name="event_busy" color="deep-orange" size="sm" class="q-mr-sm" />
          <div class="text-h6 text-weight-bold">No disponible</div>
        </div>
        <div class="text-caption text-grey-7">
          Vacaciones, comisión o incapacidad: en esas fechas su apoyo de supervisión atiende sus solicitudes,
          firma en su nombre las casillas que usted tenga pendientes y recibe los avisos de las que lleguen. Al
          terminar el periodo todo vuelve a la normalidad solo.
        </div>
      </q-card-section>
      <q-separator />

      <q-card-section v-if="!perfil.apoyo">
        <q-banner rounded class="bg-grey-2 text-grey-9">
          <template #avatar><q-icon name="info" color="grey-7" /></template>
          No tiene un apoyo de supervisión, así que nadie atendería sus solicitudes mientras no esté.
          Elíjalo arriba, en «Apoyo de supervisión».
        </q-banner>
      </q-card-section>

      <q-card-section v-else-if="perfil.noDisponible">
        <q-banner rounded class="bg-deep-orange-1 text-deep-orange-10">
          <template #avatar><q-icon name="event_busy" color="deep-orange" /></template>
          <div class="text-weight-bold">
            {{ ausenciaEnCurso ? 'No está disponible' : 'Estará no disponible' }}
            {{ textoPeriodo(perfil.noDisponible) }}
          </div>
          <div class="text-body2 q-mt-xs">
            {{ ausenciaEnCurso ? 'Sus solicitudes las atiende' : 'En ese periodo sus solicitudes las atenderá' }}
            <strong>{{ perfil.apoyo.nombre_completo }}</strong>, su apoyo de supervisión, que también firma en su
            nombre sus casillas pendientes.
          </div>
          <div v-if="perfil.noDisponible.nota" class="text-caption q-mt-xs">Nota: {{ perfil.noDisponible.nota }}</div>
          <template #action>
            <q-btn
              flat
              color="deep-orange-10"
              icon="event_available"
              label="Ya estoy disponible"
              :loading="guardandoAusencia"
              @click="quitarAusencia"
            />
          </template>
        </q-banner>
      </q-card-section>

      <q-card-section v-else>
        <div class="row q-col-gutter-lg">
          <div class="col-12 col-sm-auto">
            <q-date
              v-model="rangoAusencia"
              class="calendario-ausencia"
              range
              minimal
              mask="YYYY-MM-DD"
              color="deep-orange"
              :options="diaElegible"
            />
          </div>
          <div class="col-12 col-sm column q-gutter-y-md">
            <div class="text-body2">
              <template v-if="rangoElegido">
                Periodo elegido: <strong>{{ textoPeriodo(rangoElegido) }}</strong>
              </template>
              <span v-else class="text-grey-7">Elija en el calendario el primer y el último día.</span>
            </div>
            <q-input
              v-model="notaAusencia"
              outlined
              dense
              type="textarea"
              autogrow
              counter
              maxlength="300"
              label="Nota para su apoyo (opcional)"
              hint="Por ejemplo: «Estoy de vacaciones; lo urgente, al correo»."
            />
            <div class="text-caption text-grey-7">
              Se le avisará por correo a <strong>{{ perfil.apoyo.nombre_completo }}</strong>.
            </div>
            <div>
              <q-btn
                unelevated
                color="deep-orange"
                icon="event_busy"
                label="Marcar como no disponible"
                :disable="!rangoElegido"
                :loading="guardandoAusencia"
                @click="guardarAusencia"
              />
            </div>
          </div>
        </div>
      </q-card-section>
    </q-card>
  </q-page>
</template>

<script setup>
import { ref, computed, onMounted, nextTick } from 'vue'
import { useQuasar } from 'quasar'
import api from '../services/api'
import RequisitosPassword from '../components/RequisitosPassword.vue'
import { useAuthStore } from '../stores/authStore'
import { fechaISOColombia } from '../utils/fechas.js'
import { CARACTER_ESPECIAL } from '../utils/validaciones.js'

const $q = useQuasar()
const auth = useAuthStore()

const ROLES = {
  Administrador: ['Administrador', 'admin_panel_settings'],
  Supervisor: ['Supervisor', 'supervisor_account'],
  ResponsableArea: ['Responsable de Área', 'how_to_reg'],
  Contratista: ['Contratista', 'badge'],
}

const perfil = ref({
  nombre: auth.usuario?.nombre || '',
  correo: auth.usuario?.correo || '',
  documento: '',
  telefono: '',
  rol: '',
  activo: true,
  dependencia: '',
  supervisor: null,
  apoyo: null,
  dependenciasACargo: [],
  noDisponible: null,
})
const cargando = ref(true)

const rolNormalizado = computed(() => {
  const r = perfil.value.rol || String(auth.usuario?.rol || '')
  const clave = r.toUpperCase().replace(/[\s_]/g, '')
  if (clave.includes('ADMIN')) return 'Administrador'
  if (clave.includes('SUPERVISOR')) return 'Supervisor'
  if (clave.includes('RESPONSABLE')) return 'ResponsableArea'
  if (clave.includes('CONTRATISTA')) return 'Contratista'
  return r
})
const rolLegible = computed(() => ROLES[rolNormalizado.value]?.[0] || rolNormalizado.value || 'Usuario')
const iconoRol = computed(() => ROLES[rolNormalizado.value]?.[1] || 'person')

const iniciales = computed(() => {
  // Solo palabras que empiezan con letra (p. ej. "Contratista Prueba 1" -> "CP")
  const partes = String(perfil.value.nombre || '').trim().split(/\s+/).filter((p) => /^\p{L}/u.test(p))
  if (!partes.length) return '?'
  const ultima = partes.length > 2 ? partes[2] : partes[1]
  return (partes[0][0] + (ultima ? ultima[0] : '')).toUpperCase()
})

// Datos visibles según el rol
const datos = computed(() => {
  const p = perfil.value
  const lista = [
    { etiqueta: 'Nombre completo', valor: p.nombre, icono: 'person' },
    { etiqueta: 'Documento de identidad', valor: p.documento, icono: 'badge' },
    { etiqueta: 'Correo institucional', valor: p.correo, icono: 'mail' },
    { etiqueta: 'Teléfono', valor: p.telefono, icono: 'phone' },
  ]
  const rol = rolNormalizado.value
  if (rol === 'Contratista') {
    lista.push({
      etiqueta: 'Supervisor de su contrato',
      valor: p.supervisor?.nombre_completo,
      extra: p.supervisor?.correo_institucional,
      icono: 'supervisor_account',
      vacio: 'Sin supervisor asignado',
    })
  }
  if (rol === 'Supervisor') {
    lista.push({
      etiqueta: p.dependenciasACargo.length > 1 ? 'Dependencias' : 'Dependencia',
      valor: p.dependenciasACargo.join(', ') || p.dependencia,
      icono: 'apartment',
      vacio: 'Sin dependencia',
    })
    lista.push({
      etiqueta: 'Apoyo de supervisión',
      valor: p.apoyo?.nombre_completo,
      extra: p.apoyo?.correo_institucional,
      icono: 'support_agent',
      vacio: 'Sin apoyo asignado',
    })
  }
  if (rol === 'ResponsableArea') {
    lista.push({
      etiqueta: 'Dependencias a su cargo',
      valor: p.dependenciasACargo.join(', '),
      icono: 'apartment',
      vacio: 'Sin dependencias asignadas',
    })
  }
  return lista
})

const avisoCambios = computed(() => {
  const rol = rolNormalizado.value
  if (rol === 'Contratista' || rol === 'ResponsableArea') {
    return 'Si algún dato está mal, pida a su supervisor o al administrador que lo corrija.'
  }
  if (rol === 'Supervisor') return 'Si algún dato está mal, pida al administrador que lo corrija.'
  return 'Los datos de las cuentas de administrador no se editan desde la aplicación.'
})

const idDe = (v) => String(v?._id || v?.id || v || '')

async function cargarPerfil() {
  const id = auth.usuario?.id
  if (!id) {
    cargando.value = false
    return
  }
  try {
    const { data } = await api.get(`/usuarios/${id}`)
    const base = {
      nombre: data.nombre_completo || '',
      correo: data.correo_institucional || '',
      documento: data.documento || '',
      telefono: data.telefono || '',
      rol: data.rol || '',
      activo: data.activo !== false,
      dependencia: data.dependencia_id?.nombre_dependencia || '',
      supervisor: data.supervisor_id && typeof data.supervisor_id === 'object' ? data.supervisor_id : null,
      apoyo: data.apoyo_supervision_id && typeof data.apoyo_supervision_id === 'object' ? data.apoyo_supervision_id : null,
      // Todas las dependencias por las que responde (la principal primero)
      dependenciasACargo: (data.dependencias || [])
        .filter((d) => d.activo !== false)
        .map((d) => d.nombre_dependencia),
      // Solo cuenta si no ha terminado: un periodo ya pasado no se muestra
      noDisponible:
        data.no_disponible?.desde && data.no_disponible?.hasta >= fechaISOColombia() ? data.no_disponible : null,
    }
    // Respaldo si el servidor no trajo la lista: se buscan en las dependencias
    if (base.rol === 'ResponsableArea' && !base.dependenciasACargo.length) {
      try {
        const resp = await api.get('/dependencias')
        const deps = Array.isArray(resp.data) ? resp.data : resp.data?.dependencias || []
        base.dependenciasACargo = deps
          .filter((d) => d.activo !== false)
          .filter((d) => (d.responsables_ids || []).map(idDe).includes(String(id)) || idDe(d.responsable_id) === String(id))
          .map((d) => d.nombre_dependencia)
        if (!base.dependenciasACargo.length && base.dependencia) base.dependenciasACargo = [base.dependencia]
      } catch {
        if (base.dependencia) base.dependenciasACargo = [base.dependencia]
      }
    }
    perfil.value = base
    if (base.rol === 'Supervisor') {
      apoyoElegido.value = base.apoyo?._id || null
      cargarCandidatosApoyo()
    }
  } catch (error) {
    $q.notify({ type: 'negative', message: error.mensaje || 'No se pudo cargar su perfil.' })
  } finally {
    cargando.value = false
  }
}
onMounted(cargarPerfil)

// ---- Apoyo de supervisión (solo coordinadores): lo elige él mismo ----
const candidatosApoyo = ref([])
const opcionesApoyo = ref([])
const cargandoCandidatos = ref(false)
const apoyoElegido = ref(null)
const guardandoApoyo = ref(false)
const cambioDeApoyo = computed(() => String(apoyoElegido.value || '') !== idDe(perfil.value.apoyo || ''))

async function cargarCandidatosApoyo() {
  cargandoCandidatos.value = true
  try {
    const { data } = await api.get('/usuarios/me/apoyo/candidatos')
    candidatosApoyo.value = Array.isArray(data) ? data : []
    opcionesApoyo.value = candidatosApoyo.value
  } catch {
    candidatosApoyo.value = []
  } finally {
    cargandoCandidatos.value = false
  }
}

const sinTildes = (t) =>
  String(t || '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
function filtrarCandidatos(texto, actualizar) {
  actualizar(() => {
    const buscado = sinTildes(texto)
    opcionesApoyo.value = buscado
      ? candidatosApoyo.value.filter((c) =>
          sinTildes(`${c.nombre_completo} ${c.correo_institucional} ${c.dependencia}`).includes(buscado),
        )
      : candidatosApoyo.value
  })
}

async function guardarApoyo() {
  guardandoApoyo.value = true
  try {
    const { data } = await api.put('/usuarios/me/apoyo', { apoyo_id: apoyoElegido.value || null })
    perfil.value = { ...perfil.value, apoyo: data.apoyo || null }
    apoyoElegido.value = data.apoyo?._id || null
    $q.notify({ type: 'positive', message: data.mensaje })
  } catch (error) {
    $q.notify({ type: 'negative', message: error.response?.data?.mensaje || 'No se pudo guardar su apoyo.' })
  } finally {
    guardandoApoyo.value = false
  }
}

// ---- No disponible (solo coordinadores) ----
const rangoAusencia = ref(null)
const notaAusencia = ref('')
const guardandoAusencia = ref(false)
const dmy = (iso) => String(iso || '').split('-').reverse().join('/')
const textoPeriodo = ({ desde, hasta }) => (desde === hasta ? `el ${dmy(desde)}` : `del ${dmy(desde)} al ${dmy(hasta)}`)
const ausenciaEnCurso = computed(() => {
  const nd = perfil.value.noDisponible
  const hoy = fechaISOColombia()
  return !!nd && nd.desde <= hoy && hoy <= nd.hasta
})
// q-date entrega un día suelto como texto y un rango como { from, to }
const rangoElegido = computed(() => {
  const r = rangoAusencia.value
  if (!r) return null
  if (typeof r === 'string') return { desde: r, hasta: r }
  return r.from && r.to ? { desde: r.from, hasta: r.to } : null
})
// Desde hoy (q-date pasa los días como AAAA/MM/DD)
const diaElegible = (dia) => dia.replace(/\//g, '-') >= fechaISOColombia()

async function guardarAusencia() {
  if (!rangoElegido.value) return
  guardandoAusencia.value = true
  try {
    const { data } = await api.put('/usuarios/me/disponibilidad', {
      ...rangoElegido.value,
      nota: notaAusencia.value.trim() || undefined,
    })
    perfil.value = { ...perfil.value, noDisponible: data.no_disponible }
    rangoAusencia.value = null
    notaAusencia.value = ''
    $q.notify({ type: 'positive', message: data.mensaje })
  } catch (error) {
    $q.notify({ type: 'negative', message: error.response?.data?.mensaje || 'No se pudo guardar el periodo.' })
  } finally {
    guardandoAusencia.value = false
  }
}

function quitarAusencia() {
  $q.dialog({
    title: 'Volver a estar disponible',
    message: `Se quitará el periodo ${textoPeriodo(perfil.value.noDisponible)} y se le avisará a ${perfil.value.apoyo?.nombre_completo || 'su apoyo'}.`,
    cancel: { label: 'Cancelar', flat: true },
    ok: { label: 'Quitar periodo', color: 'deep-orange', unelevated: true },
    persistent: true,
  }).onOk(async () => {
    guardandoAusencia.value = true
    try {
      const { data } = await api.delete('/usuarios/me/disponibilidad')
      perfil.value = { ...perfil.value, noDisponible: null }
      $q.notify({ type: 'positive', message: data.mensaje })
    } catch (error) {
      $q.notify({ type: 'negative', message: error.response?.data?.mensaje || 'No se pudo quitar el periodo.' })
    } finally {
      guardandoAusencia.value = false
    }
  })
}

// ---------- Contraseña ----------
const formulario = ref(null)
const claves = ref({ actual: '', nueva: '', confirmar: '' })
const procesando = ref(false)
const visibles = ref({ a: false, n: false, c: false })

// Misma política que el servidor (backend/src/utils/validarPassword.js)
const requisitos = computed(() => {
  const v = claves.value.nueva || ''
  return [
    { texto: 'Mínimo 8 caracteres', ok: v.length >= 8 },
    { texto: 'Una mayúscula', ok: /[A-Z]/.test(v) },
    { texto: 'Una minúscula', ok: /[a-z]/.test(v) },
    { texto: 'Un número', ok: /[0-9]/.test(v) },
    { texto: 'Un carácter especial', ok: CARACTER_ESPECIAL.test(v) },
  ]
})

const tipo = (k) => (visibles.value[k] ? 'text' : 'password')
const ojo = (k) => (visibles.value[k] ? 'visibility' : 'visibility_off')
const toggle = (k) => {
  visibles.value[k] = !visibles.value[k]
}

async function actualizarPassword() {
  procesando.value = true
  try {
    const { data } = await api.put('/auth/cambiar-password', {
      password_actual: claves.value.actual,
      nueva_password: claves.value.nueva,
    })
    // El servidor invalida el token anterior y entrega uno nuevo: sin guardarlo, la sesión se cerraría
    auth.marcarPasswordCambiada(data.token)
    $q.notify({ type: 'positive', message: data.mensaje || 'Contraseña actualizada.' })
    claves.value = { actual: '', nueva: '', confirmar: '' }
    visibles.value = { a: false, n: false, c: false }
    // Se espera a que los campos vacíos se validen y luego se limpian los errores
    // (si no, quedaban en rojo pidiendo datos justo después del cambio exitoso)
    await nextTick()
    formulario.value?.resetValidation()
  } catch (error) {
    $q.notify({
      type: 'negative',
      message:
        error.response?.status === 429
          ? 'Hizo demasiados intentos. Espere unos minutos y vuelva a intentarlo.'
          : error.response?.data?.mensaje || error.mensaje || 'No se pudo cambiar la contraseña.',
    })
  } finally {
    procesando.value = false
  }
}
</script>

<style scoped>
/* En pantallas angostas (≈300 px) el calendario se encoge en lugar de desbordar la página */
.calendario-ausencia {
  min-width: 0;
}
</style>
