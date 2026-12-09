<template>
  <q-page class="login">
    <!-- Panel institucional -->
    <section class="login-marca">
      <div class="marca-contenido">
        <div class="marca-logo">
          <img :src="logoSena" alt="Logo SENA" />
        </div>
        <div class="marca-codigo">GCCON-F-088</div>
        <h1 class="marca-titulo">Paz y Salvo Contractual</h1>
        <p class="marca-texto">
          Gestione en línea la solicitud, la revisión y las firmas del paz y salvo de terminación de
          contratos de prestación de servicios.
        </p>

        <ol class="flujo">
          <li v-for="(p, i) in pasos" :key="p.titulo">
            <span class="flujo-num">{{ i + 1 }}</span>
            <div>
              <div class="flujo-titulo">{{ p.titulo }}</div>
              <div class="flujo-texto">{{ p.texto }}</div>
            </div>
          </li>
        </ol>
      </div>
      <div class="marca-pie">Servicio Nacional de Aprendizaje · SENA</div>
    </section>

    <!-- Formulario -->
    <section class="login-form">
      <div class="form-caja">
        <div class="form-logo-movil">
          <img :src="logoSena" alt="Logo SENA" />
          <div>
            <div class="text-weight-bold text-primary">GCCON-F-088</div>
            <div class="text-caption text-grey-7">Paz y Salvo Contractual</div>
          </div>
        </div>

        <h2 class="form-titulo">Iniciar sesión</h2>
        <p class="form-subtitulo">Ingrese con su correo institucional o su número de documento.</p>

        <q-form greedy class="q-gutter-y-md" @submit.prevent="ingresar">
          <q-input
            v-model="credencial"
            id="email"
            name="email"
            type="text"
            autocomplete="username"
            data-testid="username-input"
            outlined
            autofocus
            label="Correo o número de documento"
            hint="Ejemplo: nombre@sena.edu.co o 1095123456"
            :rules="[(val) => !!String(val || '').trim() || 'Escriba su correo o documento']"
            lazy-rules
          >
            <template #prepend><q-icon name="person_outline" /></template>
          </q-input>

          <q-input
            v-model="password"
            id="password"
            name="password"
            :type="verPassword ? 'text' : 'password'"
            autocomplete="current-password"
            data-testid="password-input"
            outlined
            label="Contraseña"
            :rules="[(val) => !!val || 'Escriba su contraseña']"
            lazy-rules
            @keyup="detectarMayusculas"
          >
            <template #prepend><q-icon name="lock_outline" /></template>
            <template #append>
              <q-btn
                flat
                round
                dense
                :icon="verPassword ? 'visibility_off' : 'visibility'"
                :aria-label="verPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'"
                @click="verPassword = !verPassword"
              />
            </template>
          </q-input>

          <div v-if="mayusculas" class="text-caption text-warning row items-center q-gutter-x-xs">
            <q-icon name="keyboard_capslock" /> <span>Bloq Mayús está activado</span>
          </div>

          <q-banner v-if="mensajeError" dense rounded class="bg-red-1 text-negative" role="alert">
            <template #avatar><q-icon name="error_outline" color="negative" /></template>
            {{ mensajeError }}
          </q-banner>

          <div class="row justify-end">
            <router-link
              :to="{ name: 'recuperar', state: { identificador: credencial.trim() } }"
              class="enlace"
              >¿Olvidó su contraseña?</router-link
            >
          </div>

          <q-btn
            id="btn-login"
            name="submit"
            data-testid="login-button"
            type="submit"
            color="primary"
            label="Ingresar"
            icon-right="arrow_forward"
            class="full-width boton"
            unelevated
            no-caps
            :loading="cargando"
          />
        </q-form>

        <div class="form-ayuda">
          <q-icon name="info_outline" size="18px" />
          <span>
            Las cuentas las crea el administrador o su supervisor. Si no tiene acceso, pídalo a su
            supervisor o al administrador.
          </span>
        </div>
      </div>
      <div class="form-pie">© {{ anio }} SENA · Sistema de gestión del formato GCCON-F-088</div>
    </section>
  </q-page>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { Notify } from 'quasar'
import { useAuthStore } from '../stores/authStore.js'
import logoSena from '../images/logo-sena.png'

const router = useRouter()
const auth = useAuthStore()

const credencial = ref('')
const password = ref('')
const verPassword = ref(false)
const cargando = ref(false)
const mensajeError = ref('')
const mayusculas = ref(false)
const anio = new Date().getFullYear()

const pasos = [
  { titulo: 'El contratista registra su solicitud', texto: 'Datos del contrato e inventario a cargo.' },
  { titulo: 'El supervisor la revisa', texto: 'La aprueba o la devuelve con observaciones.' },
  { titulo: 'Las áreas firman', texto: 'Cada dependencia verifica y firma su casilla.' },
  { titulo: 'El contratista firma', texto: 'Se genera el paz y salvo con verificación.' },
]

