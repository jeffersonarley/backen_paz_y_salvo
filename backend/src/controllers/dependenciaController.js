const mongoose = require('mongoose');
const DependenciaArea = require('../models/DependenciaArea');
const Usuario = require('../models/Usuario');
const TrazabilidadFirma = require('../models/TrazabilidadFirma');
const { registrar } = require('../services/auditoriaService');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');
const { esNombreDeFilaFija } = require('../services/plantillaService');

const usuarioIdActual = (req) => req.usuario?.id;

// Roles que pueden quedar a cargo de una dependencia y firmar en su casillero.
// El Supervisor (Coordinador) también puede coordinar/firmar la dependencia que lidera.
const ROLES_RESPONSABLE = ['ResponsableArea', 'Supervisor'];

const normalizarListaIds = (valor) => {
    if (valor === undefined || valor === null) return null;
    const lista = Array.isArray(valor) ? valor : [valor];
    // Un id no válido es un error: antes se descartaba en silencio y la dependencia podía quedar
    // sin responsables (por ejemplo, con un objeto {label, value} en lugar del id)
    if (lista.some((id) => typeof id !== 'string' || !mongoose.isValidObjectId(id))) {
        throw new AppError('Uno o varios responsables indicados no son válidos.', 400);
    }
    return [...new Set(lista.map(String))];
};

// Valida que los usuarios existan y puedan ser responsables de una dependencia
// yaAsignados: quienes ya estaban en la lista pueden quedarse aunque estén inactivos (para no
// bloquear otros cambios); un usuario inactivo no puede asignarse como responsable nuevo.
async function validarResponsables(ids, yaAsignados = []) {
    if (!ids.length) return [];
    const usuarios = await Usuario.find({ _id: { $in: ids } });
    if (usuarios.length !== ids.length) {
        throw new AppError('Uno o varios responsables no existen.', 404);
    }
    const invalido = usuarios.find((u) => !ROLES_RESPONSABLE.includes(u.rol));
    if (invalido) {
        throw new AppError(
            `El usuario ${invalido.nombre_completo} no puede ser responsable de una dependencia (rol ${invalido.rol}).`,
            400
        );
    }
    const previos = yaAsignados.map(String);
    const inactivo = usuarios.find((u) => u.activo === false && !previos.includes(String(u._id)));
    if (inactivo) {
        throw new AppError(
            `El usuario ${inactivo.nombre_completo} está inactivo y no puede asignarse como responsable.`,
            400
        );
    }
    return usuarios;
}

// Sincroniza el vínculo "usuario -> dependencia principal" con la lista de responsables
async function sincronizarVinculos(dependencia, ids, responsablePrincipalAnterior, responsablesPrevios = null) {
    const previos = (responsablesPrevios || dependencia.responsables_ids || []).map((id) => String(id));

    // El responsable principal siempre es el primero de la lista
    if (responsablePrincipalAnterior && !ids.includes(String(responsablePrincipalAnterior))) {
        await Usuario.updateOne(
            { _id: responsablePrincipalAnterior, dependencia_id: dependencia._id },
            { $set: { dependencia_id: null } }
        );
    }

    if (ids.length > 0) {
        await Usuario.updateOne({ _id: ids[0] }, { $set: { dependencia_id: dependencia._id } });
    }

    // Usuarios que quedaron fuera y solo tenían esta dependencia como principal
    const removidos = previos.filter((id) => !ids.includes(id));
    if (removidos.length > 0) {
        await Usuario.updateMany(
            { _id: { $in: removidos }, dependencia_id: dependencia._id },
            { $set: { dependencia_id: null } }
        );
    }
}

const MAX_NOMBRE_DEPENDENCIA = 150;

// Clave de comparación del nombre: sin tildes, sin mayúsculas y con los espacios normalizados.
// "Almacén PRUEBA", "almacen prueba" y " ALMACEN  PRUEBA " son la misma dependencia: las
// plantillas la ubican por nombre y una copia sin responsable bloqueaba la aprobación.
const claveNombreDependencia = (texto) => String(texto || '')
    .normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/\s+/g, ' ').trim().toLowerCase();

const limpiarNombreDependencia = (valor, mensajeVacio) => {
    if (typeof valor !== 'string' || !valor.trim()) {
        throw new AppError(mensajeVacio, 400);
    }
    const nombre = valor.replace(/\s+/g, ' ').trim();
    if (nombre.length > MAX_NOMBRE_DEPENDENCIA) {
        throw new AppError(`El nombre de la dependencia admite máximo ${MAX_NOMBRE_DEPENDENCIA} caracteres.`, 400);
    }
    return nombre;
};

