# Paz y Salvo Contractual SENA — Backend (GCCON-F-088)

API REST en **Node.js + Express + MongoDB** para la gestión del formato institucional
**GCCON-F-088** de paz y salvo contractual del SENA. Implementa autenticación segura,
cadena jerárquica de usuarios, registro contractual con inventario de bienes, validación
del supervisor, ronda de firmas por dependencia con criptografía (SHA-256), motor de PDF
(PDFKit), recuperación de contraseña, gestión de plantillas y auditoría.

---

## 0. Puesta en marcha local (para el equipo que clona)

```bash
# 1) Backend
cd backend
npm install
cp .env.example .env     # configura MONGODB_URI, JWT_SECRET y HASH_SECRET
npm run seed:admin       # crea el Administrador inicial (SEED_ADMIN_* en .env)
node server.js           # http://localhost:3000

# 2) Frontend (otra terminal)
cd frontend
npm install
npm run dev              # http://localhost:9000 (el proxy /api -> :3000 ya está configurado)
```

### Datos de prueba (usuarios y dependencias del formato)

> Los scripts de esta sección y de la siguiente no están en el repositorio (solo `scripts/seedAdmin.js`): se conservan en la copia local del equipo.

`scripts/reiniciarDatosFormato.js` deja la base lista para probar el formato GCCON-F-088:

- Borra solicitudes, bienes, firmas, adjuntos, auditoría, dependencias y usuarios, **conservando
  solo al administrador** indicado en `CONSERVAR_ADMIN`.
- Crea las 13 dependencias del formato con su responsable, el supervisor (que además responde por
  "Entrega Carné / Secretaría General" y "Coordinación Académica") y 5 contratistas de prueba.
- Todas las cuentas quedan con una contraseña inicial definida en el script y **deben cambiarla al
  ingresar**.
- Sin `--confirmar` solo muestra lo que haría (simulación). La URI nunca se imprime.

```powershell
cd backend
$env:DB_URI = Read-Host "URI de la base"
$env:CONSERVAR_ADMIN = "correo-del-admin@dominio.com"
node scripts/reiniciarDatosFormato.js              # simulación
node scripts/reiniciarDatosFormato.js --confirmar  # aplica los cambios
```

Otros scripts de operación (los de unión, diagnóstico, roles y documentos leen la base de `DB_URI`; los seeds usan `MONGODB_URI` del `.env`):

| Script | Uso |
|---|---|
| `scripts/unirCuentaSupervisorResponsable.js` | Une la cuenta de Responsable de Área de un supervisor a su cuenta de Supervisor (una sola cuenta firma ambas cosas). Idempotente. |
| `scripts/diagnosticoCuenta.js <id\|correo\|documento>` | Solo lectura: muestra correo, rol, si está activa o bloqueada, y comprueba si una contraseña coincide (se escribe oculta). |
| `scripts/seedAdmin.js` / `seedSupervisor.js` | Administrador inicial / supervisor de prueba. |
| `scripts/normalizarRoles.js`, `migrarDatos.js`, `verificarDocumentos.js` | Mantenimiento de datos legacy. |

> Notas: la política exige contraseñas de 8 a 128 caracteres (mayúscula, minúscula, número y carácter especial).
> Tras **10** intentos fallidos la cuenta se bloquea 3 min.
> Con Atlas (`mongodb+srv://`) los scripts usan DNS públicos si el DNS del equipo no resuelve SRV.

---

## 1. Requisitos previos

- **Node.js** >= 20 (probado con v22)
- **MongoDB** corriendo en `mongodb://127.0.0.1:27017`
- Variables de entorno (`.env`)

```bash
cd backend
npm install
npm run dev          # arranque con nodemon
# o
npm start            # arranque con node

npm test             # suite de tests (Jest + supertest)

npm run seed:admin        # crea el Administrador inicial (idempotente)
npm run seed:supervisor   # crea un Supervisor de prueba
npm run migrar            # migra/limpieza de datos legacy
```

### Frontend (`frontend/`)

SPA en **Vue 3 + Quasar**. Se ejecuta en el puerto `9000` con proxy de `/api` hacia el backend
en `http://localhost:3000`. Ver `../frontend/README.md`.

### Variables de entorno (`.env`)

Copia `.env.example` a `.env` y configura:

```
PORT=3000
MONGODB_URI=        # OBLIGATORIO; no hay valor por defecto
JWT_SECRET=         # OBLIGATORIO (mín. 32 caracteres en producción)
HASH_SECRET=        # OBLIGATORIO en producción: HMAC de los códigos de verificación de firmas
EMAIL_USER=         # cuenta de Gmail REMITENTE de todos los correos del sistema
EMAIL_PASS=         # contraseña de aplicación de Google de esa cuenta
FRONTEND_URL=       # URL del frontend (enlaces de los correos y de recuperación)
APP_URL=            # URL pública (QR de verificación del PDF)
CORS_ORIGIN=        # lista blanca de orígenes (separada por comas)
RATE_LIMIT_MAX=10   # peticiones por ventana de 3 min en el login
API_RATE_LIMIT_MAX= # límite global en /api por usuario (sin sesión, por IP); ventana de 15 min, 600 por defecto
HORARIO_OFICINA=    # "off" desactiva el horario de envío (8:00–18:00 L–V); en NODE_ENV=test está desactivado salvo "on"
TRUST_PROXY=        # saltos de proxy de confianza (Vercel)
ENABLE_DOCS=        # "true" habilita /api-docs en producción
```

### Instalación desde cero (clonar en una máquina nueva)

> El archivo `.env` **no está versionado** (está en `.gitignore`), por eso al clonar
> el repositorio no existe y el backend necesita crearlo para conectarse a MongoDB.

```bash
# 1. Backend
cd backend
cp .env.example .env      # edita MONGODB_URI si usas Atlas u otra BD
npm install
npm run seed:admin        # crea el usuario Administrador (necesario para el login)
npm run seed:supervisor   # opcional: crea un Supervisor de prueba
npm run dev               # http://localhost:3000

# 2. Frontend (en otra terminal)
cd frontend
npm install
npm run dev               # http://localhost:9000 (proxy /api -> :3000)
```

