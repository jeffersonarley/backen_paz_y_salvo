<template>
  <!-- El enlace o código ya no sirve: venció (15 minutos) o ya se usó -->
  <AuthShell
    v-if="!completado && estadoEnlace === 'vencido'"
    icono="link_off"
    titulo="Este enlace ya no es válido"
    subtitulo="Los enlaces de recuperación vencen 15 minutos después de pedirlos y solo se pueden usar una vez. Pida uno nuevo para continuar."
    titulo-marca="Restablecer contraseña"
    texto-marca="Por seguridad, cada enlace dura poco y sirve una sola vez."
    :puntos="consejos"
  >
    <q-btn
      color="primary"
      label="Pedir otro enlace"
      icon-right="forward_to_inbox"
      class="full-width boton"
      unelevated
      no-caps
      :to="{ name: 'recuperar' }"
    />
    <template #pie>
      <router-link :to="{ name: 'login' }"
        ><q-icon name="arrow_back" size="16px" />Volver a iniciar sesión</router-link
      >
    </template>
  </AuthShell>

  <AuthShell
    v-else-if="!completado"
    icono="password"
    titulo="Cree su contraseña nueva"
    :subtitulo="
      tokenUrl
        ? estadoEnlace === 'verificando'
          ? 'Comprobando el enlace…'
          : 'Enlace verificado. Escriba la contraseña nueva dos veces para confirmarla.'
        : 'Pegue el código que recibió por correo y escriba la contraseña nueva.'
    "
    titulo-marca="Restablecer contraseña"
    texto-marca="Elija una contraseña que no use en otros sistemas y que solo usted conozca."
    :puntos="consejos"
  >
    <q-form greedy class="q-gutter-y-md" novalidate @submit.prevent="restablecer">
      <div v-if="tokenUrl && estadoEnlace === 'verificando'" class="enlace-ok enlace-verificando">
        <q-spinner size="20px" />
        <span>Comprobando que el enlace siga vigente…</span>
      </div>
      <div v-else-if="tokenUrl" class="enlace-ok">
        <q-icon name="verified_user" size="20px" />
        <span
          >Enlace vigente{{ horaVence ? ` hasta las ${horaVence}` : '' }} · solo se puede usar una
          vez</span
        >
      </div>

      <template v-else>
        <q-input
          v-model="token"
          outlined
          autofocus
          label="Código de recuperación"
          :hint="
            estadoEnlace === 'vigente'
              ? `Código válido${horaVence ? ` hasta las ${horaVence}` : ''} · solo se puede usar una vez`
              : 'Está en el correo, en el recuadro debajo del botón «Restablecer contraseña»'
          "
          :rules="[(v) => !!String(v || '').trim() || 'Pegue el código del correo']"
          lazy-rules
          :disable="cargando"
          autocomplete="one-time-code"
          :class="{ 'codigo-valido': estadoEnlace === 'vigente' }"
          @update:model-value="estadoEnlace = null"
          @blur="validarCodigo"
        >
          <template #prepend><q-icon name="key" /></template>
          <template v-if="estadoEnlace === 'vigente'" #append>
            <q-icon name="check_circle" color="positive" />
          </template>
          <template v-else-if="estadoEnlace === 'verificando'" #append>
            <q-spinner size="18px" />
          </template>
        </q-input>
      </template>

      <!-- Campo oculto para que el gestor de contraseñas sepa a qué cuenta pertenece -->
      <input
        type="text"
        name="username"
        autocomplete="username"
        class="oculto"
        tabindex="-1"
        aria-hidden="true"
      />

      <q-input
        v-model="nuevaPassword"
        outlined
        :autofocus="tokenUrl"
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
        v-model="confirmarPassword"
        outlined
        label="Confirme la contraseña nueva"
        :type="verConfirmar ? 'text' : 'password'"
        autocomplete="new-password"
        :disable="cargando"
        :error="!!confirmarPassword && confirmarPassword !== nuevaPassword"
        error-message="No coincide con la contraseña nueva"
        @keyup="detectarMayusculas"
      >
        <template #prepend><q-icon name="lock" /></template>
        <template #append>
          <q-btn
            flat
            round
            dense
            :icon="verConfirmar ? 'visibility_off' : 'visibility'"
            :aria-label="verConfirmar ? 'Ocultar contraseña' : 'Mostrar contraseña'"
            @click="verConfirmar = !verConfirmar"
          />
        </template>
      </q-input>

      <div v-if="mayusculas" class="text-caption text-warning row items-center q-gutter-x-xs">
        <q-icon name="keyboard_capslock" /> <span>Bloq Mayús está activado</span>
      </div>

      <RequisitosPassword
        ref="requisitos"
        :password="nuevaPassword"
        :confirmar="confirmarPassword"
      />

      <q-banner v-if="mensajeError" dense rounded class="bg-red-1 text-negative" role="alert">
        <template #avatar><q-icon name="error_outline" color="negative" /></template>
        {{ mensajeError }}
        <template v-if="enlaceVencido" #action>
          <q-btn
            flat
            dense
            no-caps
            color="negative"
            label="Pedir otro enlace"
            :to="{ name: 'recuperar' }"
          />
        </template>
      </q-banner>

      <q-btn
        type="submit"
        color="primary"
        label="Guardar contraseña nueva"
        icon-right="check"
        class="full-width boton"
        unelevated
        no-caps
        :loading="cargando"
        :disable="!formularioValido"
      />
    </q-form>

    <template #pie>
      <router-link :to="{ name: 'login' }"
        ><q-icon name="arrow_back" size="16px" />Volver a iniciar sesión</router-link
      >
      <router-link :to="{ name: 'recuperar' }">Pedir otro enlace</router-link>
    </template>
  </AuthShell>

  <AuthShell
    v-else
    icono="check_circle"
    titulo="¡Contraseña actualizada!"
    subtitulo="Ya puede iniciar sesión con su contraseña nueva. Las sesiones que tenía abiertas en otros equipos se cerraron por seguridad."
    titulo-marca="Todo listo"
    texto-marca="Su cuenta quedó protegida con la contraseña nueva."
    :puntos="consejos"
  >
    <q-btn
      color="primary"
      label="Iniciar sesión"
      icon-right="arrow_forward"
      class="full-width boton"
      unelevated
      no-caps
      :to="{ name: 'login', state: { identificador: correoCuenta } }"
    />
  </AuthShell>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AuthShell from '../components/AuthShell.vue'
