<template>
  <div class="cambiar-wrap">
    <div class="cambiar-card">
      <h4 class="brand">GCCON-F-088</h4>
      <p class="brand-sub">Paz y Salvo Contractual</p>

      <div class="titulo">Cambio de contraseña obligatorio</div>
      <p class="descripcion">
        Por seguridad, debe actualizar su contraseña antes de continuar usando el sistema.
      </p>

      <div class="campo">
        <label>Contraseña actual</label>
        <q-input
          v-model="actual"
          outlined
          dense
          :type="ver ? 'text' : 'password'"
          :disable="cargando"
          bg-color="white"
        >
          <template #append>
            <q-icon
              :name="ver ? 'visibility_off' : 'visibility'"
              class="cursor-pointer"
              @click="ver = !ver"
            />
          </template>
        </q-input>
      </div>

      <div class="campo">
        <label>Nueva contraseña</label>
        <q-input
          v-model="nueva"
          outlined
          dense
          :type="ver ? 'text' : 'password'"
          :disable="cargando"
          bg-color="white"
        >
          <template #append>
            <q-icon
              :name="ver ? 'visibility_off' : 'visibility'"
              class="cursor-pointer"
              @click="ver = !ver"
            />
          </template>
        </q-input>
        <div class="hint">Mínimo 8 caracteres, con mayúscula, minúscula y número.</div>
      </div>

      <div class="campo">
        <label>Confirmar nueva contraseña</label>
        <q-input
          v-model="confirmar"
          outlined
          dense
          :type="ver ? 'text' : 'password'"
          :disable="cargando"
          bg-color="white"
          @keyup.enter="actualizar"
        >
          <template #append>
            <q-icon
              :name="ver ? 'visibility_off' : 'visibility'"
              class="cursor-pointer"
              @click="ver = !ver"
            />
          </template>
        </q-input>
      </div>

      <q-btn
        color="primary"
        no-caps
        label="Actualizar contraseña"
        class="full-width boton"
        :loading="cargando"
        @click="actualizar"
      />

      <div class="volver">
        <a @click.prevent="salir">Cerrar sesión</a>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useQuasar } from 'quasar'
import api from '../services/api'
import { useAuthStore } from '../stores/authStore'

const $q = useQuasar()
const router = useRouter()
const auth = useAuthStore()

const actual = ref('')
const nueva = ref('')
const confirmar = ref('')
const ver = ref(false)
const cargando = ref(false)

async function actualizar() {
  if (!actual.value || !nueva.value || !confirmar.value) {
    $q.notify({ type: 'warning', message: 'Complete todos los campos.' })
    return
  }
  if (nueva.value !== confirmar.value) {
    $q.notify({ type: 'warning', message: 'Las contraseñas no coinciden.' })
    return
  }

  cargando.value = true
  try {
    const { data } = await api.put('/auth/cambiar-password', {
      password_actual: actual.value,
      nueva_password: nueva.value,
    })
    // Guarda el token nuevo y quita la bandera de cambio obligatorio
    auth.marcarPasswordCambiada(data.token)
    $q.notify({ type: 'positive', message: 'Contraseña actualizada correctamente.' })
    router.push('/app/solicitudes')
  } catch (error) {
    $q.notify({ type: 'negative', message: error.mensaje || 'No se pudo cambiar la contraseña.' })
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
.cambiar-wrap {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background:
    radial-gradient(circle at 20% 20%, rgba(255, 255, 255, 0.55), rgba(255, 255, 255, 0) 45%),
    radial-gradient(circle at 80% 70%, rgba(57, 169, 0, 0.1), rgba(255, 255, 255, 0) 50%),
    linear-gradient(130deg, #cfd6d3 0%, #e6ebe9 45%, #d4dbd8 100%);
}

.cambiar-card {
  background: rgba(255, 255, 255, 0.94);
  border-radius: 18px;
  padding: 44px 40px;
  width: 100%;
  max-width: 470px;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.12);
  text-align: center;
}

.brand {
  color: #2f8c00;
  font-size: 28px;
  font-weight: 700;
  margin: 0;
}

.brand-sub {
  color: #6b7280;
  margin: 4px 0 26px;
}

.titulo {
  font-size: 22px;
  font-weight: 700;
  color: #222;
}

.descripcion {
  color: #6b7280;
  font-size: 14px;
  line-height: 1.5;
  margin: 12px 0 24px;
}

.campo {
  text-align: left;
  margin-bottom: 18px;
}

.campo label {
  display: block;
  font-size: 13px;
  font-weight: 700;
  color: #444;
  margin-bottom: 6px;
  letter-spacing: 0.4px;
}

.hint {
  font-size: 12px;
  color: #888;
  margin-top: 4px;
}

.boton {
  height: 48px;
  font-weight: 700;
  letter-spacing: 0.5px;
  margin-top: 8px;
}

.volver {
  margin-top: 24px;
}

.volver a {
  color: #1565c0;
  cursor: pointer;
  font-size: 14px;
}

.volver a:hover {
  text-decoration: underline;
}
</style>
