import axios from 'axios'

/*
 * Cliente HTTP central para consumir la API de Paz y Salvo (backend_paz_y_salvo).
 * - Adjunta automáticamente el token JWT en cada petición.
 * - Expulsa al usuario (limpia sesión) cuando el token expira (HTTP 401).
 */

const API_URL = import.meta.env.VITE_API_URL || '/api'

const api = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
})

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('auth_token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  if (config.url && config.url.startsWith('/api/')) {
    config.url = config.url.substring(4)
  }
  return config
})

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status
    const url = error.config?.url || ''
    // El servidor de Vercel corta las peticiones de más de 4,5 MB con un texto (no JSON): sin esto
    // la pantalla decía "Error de conexión" al subir un archivo grande
    if (status === 413 && !error.response?.data?.mensaje) {
      error.response.data = {
        mensaje: 'El archivo es demasiado grande. El certificado debe ser un PDF de máximo 3 MB.',
      }
    }
    const mensaje = error.response?.data?.mensaje || 'Error de conexión con el servidor.'

    // Sesión expirada en rutas protegidas (no en el login, que devuelve 401 por credenciales).
    if (status === 401 && !url.includes('auth/login')) {
      localStorage.removeItem('auth_token')
      localStorage.removeItem('gccon_user')
      if (!window.location.pathname.includes('login')) {
        window.location.assign('/login')
      }
    }

    // La cuenta aún tiene la contraseña inicial: el servidor solo deja cambiarla
    if (
      status === 403 &&
      error.response?.data?.codigo === 'DEBE_CAMBIAR_PASSWORD' &&
      !window.location.pathname.includes('cambiar-password')
    ) {
      window.location.assign('/cambiar-password')
    }

    error.mensaje = mensaje
    return Promise.reject(error)
  },
)

export default api
