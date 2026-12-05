// Apoyo de supervisión: persona (Responsable de Área u otro Coordinador) que actúa en nombre de un
// Coordinador (Supervisor) en las solicitudes que él supervisa: las ve, ajusta la plantilla, las
// aprueba firmando la fila 14 o las devuelve al contratista. Se asigna en la página Supervisores
// (campo apoyo_supervision_id del Coordinador).
const Usuario = require('../models/Usuario');

const ROLES_QUE_PUEDEN_APOYAR = ['Supervisor', 'ResponsableArea'];

// Ids (texto) de los Coordinadores activos a los que este usuario apoya
const coordinadoresApoyados = async (usuarioId, rol) => {
    if (!usuarioId || !ROLES_QUE_PUEDEN_APOYAR.includes(rol)) return [];
    const coordinadores = await Usuario.find({
        apoyo_supervision_id: usuarioId,
        rol: 'Supervisor',
        activo: { $ne: false }
    }).select('_id').lean();
    return coordinadores.map((c) => String(c._id));
};

const idSupervisorDe = (contrato) => String(contrato?.supervisor?._id || contrato?.supervisor || '');

// ¿Es el Coordinador asignado al contrato?
const esSupervisorAsignado = (usuario, contrato) =>
    !!usuario && usuario.rol === 'Supervisor' && !!idSupervisorDe(contrato)
    && String(usuario.id) === idSupervisorDe(contrato);

// ¿Apoya al Coordinador asignado al contrato?
const esApoyoDelSupervisor = (usuario, contrato) =>
    !!usuario && !!idSupervisorDe(contrato)
    && (usuario.coordinadores_apoyados || []).includes(idSupervisorDe(contrato));

// El Coordinador asignado o su apoyo de supervisión: pueden hacer todo lo que hace el supervisor
const actuaComoSupervisor = (usuario, contrato) =>
    esSupervisorAsignado(usuario, contrato) || esApoyoDelSupervisor(usuario, contrato);

module.exports = {
    ROLES_QUE_PUEDEN_APOYAR,
    coordinadoresApoyados,
    esSupervisorAsignado,
    esApoyoDelSupervisor,
    actuaComoSupervisor
};