Accesos iniciales: el `seed:admin` crea el administrador con el correo y la contraseña que
definas en `.env` (`SEED_ADMIN_EMAIL` y `SEED_ADMIN_PASSWORD`; **no hay contraseña por
defecto**). Los usuarios migrados a Atlas conservan sus contraseñas originales.

> **Problemas de conexión o error 500 en el login (Atlas):**
> - Si el backend imprime `❌ Error al conectar a MongoDB` o el navegador responde
>   con error 500 al hacer login, en la mayoría de los casos es la **lista de IPs**
>   de Atlas: agrega tu IP en *Atlas → Network Access → Add IP Address* (o permite
>   `0.0.0.0/0`).
> - Roles legacy (p. ej. `ADMINISTRADOR` en vez de `Administrador`) rompen la
>   validación del `login` con error 400/500. El modelo ya los normaliza; para
>   corregir los datos guardados ejecuta: `npm run normalizar-roles`
>   (o `DB_URI=mongodb+srv://... npm run normalizar-roles` para otra BD).
> - Las contraseñas iniciales ya no están documentadas: se definen en `SEED_*_PASSWORD`.

> **Nota sobre transacciones:** las transacciones atómicas de MongoDB requieren un
> *replica set*. Si `mongod` corre en modo standalone, el backend usa automáticamente un
> fallback secuencial con compensación. Para habilitar transacciones reales, inicia:
> `mongod --replSet rs0` y ejecuta `rs.initiate()`.

---

## 2. Estructura del proyecto

```
backend/
├── server.js                        # Punto de entrada (conexión + listen)
├── .env.example                     # Plantilla de variables de entorno
├── scripts/seedAdmin.js             # Administrador inicial (los demás scripts se conservan solo en local)
├── tests/                           # Jest + supertest (api.test.js y pruebas unitarias unit-*.test.js)
└── src/
    ├── app.js                       # Aplicación Express (exportable para tests)
    ├── assets/logo-sena.png         # Logo de los correos (adjunto en línea)
    ├── config/                      # db.js (conexión), swagger.js (OpenAPI)
    ├── constants/plantillas.js      # Filas del formato GCCON-F-088 y alias de dependencias
    ├── middlewares/                 # authMiddleware, errorHandler, validarCampos, sanitizador NoSQL
    ├── models/                      # Usuario, Contrato, BienEntregado, DependenciaArea, TrazabilidadFirma,
    │                                #   AdjuntoContrato, FormatoConfig, HistorialAuditoria
    ├── controllers/                 # auth, usuario, contrato, supervision, dependencia, firmas,
    │                                #   plantilla, formato, reporte, auditoria
    ├── services/                    # emailService (plantilla institucional), pdfService, plantillaService,
    │                                #   formatoCache, auditoriaService
    ├── utils/
    │   ├── reglasContrato.js        # número consecutivo, teléfono, fechas y horario de oficina
    │   ├── flujo.js                 # estados del trámite y transiciones permitidas
    │   ├── firma.js / firmaHash.js  # decodificación de firmas y códigos HMAC de verificación
    │   └── ...                      # AppError, asyncHandler, documento, password, tokens, validarPassword
    └── routes/                      # Definición de endpoints por módulo
```

---

## 3. Roles y cadena jerárquica

| Rol | Quién lo crea | Permisos clave |
|---|---|---|
| `Administrador` | (seed inicial) | Crear Supervisores y Responsables de Área, gestionar usuarios y dependencias, asignar el apoyo de supervisión, ver solicitudes enviadas, reportes y auditoría. No evalúa ni firma. |
| `Supervisor` | Administrador | Crear Contratistas y Responsables de Área (edita y desactiva cualquier Responsable de Área; correo, contraseña y rol solo de los que él creó), ajustar la plantilla durante la revisión, aprobar con su firma o devolver; firma las casillas de las dependencias por las que responde. |
| `ResponsableArea` | Administrador o Supervisor | Firmar/rechazar la casilla de su dependencia, agregar su firma opcional a una casilla ya firmada de su dependencia, ver pendientes e historial. Como **apoyo de supervisión** de un coordinador, actúa como su supervisor en sus solicitudes. |
| `Contratista` | Supervisor | Registrar la solicitud y bienes, adjuntar Mi Inventario, enviar, firmar al final, descargar PDF |

La jerarquía se valida con el middleware `verificarJerarquia` (`src/middlewares/authMiddleware.js`):

- **Administrador** → puede crear `Supervisor` y `ResponsableArea`.
- **Supervisor** → puede crear `Contratista` y `ResponsableArea`.
- Un rol **no puede crear** un rol de nivel igual o superior.

**Apoyo de supervisión** (`src/utils/apoyoSupervision.js`): el campo `apoyo_supervision_id` del
coordinador apunta a la persona que lo apoya (Responsable de Área u otro Supervisor). En cada
petición `verificarToken` carga `coordinadores_apoyados` y `actuaComoSupervisor()` le permite ver,
aprobar (firmando la fila 14) o devolver las solicitudes de ese coordinador, y ajustar su plantilla durante la revisión (`EnProceso`).
El contrato guarda quién firmó (`firmante_supervisor`) y la auditoría registra `como_apoyo_de`.

---

## 4. Tabla de endpoints

> La referencia completa (57 operaciones, con roles, cuerpos y respuestas) está en Swagger:
> `http://localhost:3000/api-docs`. Estas tablas son un resumen.

### Autenticación y seguridad

