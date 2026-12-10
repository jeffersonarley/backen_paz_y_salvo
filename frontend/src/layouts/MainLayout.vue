<template>
  <q-layout view="lHh Lpr lFf">
    <!-- Barra superior (con print-hide para que no salga al imprimir) -->
    <q-header elevated class="bg-primary text-white print-hide">
      <q-toolbar>
        <q-btn
          flat
          dense
          round
          icon="menu"
          aria-label="Abrir menú"
          @click="leftDrawerOpen = !leftDrawerOpen"
        />

        <q-avatar class="q-ml-sm header-logo-avatar">
          <img class="header-logo" src="../images/logo-sena.png" alt="Logo SENA" />
        </q-avatar>

        <q-toolbar-title class="titulo-app">
          <div class="text-weight-bold">GCCON-F-088</div>
          <div class="text-caption">Paz y Salvo Contractual</div>
        </q-toolbar-title>

        <!-- Botón de Notificaciones con Badge estilo WhatsApp -->
        <q-btn
          flat
          round
          icon="notifications"
          :to="{ name: 'notificaciones' }"
          class="q-mr-xs notif-btn-header"
          :aria-label="
            notifStore.totalNoLeidas > 0
              ? `Notificaciones: ${notifStore.totalNoLeidas} sin leer`
              : 'Notificaciones'
          "
        >
          <q-badge
            v-if="notifStore.totalNoLeidas > 0"
            floating
            color="red-7"
            rounded
            class="notif-badge-whatsapp text-weight-bolder"
          >
            {{ notifStore.totalNoLeidas > 99 ? '99+' : notifStore.totalNoLeidas }}
          </q-badge>
          <q-tooltip>
            {{
              notifStore.totalNoLeidas > 0
                ? `${notifStore.totalNoLeidas} notificaciones pendientes`
                : 'Notificaciones del sistema'
            }}
          </q-tooltip>
        </q-btn>

        <!-- Botón de Identidad de Usuario con Menú Desplegable -->
        <q-btn
          flat
          no-caps
          class="text-white q-ml-xs q-px-sm header-user-btn"
          :aria-label="`Menú de usuario: ${auth.usuario?.nombre || 'Usuario'}`"
        >
          <div class="row items-center no-wrap">
            <q-avatar
              size="26px"
              color="white"
              text-color="primary"
              icon="person"
              class="q-mr-sm header-user-avatar"
            />
            <span class="text-weight-medium text-body2 q-mr-xs ellipsis gt-xs" style="max-width: 190px">
              {{ textoUsuarioHeader }}
            </span>
            <q-icon name="arrow_drop_down" size="22px" class="header-user-flecha" />
          </div>
          <q-tooltip>Sesión iniciada: {{ rolLegible }}</q-tooltip>

          <q-menu auto-close anchor="bottom right" self="top right">
            <div class="q-pa-md bg-grey-1" style="min-width: 240px">
              <div class="row items-center q-mb-xs">
                <q-avatar
                  size="38px"
                  color="primary"
                  text-color="white"
                  icon="person"
                  class="q-mr-sm"
                />
                <div class="column">
                  <div class="text-weight-bold text-body2 text-grey-9">
                    {{ auth.usuario?.nombre || 'Usuario del Sistema' }}
                  </div>
                  <div class="text-caption text-primary text-weight-bold">
                    {{ rolLegible }}
                  </div>
                </div>
              </div>
              <div v-if="auth.usuario?.correo" class="text-caption text-grey-6 ellipsis q-mt-xs">
                {{ auth.usuario.correo }}
              </div>
            </div>

            <q-separator />

            <q-list>
              <q-item clickable :to="{ name: 'perfil' }">
                <q-item-section avatar>
                  <q-icon name="person" color="grey-8" />
                </q-item-section>
                <q-item-section>Mi Perfil</q-item-section>
              </q-item>

              <q-separator />

              <q-item clickable @click="cerrarSesion">
                <q-item-section avatar>
                  <q-icon name="logout" color="negative" />
                </q-item-section>
                <q-item-section class="text-negative text-weight-bold">
                  Cerrar Sesión
                </q-item-section>
              </q-item>
            </q-list>
          </q-menu>
        </q-btn>
      </q-toolbar>
    </q-header>

    <!-- Menú lateral (con print-hide para que desaparezca al imprimir) -->
    <q-drawer
      v-model="leftDrawerOpen"
      show-if-above
      bordered
      :width="250"
      class="bg-grey-1 print-hide"
    >
      <q-list padding>
        <q-item-label header class="text-primary text-weight-bold"> MENÚ PRINCIPAL </q-item-label>

        <q-item
          v-for="item in menuItems"
          :key="item.name"
          clickable
          v-ripple
          :to="item.to"
          :exact="item.exact"
          active-class="text-primary text-weight-bold bg-green-1"
          @click="cerrarDrawerEnMovil"
        >
          <q-item-section avatar>
            <q-icon :name="item.icon" />
          </q-item-section>
          <q-item-section>{{ item.label }}</q-item-section>
        </q-item>

        <q-separator class="q-my-sm" />

        <q-item
          clickable
          v-ripple
          :to="{ name: 'perfil' }"
          active-class="text-primary text-weight-bold bg-green-1"
          @click="cerrarDrawerEnMovil"
        >
          <q-item-section avatar>
            <q-icon name="person" />
          </q-item-section>
          <q-item-section>Perfil</q-item-section>
        </q-item>
      </q-list>
    </q-drawer>

    <!-- Contenido -->
    <q-page-container>
      <!-- Con otro codigo en la misma vista (p. ej. de un certificado a otro con Atrás/Adelante) la
           vista se monta de nuevo para no seguir mostrando la solicitud anterior -->
      <router-view :key="claveVista" />
    </q-page-container>
  </q-layout>
