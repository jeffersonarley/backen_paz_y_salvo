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
  `supervisores`, `responsables`, `contratistas`, `reportes`, `auditoria`, `notificaciones`,
  `perfil` y `no-permisos`.

El menú y el guard de rutas filtran las vistas según el rol del usuario; una ruta sin permiso
lleva a `/app/no-permisos`.

## Pantallas principales

- **Nueva solicitud** (`NuevaSolicitudPage.vue`):
  - El número de contrato es de solo lectura y muestra el consecutivo que asignará el servidor
    (`GET /api/contratos/siguiente-numero`).
  - Teléfono: mínimo 10 dígitos, solo números.
  - Fechas con calendario: inicio y terminación en días hábiles; la terminación no permite días
    pasados y debe quedar entre 15 días y 1 mes después del inicio.
  - Fuera del horario de oficina (lunes a viernes, 8:00 a. m. – 6:00 p. m.) la solicitud queda en
    borrador y se avisa cuándo se puede enviar.
- **Certificado GCCON-F-088** (`CertificadoPdfPage.vue`):
  - *Editar Formato*: datos del encabezado (ciudad, regional, cédula, causal). Ciudad y regional
    son San Gil / Santander por defecto. El contratista lo usa en Borrador o Rechazado; el
    supervisor, su apoyo o el administrador, solo en Borrador. Las zonas clicables del formato
    abren la edición solo a quien puede editar.
  - *Ajustar Plantilla*: el supervisor del contrato (o su apoyo de supervisión) o el administrador
    eligen las dependencias que firman, solo con la solicitud en Borrador (en revisión queda fija;
    para ajustarla se devuelve); el certificado se recarga al guardar.
  - Los nombres de los responsables y de las dependencias se muestran como **texto** (sin
    `v-html`): los saltos de línea del nombre oficial de la dependencia se parten con `lineasDe()`.
  - El supervisor aprueba firmando la fila 14 ("+ firmar y aprobar") y firma las filas de las
    dependencias por las que responde.
  - Impresión en tamaño carta con el formato oficial.
- **Plantillas** (`PlantillasPage.vue`): plantilla predeterminada del coordinador y configuración
  por contrato (usa el mismo `PlantillaContratoDialog`).
- **Responsables** (`ResponsablesPage.vue`): el Administrador y el Supervisor crean Responsables de
  Área; el Supervisor edita y desactiva solo los que él creó.
- **Supervisores** (`SupervisoresPage.vue`): asignación del **apoyo de supervisión** de cada
  coordinador.
- **Reportes** (`ReportesPage.vue`): filtros, gráficas y exportación CSV (separador `;`, BOM y
  protección contra fórmulas de Excel).

## Notas

- Los datos del trámite (ciudad, regional, causal, identificación, firma, adjunto) se
  guardan en el **servidor**, no en `localStorage`.
- Las solicitudes en `Borrador` solo le aparecen a su contratista (lo filtra el servidor).
- Los estados se muestran con nombre y color únicos (`utils/estados.js`).
- Al hacer clic en una notificación se redirige al recurso correspondiente.
- Cierre de sesión por inactividad (15 minutos).
- **Seguridad en producción:** `vercel.json` envía una CSP estricta a las páginas de la SPA
  (`script-src 'self'`, imágenes `data:`/`blob:` para firmas y PDF, `frame-ancestors 'none'`). No
  use `v-html` con datos del servidor, scripts en línea ni recursos de otros dominios sin agregarlos
  a la CSP.
- **Dependencias:** Vercel compila con `npm ci`, así que el `package-lock.json` define las versiones
  que llegan a producción (`npm audit` sin vulnerabilidades al 06/12/2026).
