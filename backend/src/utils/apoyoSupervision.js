// Apoyo de supervisión: persona (Responsable de Área u otro Coordinador) que actúa en nombre de un
// Coordinador (Supervisor) en las solicitudes que él supervisa: las ve, ajusta la plantilla en Borrador, las
// aprueba firmando la fila 14 o las devuelve al contratista. Se asigna en la página Supervisores
// (campo apoyo_supervision_id del Coordinador).
const Usuario = require('../models/Usuario');

const ROLES_QUE_PUEDEN_APOYAR = ['Supervisor', 'ResponsableArea'];

// Ids (texto) de los Coordinadores a los que este usuario apoya. Incluye a los desactivados: si el
// Coordinador sale de la entidad, su apoyo continúa con las solicitudes que él tenía en curso.
const coordinadoresApoyados = async (usuarioId, rol) => {
    if (!usuarioId || !ROLES_QUE_PUEDEN_APOYAR.includes(rol)) return [];
    const coordinadores = await Usuario.find({
        apoyo_supervision_id: usuarioId,
        rol: 'Supervisor'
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

// Rango en que el Coordinador marcó que no está disponible, si hoy (o la fecha indicada, AAAA-MM-DD)
// cae dentro de él; si no, null. Las fechas se guardan como texto AAAA-MM-DD y se comparan así.
const ausenciaVigente = (usuario, hoy) => {
    const nd = usuario?.no_disponible;
    if (!nd?.desde || !nd?.hasta) return null;
    const dia = hoy || require('./reglasContrato').hoyColombia();
    return nd.desde <= dia && dia <= nd.hasta ? { desde: nd.desde, hasta: nd.hasta } : null;
};

module.exports = {
    ROLES_QUE_PUEDEN_APOYAR,
    ausenciaVigente,
    coordinadoresApoyados,
    esSupervisorAsignado,
    esApoyoDelSupervisor,
    actuaComoSupervisor
};
