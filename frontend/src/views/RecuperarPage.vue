<template>
  <AuthShell
    v-if="!enviado"
    icono="lock_reset"
    titulo="Recuperar contraseña"
    subtitulo="Escriba el correo o el número de documento con el que inicia sesión y le enviaremos un enlace al correo de su cuenta."
    titulo-marca="¿Olvidó su contraseña?"
    texto-marca="Recupere el acceso en pocos pasos, sin tener que contactar al administrador."
    :puntos="pasos"
  >
    <q-form greedy ref="formulario" class="q-gutter-y-md" novalidate @submit.prevent="enviar">
      <q-input
        v-model="correo"
        type="text"
        name="email"
        autocomplete="username"
        outlined
        autofocus
        label="Correo o número de documento"
        hint="Ejemplo: nombre@sena.edu.co o 1095123456"
        :rules="reglasIdentificador"
        lazy-rules
        :disable="cargando"
      >
        <template #prepend><q-icon name="mail_outline" /></template>
      </q-input>

      <q-banner v-if="mensajeError" dense rounded class="bg-red-1 text-negative" role="alert">
        <template #avatar><q-icon name="error_outline" color="negative" /></template>
        {{ mensajeError }}
      </q-banner>

      <q-btn
        type="submit"
        color="primary"
        label="Enviar enlace"
        icon-right="send"
        class="full-width boton"
        unelevated
        no-caps
        :loading="cargando"
      />
    </q-form>

    <template #pie>
      <router-link :to="{ name: 'login' }"
        ><q-icon name="arrow_back" size="16px" />Volver a iniciar sesión</router-link
      >
      <router-link :to="{ name: 'restablecer' }">Ya tengo un código</router-link>
    </template>
  </AuthShell>

  <AuthShell
    v-else
    icono="mark_email_read"
    titulo="Revise su correo"
    titulo-marca="Enlace enviado"
    texto-marca="El enlace llega desde la cuenta del sistema de Paz y Salvo del SENA."
    :puntos="pasos"
  >
    <p v-if="esCorreo" class="texto">
      Si <strong>{{ correoEnmascarado }}</strong> pertenece a una cuenta activa, en unos minutos
      recibirá un enlace para crear su contraseña nueva.
    </p>
    <p v-else class="texto">
      Si el documento <strong>{{ correo.trim() }}</strong> corresponde a una cuenta activa, en unos
      minutos le llegará un enlace al correo registrado en esa cuenta.
    </p>

    <ul class="consejos">
      <li>
        <q-icon name="schedule" size="18px" />
        <span>El enlace vence en <strong>15 minutos</strong> y sirve una sola vez.</span>
      </li>
      <li>
        <q-icon name="report_gmailerrorred" size="18px" />
        <span>¿No lo ve? Revise la carpeta de spam o correo no deseado.</span>
      </li>
      <li>
        <q-icon name="info_outline" size="18px" />
        <span>Si pide otro enlace, solo funcionará el más reciente.</span>
      </li>
      <li>
        <q-icon name="key" size="18px" />
        <span
          >Si el botón del correo no abre, use el código que viene debajo en
          <router-link :to="{ name: 'restablecer' }">Ya tengo un código</router-link>.</span
        >
      </li>
    </ul>

    <q-btn
      color="primary"
      outline
      no-caps
      class="full-width boton q-mt-md"
      :icon="espera ? 'hourglass_top' : 'refresh'"
      :label="espera ? `Reenviar en ${espera} s` : 'Reenviar enlace'"
      :disable="espera > 0"
      :loading="cargando"
      @click="reenviar"
    />

    <template #pie>
      <router-link :to="{ name: 'login' }"
        ><q-icon name="arrow_back" size="16px" />Volver a iniciar sesión</router-link
      >
      <button type="button" class="enlace" @click="otroCorreo">Usar otro correo</button>
    </template>
  </AuthShell>
</template>

<script setup>
import { ref, computed, onBeforeUnmount } from 'vue'
import AuthShell from '../components/AuthShell.vue'
import { limpiarDocumento } from '../utils/validaciones'
import api from '../services/api'

