# Paz y Salvo Contractual SENA — Frontend (GCCON-F-088)

SPA en **Vue 3 + Quasar + Pinia + Axios + Vue Router** para la gestión del formato
institucional **GCCON-F-088**.

## Puesta en marcha

```bash
npm install
npm run dev       # http://localhost:9000 (proxy /api -> http://localhost:3000)
npm run build     # genera dist/spa para producción
```

Requiere el backend corriendo en `http://localhost:3000` (ver `../backend/README.md`).

## Estructura

```
src/
├── boot/axios.js               # cliente Axios global
├── router/                     # rutas (history mode) y guard de roles
├── layouts/                    # MainLayout (app) y LoginLayout (público)
├── stores/                     # Pinia: auth, solicitudes, dependencias, notificaciones, etc.
├── services/api.js             # cliente HTTP central (token JWT + manejo de 401)
├── utils/estados.js            # etiquetas y colores de los estados del contrato
├── components/                 # FirmaCanvas, FirmaPdfPreview, etc.
└── views/                      # páginas por rol
```

## Rutas

- Públicas: `/login`, `/recuperar`, `/restablecer`, `/cambiar-password`.
- Privadas (prefijo `/app`): `dashboard`, `solicitudes`, `solicitudes/nueva`,
  `solicitudes/certificado`, `firmas`, `dependencias`, `plantillas`, `usuarios`,
  `supervisores`, `contratistas`, `reportes`, `notificaciones`, `perfil`.

El menú y el guard de rutas filtran las vistas según el rol del usuario.

## Notas

- Los datos del trámite (ciudad, regional, causal, identificación, firma, adjunto) se
  guardan en el **servidor**, no en `localStorage`.
- Los estados se muestran con nombre y color únicos (`utils/estados.js`).
- Al hacer clic en una notificación se redirige al recurso correspondiente.
- Cierre de sesión por inactividad (15 minutos).