import RequisitosPassword from '../components/RequisitosPassword.vue'
import api from '../services/api'

const route = useRoute()
const router = useRouter()

const consejos = [
  { icono: 'password', texto: 'Mínimo 8 caracteres, con mayúscula, minúscula, número y un carácter especial (! @ # . - _).' },
  { icono: 'enhanced_encryption', texto: 'Una frase larga es más segura y fácil de recordar.' },
  { icono: 'logout', texto: 'Al cambiarla se cierran las sesiones abiertas en otros equipos.' },
]

const token = ref('')
const tokenUrl = ref(false)
const nuevaPassword = ref('')
const confirmarPassword = ref('')
const verNueva = ref(false)
const verConfirmar = ref(false)
const cargando = ref(false)
const completado = ref(false)
const mensajeError = ref('')
const enlaceVencido = ref(false)
// Correo de la cuenta (lo devuelve el servidor al restablecer) para dejarlo escrito en el login
const correoCuenta = ref('')
const mayusculas = ref(false)
const requisitos = ref(null)
// null (código escrito a mano, aún sin comprobar) | 'verificando' | 'vigente' | 'vencido'
const estadoEnlace = ref(null)
const horaVence = ref('')
let temporizador = null

// Pregunta al servidor si el enlace o código sigue vigente. Si vence mientras la página
// está abierta, se pasa solo a la vista "Este enlace ya no es válido".
async function comprobarEnlace() {
  const codigo = token.value.trim()
  if (!codigo) return
  estadoEnlace.value = 'verificando'
  try {
    const { data } = await api.post('/auth/restablecer/validar', { token: codigo })
    estadoEnlace.value = 'vigente'
    mensajeError.value = ''
    enlaceVencido.value = false
    const vence = data?.expira ? new Date(data.expira) : null
    horaVence.value = vence
      ? vence.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' })
      : ''
    clearTimeout(temporizador)
    if (vence) {
      temporizador = setTimeout(
        () => (estadoEnlace.value = 'vencido'),
        Math.max(0, vence.getTime() - Date.now()),
      )
    }
  } catch (err) {
    const mensaje = err.response?.data?.mensaje || ''
    const invalido = /inválido|expirado/i.test(mensaje)
    if (invalido && tokenUrl.value) {
      estadoEnlace.value = 'vencido'
    } else {
      // Código escrito a mano (puede estar mal copiado) o sin conexión: aviso junto al formulario
      estadoEnlace.value = null
      if (invalido) {
        enlaceVencido.value = true
        mensajeError.value =
          'El código no es válido: revise que esté completo, o venció o ya se usó. Pida uno nuevo si es necesario.'
      }
    }
  }
}

function validarCodigo() {
  if (!tokenUrl.value && token.value.trim()) comprobarEnlace()
}

onMounted(() => {
  const queryToken = route.query.token || route.params.token
  if (queryToken) {
    token.value = String(queryToken)
    tokenUrl.value = true
    // Se quita el token de la barra de direcciones y del historial del navegador
    router.replace({ name: 'restablecer', query: {} }).catch(() => {})
    comprobarEnlace()
  }
})

onBeforeUnmount(() => clearTimeout(temporizador))

const formularioValido = computed(
  () =>
    !!token.value.trim() &&
    estadoEnlace.value !== 'verificando' &&
    !!requisitos.value?.valida &&
    !cargando.value,
)

function detectarMayusculas(e) {
  mayusculas.value = !!e.getModifierState?.('CapsLock')
}

async function restablecer() {
  if (!formularioValido.value) return
  mensajeError.value = ''
  enlaceVencido.value = false
  cargando.value = true
  try {
    const { data } = await api.post('/auth/restablecer', {
      token: token.value.trim(),
      nueva_password: nuevaPassword.value,
    })
    correoCuenta.value = data?.correo || ''
    completado.value = true
  } catch (err) {
    const mensaje = err.response?.data?.mensaje || err.mensaje || ''
    enlaceVencido.value = /inválido|expirado/i.test(mensaje)
    if (enlaceVencido.value && tokenUrl.value) estadoEnlace.value = 'vencido'
    mensajeError.value = enlaceVencido.value
      ? 'El enlace ya no es válido: venció o ya se usó. Pida uno nuevo.'
      : mensaje || 'No se pudo guardar la contraseña. Intente de nuevo.'
  } finally {
    cargando.value = false
  }
}
</script>

<style scoped>
.boton {
  height: 48px;
  font-weight: 600;
  font-size: 1rem;
  border-radius: 10px;
}
.enlace-ok {
  display: flex;
  gap: 10px;
  align-items: center;
  padding: 10px 14px;
  border-radius: 10px;
  background: #eaf6e3;
  color: #2b6b0e;
  font-size: 0.88rem;
}
.codigo-valido :deep(.q-field__messages) {
  color: #2b6b0e;
  font-weight: 600;
}
.enlace-verificando {
  background: #eef2f7;
  color: #374151;
}
.oculto {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}
</style>