| Método | Ruta | Acceso | Descripción |
|---|---|---|---|
| POST | `/api/auth/login` | público | Login + bloqueo por 10 intentos (3 min) |
| POST | `/api/auth/recuperar` | público | Genera token efímero de recuperación |
| POST | `/api/auth/restablecer/validar` | público | Comprueba si el enlace o código de recuperación sigue vigente (body `{ token }`) |
| POST | `/api/auth/restablecer` | público | Restablece contraseña con token (body `{ token, nueva_password }`) |
| PUT | `/api/auth/cambiar-password` | autenticado | Cambio de contraseña (RF-015) |

### Usuarios

| Método | Ruta | Acceso | Descripción |
|---|---|---|---|
| POST | `/api/usuarios` | Admin / Supervisor | Creación jerárquica |
| GET | `/api/usuarios` | Admin / Supervisor | Listar (Supervisor solo ve los suyos) |
| GET | `/api/usuarios/firmantes` | Admin / Supervisor / apoyo de supervisión | Responsables de Área y Supervisores activos (nombre, correo y rol) para asignar en la plantilla; `?rol=` filtra |
| GET | `/api/usuarios/:id` | autenticado | Detalle |
| PATCH / PUT | `/api/usuarios/:id` | Admin / Supervisor | Actualizar datos, correo, rol (re-validado) o asignar nueva contraseña (obliga a cambiarla). Solo un `ResponsableArea` o `Supervisor` queda a cargo de la dependencia que se le asigna; si pasa a otro rol, deja de estar a cargo y el siguiente responsable queda como principal. El correo se valida igual que al crear; `plantilla_predeterminada` debe existir. Quien se edita a sí mismo (sin ser Admin) no cambia su nombre, correo, documento ni dependencias (403) |
| PATCH | `/api/usuarios/estado/:id` | Admin / Supervisor | Habilitar/deshabilitar en tiempo real |
| DELETE | `/api/usuarios/:id` | Admin | Eliminar una cuenta sin historial (ninguna solicitud, ni siquiera un borrador; ninguna firma, dependencia a cargo ni usuario vinculado): si lo tiene responde `409` y la cuenta se conserva desactivada. Si es un coordinador recién creado, también borra su dependencia «<nombre> - Supervisión» cuando nadie más la usa. Queda en la auditoría (`ELIMINAR_USUARIO`). En la interfaz, solo en Contratistas: botón «Eliminar cuenta» en los contratistas inactivos |

### Contratos (solicitudes) e inventario

| Método | Ruta | Acceso | Descripción |
|---|---|---|---|
| POST | `/api/contratos` (alias `/nuevo`) | Contratista | Crear solicitud + bienes en `Borrador`. Body: `vigencia`, `telefono`, `dependencia`, `bienes`, fechas. El número lo asigna el servidor. Un número de SECOP solo puede tener una solicitud (`409` si ya la tiene otra) |
| GET | `/api/contratos/siguiente-numero?vigencia=AAAA` | Contratista | Vista previa del próximo consecutivo `CNT-AAAA-NNN` |
| GET | `/api/contratos/mis-solicitudes` | Contratista | Mis solicitudes con `trazabilidad[]` |
| GET | `/api/contratos` | todos los roles | Listar por rol. Los `Borrador` (también los devueltos por el supervisor) solo los ve su contratista |
| GET | `/api/contratos/:id` | dueño / supervisor / admin / responsable | Detalle + bienes + trazabilidad. Un `Borrador` solo lo abre su contratista (los demás reciben `403`; igual en observaciones, adjunto y plantilla) |
| PUT | `/api/contratos/:id` | Contratista | Actualizar en `Borrador` o `Rechazado` (el número no se cambia). Cambiar el SECOP a uno que ya usa otra solicitud responde `409` |
| PUT | `/api/contratos/:id/enviar` | Contratista | Enviar al supervisor (requiere Mi Inventario, objeto contractual, número SECOP, fecha del contrato, plazo vigente y horario de oficina). Guarda `fecha_envio` en cada envío. Si hay solicitudes duplicadas de antes con el mismo SECOP, solo se envía la más antigua (`409`) |
| PUT | `/api/contratos/:id/formato` | Contratista dueño | Clasificación, ciudad, dirección u oficina donde se ejecutó el contrato (máx. 100 caracteres; vacía vuelve a «Centro Agroturístico y jurisdicción») y causal del encabezado, en `Borrador` o `Rechazado`. Si algo está mal, la supervisión devuelve la solicitud con la observación |
| POST / GET / DELETE | `/api/contratos/:id/adjunto` | Contratista (GET: con acceso al contrato) | Certificado de Mi Inventario (PDF, máx. 3 MB: Vercel corta los cuerpos de más de 4,5 MB y el base64 crece un tercio; ante un `413` el frontend muestra el límite) |
| GET / PUT | `/api/contratos/:id/plantilla` | GET: con acceso; PUT: Supervisor (o su apoyo) / Admin | Plantilla y firmantes. GET acepta `?tipo=` (vista previa de otra plantilla). PUT solo en `EnProceso` (revisión del supervisor, antes de aprobar); al aprobar queda fija. Solo la `PERSONALIZADA` acepta `filas`: las predefinidas responden `400` si se envían y descartan los ajustes guardados. Los nombres escritos a mano se guardan como texto plano. Los firmantes elegidos deben ser Responsables de Área o Supervisores activos (si no, `400`). `filas` debe ser una lista de filas del formato: una fila inexistente, una dependencia o un firmante con id inválido o inexistente responden `400`; las filas que el formato retiró se ignoran |
| PUT | `/api/contratos/evaluar/:id` | Supervisor del contrato o su apoyo | Aprobar con `firma_supervisor` o devolver con `observaciones_supervisor` (obligatoria, máx. 1000 caracteres) |
| PUT | `/api/contratos/:id/plazo` | Supervisor del contrato, su apoyo o Admin | Ampliar la fecha de terminación de un trámite en curso (día hábil posterior a la actual, máx. un mes desde hoy). `motivo` opcional, texto de máx. 500 caracteres (si no, `400`) |
| PUT | `/api/contratos/:id/firma-contratista` | Contratista | Firma final; cierra el trámite (`Finalizado`) y envía el PDF por correo |
| GET | `/api/contratos/:id/pdf` | Contratista dueño / Supervisor (o su apoyo) / Admin | Descargar PDF (solo `Finalizado`) |
| DELETE | `/api/contratos/:id` | Contratista | Cancelar en `Borrador` |
| DELETE | `/api/contratos/:id/bienes/:bienId` | Contratista | Eliminar un bien (`404` si el bien no es de esa solicitud; `400` si es el último) |
| GET | `/api/contratos/:id/observaciones` | con acceso | Observaciones del trámite |

