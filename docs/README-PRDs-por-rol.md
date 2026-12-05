# PRDs de pruebas por rol — GCCON-F-088 (TestSprite)

Documentos de requisitos por rol para ejecutar pruebas automatizadas con **TestSprite**
(UI + API + E2E). Cada archivo es autocontenido: credenciales, rutas UI, matriz de permisos,
criterios de aceptación (Gherkin), contratos de API y **defectos conocidos** a detectar.

| Rol | Documento | Correo de prueba (tras `reiniciarDatosFormato.js`) |
|-----|-----------|------------------|
| Administrador | [`PRD-Rol-Administrador.md`](./PRD-Rol-Administrador.md) | `admin@gccon.com` |
| Coordinador/Supervisor | [`PRD-Rol-Supervisor.md`](./PRD-Rol-Supervisor.md) | `johon.sanabria@sena.edu.co` (también firma sus dependencias) |
| Responsable de Área | [`PRD-Rol-ResponsableArea.md`](./PRD-Rol-ResponsableArea.md) | `franklin.chacon@sena.edu.co` (Gestión de TIC) |
| Contratista | [`PRD-Rol-Contratista.md`](./PRD-Rol-Contratista.md) | `contratista1.prueba@correo.com` … `contratista5.prueba@correo.com` |

Las cuentas creadas por `backend/scripts/reiniciarDatosFormato.js` tienen una contraseña inicial
definida en el script y piden cambiarla en el primer ingreso. PRD general de la aplicación: ver
[`PRD-TestSprite-GCCON-F-088.md`](./PRD-TestSprite-GCCON-F-088.md).

## Orden de ejecución recomendado (flujo E2E)

```
Contratista registra la solicitud (número asignado por el sistema) y adjunta Mi Inventario  -> Borrador
   -> Contratista la envía al supervisor (L-V, 8:00-18:00)                                  -> EnProceso
      -> Supervisor ajusta la plantilla (página Plantillas o "Ajustar Plantilla" en el certificado)
         y aprueba con su firma (fila 14)                                                   -> Pendiente de Firmas
         -> Cada Responsable de Área (y el supervisor en sus dependencias) firma su casilla
            -> Todas firman                                                                -> Pendiente de Firma del Contratista
               -> Contratista firma y descarga el PDF                                       -> Finalizado
```

De forma transversal: **Administrador** solo administra (usuarios, dependencias y auditoría) y
**no** participa en evaluación ni firma. Las solicitudes en **Borrador** solo las ve su contratista.  
**Plantillas**: configurables por contrato desde el menú lateral **"Plantillas"** (editable por fila, con responsables visibles al frente de cada dependencia). Cada coordinador tiene **dependencia propia** y puede asignar un **apoyo de supervisión**. **Los casilleros solo se generan para dependencias activas**.

> **Rutas UI (actualizadas 2026-10-17):** la SPA quedó montada bajo el prefijo `/app`
> (p. ej. `/app/dashboard`, `/app/solicitudes`, `/app/auditoria`). Rutas públicas:
> `/login`, `/recuperar`, `/restablecer`. Existen redirecciones de compatibilidad para
> `/solicitudes`, `/solicitudes/certificado` y `/certificado`.

## Entorno

- Frontend: `http://localhost:9000`
- Backend: `http://localhost:3000/api`
- Datos de prueba: `backend/scripts/reiniciarDatosFormato.js` (simulación sin `--confirmar`).
- Rate limit de login: 10 intentos / 3 min (`RATE_LIMIT_MAX`) — evita reintentos agresivos.
