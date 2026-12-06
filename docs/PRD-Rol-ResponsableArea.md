# PRD de Pruebas por Rol — Responsable de Área

> Documento de requisitos para **TestSprite**. Cubre **únicamente** los flujos, permisos y
> criterios de aceptación del rol **Responsable de Área** (`ResponsableArea`) en el sistema
> Paz y Salvo Contractual SENA (GCCON-F-088). El PRD general está en
> `PRD-TestSprite-GCCON-F-088.md`.

| Campo             | Valor                                                                 |
|-------------------|-----------------------------------------------------------------------|
| Rol bajo prueba   | Responsable de Área                                                   |
| Herramienta       | TestSprite (MCP: UI + API + E2E)                                       |
| Versión           | 2.0                                                                   |
| Fecha             | 2026-10-28                                                            |
| Frontend          | Vue 3 + Quasar + Vite (SPA) — `http://localhost:9000`                 |
| Backend           | Node.js + Express + MongoDB — `http://localhost:3000/api`             |
| Estado            | Listo para importar en TestSprite                                     |

---

## 1. Qué es el Responsable de Área en este sistema

Es quien **evalúa/dictamina por su dependencia** en la etapa de firmas. Recibe un **casillero
de firma** por cada contrato que entra en `Pendiente de Firmas` y lo resuelve **Aprobando** o
**Rechazando** (con observación). Cuando **todas** las áreas aprueban, el contrato pasa a
`Pendiente de Firma del Contratista`; cuando el contratista firma queda `Finalizado` y se genera
el PDF. Si es **apoyo de supervisión** de un coordinador, además actúa como supervisor en las
solicitudes de ese coordinador (revisar, ajustar la plantilla, aprobar firmando la fila 14 o
devolver).

> La evaluación es un proceso de dos etapas: **Supervisor (valida el contrato) + Responsable de
> Área (dictamina/firma su casillero)**. El Responsable de Área **sí evalúa**, a través de la
> firma.

Requisito clave: el usuario `ResponsableArea` **debe tener `dependencia_id`** (estar asignado a un
área). Sin él, el backend responde `403` ("No se pudo identificar el área del usuario").

---

## 2. Cuenta de prueba

| Correo                              | Contraseña         |
|-------------------------------------|--------------------|
| `franklin.chacon@gccon.com`         | `franklin`         |

Carga con `backend/scripts/cargarUsuariosGccon.js`. Bloqueo: 10 intentos -> 3 min. **Solo firma su casillero exacto** asignado por la plantilla/dependencia activa.
Precondición: esta cuenta debe estar **asignada a una dependencia activa** con al menos un
contrato en `Pendiente de Firmas`.

---

## 3. Rutas UI accesibles

| Ruta                          | Uso para el Responsable de Área                    |
|-------------------------------|----------------------------------------------------|
| `/login`                      | Inicio de sesión                                   |
| `/app/dashboard`              | Panel general                                      |
| `/app/solicitudes`            | Contratos de su área (con casillero)               |
| `/app/solicitudes/certificado`| Certificado (solo lectura)                         |
| `/app/firmas`                 | Aprobar / Rechazar sus casilleros pendientes       |
| `/app/perfil`                 | Perfil y cambio de contraseña                      |
| `/app/notificaciones`         | Notificaciones                                     |
| `/recuperar`                  | Solicitar recuperación de contraseña               |
| `/restablecer`                | Restablecer contraseña con token (público)         |

---

## 4. Capacidades y límites (matriz del rol)

| Acción                                             | Permitido | Resultado esperado si no lo está |
|----------------------------------------------------|:---------:|-----------------------------------|
| Iniciar sesión                                      | Sí        | —                                 |
| Ver contratos donde su área tiene casillero        | Sí        | —                                 |
| Ver detalle de un contrato con casillero           | Sí        | `403` si no tiene casillero (IDOR) |
| Listar sus firmas pendientes (`/firmas/pendientes`) | Sí       | —                                 |
| Listar su historial (`/firmas/historial`)          | Sí        | —                                 |
| **Firmar / dictaminar** (`/firmas/procesar`)       | Sí        | —                                 |
| Listar dependencias                                | Sí        | —                                 |
| Crear usuarios                                     | **No**    | `403`                             |
| Crear/editar dependencias o asignar responsable    | **No**    | `403`                             |
| Crear contratos                                    | **No**    | `403`                             |
| Evaluar por endpoint del supervisor (`/contratos/evaluar/:id`) | **No** (ver nota) | `403` |
| Firmar fuera de su casillero / fuera de estado     | **No**    | `403` / `400` / `409`             |
| Descargar PDF                                      | **No**    | `403`                             |
| Ver observaciones del trámite                      | **No**    | `403`                             |
| Formato / auditoría                                | **No**    | `403`                             |

> **Nota:** La evaluación del Responsable de Área es **la firma** (`/firmas/procesar`) en su **casillero exacto**. El endpoint `/contratos/evaluar/:id` es exclusivo del **Coordinador/Supervisor** asignado. Las firmas deben enviarse al casillero exacto (`dependencia_id`), ya que un usuario puede tener acceso a varias dependencias.

---

## 4. Criterios de aceptación (Gherkin simplificado)

Prefijo de IDs: **RA-AC-xx**.

### RF-RA-01 — Autenticación
- **RA-AC-01.1** Credenciales válidas -> `200`, `usuario.rol = "ResponsableArea"`.
- **RA-AC-01.2** `/app/dashboard` carga sin errores visibles.

### RF-RA-02 — Solicitudes de firma
- **RA-AC-02.1** `GET /api/firmas/pendientes` -> `200` con **solo** los casilleros de **su**
  dependencia en estado `Pendiente`.