### Dependencias (RF-012)

| Método | Ruta | Acceso | Descripción |
|---|---|---|---|
| POST | `/api/dependencias` | Supervisor / Admin | Crear dependencia |
| GET | `/api/dependencias` | autenticado | Listar |
| PUT | `/api/dependencias/:id` | Supervisor / Admin | Actualizar nombre y `activo` (booleano) |
| POST / PUT | `/api/dependencias/:id/responsable(s)` | Supervisor / Admin | Asignar responsable(s). Un id no válido en la lista responde 400 (antes se descartaba y la dependencia podía quedar sin responsables) |
| DELETE | `/api/dependencias/:id` | Supervisor / Admin | Activar/desactivar |

### Firmas (Flujo 4, RF-013)

| Método | Ruta | Acceso | Descripción |
|---|---|---|---|
| POST | `/api/firmas/procesar` | ResponsableArea / Supervisor con casilla | Aprobar (con `firma_base64` obligatoria: sin imagen responde `400`) o rechazar (con observación de máx. 1000 caracteres y, si el motivo son bienes, `bienes_faltantes`: ids de bienes de esa solicitud) |
| POST | `/api/firmas/adicional` | otro responsable de la misma dependencia | Firma opcional en una casilla ya aprobada, con su propio código de verificación |
| GET | `/api/firmas/pendientes` | ResponsableArea / Supervisor / Admin | Casillas pendientes |
| GET | `/api/firmas/historial` | ResponsableArea / Supervisor / Admin | Historial gestionado |
| GET | `/api/firmas/verificar/:hash` | público | Verificar un código de firma (QR del PDF). Sigue siendo válido aunque después se elimine la dependencia o el responsable |

### Plantillas

| Método | Ruta | Acceso | Descripción |
|---|---|---|---|
| GET | `/api/plantillas/filas` | autenticado | Filas del formato GCCON-F-088 |
| GET | `/api/plantillas/dependencias` | autenticado | Dependencias con sus responsables |
| PUT | `/api/plantillas/predeterminada` | Supervisor / Admin | Plantilla predeterminada del coordinador |

### Formato (Flujo 6, RF-004)

| Método | Ruta | Acceso | Descripción |
|---|---|---|---|
| PUT | `/api/formatos/actualizar` | Admin | Actualizar plantilla (`upsert`) + limpiar caché |
| GET | `/api/formatos/vigente` | público | Versión vigente del formato |

### Auditoría (RNF-003)

| Método | Ruta | Acceso | Descripción |
|---|---|---|---|
| GET | `/api/auditoria` | Admin | Trazabilidad de acciones |

---

## 5. Modelos y colecciones en MongoDB

| Colección | Modelo | Campos clave |
|---|---|---|
| `usuarios` | `Usuario` | `nombre_completo`, `correo_institucional`, `documento` (único), `telefono`, `password_hash`, `rol`, `dependencia_id`, `supervisor_id`, `apoyo_supervision_id`, `plantilla_predeterminada`, `cargo`, `activo`, `intentos_fallidos`, `bloqueado_hasta`, `password_changed_at`, `token_recuperacion`, `token_expiracion`. **`password_hash` y los tokens nunca salen en las respuestas** (transformación `toJSON` del modelo). |
| `contratos_gccon_f088` | `Contrato` | `numero_contrato` (consecutivo), `numero_secop` (una solicitud por número), `fecha_contrato`, `objeto_contractual`, `fecha_inicio`, `fecha_fin`, `direccion_oficina` (vacía = «Centro Agroturístico y jurisdicción»), `clasificacion`, `causal_terminacion`, `nombre_contratista`, `telefono` (10 dígitos), `dependencia`, `usuario`, `supervisor`, `estado`, `observaciones_supervisor`, `fecha_envio` (último envío a revisión), `fecha_firma_supervisor`, `ciudad` (San Gil), `regional` (Santander), `plantilla_tipo`, `firma_supervisor`, `firma_contratista`, `version_formato` |
| `adjuntos_contrato` | `AdjuntoContrato` | `contrato_id`, certificado de Mi Inventario (PDF) |
| `bienes_entregados` | `BienEntregado` | `contrato_id`, `descripcion`, `codigo_inventario`, `cantidad`, `estado_bien` |
| `dependencias_areas` | `DependenciaArea` | `nombre_dependencia`, `activo`, `responsable_id`, `responsables_ids`. «Almacén e Inventarios» no es una dependencia: es una fila fija del formato sin casilla de firma |
| `trazabilidad_firmas` | `TrazabilidadFirma` | `contrato_id`, `area_id`, `nombre_area` (se conserva si se elimina la dependencia), `usuario_id`, `nombre_firmante`, `estado`, `observacion_rechazo` (máx. 1000 caracteres), `bienes_faltantes[]` (copia de descripción y código de los bienes que el área marcó como pendientes al rechazar), `hash_verificacion`, `fecha_firma`, `firmas_adicionales[]` |
| `formato_config` | `FormatoConfig` | `codigo_formato`, `numero_version`, `fecha_vigencia`, `texto_encabezado`, `campos_obligatorios` |
| `historial_auditoria` | `HistorialAuditoria` | `usuario_id`, `accion`, `entidad_afectada`, `detalles` |

### Estados del contrato