// Si viene de restablecer la contraseña (o de Recuperar), se deja escrito su correo.
// Se pasa por el estado del historial, nunca por la URL.
onMounted(() => {
  const previo = window.history.state?.identificador
  if (typeof previo === 'string' && previo.trim() && !credencial.value) credencial.value = previo
})

function detectarMayusculas(e) {
  mayusculas.value = !!e.getModifierState?.('CapsLock')
}

async function ingresar() {
  if (!credencial.value || !password.value || cargando.value) return
  cargando.value = true
  mensajeError.value = ''

  const resultado = await auth.login(String(credencial.value).trim(), password.value)

  if (!resultado.success) {
    cargando.value = false
    mensajeError.value = resultado.message || 'Credenciales inválidas.'
    return
  }

  Notify.create({
    type: 'positive',
    icon: 'check_circle',
    message: `Bienvenido, ${resultado.user?.nombre || 'usuario'}`,
    position: 'top-right',
  })

  try {
    await router.push({ name: 'dashboard' })
  } catch {
    window.location.assign('/app/dashboard')
  }
  cargando.value = false
}
</script>

<style scoped>
.login {
  min-height: 100vh;
  display: grid;
  grid-template-columns: minmax(380px, 46%) 1fr;
  background: #f6f8f5;
}

/* ---- Panel institucional ---- */
.login-marca {
  position: relative;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 48px 56px 28px;
  color: #fff;
  background:
    radial-gradient(circle at 85% 10%, rgba(255, 255, 255, 0.14) 0, transparent 38%),
    radial-gradient(circle at 10% 95%, rgba(0, 0, 0, 0.18) 0, transparent 45%),
    linear-gradient(150deg, #39a900 0%, #2b8a00 55%, #1f6b00 100%);
}
.login-marca::after {
  /* Trazo decorativo */
  content: '';
  position: absolute;
  right: -120px;
  bottom: -120px;
  width: 360px;
  height: 360px;
  border-radius: 50%;
  border: 46px solid rgba(255, 255, 255, 0.07);
}
.marca-contenido {
  position: relative;
  z-index: 1;
  max-width: 480px;
}
.marca-logo {
  width: 84px;
  height: 84px;
  border-radius: 50%;
  background: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
  margin-bottom: 28px;
}
.marca-logo img {
  width: 58px;
}
.marca-codigo {
  display: inline-block;
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.12em;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.18);
}
.marca-titulo {
  font-size: 2.4rem;
  line-height: 1.15;
  font-weight: 700;
  margin: 14px 0 12px;
}
.marca-texto {
  font-size: 1rem;
  line-height: 1.55;
  opacity: 0.92;
  margin: 0 0 32px;
}
.flujo {
  list-style: none;
  padding: 0;
  margin: 0;
}
.flujo li {
  display: flex;
  gap: 14px;
  align-items: flex-start;
  margin-bottom: 18px;
}
.flujo-num {
  flex: 0 0 30px;
  height: 30px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 0.9rem;
  background: #fff;
  color: #2b8a00;
}
.flujo-titulo {
  font-weight: 600;
}
.flujo-texto {
  font-size: 0.85rem;
  opacity: 0.85;
}
.marca-pie {
  position: relative;
  z-index: 1;
  font-size: 0.8rem;
  opacity: 0.8;
  margin-top: 24px;
}

/* ---- Formulario ---- */
.login-form {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 40px 24px 20px;
}
.form-caja {
  width: 100%;
  max-width: 420px;
  background: #fff;
  border-radius: 18px;
  padding: 40px 36px 32px;
  box-shadow: 0 12px 40px rgba(31, 107, 0, 0.1);
}
.form-logo-movil {
  display: none;
  align-items: center;
  gap: 12px;
  margin-bottom: 24px;
}
.form-logo-movil img {
  width: 48px;
}
.form-titulo {
  font-size: 1.75rem;
  font-weight: 700;
  color: #1f2d1a;
  margin: 0 0 6px;
  line-height: 1.2;
}
.form-subtitulo {
  color: #6b6b6b;
  margin: 0 0 26px;
}
.enlace {
  color: #2b8a00;
  font-weight: 500;
  text-decoration: none;
  font-size: 0.9rem;
}
.enlace:hover,
.enlace:focus-visible {
  text-decoration: underline;
}
.boton {
  height: 48px;
  font-weight: 600;
  font-size: 1rem;
  border-radius: 10px;
}
.form-ayuda {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  margin-top: 24px;
  padding-top: 18px;
  border-top: 1px solid #eee;
  color: #757575;
  font-size: 0.82rem;
  line-height: 1.45;
}
.form-pie {
  margin-top: 24px;
  color: #9e9e9e;
  font-size: 0.75rem;
  text-align: center;
}

/* ---- Pantallas pequeñas: solo el formulario ---- */
@media (max-width: 900px) {
  .login {
    grid-template-columns: 1fr;
  }
  .login-marca {
    display: none;
  }
  .form-logo-movil {
    display: flex;
  }
  .form-caja {
    padding: 32px 24px 26px;
  }
}
</style>