- **RA-AC-02.2** `GET /api/contratos` -> `200` con los contratos donde su área tiene casillero.
- **RA-AC-02.3** `GET /api/contratos/:id` de un contrato **sin** casillero de su área -> `403` (IDOR).
- **RA-AC-02.4** `GET /api/firmas/historial` -> `200` con las firmas ya gestionadas por su área.

### RF-RA-03 — Dictamen (aprobar / rechazar)
- **RA-AC-03.1** Aprueba su casillero (`POST /api/firmas/procesar`,
  `{ contratoId, accion:"Aprobar", firma_base64:<PNG válido> }`) -> `200`.
- **RA-AC-03.2** Cuando **todas** las áreas aprueban, el contrato pasa a
  `Pendiente de Firma del Contratista` (una sola vez).
- **RA-AC-03.3** Rechaza (`accion:"Rechazar", observacion_rechazo` obligatoria) -> `200`; el
  contrato queda `Rechazado` y ya no puede finalizarse.
- **RA-AC-03.4** Tras un rechazo de otra área, intentar aprobar -> `409` y el estado no cambia.
- **RA-AC-03.5** Cada aprobación genera `hash_verificacion` de 64 caracteres hex.
- **RA-AC-03.6** Firma con imagen inválida (no PNG/JPEG) -> `400` y el casillero sigue `Pendiente`.
- **RA-AC-03.7** Firma PNG/JPEG mayor a 512 KB -> `400`.
- **RA-AC-03.8** `POST /api/firmas/procesar` sin `dependencia_id` asignada -> `403`
  (precondición a garantizar: cuenta con dependencia).

### RF-RA-04 — Límites del rol
- **RA-AC-04.1** `POST /api/usuarios` -> `403`.
- **RA-AC-04.2** `POST/PUT/DELETE /api/dependencias*` -> `403`.
- **RA-AC-04.3** `POST /api/contratos/nuevo` -> `403`.
- **RA-AC-04.4** `GET /api/contratos/:id/pdf` -> `403`.
- **RA-AC-04.5** `GET /api/contratos/:id/observaciones` -> `403`.
- **RA-AC-04.6** `GET /api/auditoria` y `PUT /api/formatos/actualizar` -> `403`.

### RF-RA-05 — UI de firmas
- **RA-AC-05.1** En `/app/firmas` se listan sus pendientes y se puede firmar con el canvas (dibujar/png).
- **RA-AC-05.2** Tras firmar, la solicitud desaparece de pendientes y aparece en historial.
- **RA-AC-05.3** El contrato finalizado es visible como `Finalizado` en `/app/solicitudes`.

---

## 5. Contratos de API usados por el rol

| Método | Ruta                                  | Acceso                        | Body / Notas |
|--------|---------------------------------------|-------------------------------|--------------|
| POST   | `/api/auth/login`                     | público                       | `{ correo_institucional, password }` |
| GET    | `/api/contratos`                      | ResponsableArea               | contratos con casillero de su área |
| GET    | `/api/contratos/:id`                  | ResponsableArea (con casillero) | detalle (IDOR controlado) |
| GET    | `/api/dependencias`                   | autenticado                   | listado |
| GET    | `/api/firmas/pendientes`              | ResponsableArea               | pendientes de su área |
| GET    | `/api/firmas/historial`               | ResponsableArea               | gestionadas por su área |
| POST   | `/api/firmas/procesar`                | ResponsableArea               | `{ contratoId, accion:"Aprobar"\|"Rechazar", observacion_rechazo?, firma_base64? }` |
| GET    | `/api/firmas/verificar/:hash`         | público                       | verificación de firma |

---

## 5b. Datos de prueba

- **Firma válida (PNG 1x1, base64):**
  `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==`
- **Firma inválida:** `base64("esto no es una imagen")`.
- **Precondición E2E:** un contrato en `Pendiente de Firmas` con casillero para la dependencia de
  esta cuenta (creado por el flujo Contratista -> Supervisor).

---

## 6. Brechas conocidas (estado 2026-10-17)

### Pendientes

1. **RA-AC-03.8 falla si la cuenta no tiene dependencia (PENDIENTE):** al crear un
   `ResponsableArea` desde `/app/usuarios` no se asigna `dependencia_id` (el formulario no lo
   incluye y `dependenciaService.asignarResponsable` no se invoca). El backend responde `403` en
   `/firmas/procesar` (`backend/src/controllers/firmasController.js`).
2. **Certificado estático (PENDIENTE):** `CertificadoPdfPage.vue` no valida estado ni usa el PDF
   real del backend (`GET /contratos/:id/pdf` no está disponible para este rol).
3. **Dashboard 403 silencioso (PENDIENTE):** `DashboardPage.vue` usa `/usuarios` (no autorizado
   para este rol) -> `403` ignorado y contadores en 0.

### Resueltas en la migración (2026-10-17)

- **Perfil:** `PerfilPage` quedó funcional (campos correctos, sin `/api` duplicado).
- **Recuperación:** `/recuperar` y `/restablecer` existen y funcionan.
- **Firmas:** `/app/firmas` es exclusiva de `ResponsableArea` y la firma **sí persiste** en el
  backend (`POST /firmas/procesar`). La antigua firma del contratista en `localStorage` ya no
  aplica (el Contratista no accede a `/app/firmas`).

---

## 7. Definition of Done del rol

- Todas las `RA-AC-xx` de prioridad alta pasan (UI y API).
- El Responsable de Área puede **firmar** su casillero y la finalización ocurre cuando todas las
  áreas aprueban.
- Firma con dependencia asignada siempre `200`; sin dependencia, `403` documentado.
- Los accesos indebidos responden `403` (nunca `500`).
