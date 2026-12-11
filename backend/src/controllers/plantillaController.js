const mongoose = require('mongoose');
const Contrato = require('../models/Contrato');
const TrazabilidadFirma = require('../models/TrazabilidadFirma');
const DependenciaArea = require('../models/DependenciaArea');
const Usuario = require('../models/Usuario');
const { registrar } = require('../services/auditoriaService');
const {
    construirFilas,
    obtenerDependenciasConResponsables,
    obtenerPlantillaContrato,
    TEMPLATAS,
} = require('../services/plantillaService');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');
const { ESTADOS_PLANTILLA_EDITABLE, ESTADOS_DEVOLVIBLES, exigirQueNoSeaBorrador } = require('../utils/flujo');
const { actuaComoSupervisor, esApoyoDelSupervisor } = require('../utils/apoyoSupervision');

const { FILAS_VIGENTES, FILAS_GCCON } = require('../constants/plantillas');

const usuarioIdActual = (req) => req.usuario?.id;
// Filas que se pueden configurar en una solicitud (sin las retiradas del formato)
const IDS_FILAS_VIGENTES = new Set(FILAS_VIGENTES.map((f) => f.id));
// Filas que existieron en el formato (incluye las retiradas, que pueden venir en plantillas guardadas antes)
const IDS_FILAS_FORMATO = new Set(FILAS_GCCON.map((f) => f.id));

// Lista las filas del formato con las dependencias reales y sus responsables
exports.obtenerFilasDisponibles = asyncHandler(async (req, res) => {
    const dependencias = await obtenerDependenciasConResponsables();

    const supervisorId = req.usuario?.id;
    const supervisor = req.usuario?.rol === 'Supervisor'
        ? await Usuario.findById(supervisorId)
        : null;
    const apoyoSupervision = supervisor?.apoyo_supervision_id
        ? await Usuario.findById(supervisor.apoyo_supervision_id)
        : null;

    const filas = construirFilas({
        dependencias,
        tipoPlantilla: 'COMPLETA',
        supervisor,
        apoyoSupervision,
        // Vista previa para solicitudes nuevas: solo responsables activos
        soloActivos: true,
    });

    res.status(200).json({
        plantillas: Object.values(TEMPLATAS).map((t) => ({
            id: t.id,
            nombre: t.nombre,
            descripcion: t.descripcion,
            filasAplica: t.filasAplica,
            editable: Boolean(t.editable),
        })),
        filas,
        dependencias: dependencias.map((dep) => ({
            id: dep._id,
            nombre: dep.nombre_dependencia,
            activo: dep.activo,
            responsables: (dep.responsables_ids || []).filter((r) => r.activo !== false).map((r) => ({
                id: r._id,
                nombre: r.nombre_completo,
                correo: r.correo_institucional,
                rol: r.rol,
            })),
        })),
    });
});

// Plantilla aplicada a un contrato (la elige el Supervisor/Coordinador)
// Texto libre que llega en la plantilla (nombres escritos a mano, nombre de dependencia): se guarda
// como texto plano. Se quitan < y > porque el certificado muestra estos valores dentro del formato
// y antes se podía guardar HTML/JavaScript que se ejecutaba al abrirlo (XSS almacenado).
const textoPlano = (valor, max = 120) =>
    typeof valor === 'string' ? valor.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '';
const nombresManuales = (lista) =>
    (Array.isArray(lista) ? lista : []).map((n) => textoPlano(n)).filter(Boolean).slice(0, 10);

