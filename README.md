# Paz y Salvo Contractual SENA — GCCON-F-088

Sistema web para tramitar el **paz y salvo contractual del SENA** (formato institucional
**GCCON-F-088**, «Entrega de bienes e información de ejecución contractual por el contratista»).

El contratista radica su solicitud con el certificado de Mi Inventario. El supervisor (coordinador) la
revisa y la aprueba con su firma. Cada dependencia firma su casilla, y el contratista cierra el
trámite con su firma. Al final, el sistema genera el certificado PDF con códigos y QR de verificación
y lo envía por correo.

| | |
|---|---|
| **Producción** | https://sena-paz-y-salvos.vercel.app |
| **Frontend** | Vue 3 + Quasar 2 + Pinia + Axios (`frontend/`) |
| **Backend** | Node.js + Express 5 + Mongoose 9 + MongoDB Atlas (`backend/`) |
| **Correo** | Nodemailer (Gmail, contraseña de aplicación) |
| **PDF** | PDFKit + QR (`backend/src/services/pdfService.js`) |
| **Despliegue** | Vercel: función `api/index.js` + SPA estática `frontend/dist/spa` |
| **Pruebas** | Jest + supertest: 482 pruebas unitarias y de integración |

---

## Contenido

1. [Roles y permisos](#roles-y-permisos)
2. [Flujo del trámite](#flujo-del-trámite)
3. [Apoyo de supervisión, no disponible y firma en nombre del coordinador](#apoyo-de-supervisión-no-disponible-y-firma-en-nombre-del-coordinador)
4. [Reglas de negocio y validaciones](#reglas-de-negocio-y-validaciones)
5. [Correos que envía el sistema](#correos-que-envía-el-sistema)
6. [Estructura del repositorio](#estructura-del-repositorio)
7. [Puesta en marcha local](#puesta-en-marcha-local)
8. [Pruebas](#pruebas)
9. [Despliegue (Vercel)](#despliegue-vercel)
10. [Documentación](#documentación)

---

## Roles y permisos

| Rol | Crea | Puede hacer |
|---|---|---|
| **Contratista** | — | Registrar su solicitud (contrato, bienes y certificado de Mi Inventario); editarla en `Borrador` o tras una devolución o rechazo; enviarla a su supervisor; dar la firma final; descargar el PDF. Sus borradores, **también los devueltos por el supervisor**, **solo los ve él**. |
| **Supervisor** (Coordinador) | Contratistas y Responsables de Área | Revisar las solicitudes de sus contratistas; **elegir la plantilla** durante la revisión, antes de aprobar (las predefinidas son fijas; en la **Personalizada** decide qué dependencias firman y quién); **aprobar con su firma** (fila 14) o **devolver** con observaciones; ampliar el plazo. Si responde por una dependencia (p. ej. la entrega del carné), firma esa casilla con su misma cuenta. En **Mi perfil** elige su **apoyo de supervisión** y marca periodos de **no disponible**. **Edita y desactiva cualquier Responsable de Área**; en los que creó otra persona no cambia el correo, la contraseña ni el rol. |
| **Responsable de Área** | — | Firmar o rechazar (con observación) la casilla de su(s) dependencia(s) (si en una solicitud tiene casillas de varias, elige por cuál firma o rechaza); agregar su firma (opcional) a una casilla de su dependencia que ya firmó otro responsable; consultar su historial. Si es **apoyo de supervisión** de un coordinador, también actúa por él (ver abajo). |
| **Administrador** | Supervisores y Responsables de Área | Gestionar usuarios, dependencias y supervisores de los contratistas; **eliminar contratistas inactivos sin historial**; ver todas las solicitudes enviadas, reportes y auditoría. **No crea solicitudes, no evalúa y no firma.** |

Jerarquía de creación: `Administrador → (Supervisor | ResponsableArea)` y
`Supervisor → (Contratista | ResponsableArea)`. Al crear una cuenta se envía un correo de bienvenida
con la contraseña inicial; el sistema exige cambiarla en el primer ingreso.

Las cuentas **no se borran si tienen historial**: se desactivan y se pueden reactivar. Al
desactivar a alguien con trabajo pendiente, el sistema avisa qué quedaría detenido. El
administrador puede eliminar a un contratista inactivo que no tenga ninguna solicitud (ver
*Usuarios y dependencias*).

---

## Flujo del trámite

```
 CONTRATISTA        SUPERVISOR / APOYO             DEPENDENCIAS                CONTRATISTA
 ───────────        ──────────────────             ────────────                ───────────
 Registra   ──► Borrador
 Envía      ──► EnProceso ──► Revisa y ajusta la plantilla
                              ├─ Devuelve ──► Borrador (con observaciones; solo lo ve el contratista) ──► corrige y reenvía
                              └─ Aprueba con su firma (fila 14)
                                     ──► Pendiente de Firmas ──► cada área firma su casilla
                                                                 └─ Rechaza ──► Rechazado ──► corrige y reenvía
                                                    todas firmaron ──► Pendiente de Firma del Contratista
                                                                                 ──► firma ──► Finalizado
```

| Estado | Quién actúa | Qué puede hacer |
|---|---|---|
| `Borrador` | Contratista | Editar, adjuntar el certificado de Mi Inventario y enviar. **Solo la ve el contratista**, también cuando el supervisor la devolvió: el supervisor, su apoyo y el administrador la vuelven a ver cuando él la reenvía. |
| `EnProceso` | Coordinador o su apoyo | **Ajustar la plantilla** (qué dependencias firman y quién; también el administrador), aprobar con firma o devolver. Al aprobar, las casillas se abren con esa plantilla y queda **fija**. El coordinador puede **pedírsela a su apoyo** o **retomarla**. |
| `Pendiente de Firmas` | Responsables de cada dependencia | Firmar o rechazar con observación. Otro responsable de la misma dependencia puede agregar su firma (opcional) a la casilla ya firmada. El apoyo firma **en nombre del coordinador** las casillas de este cuando corresponde. El supervisor aún puede devolverla. |
| `Rechazado` | Contratista | Corregir y reenviar. Las firmas de las áreas que ya aprobaron **se conservan**. |
| `Pendiente de Firma del Contratista` | Contratista | Firmar para cerrar. |
| `Finalizado` | — | PDF definitivo con firmas, códigos de verificación y QR; se envía por correo. |

La verificación pública de una firma es `GET /api/firmas/verificar/:hash` (no requiere sesión): es la dirección que abre el código QR del PDF y responde si la firma es válida, quién firmó, cuándo y, si aplica, en nombre de quién.

---

## Apoyo de supervisión, no disponible y firma en nombre del coordinador

**Apoyo de supervisión.** Es un Responsable de Área u otro coordinador, activo, que actúa en nombre
del coordinador en sus solicitudes. Lo elige el propio coordinador en **Mi perfil → Apoyo de
supervisión**, o lo asigna el administrador en **Supervisores**. El apoyo puede:

- ver las solicitudes del coordinador, ajustar su plantilla durante la revisión, aprobarlas firmando la fila 14 o devolverlas;
- ampliar el plazo;
- recibir los avisos de solicitudes nuevas cuando el coordinador no está disponible.

La auditoría y el PDF registran que actuó como apoyo: «Firmó X (apoyo de supervisión)».

**El coordinador avisa que no puede atender:**

| Mecanismo | Dónde | Alcance |
|---|---|---|
| **Pedir a mi apoyo** / **Retomar** | Solicitudes → botón en la fila (estado `EnProceso`, o `Pendiente de Firmas` si el coordinador tiene una casilla suya pendiente) | Solo esa solicitud. Se avisa al apoyo por correo, con una nota opcional que el contratista no ve. |
| **No disponible** (rango de fechas) | Mi perfil → No disponible (máximo 180 días) | Todas sus solicitudes mientras dure el periodo. Las nuevas se le avisan al apoyo. |

**Firma en nombre del coordinador (suplencia).** Si el coordinador también responde por una
dependencia del formato (p. ej. «Entrega carné… al Supervisor del Contrato»), su apoyo puede firmar
o rechazar esa casilla en su nombre en dos casos:

- el coordinador está **no disponible**: aplica a todas las solicitudes, incluso las que supervisa
  otro coordinador;
- el coordinador **le pidió** atender la solicitud: aplica solo a esa solicitud.

La casilla queda con la firma del apoyo y la constancia «Firmó X (apoyo de supervisión de K)», en
pantalla y en el PDF. La firma se verifica con su código como cualquier otra.

**Reglas que protegen este flujo:**

- No se puede marcar *no disponible* sin un apoyo activo. Tampoco si el apoyo está no disponible en
  esas mismas fechas.
- Durante un periodo de no disponible, el coordinador no puede quedarse sin apoyo. Tampoco puede
  elegir uno que esté ausente en esas fechas.
- Al cambiar de apoyo se retiran los pedidos hechos al anterior, y se avisa por correo a ambos.
- Al aprobar, devolver o reenviar, el pedido se conserva o se limpia según corresponda.

---

## Reglas de negocio y validaciones

**Solicitud**

- **Número de contrato:** lo asigna el servidor (`CNT-AAAA-NNN`, consecutivo por vigencia); no se edita.
- **Teléfono:** exactamente 10 dígitos, solo números y sin el indicativo +57. El campo descarta letras
  y espacios, y si se pega «+57 300 123 4567» deja 3001234567. Los teléfonos ya guardados solo se
  revalidan si se cambian.
- **Fechas:** inicio y terminación en días hábiles (lunes a viernes **no festivos** de Colombia). La
  terminación no puede ser pasada ni anterior al inicio. Entre ambas debe haber **mínimo 15 días y
  máximo 1 mes**.
- **Envío:** solo en horario de oficina (lunes a viernes no festivos, 8:00 a. m.–6:00 p. m., hora de
  Colombia), con el **certificado de Mi Inventario** adjunto (PDF de máximo 3 MB), el objeto contractual,
  el número del contrato en SECOP y la fecha del contrato, y si el contratista tiene un supervisor
  activo o un apoyo que lo atienda. Si un dato de fecha no sirve, el mensaje sugiere un día hábil
  (DD/MM/AAAA).
- **Una sola solicitud por contrato de SECOP:** no se puede crear ni guardar una solicitud con un
  número de SECOP que ya tiene otra (sin importar mayúsculas ni espacios). Si es del mismo
  contratista, el mensaje le indica cuál continuar; si es de otro, no revela de quién es. Si ya
  existían duplicados de antes, solo la solicitud más antigua de ese número se puede enviar.
- **Firmas:** aprobar, tanto el supervisor como cada área, exige dibujar, pegar o cargar la firma;
  sin imagen de la firma la casilla no se aprueba.
- **Rechazo de un área:** la observación es obligatoria (máx. 1000 caracteres). Si el motivo son
  bienes, el área marca cuáles faltan: el contratista los ve en su panel, en «Corregir» y en el correo,
  y quedan en la auditoría.
- **Ampliar plazo:** el coordinador, su apoyo o el administrador eligen un día hábil posterior a la
  terminación actual y como máximo un mes después de hoy. Si la terminación ya llega a ese límite,
  el botón aparece deshabilitado y explica por qué. El motivo es opcional, de máximo 500 caracteres.
- **Plantilla personalizada:** solo se guardan filas del formato GCCON-F-088 con dependencias y
  responsables válidos; las filas que el formato ya retiró se ignoran.
- **Devolución del supervisor:** el motivo es obligatorio (máx. 1000 caracteres; si es más largo se
  rechaza en lugar de cortarse).
- **Botón «Firmar» en Solicitudes:** solo aparece si el usuario tiene una casilla pendiente en esa
  solicitud (propia o del coordinador al que suple). Quien ya firmó deja de verlo.

**Usuarios y dependencias**

- **No se cambia el supervisor de un contratista con solicitudes en revisión** (`EnProceso`): primero
  el supervisor actual (o su apoyo) la aprueba o la devuelve. En el formulario, el campo queda
  bloqueado y explica por qué. Solo se permite si ni el supervisor actual ni su apoyo están activos;
  en ese caso las solicitudes pasan al nuevo supervisor. Los borradores y las solicitudes por
  corregir pasan siempre al nuevo; las ya aprobadas conservan a quien firmó.
- **Cambio de rol bloqueado si deja trabajo huérfano:**
  - un contratista con solicitudes sin finalizar;
  - un coordinador con contratistas activos o solicitudes por revisar;
  - el apoyo de alguien;
  - un firmante con casillas pendientes.
- Un usuario inactivo no puede asignarse como responsable ni como apoyo.
- **Eliminar un contratista:** en Contratistas, con «Mostrar inactivos», el administrador ve
  «Eliminar cuenta» en los contratistas inactivos. Pide confirmación y solo borra la cuenta si no
  tiene historial (ninguna solicitud, ni siquiera un borrador); si lo tiene, se queda desactivada.
  La eliminación queda en la auditoría.
- El cargo de un usuario es texto de máximo 100 caracteres.
- Un coordinador no cambia su propio nombre, correo, documento ni dependencias (son
  los datos con los que firma): se los corrige el administrador. Sí elige su plantilla y su apoyo.
- La plantilla predeterminada de un coordinador debe ser una de las existentes.
- El código de las dependencias (DEP-01, DEP-02…) es solo un número de fila en orden alfabético:
  no se escribe al crearla.
- Al eliminar un coordinador recién creado se borra también su dependencia «<nombre> - Supervisión»
  si nadie más la usa (sin firmas, solicitudes, plantillas ni otros usuarios). Si alguien la usa, la
  eliminación se bloquea y explica por qué.
- Solo los Responsables de Área y los Coordinadores quedan a cargo de una dependencia y firman en
  la plantilla. Si cambian a otro rol, dejan de estar a cargo y el siguiente responsable queda como
  principal.
- No se desactiva al apoyo de supervisión de un coordinador con un periodo de no disponible vigente
  o programado: primero el coordinador elige otro apoyo o termina ese periodo.
- El supervisor edita y desactiva cualquier Responsable de Área, pero el correo, la contraseña y el
  rol de un responsable solo los cambia quien lo creó o el administrador (con el correo se recupera
  la cuenta).
- Al desactivar una dependencia con firmas pendientes, el sistema avisa: esas casillas aún se pueden
  firmar, pero la dependencia ya no aparece en solicitudes nuevas. Si se elimina una dependencia o un
  responsable, las firmas ya hechas conservan el nombre del área y de quien firmó, y su código de
  verificación sigue siendo válido.
- **Almacén e Inventarios es una fila fija del formato**, no una dependencia: no tiene casilla de
  firma (se cumple con el reporte de Mi Inventario anexo) y no se puede crear una dependencia con
  ese nombre.
- Contraseñas: de 8 a 128 caracteres, con mayúscula, minúscula, número y **carácter especial**
  (por ejemplo `! @ # . - _`; las tildes, la ñ y los espacios no cuentan). La regla aplica al crear,
  restablecer o cambiar una contraseña; las contraseñas que ya existen siguen sirviendo para entrar. La recuperación
  funciona con el correo o el número de documento, mediante un enlace con un código de un solo uso.

---

## Notificaciones en la aplicación

La campana muestra los avisos de las solicitudes que le corresponden a cada usuario. Cada vuelta
del trámite (un reenvío, un nuevo rechazo, una nueva aprobación) vuelve a avisar como no leída. Las
notificaciones se eliminan solas a los **7 días**, y en la vista Notificaciones el botón **«Eliminar
leídas»** (pide confirmación) quita las ya leídas. Lo leído y lo eliminado se recuerda en cada
navegador.

## Correos que envía el sistema

| Evento | Destinatario |
|---|---|
| Cuenta creada (incluye la contraseña inicial) | Nuevo usuario |
| Recuperación de contraseña / contraseña cambiada | Usuario |
| Solicitud enviada a revisión | Coordinador, o su apoyo si el coordinador no está disponible |
| Solicitud devuelta para corrección | Contratista |
| Solicitud aprobada por el supervisor | Contratista |
| Casillas por firmar (al aprobar) | Responsables de cada dependencia; el apoyo si el responsable es un coordinador no disponible |
| Novedad / rechazo de un área | Contratista y coordinador |
| Todas las áreas firmaron: falta su firma | Contratista |
| Paz y salvo finalizado (con PDF) | Contratista |
| Plazo ampliado | Contratista |
| Pedido al apoyo / ya no necesita atenderla | Apoyo de supervisión |
| Coordinador no disponible / vuelve a estar disponible | Apoyo de supervisión |
| Lo eligieron / ya no es apoyo de supervisión | Apoyo nuevo y anterior |

Si un correo no se puede enviar, la operación se completa igual y la respuesta lo indica
(`correo_enviado: false`) para avisar por otro medio.

---

## Estructura del repositorio

```
api/index.js                 Función serverless de Vercel (monta backend/src/app.js)
backend/
  server.js                  Servidor local (puerto 3000)
  src/app.js                 Express: seguridad (Helmet, CORS, rate limit), rutas, Swagger
  src/routes/                9 archivos, 57 rutas bajo /api (+ GET /health)
  src/controllers/           Lógica de cada módulo (contratos, supervisión, firmas, usuarios, disponibilidad…)
  src/models/                Esquemas Mongoose (Usuario, Contrato, TrazabilidadFirma, DependenciaArea…)
  src/services/              Correo, PDF, auditoría, avisos del trámite
  src/utils/                 Reglas de fechas y festivos, flujo de estados, apoyo de supervisión
  scripts/seedAdmin.js       Crea el Administrador inicial (el resto de scripts de mantenimiento se conserva solo en local)
  tests/                     Jest + supertest (unitarias e integración)
frontend/
  src/views/                 Vistas por sección (Dashboard, Solicitudes, Firmas, Contratistas, Perfil…)
  src/components/            Firma, plantilla, inventario de bienes, requisitos de contraseña…
  src/stores/                Pinia (solicitudes, contratistas, dependencias, supervisores, notificaciones, auth)
  src/utils/                 Fechas, festivos y estados (las mismas reglas que el servidor)
vercel.json                  Rutas, cabeceras de seguridad y build
```

---

## Puesta en marcha local

Requiere **Node.js 20+** y **MongoDB** (servicio local en `127.0.0.1:27017` o Atlas).

```bash
# Backend
cd backend
npm install
cp .env.example .env        # configure MONGODB_URI, JWT_SECRET y HASH_SECRET (y EMAIL_* para correos)
npm run seed:admin          # crea el Administrador inicial (SEED_ADMIN_* en .env)
npm run dev                 # http://localhost:3000  (Swagger: /api-docs)

# Frontend (otra terminal)
cd frontend
npm install
npm run dev                 # http://localhost:9000  (proxy /api -> :3000)
```

**Variables de entorno del backend** (`backend/.env.example`):

| Variable | Uso |
|---|---|
| `MONGODB_URI` | Cadena de conexión a MongoDB |
| `JWT_SECRET`, `HASH_SECRET` | Firma de sesiones y de los códigos de verificación (mínimo 32 caracteres) |
| `EMAIL_USER`, `EMAIL_PASS` | Cuenta Gmail remitente (contraseña de aplicación) |
| `FRONTEND_URL`, `APP_URL`, `CORS_ORIGIN` | Enlaces de los correos y orígenes permitidos |
| `RATE_LIMIT_MAX`, `API_RATE_LIMIT_MAX` | Límites de peticiones (login y API) |
| `HORARIO_OFICINA` | `off` desactiva la restricción de horario (solo para pruebas) |
| `ENABLE_DOCS` | `true` publica Swagger en producción |
| `SEED_ADMIN_*` | Datos del administrador inicial |

Para cargar dependencias y usuarios del formato con datos de prueba, ver `backend/README.md` →
*Datos de prueba*.

### Vaciar la base y restaurar el catálogo

Estos scripts no están en el repositorio: se conservan en la copia local del equipo. Piden la cadena de conexión por consola (no la leen de `.env`),
guardan un respaldo EJSON en `~/respaldos_paz_y_salvo/<base>_<fecha>` y solo escriben con
`--confirmar` y el nombre de la base escrito a mano. `--visible` muestra lo que se pega.

```bash
cd backend
node scripts/vaciarBaseDejandoAdmin.js [--confirmar] [--visible]
node scripts/restaurarCatalogoDesdeRespaldo.js <carpeta-del-respaldo> [--confirmar] [--visible]
```

- `vaciarBaseDejandoAdmin.js` borra todo y deja solo las cuentas de Administrador.
- `restaurarCatalogoDesdeRespaldo.js` vuelve a crear, desde un respaldo, las dependencias, los
  responsables de área y los supervisores con sus mismos `_id` y contraseñas; aborta si hay
  conflictos y deja el registro `RESTAURAR_CATALOGO` en la auditoría.

---

## Pruebas

```bash
cd backend
npm test                    # 482 pruebas (Jest + supertest); requiere MongoDB local en ejecución
npm test -- tests/api.test.js -t "nombre de la prueba"   # una sola prueba

cd frontend
npx eslint -c ./eslint.config.js src
npm run build               # genera frontend/dist/spa
```

- Las pruebas usan la base local `pazysalvo_sena_test`. No use `npx jest` directamente: use `npm test`.
- `tests/swagger.test.js` falla si una ruta de la API queda sin documentar.
- `tests/permisos.test.js` prueba cada ruta protegida con los cuatro roles y sin sesión: un rol no
  permitido recibe `403`, nunca datos ni un error del servidor.
- El plan de pruebas funcional (casos por rol, pasos y resultado esperado) se entrega aparte,
  junto con los manuales (`Plan_Pruebas_GCCON-F-088.md`).

---

## Despliegue (Vercel)

El proyecto **no** está conectado a Vercel por Git. Se despliega desde la raíz del repositorio con:

```bash
npx vercel --prod --yes
```

- Variables en Vercel: `MONGODB_URI`, `JWT_SECRET`, `HASH_SECRET`, `EMAIL_USER`, `EMAIL_PASS`,
  `FRONTEND_URL` y `APP_URL`. Opcionales: `CORS_ORIGIN`, `HORARIO_OFICINA`, `ENABLE_DOCS`.
- `GET /health` responde `{"ok":true}`; la API está en `/api`.
- **Dependencias del servidor:** la función se instala con el `package.json` de la **raíz**, no con
  el de `backend/`. Si actualiza una dependencia del backend, actualícela también en la raíz. El
  frontend se compila con `npm ci` y su `package-lock.json`.
- **Cabeceras de seguridad:** `vercel.json` aplica CSP, `X-Frame-Options`, `X-Content-Type-Options`,
  `Referrer-Policy` y `Permissions-Policy` a la SPA; la API las envía con Helmet.
- **Swagger en producción** está apagado. Para habilitarlo un rato, ponga `ENABLE_DOCS=true` y
  despliegue; para apagarlo, borre la variable y despliegue de nuevo (actúa sobre datos reales).
- No se versiona `frontend/dist`: Vercel lo compila en cada despliegue.

---

## Documentación

| Documento | Contenido |
|---|---|
| `Manual_Usuario_GCCON-F-088.docx` (y `.pdf`) | Manual de usuario por rol, paso a paso, con capturas (formato SENA). Se entrega aparte, fuera del repositorio |
| `Manual_Tecnico_GCCON-F-088.docx` (y `.pdf`) | Manual técnico: arquitectura, procesos, UML, diccionario de datos, API, seguridad, instalación, despliegue y mantenimiento. Se entrega aparte |
| `Plan_Pruebas_GCCON-F-088.md` | Plan de pruebas estructurado (casos por módulo y rol). Se entrega aparte |
| `backend/README.md` | API, modelos, variables de entorno, scripts y registro de cambios |
| `frontend/README.md` | Estructura de la SPA, rutas y componentes |
| `http://localhost:3000/api-docs` | Swagger: documentación interactiva de las 57 rutas |