`Borrador → EnProceso → Pendiente de Firmas → Pendiente de Firma del Contratista → Finalizado`.
`Rechazado` cuando una dependencia rechaza (el contratista corrige y reenvía); el supervisor puede
devolver una solicitud a `Borrador` con observaciones. Un `Borrador`, también el devuelto, es privado
del contratista hasta que lo reenvía (`exigirQueNoSeaBorrador` en `src/utils/flujo.js`). La plantilla
se ajusta en `EnProceso` (`ESTADOS_PLANTILLA_EDITABLE`).

**Plantillas** (`src/constants/plantillas.js`): Completa Institucional (las 11 dependencias del Centro),
Servicios Profesionales (5) e Instructores (5) son fijas: firman sus dependencias con los responsables
de cada una. Solo la Personalizada permite activar o desactivar dependencias y cambiar firmantes. Las
filas 10 (Líder SIGA) y 11 (Administración Educativa) están retiradas: solo aparecen en las solicitudes
que ya tienen su casilla. Apoyo a Novedades ocupa la fila 15 (espacio "OTRO" del formato).

---

## 6. Seguridad y robustez

- **Rate limiting** (`express-rate-limit`): límite global en toda `/api` por usuario autenticado
  (token válido) o, sin sesión, por IP (`API_RATE_LIMIT_MAX`, 600 por ventana de 15 min por defecto;
  así los usuarios de una sede que comparten IP pública no se bloquean entre sí) + límite estricto en `/api/auth/login` y
  `/api/auth/recuperar` contra fuerza bruta (`RATE_LIMIT_MAX` por ventana de 3 min), con cabeceras `RateLimit-*`.
- **Helmet**: cabeceras HTTP de seguridad en toda la API (CSP, HSTS con `preload`,
  `Referrer-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options`).
- **CORS**: lista blanca de orígenes configurada con `CORS_ORIGIN`.
- **Política de contraseñas** (`src/utils/validarPassword.js`): mínimo 8 caracteres, una
  mayúscula, una minúscula, un número y un carácter especial (cualquier símbolo que no sea letra,
  número ni espacio: la ñ y las tildes no cuentan); aplicada en creación, restablecimiento y cambio.
  Las contraseñas existentes siguen sirviendo para iniciar sesión.
- **Validación de entrada** (`express-validator`): en endpoints críticos (login, contrato+bienes,
  usuarios, firmas) con `src/middlewares/validarCampos.js`.
- **Manejo centralizado de errores** (`src/middlewares/errorHandler.js` + `src/utils/AppError.js`):
  errores de validación y duplicados con códigos HTTP consistentes.
- **Logging** (`morgan`): registro de peticiones HTTP.
- **Datos privados fuera de las respuestas:** `Usuario` quita `password_hash`, `token_recuperacion` y
  `token_expiracion` de todo `res.json`, también cuando el usuario viene poblado dentro de otro documento.
- **Texto plano en la plantilla:** los nombres escritos a mano y el nombre de dependencia que llegan
  en `PUT /api/contratos/:id/plantilla` se guardan sin `<` ni `>` (máx. 120 caracteres, 10 nombres por
  fila, filas 1 a 14). El frontend ya no usa `v-html`: los muestra como texto.
- **Frontend:** `vercel.json` aplica una CSP estricta (`script-src 'self'`, `frame-ancestors 'none'`) y
  las demás cabeceras de seguridad a las páginas de la SPA.
- **Dependencias:** `npm audit --omit=dev` sin vulnerabilidades en `backend/` y `frontend/`. Vercel
  instala el servidor con el `package.json` de la raíz: mantenga ahí las mismas versiones mínimas.
- **Reglas de la solicitud** (`src/utils/reglasContrato.js`): teléfono de exactamente 10 dígitos (sin +57; se quitan espacios y guiones); fecha de
  terminación no pasada ni en fin de semana y de inicio no en fin de semana; envío al supervisor
  solo en horario de oficina (L–V 8:00–18:00, hora de Colombia, sin festivos); número de contrato
  consecutivo asignado por el servidor con reintento si dos solicitudes chocan.

## 7. Pruebas

Suite automatizada con **Jest + supertest** (482 pruebas en 16 archivos) usando la base local
`pazysalvo_sena_test` (MongoDB debe estar corriendo):

```bash
npm test
```

Cubre: autenticación y bloqueos, jerarquía de usuarios, cambio de contraseña asignada por el
administrador, flujo lineal completo, firma del supervisor, supervisor con casillas de
dependencia (una sola cuenta), certificado de Mi Inventario, rechazos y reenvíos, concurrencia
de firmas, verificación de códigos, visibilidad por rol (borradores, también los devueltos, solo para
su contratista), matriz de permisos de todas las rutas por rol (`tests/permisos.test.js`),
reglas de la solicitud (número consecutivo, una solicitud por número de SECOP, teléfono, fechas,
horario), firma obligatoria al aprobar, validación de la plantilla personalizada y de la edición
de usuarios y dependencias, eliminación de cuentas sin historial, apoyo de supervisión,
seguridad (NoSQL, datos privados fuera de las respuestas, texto plano en la plantilla), PDF y
cobertura de la documentación Swagger (`tests/swagger.test.js`).

## 8. Documentación de la API (Swagger)

Interfaz interactiva OpenAPI disponible en:

```
http://localhost:3000/api-docs
```

- Definida en `src/config/swagger.js`: documenta las **57 operaciones** con roles, cuerpos,
  parámetros y respuestas. Para probar: `POST /api/auth/login`, copiar el `token`, pulsar
  **Authorize** y pegarlo.
- `tests/swagger.test.js` compara `src/routes` con la documentación: al agregar o cambiar una ruta,
  actualice `swagger.js` o la prueba fallará.
- **Producción:** apagada. Se habilita con `ENABLE_DOCS=true` en Vercel (y un nuevo despliegue);
  `vercel.json` incluye `node_modules/swagger-ui-dist/**` para que la página cargue sus estilos y
  scripts. Ahí actúa sobre los datos reales: apáguela al terminar.

---

