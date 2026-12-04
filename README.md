# Paz y Salvo Contractual SENA — GCCON-F-088

Sistema de gestión del **paz y salvo contractual del SENA** (formato institucional **GCCON-F-088**).
Automatiza el trámite de entrega de bienes e información de ejecución contractual: el contratista
radica su solicitud, el supervisor la revisa y aprueba, cada responsable de área emite su dictamen
con firma digital, y al completarse el trámite se genera el certificado PDF con código QR de
verificación.

- **Producción:** https://pazysalvo-vercel.vercel.app
- **Frontend:** Vue 3 + Quasar + Pinia + Axios (`frontend/`)
- **Backend:** Node.js + Express 5 + Mongoose 9 + MongoDB Atlas (`backend/`)
- **Despliegue:** Vercel (`vercel.json`, `api/index.js`, build estático en `frontend/dist/spa`)

---

## Roles y permisos

| Rol | Crea | Puede hacer |
|---|---|---|
| **Contratista** | — | Registrar su solicitud con inventario de bienes; editar/cancelar en `Borrador`; guardar los datos del formato; firmar su casilla; adjuntar PDF; consultar sus solicitudes; descargar el PDF finalizado. |
| **Supervisor** (Coordinador) | Contratistas y Responsables de Área | Crear/gestionar dependencias; configurar plantillas y asignar firmantes; revisar y **aprobar o rechazar** solicitudes; consultar solicitudes asignadas, reportes y su propio certificado. |
| **Responsable de Área** | — | Ver los casilleros de firma de su(s) dependencia(s); **aprobar o rechazar** con firma digital y observación; consultar historial de firmas. |
| **Administrador** | Supervisores | Gestionar usuarios (crear/editar/deshabilitar); ver todo y auditoría; descargar PDF finalizados. **No crea solicitudes, no evalúa y no firma.** |

Jerarquía de creación: `Administrador → Supervisor → (Contratista | ResponsableArea)`.

---

## Flujo lineal del trámite

```
1. CONTRATISTA          Registra la solicitud (contrato + inventario de bienes)  → estado "Borrador"
2. SUPERVISOR           Revisa la solicitud, ajusta la plantilla de dependencias/firmantes y la guarda.
                        Si aprueba  → estado "Pendiente de Firmas" (se abren los casilleros por área)
                        Si rechaza  → vuelve a "Borrador" con observación (el contratista corrige y reenvía)
3. RESPONSABLE DE ÁREA  Cada área emite su dictamen: aprueba (con firma digital) o rechaza (con observación)
                        Un rechazo de cualquier área  → estado "Rechazado" y el trámite TERMINA (no finaliza)
4. SISTEMA              Cuando todas las áreas aprueban  → estado "Finalizado"
5. CONTRATISTA          Firma su casilla y descarga el certificado PDF (con cabecera, clasificación, sello y QR)
```

Estados del contrato: `Borrador → Pendiente de Firmas → Finalizado` (y `Rechazado` como terminal
si un área rechaza; el supervisor puede devolver a `Borrador` para que se corrija y re-envíe).

---

## Puesta en marcha local

```bash
# Backend
cd backend
npm install
cp .env.example .env        # configura MONGODB_URI y JWT_SECRET
node scripts/seedDev.js     # crea las 4 cuentas de prueba (idempotente)
node server.js              # http://localhost:3000

# Frontend (otra terminal)
cd frontend
npm install
npm run dev                 # http://localhost:9000 (proxy /api -> :3000)
```

Cuentas de prueba y contraseñas: ver `backend/README.md` (sección 0).

---

## Pruebas

```bash
cd backend
npm test                    # 231 pruebas (Jest + supertest), unitarias e integración

cd frontend
npm run build               # genera frontend/dist/spa
```

---

## Despliegue (Vercel)

El proyecto está conectado a Vercel vía GitHub: un `git push` a `main` redeploya automáticamente.
Variables de entorno requeridas en Vercel: `MONGODB_URI`, `JWT_SECRET`, `EMAIL_USER`, `EMAIL_PASS`,
`FRONTEND_URL` y `CORS_ORIGIN`.

- `GET /health` → `{"ok":true}`
- API en `/api`; documentación en `docs/`.

---

## Documentación

- `docs/README-PRDs-por-rol.md` — cuentas y PRD por rol (TestSprite).
- `docs/PRD-TestSprite-GCCON-F-088.md` — PRD de pruebas E2E.
- `docs/Plan_Pruebas_Requisitos_Pendientes_v4.md` — plan de pruebas de requisitos pendientes.
- Manual de usuario y manual técnico (`.docx`).
