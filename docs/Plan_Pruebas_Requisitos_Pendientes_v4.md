# Plan de Pruebas de Requisitos Pendientes — GCCON-F-088 (v4)

> Sistema: Paz y Salvo Contractual SENA (GCCON-F-088)
> Responsable de ejecución: Juan Pablo Gualdrón Castellanos
> Instructora de seguimiento: Sylvia Alejandra López
> Fecha de elaboración: 03/12/2026
> Fecha límite: 16/12/2026

Este plan reúne los **19 casos** de requisitos pendientes (RNF-02, RNF-03, RNF-05, RF-06, RF-07, RF-09, RF-12, RF-13) y su estado tras las correcciones de código aplicadas el 03/12/2026.

## Cómo leer la columna "Estado tras cambios"

- **Resuelto en código** → el comportamiento ya está implementado; solo falta la verificación manual en el navegador.
- **Sin cambios** → no requiere re-ejecución salvo que el flujo cambie.
- **Requería decisión** → se implementó (T13, T15) o se mantuvo (T6/T11).

## Casos de prueba

| ID | Requisito | Estado previo | Qué hacer | Estado tras cambios | Resultado obtenido | Estado | Evidencia | Fecha | Responsable |
|---|---|---|---|---|---|---|---|---|---|
| PR-01 | RNF-02 rendimiento de la cuadrícula | Bloqueado | Medir con DevTools > Performance, 5 repeticiones, mediana. Objetivo ≤ 300 ms. | Sin cambios | Pendiente de ejecución manual | Pendiente | — | — | — |
| PR-02 | RNF-02 vista previa de firma | Bloqueado | Medir sobre el lienzo. Objetivo ≤ 100 ms. | Sin cambios | Pendiente de ejecución manual | Pendiente | — | — | — |
| CO-01 | RNF-03 resolución 1024×768 | Bloqueado | Revisar que no haya cortes ni desplazamiento horizontal. | Sin cambios | Pendiente de ejecución manual | Pendiente | — | — | — |
| CO-02 | RNF-03 portátil 1366×768 | Bloqueado | Revisar botones de firma y guardado. | Sin cambios | Pendiente de ejecución manual | Pendiente | — | — | — |
| CO-03 | RNF-03 tablet | Bloqueado | Firmar con el dedo (o emulación táctil) y verificar la casilla correcta. | Sin cambios | Pendiente de ejecución manual | Pendiente | — | — | — |
| CC-01 | RNF-05 tres firmas en paralelo | Aprobado | No repetir salvo cambio en el flujo de firma. | Sin cambios | — | Aprobado | — | — | — |
| CC-02 | RNF-05 dos firmas en la misma casilla | Aprobado | No repetir salvo cambio en el flujo de firma. | Sin cambios | — | Aprobado | — | — | — |
| RF06-01 | RF-06 adjunto PDF de 1 MB | Fallido | Re-ejecutar tras implementar T13. | Resuelto en código (carga de PDF máx. 5 MB, validación de tipo y tamaño) | Pendiente de ejecución manual | Pendiente | — | — | — |
| RF06-02 | RF-06 rechazo de .docx o .png | Fallido | Re-ejecutar tras implementar T13. | Resuelto en código (rechaza archivos que no son PDF) | Pendiente de ejecución manual | Pendiente | — | — | — |
| RF06-03 | RF-06 número de contrato vacío | Aprobado | No repetir. | Sin cambios | — | Aprobado | — | — | — |
| RF06-04 | RF-06 solicitud completa en Borrador | Aprobado | No repetir. | Sin cambios | — | Aprobado | — | — | — |
| RF07-01 | RF-07 diálogo con nombre (contratista) | Aprobado | No repetir. | Sin cambios | — | Aprobado | — | — | — |
| RF07-02 | RF-07 diálogo con nombre (dependencia o usuario) | Aprobado | No repetir. | Sin cambios | — | Aprobado | — | — | — |
| RF09-01 | RF-09 PNG con fondo transparente | Fallido | Re-ejecutar tras T5. Debe pasar sin toggle manual. | Resuelto en código (firma transparente por defecto) | Pendiente de ejecución manual | Pendiente | — | — | — |
| RF12-01 | RF-12 marca de rechazo | Aprobado | Re-ejecutar tras T6. Texto esperado: "SOLICITUD DE PAZ Y SALVO RECHAZADA". | Confirmado en código (texto y marca de agua ya presentes) | Pendiente de ejecución manual | Pendiente | — | — | — |
| RF12-02 | RF-12 retención de firma del contratista | Aprobado | Re-ejecutar tras T9 (la retención no existía). | Resuelto en código (campo `firma_contratista` en el modelo, se conserva al rechazar) | Pendiente de ejecución manual | Pendiente | — | — | — |
| RF12-03 | RF-12 cancelación de firmas pendientes | Aprobado | Re-ejecutar tras cambios en el rechazo del supervisor. | Sin cambios (el rechazo del supervisor cancela firmas pendientes) | Pendiente de ejecución manual | Pendiente | — | — | — |
| RF13-01 | RF-13 limpieza de observaciones | Pendiente | Ejecutar tras T7. | Resuelto en código (deleteMany + limpieza de observaciones al re-aprobar) | Pendiente de ejecución manual | Pendiente | — | — | — |
| RF13-02 | RF-13 estado final visible | Aprobado | Re-ejecutar tras T8. | Resuelto en código (Finalizado se muestra como "Paz y Salvo") | Pendiente de ejecución manual | Pendiente | — | — | — |

## Resumen de casos que requieren ejecución manual

| Grupo | Casos | Estado |
|---|---|---|
| Rendimiento (DevTools > Performance) | PR-01, PR-02 | Pendiente de medición |
| Responsive (resoluciones/tablet) | CO-01, CO-02, CO-03 | Pendiente de verificación |
| Adjunto PDF (T13) | RF06-01, RF06-02 | Listo para re-ejecutar |
| Firma transparente (T5) | RF09-01 | Listo para re-ejecutar |
| Rechazo y retención (T6/T9) | RF12-01, RF12-02, RF12-03 | Listo para re-ejecutar |
| Limpieza y estado final (T7/T8) | RF13-01, RF13-02 | Listo para re-ejecutar |

## Notas

- Los casos marcados **"Aprobado"** en la columna Estado no se repiten (salvo que cambie el flujo).
- Los casos **"Pendiente"** requieren ejecución manual en el navegador; el código ya está listo.
- **Evidencia:** al ejecutar cada caso manual, anotar el nombre del archivo de captura, la fecha y el responsable.
- Los casos de rendimiento (PR-01, PR-02) se miden con DevTools > Performance, 5 repeticiones, usando la mediana.
- No se repiten los casos ya aprobados de RF06-03, RF06-04, RF07-01 y RF07-02.