async function exigirNombreDependenciaLibre(nombre, excluirId = null) {
    // Almacén e Inventarios es una fila fija del formato (se anexa el reporte de Mi Inventario)
    if (esNombreDeFilaFija(nombre)) {
        throw new AppError('Almacén e Inventarios es una fila fija del formato: no se firma (el contratista anexa el reporte de Mi Inventario) y no se registra como dependencia.', 400);
    }
    const clave = claveNombreDependencia(nombre);
    const otras = await DependenciaArea.find(excluirId ? { _id: { $ne: excluirId } } : {})
        .select('nombre_dependencia').lean();
    if (otras.some((d) => claveNombreDependencia(d.nombre_dependencia) === clave)) {
        throw new AppError('La dependencia ya se encuentra creada.', 400);
    }
}

// RF-012: Crear dependencia (Supervisor / Coordinador)
exports.crearDependencia = asyncHandler(async (req, res) => {
    const { responsable_id, responsable_ids } = req.body;
    const nombre_dependencia = limpiarNombreDependencia(req.body.nombre_dependencia, 'El nombre de la dependencia es obligatorio.');
    await exigirNombreDependenciaLibre(nombre_dependencia);

    const ids = normalizarListaIds(responsable_ids) || normalizarListaIds(responsable_id) || [];
    const responsables = await validarResponsables(ids);

    const nueva = await DependenciaArea.create({
        nombre_dependencia,
        activo: true,
        responsable_id: responsables.length ? responsables[0]._id : null,
        responsables_ids: responsables.map((r) => r._id)
    });

    if (responsables.length) {
        await Usuario.updateOne(
            { _id: responsables[0]._id },
            { $set: { dependencia_id: nueva._id } }
        );
    }

    await registrar({
        usuario_id: usuarioIdActual(req),
        accion: 'CREAR_DEPENDENCIA',
        entidad_afectada: 'dependencias_areas',
        detalles: {
            dependencia_id: nueva._id,
            nombre_dependencia: nueva.nombre_dependencia,
            responsables: responsables.map((r) => r._id)
        }
    });

    const dependencia = await DependenciaArea.findById(nueva._id)
        .populate('responsable_id', 'nombre_completo correo_institucional rol activo')
        .populate('responsables_ids', 'nombre_completo correo_institucional rol activo');

    res.status(201).json({ mensaje: 'Dependencia creada exitosamente.', dependencia });
});

// RF-012: Listar dependencias
exports.obtenerDependencias = asyncHandler(async (req, res) => {
    const dependencias = await DependenciaArea.find()
        .populate('responsable_id', 'nombre_completo correo_institucional rol activo')
        .populate('responsables_ids', 'nombre_completo correo_institucional rol activo')
        .sort({ nombre_dependencia: 1 });
    res.status(200).json(dependencias);
});

// Al desactivar: las casillas ya abiertas siguen firmándose; ya no aparece en solicitudes nuevas
async function avisoFirmasPendientes(dependenciaId) {
    const pendientes = await TrazabilidadFirma.countDocuments({ area_id: dependenciaId, estado: 'Pendiente' }).catch(() => 0);
    return pendientes
        ? `Tiene ${pendientes} firma(s) pendiente(s) en solicitudes en curso: sus responsables aún pueden firmarlas. `
            + 'Ya no aparecerá en solicitudes nuevas.'
        : null;
}

// RF-012: Actualizar dependencia (nombre y/o estado activo)
exports.actualizarDependencia = asyncHandler(async (req, res) => {
    const dependencia = await DependenciaArea.findById(req.params.id);
    if (!dependencia) {
        throw new AppError('Dependencia no encontrada.', 404);
    }

    const { nombre_dependencia, activo } = req.body;
    if (nombre_dependencia !== undefined) {
        const nombre = limpiarNombreDependencia(nombre_dependencia, 'El nombre de la dependencia debe ser un texto no vacío.');
        await exigirNombreDependenciaLibre(nombre, dependencia._id);
        dependencia.nombre_dependencia = nombre;
    }
    if (activo !== undefined) {
        // Debe ser booleano: el texto "false" se tomaba como verdadero y la dejaba activa
        if (typeof activo !== 'boolean') {
            throw new AppError('Debe indicar el campo "activo" (true/false).', 400);
        }
        dependencia.activo = activo;
    }

    await dependencia.save();

    await registrar({
        usuario_id: usuarioIdActual(req),
        accion: 'ACTUALIZAR_DEPENDENCIA',
        entidad_afectada: 'dependencias_areas',
        detalles: { dependencia_id: dependencia._id, activo: dependencia.activo }
    });

    const actualizada = await DependenciaArea.findById(dependencia._id)
        .populate('responsable_id', 'nombre_completo correo_institucional rol activo')
        .populate('responsables_ids', 'nombre_completo correo_institucional rol activo');

    const aviso = activo === false ? await avisoFirmasPendientes(dependencia._id) : null;
    res.status(200).json({ mensaje: 'Dependencia actualizada exitosamente.', dependencia: actualizada, ...(aviso ? { aviso } : {}) });
});