exports.obtenerPlantilla = asyncHandler(async (req, res) => {
    const contrato = await Contrato.findById(req.params.id);
    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }

    const rol = req.usuario?.rol;
    const usuarioId = usuarioIdActual(req);

    if (rol === 'Contratista' && String(contrato.usuario) !== String(usuarioId)) {
        throw new AppError('Acceso denegado. Este contrato no le pertenece.', 403);
    }
    exigirQueNoSeaBorrador(contrato, rol);
    // El Supervisor ve la plantilla de sus contratos; la de otros solo si tiene casillero en ellos
    // (cuando además responde por una dependencia del formato).
    // El coordinador asignado y su apoyo de supervisión la ven siempre
    const puedeSupervisar = actuaComoSupervisor(req.usuario, contrato);
    const supervisorAjeno = rol === 'Supervisor' && !puedeSupervisar;
    // El Responsable de Área necesita la plantilla para ver su casilla (y su firma) en el formato:
    // se le permite solo si tiene un casillero de firma en este contrato.
    if ((rol === 'ResponsableArea' && !puedeSupervisar) || supervisorAjeno) {
        const dependencias = await DependenciaArea.find({
            $or: [{ responsable_id: usuarioId }, { responsables_ids: usuarioId }]
        }).select('_id');
        const idsDependencias = [req.usuario?.dependencia_id, ...dependencias.map((d) => d._id)]
            .filter(Boolean)
            .map(String);
        const tieneCasillero = await TrazabilidadFirma.exists({
            contrato_id: contrato._id,
            $or: [{ area_id: { $in: idsDependencias } }, { firmantes_autorizados: usuarioId }]
        });
        // o si firma en ese contrato como apoyo de un coordinador que no puede hacerlo
        if (!tieneCasillero && (await require('./firmasController').contratosSuplidos(req.usuario, contrato._id)).length === 0) {
            throw new AppError('Acceso denegado. Este contrato no está asignado a su área.', 403);
        }
    } else if (!['Contratista', 'Supervisor', 'Administrador', 'ResponsableArea'].includes(rol)) {
        throw new AppError('Acceso denegado.', 403);
    }

    // ?tipo=: vista previa de otra plantilla (el diálogo la muestra al elegirla, antes de guardar)
    const tipoVistaPrevia = typeof req.query?.tipo === 'string' ? req.query.tipo.trim().toUpperCase() : '';
    if (tipoVistaPrevia && !TEMPLATAS[tipoVistaPrevia]) {
        throw new AppError('La plantilla indicada no existe.', 400);
    }
    const plantilla = await obtenerPlantillaContrato(contrato, { tipo: tipoVistaPrevia || undefined });
    res.status(200).json(plantilla);
});