## 9. Flujo de negocio (los 7 diagramas)

1. **Autenticación y bloqueos** (`/api/auth/login`): busca el correo, valida `bloqueado_hasta`,
   compara con `bcrypt.compare()`, acumula intentos (bloqueo de 3 min tras 10 fallos) y emite
   un JWT firmado con `id`, `rol`, `dependencia_id` y `supervisor_id`.
2. **Registro contractual e inventario** (`/api/contratos`): valida teléfono, fechas y cada bien,
   asigna el número consecutivo de la vigencia y guarda la solicitud en `Borrador` con sus bienes
   dentro de una transacción (o fallback). El contratista adjunta Mi Inventario y la envía
   (`PUT /:id/enviar`, en horario de oficina) → `EnProceso`.
3. **Validación del supervisor** (`/api/contratos/evaluar/:id`): el supervisor del contrato o su apoyo de supervisión.
   Durante la revisión ajusta la plantilla. Devolución → `Borrador` + correo (solo lo ve el contratista
   hasta que la reenvía). Aprobación con su firma → `Pendiente de Firmas` y abre una casilla por cada
   dependencia que aplica según la plantilla (Almacén no abre casilla: se cumple con Mi Inventario).
4. **Dictamen de área** (`/api/firmas/procesar`): firma con código HMAC-SHA256 de verificación;
   al firmar todas → `Pendiente de Firma del Contratista`. El contratista firma
   (`PUT /:id/firma-contratista`) → `Finalizado` + PDF con QR enviado por correo.
5. **Recuperación de contraseña** (`/api/auth/recuperar` y `/api/auth/restablecer`): token
   efímero `crypto.randomBytes` (se guarda solo su hash SHA-256), expiración de 15 min, bcrypt (12 rondas) y limpieza
   de tokens al finalizar.
6. **Gestión de plantilla** (`/api/formatos/actualizar`): `findOneAndUpdate` con `upsert: true`
   y limpieza de la caché en RAM para que los nuevos contratos hereden la versión.
7. **Control administrativo** (`/api/usuarios/estado/:id`): el middleware global consulta
   `findById` en cada petición y expulsa con HTTP 401 a usuarios con `activo: false`.

---

## 10. Registro de implementación (paso a paso)

### Fase 0 — Estabilización de los 4 diagramas

- `Usuario.js`: se agregaron `bloqueado_hasta`, `dependencia_id`, `supervisor_id`, `cargo`
  (el código ya los usaba pero Mongoose los descartaba por `strict: true`).
- `Contrato.js`: se añadió `Finalizado` al enum `estado`, `dependencia` pasó a `ObjectId`,
  y se agregaron `usuario` y `observaciones_supervisor`.
- `BienEntregado.js`: se agregó `estado_bien`.
- `DependenciaArea.js`: se agregó `responsable_id`.
- `contratoController.js`: los bienes ahora se guardan con `contrato_id` (antes `contrato`) y
  `estado_bien`; se valida `dependencia` como `ObjectId`; se asigna `supervisor` desde el token.
- `supervisionController.js`: se corrigió la consulta `{ activo: true }` (antes `activa`) y los
  casilleros se insertan con los campos reales (`contrato_id`, `area_id`, `estado`).
- `firmasController.js`: se consultan bienes por `contrato_id` y el área desde `dependencia_id`.
- `authController.js`: el JWT incluye `dependencia_id` y `supervisor_id`; se eliminaron los
  `console.log` de depuración.
- `.env`: se agregaron `EMAIL_USER` y `EMAIL_PASS`.

### Fase 1 — Cerrar los 7 diagramas

- `contratoController.js`: validación de `descripcion` y `codigo_inventario` por cada bien.
- `supervisionRoutes.js` + `supervisionController.js`: rol estricto `Supervisor`.
- `services/pdfService.js`: extracción de la generación de PDF y **destrucción biométrica**
  (`imgBuffer.fill(0)`) de la firma.
- `services/emailService.js`: Nodemailer centralizado.
- `Usuario.js`: `token_recuperacion` y `token_expiracion`.
- `authController.js` + `authRoutes.js`: `recuperar` y `restablecer`.
- `formatoController.js` + `formatoRoutes.js` + `services/formatoCache.js`: actualización en
  caliente con `upsert` + caché en RAM.
- `usuarioController.js` + `usuarioRoutes.js`: `PATCH /usuarios/estado/:id`.
- `authMiddleware.js`: consulta `findById` en cada petición (Flujo 7).
- `server.js`: montaje de `/api/formatos`.

### Fase 2 — Jerarquía de usuarios (RF-009, RF-011)

- `authMiddleware.js`: `verificarJerarquia` con el mapa `ROLES_CREABLES_POR_ROL`.
- `usuarioController.js`: `crearUsuario` (asigna `supervisor_id` automático), `obtenerUsuarios`
  (Supervisor solo ve los suyos), `obtenerUsuario`, `actualizarUsuario`.

### Fase 3 — Dependencias y responsables (RF-012)

- `dependenciaController.js` + `dependenciaRoutes.js`: CRUD de dependencias y asignación de
  responsable (vincula `responsable_id` y `dependencia_id` en ambos documentos).

### Fase 4 — Consultas, firma y PDF (RF-005, RF-010, RF-013, RF-014)

- `contratoController.js`: `misSolicitudes`, `listarContratos`, `obtenerContrato`,
  `actualizarContrato`.
- `firmasController.js`: `listarPendientes`, `listarHistorial`.
- `reporteController.js`: descarga del PDF (`GET /contratos/:id/pdf`).

### Fase 5 — Seguridad y auditoría (RF-015, RNF-003)

- `authController.js`: `cambiarPassword`.
- `auditoriaController.js` + `auditoriaRoutes.js` + `services/auditoriaService.js`: trazabilidad
  de acciones en `historial_auditoria` (hooks en contrato, evaluación, firma, usuarios, formato).

### Fase 6 — Arranque y datos (operación)

