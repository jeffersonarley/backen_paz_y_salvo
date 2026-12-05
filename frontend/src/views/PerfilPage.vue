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
          <div v-else class="text-h6 text-weight-bold ellipsis">{{ perfil.nombre || '—' }}</div>
          <div class="text-body2 text-grey-7 ellipsis">{{ perfil.correo }}</div>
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
          <q-form ref="formulario" @submit.prevent="actualizarPassword">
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
                  <q-icon :name="ojo('a')" class="cursor-pointer" @click="toggle('a')" />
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
                  <q-icon :name="ojo('n')" class="cursor-pointer" @click="toggle('n')" />
                </template>
              </q-input>

              <!-- Requisitos en vivo (los mismos que valida el servidor) -->
              <div class="row q-col-gutter-xs q-mb-sm">
                <div v-for="r in requisitos" :key="r.texto" class="col-6 text-caption">
                  <q-icon
                    :name="r.ok ? 'check_circle' : 'radio_button_unchecked'"
                    :color="r.ok ? 'positive' : 'grey-5'"
                    class="q-mr-xs"
                  />
                  <span :class="r.ok ? 'text-positive' : 'text-grey-7'">{{ r.texto }}</span>
                </div>
              </div>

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
                  <q-icon :name="ojo('c')" class="cursor-pointer" @click="toggle('c')" />
                </template>
              </q-input>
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
  </q-page>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useQuasar } from 'quasar'
import api from '../services/api'
import { useAuthStore } from '../stores/authStore'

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
    lista.push({ etiqueta: 'Dependencia', valor: p.dependencia, icono: 'apartment', vacio: 'Sin dependencia' })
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
      dependenciasACargo: [],
    }
    // El responsable puede tener varias dependencias (se asignan en la vista Dependencias)
    if (base.rol === 'ResponsableArea') {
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
  } catch (error) {
    $q.notify({ type: 'negative', message: error.mensaje || 'No se pudo cargar su perfil.' })
  } finally {
    cargando.value = false
  }
}
onMounted(cargarPerfil)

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
    formulario.value?.resetValidation()
  } catch (error) {
    $q.notify({ type: 'negative', message: error.mensaje || 'No se pudo cambiar la contraseña.' })
  } finally {
    procesando.value = false
  }
}
</script>
