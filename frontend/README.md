# Paz y Salvo Contractual SENA — Frontend (GCCON-F-088)

SPA en **Vue 3 + Quasar + Pinia + Axios + Vue Router** para la gestión del formato
institucional **GCCON-F-088**.

## Puesta en marcha

```bash
npm install
npm run dev                                   # http://localhost:9000 (proxy /api -> http://localhost:3000)
npx eslint -c ./eslint.config.js src          # lint
npm run build                                 # genera dist/spa para producción
```

Requiere el backend corriendo en `http://localhost:3000` (ver `../backend/README.md`).
Si la compilación se queda sin memoria: `NODE_OPTIONS=--max-old-space-size=1536 npx quasar build`.

## Estructura

```
src/
├── boot/axios.js                    # cliente Axios global
├── router/                          # rutas (history mode, prefijo /app) y guard de roles
├── layouts/                         # MainLayout (app) y LoginLayout (público)
├── stores/                          # Pinia: auth, solicitudes, dependencias, supervisores, contratistas...
├── services/api.js                  # cliente HTTP central (token JWT + manejo de 401)
├── utils/
│   ├── estados.js                   # etiquetas y colores de los estados del contrato
│   └── plantillasContrato.js        # tipos de plantilla y filas que aplican en cada uno
├── components/
│   ├── PlantillaContratoDialog.vue  # plantilla y firmantes de un contrato (Plantillas y certificado)
│   ├── FirmaCanvas.vue              # captura de firma manuscrita
│   └── ...
└── views/                           # páginas por rol
```

## Rutas

- Públicas: `/login`, `/recuperar`, `/restablecer`, `/cambiar-password`.
- Privadas (prefijo `/app`): `dashboard`, `solicitudes`, `solicitudes/nueva`,
  `solicitudes/certificado`, `firmas`, `dependencias`, `plantillas`, `usuarios`,
  `supervisores`, `contratistas`, `reportes`, `notificaciones`, `perfil`.

El menú y el guard de rutas filtran las vistas según el rol del usuario.

## Pantallas principales

- **Nueva solicitud** (`NuevaSolicitudPage.vue`):
  - El número de contrato es de solo lectura y muestra el consecutivo que asignará el servidor
    (`GET /api/contratos/siguiente-numero`).
  - Teléfono: mínimo 10 dígitos, solo números.
  - Fechas con calendario: la de terminación no permite días pasados ni fines de semana; la de
    inicio no permite fines de semana.
  - Fuera del horario de oficina (lunes a viernes, 8:00 a. m. – 6:00 p. m.) la solicitud queda en
    borrador y se avisa cuándo se puede enviar.
- **Certificado GCCON-F-088** (`CertificadoPdfPage.vue`):
  - *Editar Formato*: datos del encabezado (ciudad, regional, cédula, causal). Ciudad y regional
    son San Gil / Santander por defecto.
  - *Ajustar Plantilla*: el supervisor del contrato o el administrador eligen las dependencias que
    firman, solo antes de aprobar; el certificado se recarga al guardar.
  - El supervisor aprueba firmando la fila 14 ("+ firmar y aprobar") y firma las filas de las
    dependencias por las que responde.
  - Impresión en tamaño carta con el formato oficial.
- **Plantillas** (`PlantillasPage.vue`): plantilla predeterminada del coordinador y configuración
  por contrato (usa el mismo `PlantillaContratoDialog`).

## Notas

- Los datos del trámite (ciudad, regional, causal, identificación, firma, adjunto) se
  guardan en el **servidor**, no en `localStorage`.
- Las solicitudes en `Borrador` solo le aparecen a su contratista (lo filtra el servidor).
- Los estados se muestran con nombre y color únicos (`utils/estados.js`).
- Al hacer clic en una notificación se redirige al recurso correspondiente.
- Cierre de sesión por inactividad (15 minutos).
