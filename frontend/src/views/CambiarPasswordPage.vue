<template>
  <AuthShell
    icono="admin_panel_settings"
    tono="warning"
    titulo="Cambie su contraseña"
    titulo-marca="Proteja su cuenta"
    texto-marca="Su contraseña actual fue asignada por el administrador o su supervisor. Antes de continuar, cree una que solo usted conozca."
    :puntos="consejos"
  >
    <p class="saludo">
      <template v-if="nombre"
        >Hola, <strong>{{ nombre }}</strong
        >.
      </template>
      Por seguridad debe cambiar la contraseña antes de usar el sistema.
    </p>

    <q-form greedy class="q-gutter-y-md" novalidate @submit.prevent="actualizar">
      <input
        type="text"
        name="username"
        autocomplete="username"
        :value="correo"
        class="oculto"
        tabindex="-1"
        aria-hidden="true"
        readonly
      />

      <q-input
        v-model="actual"
        outlined
        autofocus
        label="Contraseña actual"
        hint="La que le entregaron para su primer ingreso"
        :type="verActual ? 'text' : 'password'"
        autocomplete="current-password"
        :disable="cargando"
        @keyup="detectarMayusculas"
      >
        <template #prepend><q-icon name="lock_open" /></template>
        <template #append>
          <q-btn
            flat
            round
            dense
            :icon="verActual ? 'visibility_off' : 'visibility'"
            :aria-label="verActual ? 'Ocultar contraseña' : 'Mostrar contraseña'"
            @click="verActual = !verActual"
          />
        </template>
      </q-input>

      <q-separator class="q-my-sm" />

      <q-input
        v-model="nueva"
        outlined
        label="Contraseña nueva"
        :type="verNueva ? 'text' : 'password'"
        autocomplete="new-password"
        :disable="cargando"
        @keyup="detectarMayusculas"
      >
        <template #prepend><q-icon name="lock_outline" /></template>
        <template #append>
          <q-btn
            flat
            round
            dense
            :icon="verNueva ? 'visibility_off' : 'visibility'"
            :aria-label="verNueva ? 'Ocultar contraseña' : 'Mostrar contraseña'"
            @click="verNueva = !verNueva"
          />
        </template>
      </q-input>

      <q-input
        v-model="confirmar"
        outlined
        label="Confirme la contraseña nueva"
        :type="verNueva ? 'text' : 'password'"
        autocomplete="new-password"
        :disable="cargando"
        :error="!!confirmar && confirmar !== nueva"
        error-message="No coincide con la contraseña nueva"
        @keyup="detectarMayusculas"
      >
        <template #prepend><q-icon name="lock" /></template>
      </q-input>

      <div v-if="mayusculas" class="text-caption text-warning row items-center q-gutter-x-xs">
        <q-icon name="keyboard_capslock" /> <span>Bloq Mayús está activado</span>
      </div>

      <RequisitosPassword
        ref="requisitos"
        :password="nueva"
        :confirmar="confirmar"
        :actual="actual"
      />

      <q-banner v-if="mensajeError" dense rounded class="bg-red-1 text-negative" role="alert">
        <template #avatar><q-icon name="error_outline" color="negative" /></template>
        {{ mensajeError }}
      </q-banner>

      <q-btn
        type="submit"
        color="primary"
        label="Guardar y continuar"
        icon-right="arrow_forward"
        class="full-width boton"
        unelevated
        no-caps
        :loading="cargando"
        :disable="!formularioValido"
      />
    </q-form>

    <template #pie>
      <span class="cuenta">
        <q-icon name="account_circle" size="16px" />
        {{ correo || 'Sesión actual' }}
      </span>
      <button type="button" class="enlace" @click="salir">
        <q-icon name="logout" size="16px" />Cerrar sesión
      </button>
    </template>
  </AuthShell>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { useQuasar } from 'quasar'
import AuthShell from '../components/AuthShell.vue'
import RequisitosPassword from '../components/RequisitosPassword.vue'
import api from '../services/api'
import { useAuthStore } from '../stores/authStore'

const $q = useQuasar()
const router = useRouter()
const auth = useAuthStore()

const consejos = [
  { icono: 'password', texto: 'Mínimo 8 caracteres, con mayúscula, minúscula, número y un carácter especial (! @ # . - _).' },
  {
    icono: 'block',
    texto: 'No reutilice la contraseña que le entregaron ni la de otros sistemas.',
  },
  {
    icono: 'support_agent',
    texto:
      '¿No recuerda la contraseña actual? Pídale una nueva a su supervisor o al administrador.',
  },
]

const nombre = computed(
  () => String(auth.usuario?.nombre || auth.usuario?.nombre_completo || '').split(' ')[0],
)
const correo = computed(() => auth.usuario?.correo || auth.usuario?.correo_institucional || '')

const actual = ref('')
const nueva = ref('')
const confirmar = ref('')
const verActual = ref(false)
const verNueva = ref(false)
const cargando = ref(false)
const mensajeError = ref('')
const mayusculas = ref(false)
const requisitos = ref(null)

const formularioValido = computed(
  () => !!actual.value && !!requisitos.value?.valida && !cargando.value,
)

function detectarMayusculas(e) {
  mayusculas.value = !!e.getModifierState?.('CapsLock')
}

async function actualizar() {
  if (!formularioValido.value) return
  mensajeError.value = ''
  cargando.value = true
  try {
    const { data } = await api.put('/auth/cambiar-password', {
      password_actual: actual.value,
      nueva_password: nueva.value,
    })
    // Guarda el token nuevo y quita la bandera de cambio obligatorio
    auth.marcarPasswordCambiada(data.token)
    $q.notify({
      type: 'positive',
      icon: 'check_circle',
      message: 'Contraseña actualizada. ¡Bienvenido!',
    })
    router.push('/app/dashboard')
  } catch (error) {
    const estado = error.response?.status
    mensajeError.value =
      estado === 429
        ? 'Hizo demasiados intentos. Espere unos minutos y vuelva a intentarlo.'
        : error.response?.data?.mensaje || error.mensaje || 'No se pudo cambiar la contraseña.'
  } finally {
    cargando.value = false
  }
}

function salir() {
  auth.logout()
  router.push('/login')
}
</script>

<style scoped>
.boton {
  height: 48px;
  font-weight: 600;
  font-size: 1rem;
  border-radius: 10px;
}
.saludo {
  color: #4a4a4a;
  line-height: 1.5;
  margin: 2px 0 20px;
}
.cuenta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: #757575;
  font-size: 0.85rem;
  max-width: 60%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.oculto {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}
</style>