</template>

<script setup>
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useQuasar } from 'quasar'
import { useAuthStore } from '../stores/authStore.js'
import { useNotificacionesStore } from '../stores/useNotificacionesStore.js'

const normalizarRol = (valor) => {
  const v = String(valor || '')
    .trim()
    .toUpperCase()
    .replace(/[\s_-]+/g, '')
  if (v.includes('ADMIN')) return 'ADMINISTRADOR'
  if (v.includes('SUPER')) return 'SUPERVISOR'
  if (v.includes('RESPONSABLE')) return 'RESPONSABLE_AREA'
  if (v.includes('CONTRAT')) return 'CONTRATISTA'
  return v
}

const $q = useQuasar()
// En pantallas pequeñas el menú empieza cerrado (antes se abría encima del contenido al entrar)
const leftDrawerOpen = ref($q.screen.gt.sm)
const router = useRouter()
const route = useRoute()
const auth = useAuthStore()
const notifStore = useNotificacionesStore()

// El certificado carga su solicitud al montarse: si solo cambia el codigo (Atrás/Adelante entre
// dos certificados) se vuelve a montar. Las demás vistas se reutilizan como siempre.
const claveVista = computed(() =>
  route.name === 'certificado-pdf' ? `certificado:${route.query.codigo || ''}` : String(route.name || ''),
)

// ---- Control de inactividad (RF-03) ----
const TIEMPO_INACTIVIDAD = 15 * 60 * 1000 // 15 minutos
let timeoutInactividad = null
const EVENTOS_ACTIVIDAD = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click']

// La sesión es una sola para todas las pestañas (localStorage): la última actividad también se
// comparte, para que una pestaña olvidada no cierre la sesión de la que se está usando
const CLAVE_ULTIMA_ACTIVIDAD = 'ultima_actividad'
let ultimaEscritura = 0

const ultimaActividadCompartida = () => {
  const valor = Number(localStorage.getItem(CLAVE_ULTIMA_ACTIVIDAD))
  return Number.isFinite(valor) ? valor : 0
}

const programarCierre = (espera) => {
  if (timeoutInactividad) clearTimeout(timeoutInactividad)
  timeoutInactividad = setTimeout(cerrarPorInactividad, espera)
}

