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

// La plantilla (qué dependencias firman y quién) la ajusta el supervisor mientras revisa la
// solicitud, antes de aprobarla: al aprobar, las casillas se abren con ella y queda fija. En
// Borrador la solicitud es privada del contratista (ni el supervisor la ve).
const ESTADOS_PLANTILLA_EDITABLE = ['EnProceso'];

// El supervisor solo aprueba lo que el contratista le envió
const ESTADOS_APROBABLES = ['EnProceso'];

// El supervisor puede devolver lo que está en su revisión o en firmas de las áreas
const ESTADOS_DEVOLVIBLES = ['EnProceso', 'Pendiente de Firmas'];

// Trámite en curso fuera de las manos del contratista: el supervisor (o su apoyo) puede ampliar el plazo
const ESTADOS_EN_CURSO = ['EnProceso', 'Pendiente de Firmas', 'Pendiente de Firma del Contratista'];

// Trámite terminado: no admite cambios
const ESTADOS_CERRADOS = ['Finalizado'];

// Un borrador (también el que el supervisor devolvió) es privado de su contratista: ningún otro
// rol lo ve hasta que él lo envía a revisión.
function exigirQueNoSeaBorrador(contrato, rol) {
    if (rol !== 'Contratista' && contrato?.estado === 'Borrador') {
        const AppError = require('./AppError');
        throw new AppError('La solicitud está en borrador: solo el contratista puede verla hasta que la envíe a revisión.', 403);
    }
}

module.exports = {
    exigirQueNoSeaBorrador,
    ESTADOS_EDITABLES_CONTRATISTA,
    ESTADOS_ANTES_DE_APROBAR,
    ESTADOS_PLANTILLA_EDITABLE,
    ESTADOS_APROBABLES,
    ESTADOS_DEVOLVIBLES,
    ESTADOS_EN_CURSO,
    ESTADOS_CERRADOS
};