// El Supervisor (Coordinador) define la plantilla y los firmantes de un contrato
exports.actualizarPlantilla = asyncHandler(async (req, res) => {
    const contrato = await Contrato.findById(req.params.id);
    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }

    const rol = req.usuario?.rol;
    const usuarioId = usuarioIdActual(req);

    // El coordinador asignado o su apoyo de supervisión (cualquiera sea su rol)
    const puedeSupervisar = actuaComoSupervisor(req.usuario, contrato);
    if (rol === 'Supervisor' && !puedeSupervisar) {
        throw new AppError('Acceso denegado. No está asignado a este contrato.', 403);
    }
    if (rol !== 'Administrador' && !puedeSupervisar) {
        throw new AppError('Acceso denegado. Solo el Supervisor o el Administrador puede configurar la plantilla.', 403);
    }
    // Solo durante la revisión del supervisor: al aprobar, las casillas se abren con la plantilla
    // vigente y queda fija. En Borrador o Rechazado la solicitud está en manos del contratista.
    if (!ESTADOS_PLANTILLA_EDITABLE.includes(contrato.estado)) {
        const motivo = ['Borrador', 'Rechazado'].includes(contrato.estado)
            ? 'La solicitud está en manos del contratista: podrá ajustarla cuando él la corrija y la envíe a revisión.'
            : ESTADOS_DEVOLVIBLES.includes(contrato.estado)
                ? 'Si necesita ajustarla, devuelva la solicitud al contratista; cuando la reenvíe, ajústela antes de aprobar.'
                : 'El trámite ya avanzó y las firmas se calcularon con esta plantilla.';
        throw new AppError(
            `La plantilla solo se puede cambiar mientras la solicitud está en revisión del supervisor (estado actual: "${contrato.estado}"). ${motivo}`,
            409
        );
    }

    const { plantilla_tipo, filas } = req.body;
    const tipo = typeof plantilla_tipo === 'string' ? plantilla_tipo.trim().toUpperCase() : '';
    if (tipo && !TEMPLATAS[tipo]) {
        throw new AppError('La plantilla indicada no existe.', 400);
    }

    // Solo la Personalizada se edita: las predefinidas fijan las dependencias y sus firmantes
    const tipoFinal = tipo || contrato.plantilla_tipo || 'COMPLETA';
    // Datos con forma imposible se rechazan: antes se descartaban en silencio y se respondía
    // «actualizada» aunque no se hubiera guardado nada de lo enviado
    if (filas !== undefined && filas !== null && !Array.isArray(filas)) {
        throw new AppError('Las filas de la plantilla deben enviarse como una lista.', 400);
    }
    const firmantesPorFila = Array.isArray(filas) ? filas : [];
    if (!TEMPLATAS[tipoFinal]?.editable && firmantesPorFila.length) {
        throw new AppError(
            `La plantilla "${TEMPLATAS[tipoFinal]?.nombre || tipoFinal}" no se edita: firman sus dependencias con sus responsables. Para cambiar dependencias o firmantes elija "${TEMPLATAS.PERSONALIZADA.nombre}".`,
            400
        );
    }

    const dependencias = await obtenerDependenciasConResponsables();

    // Firmantes manuales por fila: se validan contra los usuarios existentes
    const filasNormalizadas = [];

    for (const fila of firmantesPorFila) {
        if (!fila || typeof fila !== 'object' || Array.isArray(fila)) {
            throw new AppError('Cada fila de la plantilla debe ser un objeto.', 400);
        }
        const idFila = Number(fila.id_fila ?? fila.id);
        // Una fila retirada del formato (p. ej. Líder SIGA) se ignora: puede venir de una plantilla
        // guardada antes de retirarla. Una que nunca existió es un error.
        if (IDS_FILAS_FORMATO.has(idFila) && !IDS_FILAS_VIGENTES.has(idFila)) continue;
        if (!IDS_FILAS_VIGENTES.has(idFila)) {
            throw new AppError(`La fila ${fila.id_fila ?? fila.id ?? '(sin número)'} no existe en el formato GCCON-F-088.`, 400);
        }
        if (fila.dependencia_id && (typeof fila.dependencia_id !== 'string' || !mongoose.isValidObjectId(fila.dependencia_id))) {
            throw new AppError(`La dependencia de la fila ${idFila} no es válida.`, 400);
        }
        if (fila.responsables !== undefined && fila.responsables !== null && !Array.isArray(fila.responsables)) {
            throw new AppError(`Los responsables de la fila ${idFila} deben enviarse como una lista.`, 400);
        }

        const responsablesIds = [...new Set((fila.responsables || [])
            .map((r) => (typeof r === 'string' ? r : r?.id)))];
        if (responsablesIds.some((id) => typeof id !== 'string' || !mongoose.isValidObjectId(id))) {
            throw new AppError(`Uno o varios responsables de la fila ${idFila} no son válidos.`, 400);
        }

        // Solo firman Responsables de Área y Coordinadores activos (los mismos que ofrece la lista
        // de firmantes): antes se aceptaba cualquier usuario, p. ej. el propio contratista
        const usuarios = responsablesIds.length
            ? await Usuario.find({ _id: { $in: responsablesIds } })
            : [];
        if (usuarios.length !== responsablesIds.length) {
            throw new AppError(`Uno o varios responsables de la fila ${idFila} no existen.`, 400);
        }
        const invalido = usuarios.find((u) => !['ResponsableArea', 'Supervisor'].includes(u.rol) || u.activo === false);
        if (invalido) {
            throw new AppError(
                `${invalido.nombre_completo} no puede firmar en la plantilla: ${invalido.activo === false ? 'su cuenta está desactivada' : `su rol es ${invalido.rol}`}.`,
                400
            );
        }
        const nombres = usuarios.map((u) => u.nombre_completo);

        const dependencia = fila.dependencia_id
            ? dependencias.find((d) => String(d._id) === String(fila.dependencia_id))
            : null;

        filasNormalizadas.push({
            id_fila: idFila,
            dependencia_id: dependencia?._id || null,
            dependencia_nombre:
                dependencia?.nombre_dependencia || textoPlano(fila.dependencia_nombre),
            responsables: usuarios.map((u) => u._id),
            nombres: nombres.length ? nombres : nombresManuales(fila.nombres),
            aplica: fila.aplica !== false,
            marca: fila.aplica !== false ? 'X' : 'N/A',
        });
    }

    if (tipo) contrato.plantilla_tipo = tipo;
    if (!TEMPLATAS[tipoFinal]?.editable) {
        // Una predefinida no guarda ajustes: los de una Personalizada anterior se descartan
        contrato.plantilla_firmantes = [];
    } else if (filasNormalizadas.length) {
        contrato.plantilla_firmantes = filasNormalizadas;
    }

    await contrato.save();

    await registrar({
        usuario_id: usuarioId,
        accion: 'ACTUALIZAR_PLANTILLA_CONTRATO',
        entidad_afectada: 'contratos_gccon_f088',
        detalles: {
            contrato_id: contrato._id,
            plantilla_tipo: contrato.plantilla_tipo,
            filas: filasNormalizadas.length,
            // Igual que al aprobar o devolver: se deja constancia si lo hizo el apoyo de supervisión
            como_apoyo_de: req.usuario?.rol !== 'Administrador'
                && esApoyoDelSupervisor(req.usuario, contrato)
                && String(contrato.supervisor) !== String(usuarioId)
                ? String(contrato.supervisor)
                : undefined,
        },
    });

    const plantilla = await obtenerPlantillaContrato(contrato);
    res.status(200).json({
        mensaje: 'Plantilla y firmantes actualizados exitosamente.',
        ...plantilla,
    });
});

