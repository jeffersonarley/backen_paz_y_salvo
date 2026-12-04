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

// Antes de la aprobación del supervisor: los datos del formato y la plantilla aún pueden cambiar.
// Después no, porque las firmas de las áreas se calculan sobre esos datos.
const ESTADOS_ANTES_DE_APROBAR = ['Borrador', 'EnProceso', 'Rechazado'];

// El supervisor solo aprueba lo que el contratista le envió
const ESTADOS_APROBABLES = ['EnProceso'];

// El supervisor puede devolver lo que está en su revisión o en firmas de las áreas
const ESTADOS_DEVOLVIBLES = ['EnProceso', 'Pendiente de Firmas'];

// Trámite terminado: no admite cambios
const ESTADOS_CERRADOS = ['Finalizado'];

module.exports = {
    ESTADOS_EDITABLES_CONTRATISTA,
    ESTADOS_ANTES_DE_APROBAR,
    ESTADOS_APROBABLES,
    ESTADOS_DEVOLVIBLES,
    ESTADOS_CERRADOS
};
