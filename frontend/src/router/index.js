import { defineRouter } from '#q-app'
import {
  createMemoryHistory,
  createRouter,
  createWebHashHistory,
  createWebHistory,
} from 'vue-router'

import { Notify } from 'quasar'
import routes from './routes.js'
import { useAuthStore } from '../stores/authStore.js'
import { sesionInactiva } from '../utils/inactividad.js'

export default defineRouter(() => {
  const createHistory = import.meta.env.QUASAR_SERVER
    ? createMemoryHistory
    : import.meta.env.QUASAR_VUE_ROUTER_MODE === 'history'
      ? createWebHistory
      : createWebHashHistory

  const Router = createRouter({
    scrollBehavior: () => ({ left: 0, top: 0 }),
    routes,
    history: createHistory(import.meta.env.QUASAR_VUE_ROUTER_BASE),
  })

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

  // Navigation Guard moderno (retornos directos sin callbacks next)
  Router.beforeEach((to) => {
    const usuarioRaw = localStorage.getItem('gccon_user')
    const usuario = usuarioRaw ? JSON.parse(usuarioRaw) : null

    // Páginas públicas: se pueden abrir aunque quede guardada una sesión anterior (por ejemplo,
    // una cuenta que nunca terminó el cambio obligatorio de contraseña).
    if (['login', 'recuperar', 'restablecer'].includes(to.name)) {
      return true
    }

    if (!usuario && (to.path.startsWith('/app') || to.name === 'cambiar-password')) {
      return { name: 'login' }
    }

    // RF-03: si la sesión quedó abierta sin actividad más de 15 minutos (por ejemplo, se cerró la
    // pestaña y se volvió después), se cierra antes de mostrar cualquier vista interna
    if (sesionInactiva()) {
      useAuthStore().logout()
      Notify.create({ type: 'warning', message: 'Sesión cerrada por inactividad.' })
      return { name: 'login' }
    }

    // M-16: forzar el cambio de contraseña antes de usar la app
    if (usuario?.debeCambiarPassword && to.name !== 'cambiar-password') {
      return { name: 'cambiar-password' }
    }

    const rolesPermitidos = Array.isArray(to.meta?.roles) ? to.meta.roles : []
    if (rolesPermitidos.length > 0) {
      const rolActual = normalizarRol(usuario?.rol || usuario?.role)
      const tieneRol = rolesPermitidos.some((rol) => normalizarRol(rol) === rolActual)
      if (!tieneRol) {
        return { name: 'no-permisos' }
      }
    }

    return true
  })

  // El título se pone con la ruta final, ya resueltas las redirecciones (p. ej. a "Sin permisos").
  // Una ruta sin título muestra solo el nombre del formato y no el de la vista anterior.
  Router.afterEach((to, _from, fallo) => {
    // Una navegación cancelada (p. ej. "Seguir editando") deja la vista y el título como estaban
    if (fallo) return
    document.title = to.meta?.titulo ? `${to.meta.titulo} - GCCON-F-088` : 'GCCON-F-088'
  })

  // Tras publicar una versión nueva, quien ya tenía la aplicación abierta pide archivos que ya
  // no existen ("Failed to fetch dynamically imported module"). En ese caso se recarga la página
  // una sola vez para tomar la versión nueva (sin bucles si el error persiste).
  if (typeof window !== 'undefined') {
    const CLAVE_RECARGA = 'recarga_por_version_nueva'
    const ERROR_DE_VERSION =
      /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i

    const recargarUnaVez = (destino) => {
      const ultima = Number(sessionStorage.getItem(CLAVE_RECARGA) || 0)
      if (Date.now() - ultima < 10000) return false
      sessionStorage.setItem(CLAVE_RECARGA, String(Date.now()))
      if (destino) window.location.assign(destino)
      else window.location.reload()
      return true
    }

    Router.onError((err, to) => {
      if (ERROR_DE_VERSION.test(String(err?.message || err))) {
        const base = String(import.meta.env.QUASAR_VUE_ROUTER_BASE || '/').replace(/\/$/, '')
        recargarUnaVez(to?.fullPath ? base + to.fullPath : null)
      }
    })

    // Vite avisa con este evento cuando falla la precarga de un archivo de la versión anterior
    window.addEventListener('vite:preloadError', (evento) => {
      if (recargarUnaVez(null)) evento.preventDefault()
    })
  }

  return Router
})