const registrarActividad = () => {
  const ahora = Date.now()
  // mousemove y scroll llegan muy seguido: se guarda como mucho cada 5 segundos
  if (ahora - ultimaEscritura > 5000) {
    ultimaEscritura = ahora
    try {
      localStorage.setItem(CLAVE_ULTIMA_ACTIVIDAD, String(ahora))
    } catch {
      /* noop */
    }
  }
  programarCierre(TIEMPO_INACTIVIDAD)
}

function cerrarPorInactividad() {
  // Otra pestaña tuvo actividad: se espera lo que le falta a esa actividad
  const restante = ultimaActividadCompartida() + TIEMPO_INACTIVIDAD - Date.now()
  if (restante > 1000) {
    programarCierre(restante)
    return
  }
  auth.logout()
  $q.notify({ type: 'warning', message: 'Sesión cerrada por inactividad.' })
  router.push('/login')
}

onMounted(() => {
  notifStore.cargarNotificaciones()
  // Control de inactividad (RF-03)
  EVENTOS_ACTIVIDAD.forEach((e) => window.addEventListener(e, registrarActividad))
  registrarActividad()
})

onBeforeUnmount(() => {
  if (timeoutInactividad) clearTimeout(timeoutInactividad)
  EVENTOS_ACTIVIDAD.forEach((e) => window.removeEventListener(e, registrarActividad))
})

// Al cambiar de cuenta se recargan los avisos. Al cerrar sesión (usuario null) no: la consulta
// saldría sin token, el servidor respondería 401 y la página se recargaba entera.
watch(
  () => auth.usuario,
  (usuario) => {
    if (usuario) notifStore.cargarNotificaciones()
  },
)

const rolLegible = computed(() => {
  const r = normalizarRol(auth.usuario?.rol || auth.rolUsuario)
  if (r === 'ADMINISTRADOR') return 'Administrador General'
  if (r === 'SUPERVISOR') return 'Supervisor'
  if (r === 'RESPONSABLE_AREA') return 'Responsable de Área'
  if (r === 'CONTRATISTA') return 'Contratista'
  return auth.usuario?.rol || 'Usuario'
})

const textoUsuarioHeader = computed(() => {
  if (!auth.usuario) return 'Usuario'
  const nom = (auth.usuario.nombre || '').trim()
  if (nom.includes('Administrador General')) {
    return 'Administrador General'
  }
  return nom || rolLegible.value
})

// Reacciona en vivo si la pantalla cambia de tamaño (p. ej. al usar
// las DevTools en modo responsivo, o al rotar/redimensionar la ventana)
watch(
  () => $q.screen.gt.sm,
  (esPantallaGrande) => {
    leftDrawerOpen.value = esPantallaGrande
  },
)

const menuBase = [
  {
    name: 'dashboard',
    label: 'Dashboard',
    to: { name: 'dashboard' },
    icon: 'dashboard',
    exact: true,
    roles: ['ADMINISTRADOR', 'SUPERVISOR', 'CONTRATISTA', 'RESPONSABLE_AREA'],
  },
  {
    name: 'supervisores',
    label: 'Supervisores',
    to: { name: 'supervisores' },
    icon: 'supervisor_account',
    exact: false,
    roles: ['ADMINISTRADOR'],
  },
  {
    name: 'responsables',
    label: 'Responsables de área',
    to: { name: 'responsables' },
    icon: 'how_to_reg',
    exact: false,
    roles: ['ADMINISTRADOR', 'SUPERVISOR'],
  },
  {
    name: 'contratistas',
    label: 'Contratistas',
    to: { name: 'contratistas' },
    icon: 'description',
    exact: false,
    roles: ['ADMINISTRADOR', 'SUPERVISOR'],
  },
  {
    name: 'dependencias',
    label: 'Dependencias',
    to: { name: 'dependencias' },
    icon: 'business',
    exact: false,
    roles: ['ADMINISTRADOR', 'SUPERVISOR'],
  },
  {
    name: 'plantillas',
    label: 'Plantillas',
    to: { name: 'plantillas' },
    icon: 'tune',
    exact: false,
    roles: ['ADMINISTRADOR', 'SUPERVISOR'],
  },
  {
    name: 'solicitudes',
    label: 'Solicitudes',
    to: { name: 'solicitudes' },
    icon: 'assignment',
    exact: false,
    roles: ['ADMINISTRADOR', 'SUPERVISOR', 'CONTRATISTA', 'RESPONSABLE_AREA'],
  },
  {
    name: 'firmas',
    label: 'Firmas',
    to: { name: 'firmas' },
    icon: 'draw',
    exact: false,
    roles: ['RESPONSABLE_AREA', 'SUPERVISOR'],
  },
  {
    name: 'reportes',
    label: 'Reportes',
    to: { name: 'reportes' },
    icon: 'bar_chart',
    exact: false,
    roles: ['ADMINISTRADOR', 'SUPERVISOR'],
  },
  {
    name: 'auditoria',
    label: 'Auditoría',
    to: { name: 'auditoria' },
    icon: 'history',
    exact: false,
    roles: ['ADMINISTRADOR'],
  },
]