// RF-012: Asignar (o agregar) responsable de área a una dependencia
exports.asignarResponsable = asyncHandler(async (req, res) => {
    const dependencia = await DependenciaArea.findById(req.params.id);
    if (!dependencia) {
        throw new AppError('Dependencia no encontrada.', 404);
    }

    const { responsable_id } = req.body;
    if (typeof responsable_id !== 'string' || !mongoose.isValidObjectId(responsable_id)) {
        throw new AppError('Debe indicar un responsable_id válido.', 400);
    }

    const [responsable] = await validarResponsables([responsable_id]);

    const actuales = (dependencia.responsables_ids || []).map((id) => String(id));
    const ids = actuales.includes(String(responsable._id))
        ? actuales
        : [...actuales, String(responsable._id)];

    dependencia.responsable_id = dependencia.responsable_id || responsable._id;
    dependencia.responsables_ids = ids;
    await dependencia.save();
    await sincronizarVinculos(dependencia, ids, null);

    await registrar({
        usuario_id: usuarioIdActual(req),
        accion: 'ASIGNAR_RESPONSABLE',
        entidad_afectada: 'dependencias_areas',
        detalles: { dependencia_id: dependencia._id, responsable_id: responsable._id }
    });

    const actualizada = await DependenciaArea.findById(dependencia._id)
        .populate('responsable_id', 'nombre_completo correo_institucional rol activo')
        .populate('responsables_ids', 'nombre_completo correo_institucional rol activo');

    res.status(200).json({
        mensaje: 'Responsable asignado a la dependencia exitosamente.',
        dependencia: actualizada
    });
});

// RF-012: Reemplazar la lista de responsables de una dependencia (varios por dependencia)
exports.actualizarResponsables = asyncHandler(async (req, res) => {
    const dependencia = await DependenciaArea.findById(req.params.id);
    if (!dependencia) {
        throw new AppError('Dependencia no encontrada.', 404);
    }

    const ids = normalizarListaIds(req.body.responsable_ids);
    if (ids === null) {
        throw new AppError('Debe indicar la lista de responsables (responsable_ids).', 400);
    }

    const responsables = await validarResponsables(ids, dependencia.responsables_ids || []);
    const responsablePrincipalAnterior = dependencia.responsable_id
        ? String(dependencia.responsable_id)
        : null;
    // Se guarda la lista previa antes de sobrescribir para poder quitar el vínculo
    // "dependencia principal" de quienes quedan fuera de la nueva lista.
    const responsablesPrevios = (dependencia.responsables_ids || []).map((id) => String(id));

    dependencia.responsables_ids = responsables.map((r) => r._id);
    dependencia.responsable_id = responsables.length ? responsables[0]._id : null;
    await dependencia.save();
    await sincronizarVinculos(dependencia, ids, responsablePrincipalAnterior, responsablesPrevios);

    await registrar({
        usuario_id: usuarioIdActual(req),
        accion: 'ACTUALIZAR_RESPONSABLES_DEPENDENCIA',
        entidad_afectada: 'dependencias_areas',
        detalles: { dependencia_id: dependencia._id, responsables: ids }
    });

    const actualizada = await DependenciaArea.findById(dependencia._id)
        .populate('responsable_id', 'nombre_completo correo_institucional rol activo')
        .populate('responsables_ids', 'nombre_completo correo_institucional rol activo');

    // Sin responsables nadie podría firmar las casillas pendientes de esta dependencia
    let aviso;
    if (!ids.length) {
        const pendientes = await TrazabilidadFirma.countDocuments({ area_id: dependencia._id, estado: 'Pendiente' })
            .catch(() => 0);
        if (pendientes) {
            aviso = `La dependencia quedó sin responsables y tiene ${pendientes} firma(s) pendiente(s). `
                + 'Asigne un responsable para que puedan firmarse.';
        }
    }

    res.status(200).json({
        mensaje: 'Responsables actualizados exitosamente.',
        dependencia: actualizada,
        ...(aviso ? { aviso } : {})
    });
});

// Toggle estado (activar/desactivar)
exports.toggleEstado = asyncHandler(async (req, res) => {
    const dependencia = await DependenciaArea.findById(req.params.id);
    if (!dependencia) {
        throw new AppError('Dependencia no encontrada.', 404);
    }

    dependencia.activo = !dependencia.activo;
    await dependencia.save();

    await registrar({
        usuario_id: usuarioIdActual(req),
        accion: dependencia.activo ? 'ACTIVAR_DEPENDENCIA' : 'DESACTIVAR_DEPENDENCIA',
        entidad_afectada: 'dependencias_areas',
        detalles: { dependencia_id: dependencia._id, nuevo_estado: dependencia.activo }
    });

    const actualizada = await DependenciaArea.findById(dependencia._id)
        .populate('responsable_id', 'nombre_completo correo_institucional rol activo')
        .populate('responsables_ids', 'nombre_completo correo_institucional rol activo');

    const aviso = actualizada.activo ? null : await avisoFirmasPendientes(dependencia._id);
    res.status(200).json({
        mensaje: `Dependencia ${actualizada.activo ? 'activada' : 'desactivada'} correctamente.`,
        dependencia: actualizada,
        ...(aviso ? { aviso } : {})
    });
});
