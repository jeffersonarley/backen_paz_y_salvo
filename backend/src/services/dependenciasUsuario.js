const mongoose = require('mongoose');
const DependenciaArea = require('../models/DependenciaArea');
const TrazabilidadFirma = require('../models/TrazabilidadFirma');
const AppError = require('../utils/AppError');

// Supervisores y responsables de área pueden responder por varias dependencias: figuran en la
// lista de responsables (responsables_ids) de cada una. La primera de la lista es la principal
// (Usuario.dependencia_id), la que se muestra junto a su nombre.
const ROLES_CON_VARIAS_DEPENDENCIAS = ['Supervisor', 'ResponsableArea'];
const MAX_DEPENDENCIAS = 30;

const vinculadoA = (usuarioId) => ({ $or: [{ responsable_id: usuarioId }, { responsables_ids: usuarioId }] });

// Valida la lista que llega del formulario y la devuelve sin repetidos, en el mismo orden.
// Una dependencia inactiva no se puede agregar, pero sí conservar si ya la tenía.
async function validarDependenciasDelUsuario(valor, { rol, usuarioId = null }) {
    if (!ROLES_CON_VARIAS_DEPENDENCIAS.includes(rol)) {
        throw new AppError('Solo los supervisores y los responsables de área tienen dependencias a cargo.', 400);
    }
    if (!Array.isArray(valor) || valor.some((id) => typeof id !== 'string' || !mongoose.isValidObjectId(id))) {
        throw new AppError('Las dependencias indicadas no son válidas.', 400);
    }
    const ids = [...new Set(valor.map(String))];
    if (!ids.length) {
        throw new AppError(
            rol === 'Supervisor'
                ? 'El supervisor debe tener al menos una dependencia.'
                : 'El responsable de área debe tener al menos una dependencia.',
            400
        );
    }
    if (ids.length > MAX_DEPENDENCIAS) {
        throw new AppError(`Puede asignar máximo ${MAX_DEPENDENCIAS} dependencias.`, 400);
    }

    const dependencias = await DependenciaArea.find({ _id: { $in: ids } }).select('nombre_dependencia activo');
    if (dependencias.length !== ids.length) {
        throw new AppError('Una o varias dependencias no existen.', 404);
    }
    const actuales = usuarioId
        ? new Set((await DependenciaArea.find(vinculadoA(usuarioId)).select('_id')).map((d) => String(d._id)))
        : new Set();
    const inactiva = dependencias.find((d) => d.activo === false && !actuales.has(String(d._id)));
    if (inactiva) {
        throw new AppError(`La dependencia ${inactiva.nombre_dependencia} está inactiva: actívela antes de asignarla.`, 400);
    }
    return ids;
}

// Deja al usuario como responsable exactamente de esas dependencias: lo agrega a las nuevas y lo
// quita de las que ya no tiene. Devuelve un aviso si alguna quedó sin responsables con firmas
// pendientes (nadie podría firmarlas).
async function sincronizarDependenciasDelUsuario(usuarioId, ids) {
    const id = new mongoose.Types.ObjectId(String(usuarioId));
    const deseadas = new Set(ids.map(String));

    const quitar = (await DependenciaArea.find(vinculadoA(id))).filter((d) => !deseadas.has(String(d._id)));
    const sinResponsables = [];
    for (const dependencia of quitar) {
        const restantes = (dependencia.responsables_ids || []).filter((r) => String(r) !== String(id));
        dependencia.responsables_ids = restantes;
        if (String(dependencia.responsable_id || '') === String(id) || !dependencia.responsable_id) {
            dependencia.responsable_id = restantes[0] || null;
        }
        await dependencia.save();
        if (!restantes.length) sinResponsables.push(dependencia);
    }

    for (const depId of ids) {
        await DependenciaArea.updateOne({ _id: depId }, { $addToSet: { responsables_ids: id } });
        await DependenciaArea.updateOne({ _id: depId, responsable_id: null }, { $set: { responsable_id: id } });
    }

    const conPendientes = [];
    for (const dependencia of sinResponsables) {
        const pendientes = await TrazabilidadFirma.countDocuments({ area_id: dependencia._id, estado: 'Pendiente' })
            .catch(() => 0);
        if (pendientes) conPendientes.push(`${dependencia.nombre_dependencia} (${pendientes})`);
    }
    return conPendientes.length
        ? `Quedaron sin responsables, con firmas pendientes: ${conPendientes.join(', ')}. Asígneles un responsable para que puedan firmarse.`
        : undefined;
}

// Dependencias de cada usuario (principal primero) para los listados: Map id -> [{ _id, nombre_dependencia, activo }]
async function dependenciasPorUsuario(usuarios) {
    const ids = usuarios
        .filter((u) => ROLES_CON_VARIAS_DEPENDENCIAS.includes(u.rol))
        .map((u) => u._id);
    const resultado = new Map();
    if (!ids.length) return resultado;

    const dependencias = await DependenciaArea.find({
        $or: [{ responsable_id: { $in: ids } }, { responsables_ids: { $in: ids } }]
    }).select('nombre_dependencia activo responsable_id responsables_ids').lean();

    for (const usuario of usuarios) {
        if (!ROLES_CON_VARIAS_DEPENDENCIAS.includes(usuario.rol)) continue;
        const uid = String(usuario._id);
        const principal = String(usuario.dependencia_id?._id || usuario.dependencia_id || '');
        const suyas = dependencias
            .filter((d) => String(d.responsable_id || '') === uid || (d.responsables_ids || []).some((r) => String(r) === uid))
            .map((d) => ({ _id: d._id, nombre_dependencia: d.nombre_dependencia, activo: d.activo !== false }))
            .sort((a, b) => (String(a._id) === principal ? -1 : String(b._id) === principal ? 1
                : a.nombre_dependencia.localeCompare(b.nombre_dependencia, 'es')));
        resultado.set(uid, suyas);
    }
    return resultado;
}

module.exports = {
    ROLES_CON_VARIAS_DEPENDENCIAS,
    validarDependenciasDelUsuario,
    sincronizarDependenciasDelUsuario,
    dependenciasPorUsuario
};