const pasos = [
  { icono: 'mail_outline', texto: 'Escriba el correo o el documento con el que inicia sesión.' },
  {
    icono: 'mark_email_read',
    texto: 'Abra el enlace que le llega al correo (vence en 15 minutos).',
  },
  { icono: 'lock_reset', texto: 'Cree su contraseña nueva e ingrese de nuevo al sistema.' },
]

const formulario = ref(null)
// Lo que la persona escribió en el inicio de sesión (si llegó desde «¿Olvidó su contraseña?»)
const previo = window.history.state?.identificador
const correo = ref(typeof previo === 'string' ? previo.trim() : '')
const esCorreo = computed(() => correo.value.includes('@'))

// Igual que en el inicio de sesión: correo institucional o número de documento
const reglasIdentificador = [
  (v) => !!String(v || '').trim() || 'Escriba su correo o número de documento',
  (v) => {
    const t = String(v || '').trim()
    if (t.includes('@'))
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t) || 'Ingrese un correo válido'
    return (
      /^\d{5,10}$/.test(limpiarDocumento(t)) ||
      'Ingrese un correo o un número de documento (solo números)'
    )
  },
]
const cargando = ref(false)
const enviado = ref(false)
const mensajeError = ref('')
const espera = ref(0)
let temporizador = null

// nombre@dominio → no****@dominio (no se muestra completo en pantalla)
const correoEnmascarado = computed(() => {
  const [usuario, dominio] = correo.value.trim().split('@')
  if (!dominio) return correo.value.trim()
  const visible = usuario.slice(0, Math.min(2, usuario.length))
  return `${visible}${'•'.repeat(Math.max(usuario.length - visible.length, 3))}@${dominio}`
})

function iniciarEspera(segundos = 60) {
  espera.value = segundos
  clearInterval(temporizador)
  temporizador = setInterval(() => {
    espera.value -= 1
    if (espera.value <= 0) clearInterval(temporizador)
  }, 1000)
}

async function solicitar() {
  mensajeError.value = ''
  cargando.value = true
  try {
    // El servidor responde igual exista o no la cuenta (no revela qué correos están registrados)
    const valor = correo.value.trim()
    await api.post('/auth/recuperar', {
      correo_institucional: valor.includes('@') ? valor.toLowerCase() : valor,
    })
    enviado.value = true
    iniciarEspera()
  } catch (error) {
    const estado = error.response?.status
    mensajeError.value =
      estado === 429
        ? 'Hizo demasiados intentos. Espere unos minutos y vuelva a intentarlo.'
        : error.response?.data?.mensaje ||
          error.mensaje ||
          'No se pudo enviar la solicitud. Intente de nuevo.'
    if (enviado.value) iniciarEspera(30)
  } finally {
    cargando.value = false
  }
}

async function enviar() {
  if (cargando.value) return
  const ok = await formulario.value?.validate()
  if (ok) await solicitar()
}

function reenviar() {
  if (espera.value > 0 || cargando.value) return
  solicitar()
}

function otroCorreo() {
  enviado.value = false
  mensajeError.value = ''
  clearInterval(temporizador)
  espera.value = 0
}

onBeforeUnmount(() => clearInterval(temporizador))
</script>

<style scoped>
.boton {
  height: 48px;
  font-weight: 600;
  font-size: 1rem;
  border-radius: 10px;
}
.texto {
  color: #4a4a4a;
  line-height: 1.55;
  margin: 0 0 16px;
}
.consejos {
  list-style: none;
  margin: 0;
  padding: 14px 16px;
  background: #f7f9f6;
  border: 1px solid #e6ece3;
  border-radius: 12px;
}
.consejos li {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  font-size: 0.88rem;
  color: #555;
  line-height: 1.45;
}
.consejos li + li {
  margin-top: 10px;
}
.consejos .q-icon {
  color: #2b8a00;
  margin-top: 1px;
}
</style>