- `scripts/seedAdmin.js`: crea el Administrador inicial (idempotente). Resuelve que la jerarquía
  impide crear `Administrador` por API.
- `scripts/migrarDatos.js`: convierte `dependencia` de `String` a `ObjectId` en datos legacy y
  reporta bienes huérfanos.
- `.env.example`: plantilla documentada de variables de entorno.
- `server.js`: aviso al arranque si `EMAIL_USER`/`EMAIL_PASS` están vacíos.

### Fase 7 — Funcional pendiente (RF-002/003/009/014)

- `contratoController.js` + `contratoRoutes.js`: `cancelarContrato` (`DELETE /contratos/:id`),
  `eliminarBien` (`DELETE /contratos/:id/bienes/:bienId`) y `obtenerObservaciones`
  (`GET /contratos/:id/observaciones`).
- `usuarioController.js`: cambio de `rol` en `actualizarUsuario` re-validado con la jerarquía.

### Fase 8 — Seguridad

- `express-rate-limit` en login/recuperar; `helmet`; CORS con lista blanca; política de
  contraseñas (`utils/validarPassword.js`); `express-validator` en endpoints críticos.

### Fase 9 — Calidad y documentación

- Refactor a `src/app.js` (app exportable) + `server.js` (solo conexión y listen).
- `middlewares/errorHandler.js`, `utils/AppError.js`, `utils/asyncHandler.js`.
- Todos los controladores migrados a `asyncHandler` + `AppError` (sin `try/catch` repetido;
  los errores operativos se lanzan con código HTTP y los inesperados caen en 500 genérico).
- `morgan` para logging; `src/config/swagger.js` con documentación en `/api-docs`.
- Tests `tests/api.test.js` (Jest + supertest, 18 pruebas).
- Fix en `pdfService.js` para mostrar el nombre del área (no el ObjectId) en los hashes.

### Registro de cambios — 04/12/2026

- **Trámite lineal por roles** guardado en el servidor; dashboard por rol y nuevo inicio de sesión.
- **Firma del supervisor** al aprobar (fila 14) y **certificado de Mi Inventario** obligatorio
  para enviar.
- **Supervisor con casillas de dependencia:** firma con su misma cuenta
  (`scripts/unirCuentaSupervisorResponsable.js`).
- **Reinicio de datos del formato** (`scripts/reiniciarDatosFormato.js`).
- **Formato de impresión** del certificado en tamaño carta.
- **Correos con diseño institucional** y logo del SENA (`emailService.plantillaHtml`).
- **Reglas de la solicitud:** número consecutivo asignado por el servidor, teléfono de 10
  dígitos exactos, fechas en días hábiles, envío en horario de oficina; San Gil / Santander por defecto.
- **Ajustar plantilla desde el certificado** (frontend, componente `PlantillaContratoDialog`).
- **Borradores visibles solo para su contratista** (listado y detalle).
- **Diagnóstico de cuentas** de solo lectura (`scripts/diagnosticoCuenta.js`).

### Registro de cambios — 05/12/2026 y 06/12/2026

- **Supervisor gestiona Responsables de Área** (crea, edita y desactiva los que él creó).
- **Apoyo de supervisión** visible en la auditoría de la plantilla y en el dashboard.
- **Límite de la API por usuario** (antes por IP: una sede con una sola IP pública se bloqueaba).
- **Fuga corregida:** `PATCH /api/usuarios/:id` devolvía `password_hash` y el token de
  recuperación; ahora el modelo los quita de todas las respuestas.
- **XSS almacenado corregido:** la plantilla aceptaba HTML en los nombres escritos a mano y el
  certificado lo mostraba con `v-html`.
- **CSP y cabeceras de seguridad** en las páginas del frontend (`vercel.json`).
- **Dependencias actualizadas** (`mongoose`, `nodemailer` 10, `body-parser`, `qs` y las del
  frontend); producción usaba `nodemailer` 9, vulnerable, por el `package.json` de la raíz.
- **Validación:** `activo` debe ser booleano al activar/desactivar; los errores de validación ya no
  salen con doble punto; `PUT /api/formatos/actualizar` aplica las validaciones del modelo.
- **Swagger** con las rutas de entonces y prueba de cobertura.

### Registro de cambios — 09/12/2026

- **Almacén e Inventarios como fila fija del formato:** no es una dependencia ni tiene casilla de
  firma (se cumple con el reporte de Mi Inventario anexo); no se puede crear una dependencia con ese
  nombre.
- **Dependencias y responsables eliminados:** las firmas guardan `nombre_area` y `nombre_firmante`;
  el certificado, el PDF y la verificación pública siguen funcionando.
- **Firma opcional de otro responsable** de la misma dependencia en una casilla ya firmada
  (`POST /api/firmas/adicional`), con su propio código de verificación.
- **La solicitud devuelta solo la ve el contratista:** supervisor, apoyo y administrador no la tienen
  en listas ni pueden abrirla (detalle, observaciones, adjunto, plantilla) hasta que se reenvía.
- **La plantilla se ajusta durante la revisión** (`EnProceso`), antes de aprobar; antes solo se
  podía en Borrador, devolviendo la solicitud.
- **Avisos claros al negar el acceso:** el certificado de una solicitud ajena muestra «No puede ver
  esta solicitud»; un Responsable de Área sin dependencia ve que no tiene ninguna asignada.
- **Nueva prueba `tests/permisos.test.js`:** matriz de las rutas protegidas con los cuatro roles.

### Registro de cambios — 10/12/2026

- **Una solicitud por contrato de SECOP:** crear, editar o enviar con un número que ya tiene otra
  solicitud responde `409` (mismo contratista: indica cuál continuar; otro: no revela de quién es).
  Si hay duplicados de antes, solo se envía la más antigua.
- **Firma obligatoria al aprobar una casilla de área:** `POST /api/firmas/procesar` con «Aprobar» y
  sin `firma_base64` responde `400` (antes se aprobaba sin imagen).
