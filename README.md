# Paz y Salvo Contractual SENA — GCCON-F-088

Sistema de gestión del **paz y salvo contractual del SENA** (formato institucional **GCCON-F-088**).
Automatiza el trámite de entrega de bienes e información de ejecución contractual: el contratista
radica su solicitud con el certificado de Mi Inventario, el supervisor la revisa y la aprueba con
su firma, cada dependencia firma su casilla, el contratista cierra el trámite con su firma y el
sistema genera el certificado PDF con código QR de verificación y lo envía por correo.

- **Producción:** https://backen-paz-y-salvo.vercel.app
- **Frontend:** Vue 3 + Quasar + Pinia + Axios (`frontend/`)
- **Backend:** Node.js + Express 5 + Mongoose 9 + MongoDB Atlas (`backend/`)
- **Despliegue:** Vercel (`vercel.json`, `api/index.js`, build estático en `frontend/dist/spa`)

---

## Roles y permisos

| Rol | Crea | Puede hacer |
|---|---|---|
| **Contratista** | — | Registrar su solicitud con inventario de bienes y el certificado de Mi Inventario; editarla en `Borrador` o tras un rechazo; enviarla al supervisor; firmar al final; descargar el PDF. Sus borradores **solo los ve él**. |
| **Supervisor** (Coordinador) | Contratistas y Responsables de Área | Revisar las solicitudes enviadas; **ajustar la plantilla** (dependencias que firman) desde la página Plantillas o desde el certificado; **aprobar con su firma** (fila 14) o devolver con observaciones. Si además responde por dependencias del formato, firma esas casillas **con su misma cuenta**. |
| **Responsable de Área** | — | Firmar o rechazar (con observación) la casilla de su(s) dependencia(s); consultar su historial de firmas. |
| **Administrador** | Supervisores | Gestionar usuarios y dependencias; ver todas las solicitudes enviadas, reportes y auditoría. **No crea solicitudes, no evalúa y no firma.** |

Jerarquía de creación: `Administrador → Supervisor → (Contratista | ResponsableArea)`.

---

## Flujo lineal del trámite

```
1. CONTRATISTA          Registra la solicitud (contrato + bienes + certificado de Mi Inventario) → "Borrador"
                        El número de contrato lo asigna el sistema (CNT-AAAA-NNN, consecutivo por vigencia).
2. CONTRATISTA          La envía al supervisor (lunes a viernes, 8:00 a. m. – 6:00 p. m.)      → "EnProceso"
3. SUPERVISOR           Revisa y ajusta la plantilla de dependencias si hace falta.
                        Aprueba con su firma → "Pendiente de Firmas" (se abren las casillas por dependencia)
                        Devuelve             → "Borrador" con observaciones (el contratista corrige y reenvía)
4. RESPONSABLES         Cada dependencia firma su casilla o la rechaza con observación
                        Un rechazo → "Rechazado" (el contratista corrige y reenvía al supervisor)
5. CONTRATISTA          Cuando todas firman → "Pendiente de Firma del Contratista"; firma y cierra
6. SISTEMA              → "Finalizado": PDF con firmas, códigos de verificación y QR, enviado por correo
```

Estados: `Borrador → EnProceso → Pendiente de Firmas → Pendiente de Firma del Contratista → Finalizado`,
con `Rechazado` cuando una dependencia rechaza.

### Reglas de la solicitud

- **Número de contrato:** lo asigna el servidor al guardar (consecutivo por vigencia); no es editable.
- **Teléfono de contacto:** mínimo 10 dígitos, solo números.
- **Fechas:** la de terminación no puede ser un día pasado ni caer en fin de semana; la de inicio no
  puede caer en fin de semana.
- **Horario de oficina:** la solicitud solo se envía al supervisor de lunes a viernes, de 8:00 a. m.
  a 6:00 p. m. (hora de Colombia). No contempla festivos.
- **Ciudad y regional:** San Gil y Santander por defecto (editables en "Editar Formato").
- **Certificado de Mi Inventario:** obligatorio para enviar la solicitud.

---

## Puesta en marcha local

Requiere Node.js 18+ y MongoDB (servicio local en `127.0.0.1:27017` o Atlas).

```bash
# Backend
cd backend
npm install
cp .env.example .env        # configura MONGODB_URI, JWT_SECRET y HASH_SECRET
npm run seed:admin          # crea el Administrador inicial (SEED_ADMIN_* en .env)
node server.js              # http://localhost:3000

# Frontend (otra terminal)
cd frontend
npm install
npm run dev                 # http://localhost:9000 (proxy /api -> :3000)
```

Para cargar los usuarios y dependencias del formato con datos de prueba, ver
`backend/README.md` → *Datos de prueba*.

---

## Pruebas

```bash
cd backend
npm test                    # 284 pruebas (Jest + supertest), unitarias e integración

cd frontend
npx eslint -c ./eslint.config.js src
npm run build               # genera frontend/dist/spa
```

Las pruebas usan la base local `pazysalvo_sena_test`; MongoDB debe estar en ejecución.

---

## Despliegue (Vercel)

El proyecto **no** está conectado a Vercel por Git: se despliega desde la raíz del repositorio con

```bash
npx vercel --prod --yes
```

Variables de entorno en Vercel: `MONGODB_URI`, `JWT_SECRET`, `HASH_SECRET`, `EMAIL_USER`,
`EMAIL_PASS`, `FRONTEND_URL` y `APP_URL` (opcionales: `CORS_ORIGIN`, `HORARIO_OFICINA`).

- `EMAIL_USER` / `EMAIL_PASS`: cuenta de Gmail **remitente** de todos los correos (contraseña de
  aplicación de Google).
- `GET /health` → `{"ok":true}`; API en `/api`.

---

## Documentación

- `backend/README.md` — API, modelos, variables de entorno, scripts y registro de cambios.
- `frontend/README.md` — estructura de la SPA, rutas y componentes.
- `docs/README-PRDs-por-rol.md` — PRD de pruebas por rol (TestSprite).
- `docs/PRD-TestSprite-GCCON-F-088.md` — PRD de pruebas E2E.
- Manual de usuario y manual técnico (`.docx`).