// Plantilla predeterminada del Supervisor (Coordinador)
exports.actualizarPlantillaPredeterminada = asyncHandler(async (req, res) => {
    const usuarioId = usuarioIdActual(req);
    const supervisor = await Usuario.findById(usuarioId);
    if (!supervisor) {
        throw new AppError('Usuario no encontrado.', 404);
    }

    const tipo = String(req.body.plantilla_tipo || '').trim().toUpperCase();
    if (!TEMPLATAS[tipo]) {
        throw new AppError('La plantilla indicada no existe.', 400);
    }

    supervisor.plantilla_predeterminada = tipo;
    await supervisor.save();

    await registrar({
        usuario_id: usuarioId,
        accion: 'ACTUALIZAR_PLANTILLA_PREDETERMINADA',
        entidad_afectada: 'usuarios',
        detalles: { plantilla_tipo: tipo },
    });

    res.status(200).json({
        mensaje: 'Plantilla predeterminada actualizada exitosamente.',
        plantilla_tipo: tipo,
    });
});

// Dependencias con sus responsables (para el Constructor de Plantillas)
exports.listarDependenciasConResponsables = asyncHandler(async (req, res) => {
    const dependencias = await DependenciaArea.find()
        .populate('responsable_id', 'nombre_completo correo_institucional rol activo')
        .populate('responsables_ids', 'nombre_completo correo_institucional rol activo')
        .sort({ nombre_dependencia: 1 });

    res.status(200).json(
        dependencias.map((dep) => ({
            id: dep._id,
            nombre: dep.nombre_dependencia,
            activo: dep.activo,
            responsable: dep.responsable_id && dep.responsable_id.activo !== false
                ? {
                    id: dep.responsable_id._id,
                    nombre: dep.responsable_id.nombre_completo,
                    correo: dep.responsable_id.correo_institucional,
                    rol: dep.responsable_id.rol,
                }
                : null,
            responsables: (dep.responsables_ids || []).map((r) => ({
                id: r._id,
                nombre: r.nombre_completo,
                correo: r.correo_institucional,
                rol: r.rol,
            })),
        }))
    );
});