- **Teléfono de exactamente 10 dígitos** y **contraseñas con carácter especial** (las existentes
  siguen sirviendo para entrar).
- **Botón «Firmar»** solo para quien tiene una casilla pendiente (propia o del coordinador al que
  suple): `mi_casilla_pendiente` en el listado.
- **Quien responde por varias dependencias** elige por cuál firma o rechaza.
- **Validaciones de edición:** correo, plantilla predeterminada existente, cargo (máx. 100),
  responsables con id válido, `activo` booleano en dependencias, filas de la plantilla personalizada;
  un coordinador no cambia su propio nombre, correo, documento ni dependencias.
- **Límites que ya no cortan el texto:** devolución del supervisor (1000) y motivo de plazo (500)
  responden `400` si se pasan.
- **Eliminar cuentas:** un coordinador recién creado se elimina con su dependencia «- Supervisión»
  sin uso; el administrador elimina contratistas inactivos sin historial desde Contratistas.
- **Formato:** la dirección u oficina por defecto vuelve a ser «Centro Agroturístico y jurisdicción».
- **Notificaciones** que vencen a los 7 días y botón «Eliminar leídas»; inactividad compartida entre
  pestañas.

---

## 11. Verificación

- Sintaxis verificada con `node --check` en todos los archivos.
- **Suite automatizada**: `npm test` → 482/482 OK (Jest + supertest), 10/12/2026.
- **Pruebas manuales** (10/12/2026, base local): flujo por rol en la SPA (envío, aprobación con firma,
  firma de un responsable de dos dependencias, Reportes, Auditoría, Notificaciones, eliminación de
  cuentas) y barrido de todas las vistas a 375 px y en tablet.
- **Pruebas de QA** (09/12/2026, base de pruebas): flujo completo 91/91, matriz de permisos por rol
  sin hallazgos, acceso a datos ajenos y escalada 40/40 bloqueados, 19 tipos de correo revisados.
- **Escenarios end-to-end** (06/12/2026): 112/112 OK contra la API y la SPA compilada; barrido de
  vistas y botones con los 4 roles sin errores ni violaciones de la CSP.
- **Smoke test end-to-end**: 31/31 OK cubriendo: login de los 4 roles, jerarquía de creación,
  CRUD de dependencias y asignación de responsable, validación de bienes, creación de contrato,
  consulta/actualización, evaluación estricta del supervisor, apertura de casilleros, firma con
  SHA-256, finalización + generación de PDF, descarga de PDF, recuperación y restablecimiento
  de contraseña, cambio de contraseña, actualización del formato y consulta de la versión
  vigente, auditoría, y expulsión en tiempo real de usuarios deshabilitados.
- Migración de datos legacy verificada (3 contratos con `dependencia` convertida a `ObjectId`).

---

## 12. Ejemplo rápido de uso

```bash
# 1. Login
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"correo_institucional":"juan.contratista@empresa.edu","password":"..."}'

# 2. Crear contrato (token de Contratista)
curl -X POST http://localhost:3000/api/contratos \
  -H "Content-Type: application/json" -H "Authorization: Bearer TOKEN" \
  -d '{"vigencia":2026,"telefono":"3001112233","dependencia":"<ObjectId>",
       "bienes":[{"descripcion":"Laptop","codigo_inventario":"INV-001","estado_bien":"Bueno"}]}'

# 3. Adjuntar Mi Inventario y enviar al supervisor (token de Contratista)
curl -X POST http://localhost:3000/api/contratos/<id>/adjunto \
  -H "Content-Type: application/json" -H "Authorization: Bearer TOKEN" \
  -d '{"nombre":"mi-inventario.pdf","archivo_base64":"<PDF en base64>"}'
curl -X PUT http://localhost:3000/api/contratos/<id>/enviar -H "Authorization: Bearer TOKEN"

# 4. Aprobar con firma (token de Supervisor)
curl -X PUT http://localhost:3000/api/contratos/evaluar/<id> \
  -H "Content-Type: application/json" -H "Authorization: Bearer TOKEN" \
  -d '{"aprobado":true,"firma_supervisor":"data:image/png;base64,..."}'

# 5. Firmar la casilla (token de Responsable de Área)
curl -X POST http://localhost:3000/api/firmas/procesar \
  -H "Content-Type: application/json" -H "Authorization: Bearer TOKEN" \
  -d '{"contratoId":"<id>","accion":"Aprobar","firma_base64":"data:image/png;base64,..."}'
```


## Cambios de seguridad y robustez (revisión)

- **Sin secretos en el código:** `MONGODB_URI` y `JWT_SECRET` son obligatorias (la app no arranca sin ellas).
  Si alguna vez estuvieron en Git (`.env.example`, `db.js`), **rota la contraseña de Atlas y el secreto JWT**.
- **Eliminado** el endpoint público `/api/test-db` (devolvía todos los usuarios con su hash).
- **Anti inyección NoSQL** en login, recuperación y restablecimiento (los campos deben ser texto); el token de
  recuperación se guarda hasheado (SHA-256).
- **Firmas:** un rechazo de cualquier área pasa el contrato a `Rechazado` y ya no puede finalizarse; el cambio de
  estado de cada firma y la finalización son atómicos (sin PDF/correo duplicados con firmas simultáneas).
- **Hash de verificación** HMAC-SHA256 (con `HASH_SECRET`) y endpoint público `GET /api/firmas/verificar/:hash`.
- **Sesión:** `req.usuario` se carga de la BD en cada petición (los cambios de rol/área aplican al instante),
  el JWT se fija a HS256 y cambiar/restablecer la contraseña invalida los tokens anteriores.
- **PDF en memoria** (sin archivos temporales; compatible con Vercel). Firma: solo PNG/JPEG de hasta 512 KB.
- `GET /health`, `trust proxy` configurable (`TRUST_PROXY`), CORS cerrado por defecto en producción y
  `/api-docs` desactivado en producción salvo `ENABLE_DOCS=true`.
