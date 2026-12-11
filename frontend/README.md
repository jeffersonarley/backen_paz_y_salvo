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
│   ├── FirmaCanvas.vue              # captura de firma manuscrita (dibujar, pegar o cargar)
│   ├── FirmaPdfPreview.vue          # vista previa de una firma
│   ├── InventarioBienes.vue         # bienes de la solicitud
│   ├── BienesFaltantes.vue          # bienes que un área marcó como pendientes al rechazar
│   ├── RequisitosPassword.vue       # requisitos de la contraseña mientras se escribe
│   ├── DashboardCard.vue, EstadoPantalla.vue, AuthShell.vue
└── views/                           # páginas por rol (no hay vistas ni componentes sin uso)
```

## Rutas

- Públicas: `/login`, `/recuperar`, `/restablecer`, `/cambiar-password`.
- Privadas (prefijo `/app`): `dashboard`, `solicitudes`, `solicitudes/nueva`,
  `solicitudes/certificado`, `firmas`, `dependencias`, `plantillas`, `usuarios`,
  `supervisores`, `responsables`, `contratistas`, `reportes`, `auditoria`, `notificaciones`,
  `perfil` y `no-permisos`.

El menú y el guard de rutas filtran las vistas según el rol del usuario; una ruta sin permiso
lleva a `/app/no-permisos`. El título de la pestaña se pone en `afterEach` con la ruta final
(después de redirigir; la 404 dice «Página no encontrada»). El certificado se vuelve a montar
cuando solo cambia su `codigo` (Atrás/Adelante entre dos certificados).

## Pantallas principales

- **Nueva solicitud** (`NuevaSolicitudPage.vue`):
  - El número de contrato es de solo lectura y muestra el consecutivo que asignará el servidor
    (`GET /api/contratos/siguiente-numero`).
  - Teléfono: exactamente 10 dígitos, solo números (descarta letras y espacios; quita el +57 al pegar).
  - Fechas con calendario: inicio y terminación en días hábiles; la terminación no permite días
    pasados y debe quedar entre 15 días y 1 mes después del inicio.
  - Fuera del horario de oficina (lunes a viernes, 8:00 a. m. – 6:00 p. m.) la solicitud queda en
    borrador y se avisa cuándo se puede enviar.
  - «Volver» y «Cancelar» regresan a la vista de donde llegó. Si hay datos escritos sin registrar,
    pregunta antes de salir («Seguir editando» / «Salir sin guardar»); al cerrar sesión no pregunta.
- **Certificado GCCON-F-088** (`CertificadoPdfPage.vue`):
  - *Editar Formato*: clasificación de la información, ciudad, dirección u oficina donde se ejecutó
    el contrato (por defecto «Centro Agroturístico y jurisdicción», máx. 100 caracteres) y causal de
    terminación. Ciudad y regional son San Gil / Santander por defecto. Solo el contratista lo usa,
    en Borrador o Rechazado; si algo está mal, la supervisión devuelve la solicitud. Las zonas
    clicables del formato abren la edición solo a quien puede editar.
  - *Ajustar Plantilla*: el supervisor del contrato (o su apoyo de supervisión) o el administrador
    eligen las dependencias que firman durante la revisión (`EnProceso`), antes de aprobar; al
    aprobar queda fija. El certificado se recarga al guardar. Las personas que se pueden asignar
    salen de `GET /api/usuarios/firmantes` (también disponible para el apoyo de supervisión).
  - Una solicitud devuelta muestra al contratista el aviso «Su supervisor devolvió la solicitud
    para corrección» con el motivo. Si alguien abre una solicitud que no puede ver (por ejemplo,
    un borrador ajeno), aparece «No puede ver esta solicitud» con el motivo y un botón para volver,
    sin el formato ni sus acciones.
  - «Almacén e Inventarios» es una fila fija del formato sin casilla de firma (se cumple con el
    reporte de Mi Inventario anexo). Una casilla ya firmada admite la firma opcional de otro
    responsable de la misma dependencia.
  - Los nombres de los responsables y de las dependencias se muestran como **texto** (sin
    `v-html`): los saltos de línea del nombre oficial de la dependencia se parten con `lineasDe()`.
  - El supervisor aprueba firmando la fila 14 ("+ firmar y aprobar") y firma las filas de las
    dependencias por las que responde.
  - Impresión en tamaño carta con el formato oficial.
- **Solicitudes** (`SolicitudesPage.vue`): ordenada por estado (primero «En revisión», luego
  Pendiente de Firmas, Firma del Contratista, Rechazado, Borrador y Paz y Salvo) y, dentro de cada
  estado, de la más reciente a la más antigua; la columna Estado ordena con ese mismo criterio. Búsqueda de texto y filtros por estado (con cuántas hay
  de cada uno), dependencia, supervisor (solo si la lista tiene más de uno) y rango de fecha de
  terminación. Se combinan, muestran «Mostrando X de Y», se limpian con «Limpiar filtros» y se
  conservan en la pestaña (por usuario) al ir al certificado y volver. El botón «Firmar» solo aparece
  si el usuario tiene una casilla pendiente en esa solicitud (`mi_casilla_pendiente`); quien ya firmó
  no lo ve.
- **Contraseñas** (`RequisitosPassword.vue`, Perfil, Cambiar y Restablecer contraseña): la lista de
  requisitos incluye «Un carácter especial (! @ # . - _)»; la ñ y las tildes no cuentan.
- **Plantillas** (`PlantillasPage.vue`): plantilla predeterminada del coordinador y configuración
  por contrato (usa el mismo `PlantillaContratoDialog`). Los contratos en revisión, los únicos
  cuya plantilla se ajusta, aparecen primero.
- **Contratistas** (`ContratistasPage.vue`): el Supervisor crea y edita a sus contratistas; el
  Administrador ve todos y les cambia el supervisor. «Mostrar inactivos» muestra los desactivados;
  en ellos el Administrador tiene **«Eliminar cuenta»** (icono de papelera, con confirmación), que
  solo borra la cuenta si no tiene historial (`DELETE /api/usuarios/:id`; si tiene, el servidor
  responde `409` y sigue desactivada). Teléfono de 10 dígitos y contraseña con carácter especial.
- **Dependencias** (`DependenciasPage.vue`): crear, renombrar, activar o desactivar y asignar
  responsables. El código (DEP-01…) es solo el número de fila: no se escribe al crear. La lista se
  recarga al entrar.
- **Responsables** (`ResponsablesPage.vue`): el Administrador y el Supervisor crean Responsables de
  Área; el Supervisor edita y desactiva cualquiera, pero el correo, la contraseña y el rol solo de
  los que él creó.
- **Firmas** (`FirmasPage.vue`): bandeja de casillas pendientes de su área e historial. Si un
  Responsable de Área no tiene dependencia asignada, la bandeja se lo indica en lugar de «Todo al
  día». Quien tiene casillas pendientes de varias dependencias en la misma solicitud elige en el
  diálogo de firma o de rechazo por cuál responde (se envía `dependencia_id`); con una sola, el
  diálogo la nombra. Aprobar exige la firma: con el recuadro vacío avisa «Dibuje, pegue o cargue su
  firma antes de firmar» (el servidor también la exige).
- **Supervisores** (`SupervisoresPage.vue`): asignación del **apoyo de supervisión** de cada
  coordinador. La lista se recarga al entrar.
- **Mi perfil** (`PerfilPage.vue`): cambiar la contraseña y, el coordinador, elegir su apoyo y marcar
  periodos de no disponible. Nombre, correo, documento y dependencias solo los cambia el
  administrador (son los datos con los que se firma).
- **Reportes** (`ReportesPage.vue`): filtros, gráficas y exportación CSV (separador `;`, BOM y
  protección contra fórmulas de Excel).

## Notas

- Los datos del trámite (ciudad, regional, causal, identificación, firma, adjunto) se
  guardan en el **servidor**, no en `localStorage`.
- Las solicitudes en `Borrador`, también las devueltas por el supervisor, solo le aparecen a su
  contratista (lo filtra el servidor). El inicio del supervisor y del administrador ya no lista
  devueltas.
- **Acciones de las tablas:** los botones de cada fila van dentro de `.acciones-fila` y usan las
  clases globales de `src/css/app.scss`: `.btn-accion` (solo icono, 36×36, esquina suave, se
  eleva y toma un fondo de su color al pasar el cursor), `.btn-accion--<gesto>` (`editar`,
  `devolver`, `plazo`, `apoyo`, `ver`, `alerta`) y `.btn-accion-principal` (botones con texto
  como Aprobar, Enviar o Firmar). Respetan `prefers-reduced-motion`. Los botones de solo icono
  llevan `aria-label`. Use las mismas clases en las tablas nuevas.
- **Responsividad:** probada desde 300 px de ancho. Por debajo de 600 px las tablas con
  `.tabla-movil` pasan a tarjetas, sus `.acciones-fila` bajan de línea si no caben y las etiquetas
  (`q-badge`, `q-chip`) con nombres largos parten el texto en varias líneas; por debajo de
  380 px el encabezado se compacta y los filtros de fecha con `.col-fecha` ocupan cada uno su fila.
  Entre 600 y 1023 px la última columna de una `.tabla-movil` queda fija a la derecha (los botones
  de acciones); si la última columna de la tabla no es de acciones (Detalle, Responsables, Estado…),
  agréguele `sin-columna-fija`, o taparía las demás columnas.
  El formato GCCON-F-088 del certificado se desplaza de lado dentro de su recuadro.
- **Plantillas** (`utils/plantillasContrato.js`, igual que el servidor): solo la Personalizada
  se edita; con una predefinida el diálogo muestra sus dependencias en modo consulta.
- Los estados se muestran con nombre y color únicos (`utils/estados.js`). Ahí mismo están los dos
  órdenes de estados: `PRIORIDAD_ESTADOS` (listas: lo que espera revisión primero) y `ORDEN_TRAMITE`
  (conteos y gráficas, de principio a fin). Use `compararEstados` y `ordenColumnaEstado` en vez de
  listas propias en cada vista.
- Al hacer clic en una notificación que pide una acción (revisar, firmar, corregir) se abre el
  recurso correspondiente; los avisos solo informativos no redirigen.
- **Notificaciones** (`stores/useNotificacionesStore.js`): se arman en el navegador a partir de las
  solicitudes (no hay colección en el servidor). El id de cada aviso lleva la vuelta del trámite
  (`cicloAviso`: fecha del envío, del rechazo o de la aprobación del supervisor), así un segundo
  rechazo o un reenvío vuelve a salir como no leído. Se eliminan solas a los 7 días
  (`DIAS_VIGENCIA_NOTIFICACIONES`) y el botón «Eliminar leídas» (con confirmación) las quita de la
  lista. Leídas y eliminadas se guardan por usuario en `localStorage` (`notifs_leidas_<id>`,
  `notifs_eliminadas_<id>`, máx. 1000 ids): en otro navegador o equipo vuelven a aparecer.
- Cierre de sesión por inactividad (15 minutos). La última actividad se comparte entre pestañas
  (`localStorage.ultima_actividad`): una pestaña olvidada no cierra la sesión de la que se usa.
- **Seguridad en producción:** `vercel.json` envía una CSP estricta a las páginas de la SPA
  (`script-src 'self'`, imágenes `data:`/`blob:` para firmas y PDF, `frame-ancestors 'none'`). No
  use `v-html` con datos del servidor, scripts en línea ni recursos de otros dominios sin agregarlos
  a la CSP.
- **Dependencias:** Vercel compila con `npm ci`, así que el `package-lock.json` define las versiones
  que llegan a producción (`npm audit` sin vulnerabilidades al 06/12/2026).
