// Trámite lineal del paz y salvo GCCON-F-088:
//
//   Borrador ──(contratista envía)──► EnProceso ──(supervisor aprueba)──► Pendiente de Firmas
//      ▲                                  │                                    │
//      └──────(supervisor devuelve)───────┴────────(supervisor devuelve)───────┤
//      ▲                                                                       │ (todas las áreas firman)
//   Rechazado ◄──────────────(un área rechaza)─────────────────────────────────┤
//   (el contratista corrige y vuelve a enviar)                                 ▼
//                                              Pendiente de Firma del Contratista ──(firma)──► Finalizado
//
// Cada paso solo lo da el rol al que le corresponde y solo desde el estado anterior.

// El contratista puede editar su solicitud y enviarla a revisión
const ESTADOS_EDITABLES_CONTRATISTA = ['Borrador', 'Rechazado'];

// Antes de la aprobación del supervisor (aún no hay firmas de las áreas): al cambiar el supervisor
// de un contratista, estas solicitudes pasan al nuevo.
const ESTADOS_ANTES_DE_APROBAR = ['Borrador', 'EnProceso', 'Rechazado'];

// La plantilla (qué dependencias firman y quién) solo se cambia en Borrador. Una vez enviada a
// revisión queda fija: si hay que ajustarla, el supervisor devuelve la solicitud (vuelve a Borrador).
const ESTADOS_PLANTILLA_EDITABLE = ['Borrador'];

// Lo mismo para los datos del formato cuando los edita la supervisión (coordinador, su apoyo o el
// administrador). El contratista los corrige en Borrador o Rechazado (ESTADOS_EDITABLES_CONTRATISTA).
const ESTADOS_FORMATO_EDITABLE_SUPERVISION = ['Borrador'];

// El supervisor solo aprueba lo que el contratista le envió
const ESTADOS_APROBABLES = ['EnProceso'];

// El supervisor puede devolver lo que está en su revisión o en firmas de las áreas
const ESTADOS_DEVOLVIBLES = ['EnProceso', 'Pendiente de Firmas'];

// Trámite en curso fuera de las manos del contratista: el supervisor (o su apoyo) puede ampliar el plazo
const ESTADOS_EN_CURSO = ['EnProceso', 'Pendiente de Firmas', 'Pendiente de Firma del Contratista'];

// Trámite terminado: no admite cambios
const ESTADOS_CERRADOS = ['Finalizado'];

module.exports = {
    ESTADOS_EDITABLES_CONTRATISTA,
    ESTADOS_ANTES_DE_APROBAR,
    ESTADOS_PLANTILLA_EDITABLE,
    ESTADOS_FORMATO_EDITABLE_SUPERVISION,
    ESTADOS_APROBABLES,
    ESTADOS_DEVOLVIBLES,
    ESTADOS_EN_CURSO,
    ESTADOS_CERRADOS
};