const menuItems = computed(() => {
  const u = auth.usuario || (typeof window !== 'undefined' ? JSON.parse(localStorage.getItem('gccon_user') || 'null') : null)
  const rolActual = normalizarRol(u?.rol || auth.rolUsuario)
  if (!rolActual) return []

  return menuBase.filter((item) => item.roles.some((rol) => normalizarRol(rol) === rolActual))
})

function cerrarSesion() {
  $q.dialog({
    title: 'Cerrar sesión',
    message: '¿Desea cerrar la sesión?',
    cancel: {
      label: 'Cancelar',
      flat: true,
      textColor: 'primary',
      noCaps: false,
    },
    ok: {
      label: 'Cerrar sesión',
      unelevated: true,
      color: 'green-1',
      textColor: 'primary',
      noCaps: false,
    },
    persistent: true,
  }).onOk(() => {
    auth.logout()
    router.push('/login')
  })
}

function cerrarDrawerEnMovil() {
  if ($q.screen.lt.md) {
    leftDrawerOpen.value = false
  }
}
</script>

<style scoped>
/* En celulares angostos el título no debe quedar cortado bajo la campana de notificaciones */
@media (max-width: 420px) {
  .titulo-app {
    font-size: 17px;
    padding-right: 4px;
  }
}
/* Hasta 300px: márgenes y botones más compactos para que el título se lea completo */
@media (max-width: 380px) {
  .q-toolbar {
    padding: 0 4px;
  }
  .header-logo-avatar {
    font-size: 34px;
    margin-left: 2px;
  }
  .header-logo {
    width: 28px;
  }
  .titulo-app {
    font-size: 15px;
    padding: 0 2px 0 6px;
  }
  .titulo-app .text-caption {
    font-size: 11px;
    line-height: 1.2;
  }
  .notif-btn-header {
    margin-right: 0;
    padding: 4px;
  }
  .header-user-btn {
    margin-left: 0;
    padding: 4px 6px;
  }
  .header-user-avatar {
    margin-right: 0;
  }
  .header-user-flecha {
    display: none;
  }
}
.header-logo {
  filter: brightness(0) invert(1);
  width: 34px;
  height: auto;
}

.header-user-btn {
  border-radius: 8px;
  padding: 4px 10px;
  transition: background-color 0.2s ease;
}
.header-user-btn:hover {
  background-color: rgba(255, 255, 255, 0.15);
}

.notif-btn-header {
  position: relative;
}

.notif-badge-whatsapp {
  top: 3px;
  right: 3px;
  font-size: 11px;
  min-height: 19px;
  min-width: 19px;
  padding: 0 4px;
  border: 2px solid #2e7d32;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.35);
  display: flex;
  align-items: center;
  justify-content: center;
  animation: pulse-whatsapp 2.5s infinite ease-in-out;
}

@keyframes pulse-whatsapp {
  0% {
    transform: scale(1);
  }
  50% {
    transform: scale(1.12);
  }
  100% {
    transform: scale(1);
  }
}

/* Reglas definitivas para impresión y PDF */
</style>
