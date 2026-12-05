const mongoose = require('mongoose');
const Contrato = require('../models/Contrato');
const DependenciaArea = require('../models/DependenciaArea');
const Usuario = require('../models/Usuario');
const BienEntregado = require('../models/BienEntregado');
const TrazabilidadFirma = require('../models/TrazabilidadFirma');
const AdjuntoContrato = require('../models/AdjuntoContrato');
const { getFormatoVigente } = require('../services/formatoCache');
const { registrar } = require('../services/auditoriaService');
const { generarPdf } = require('../services/pdfService');
const { enviarCorreo, plantillaHtml, escaparHtml } = require('../services/emailService');
const { decodificarFirma, calcularHashFirmaContratista } = require('../utils/firma');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');
const { normalizarTelefono, validarFechasContrato, exigirHorarioOficina, siguienteNumeroContrato } = require('../utils/reglasContrato');
const { actuaComoSupervisor, esApoyoDelSupervisor, esSupervisorAsignado } = require('../utils/apoyoSupervision');

// Coordinadores a los que el usuario autenticado apoya en la supervisión
const coordinadoresDe = (req) => req.usuario?.coordinadores_apoyados || [];
const {
    ESTADOS_EDITABLES_CONTRATISTA,
    ESTADOS_ANTES_DE_APROBAR,
    ESTADOS_CERRADOS
} = require('../utils/flujo');

// El contratista solo modifica su solicitud mientras está en sus manos (Borrador o Rechazado).
// En revisión del supervisor, en firmas o finalizada ya no se puede tocar.
function exigirEditableContratista(contrato) {
    if (!ESTADOS_EDITABLES_CONTRATISTA.includes(contrato.estado)) {
        throw new AppError(
            `La solicitud no se puede modificar en estado "${contrato.estado}". Solo se corrige cuando está en Borrador o fue rechazada.`,
            409
        );
    }
}

// El supervisor asignado debe existir, estar activo y tener rol Supervisor
async function obtenerSupervisorActivo(supervisorId) {
    if (!supervisorId) return null;
    const supervisor = await Usuario.findById(supervisorId)
        .select('nombre_completo correo_institucional rol activo plantilla_predeterminada apoyo_supervision_id');
    if (!supervisor || supervisor.rol !== 'Supervisor' || supervisor.activo === false) return null;
    return supervisor;
}

// Helper: resolver la dependencia por su ObjectId o por su nombre
async function resolverDependencia(valor) {
    const valorTexto = String(valor || '').trim();
    if (!valorTexto) {
        throw new AppError('La dependencia es obligatoria.', 400);
    }

    if (mongoose.isValidObjectId(valorTexto)) {
        const porId = await DependenciaArea.findById(valorTexto);
        if (!porId) {
            throw new AppError('La dependencia indicada no existe.', 404);
        }
        return porId;
    }

    const porNombre = await DependenciaArea.findOne({ nombre_dependencia: valorTexto });
    if (!porNombre) {
        throw new AppError('La dependencia indicada no existe.', 404);
    }
    return porNombre;
}

// Dependencias vinculadas a un usuario (principal + dependencias donde es responsable)
async function obtenerIdsDependenciasVinculadas(usuarioId, dependenciaId) {
    const dependencias = await DependenciaArea.find({
        $or: [{ responsable_id: usuarioId }, { responsables_ids: usuarioId }]
    }).select('_id');

    return [
        ...new Set(
            [dependenciaId, ...dependencias.map((d) => String(d._id))]
                .filter(Boolean)
                .map((id) => String(id))
        )
    ];
}

// La fecha de fin no puede ser anterior a la de inicio
// Contratos donde el usuario tiene un casillero de firma (por sus dependencias o como firmante
// autorizado). Lo usa el Supervisor que además responde por una dependencia del formato.
async function contratosConCasilleroDe(usuarioId, dependenciaId, contratoId = null) {
    const idsDependencias = await obtenerIdsDependenciasVinculadas(usuarioId, dependenciaId);
    const filtro = { $or: [{ area_id: { $in: idsDependencias } }, { firmantes_autorizados: usuarioId }] };
    if (contratoId) filtro.contrato_id = contratoId;
    return TrazabilidadFirma.find(filtro).distinct('contrato_id');
}

// Contratos (de una lista) que ya tienen el certificado de Mi Inventario adjunto
async function idsConAdjunto(contratoIds) {
    const ids = (contratoIds || []).filter(Boolean);
    if (ids.length === 0) return new Set();
    const conAdjunto = await AdjuntoContrato.find({ contrato_id: { $in: ids } }).distinct('contrato_id');
    return new Set(conAdjunto.map(String));
}

// Cadena de firmas de uno o varios contratos, agrupada por contrato y con
// el nombre del área resuelto (populate de area_id) y la fecha de la acción.
// Con { conImagen: true } incluye la imagen de cada firma (solo para el detalle de un contrato).
async function cargarTrazabilidad(contratoIds, { conImagen = false } = {}) {
    const ids = (contratoIds || []).filter(Boolean);
    if (ids.length === 0) {
        return new Map();
    }

    const trazas = await TrazabilidadFirma.find({ contrato_id: { $in: ids } })
        .select(conImagen ? '+firma_imagen' : '')
        .populate('area_id', 'nombre_dependencia')
        .populate('usuario_id', 'nombre_completo correo_institucional')
        .sort({ createdAt: 1, _id: 1 })
        .lean();

    const porContrato = new Map();
    for (const traza of trazas) {
        const clave = String(traza.contrato_id);
        const cadena = porContrato.get(clave) || [];
        cadena.push({
            ...traza,
            area: traza.area_id?.nombre_dependencia || null,
            fecha: traza.fecha_firma || traza.createdAt || null
        });
        porContrato.set(clave, cadena);
    }
    return porContrato;
}

// Vista previa del número que se asignará a la próxima solicitud de la vigencia
exports.siguienteNumero = asyncHandler(async (req, res) => {
    res.status(200).json({ numero: await siguienteNumeroContrato(Contrato, req.query.vigencia) });
});

// Diagrama 2: Registro contractual e inventario (transacción atómica + fallback)
exports.crearContrato = asyncHandler(async (req, res) => {
    const { numero, vigencia, dependencia, bienes, objeto_contractual, fecha_inicio, fecha_fin, adjunto_nombre } = req.body;

    const usuarioId = req.usuario?.id;
    if (!usuarioId) {
        throw new AppError('No se pudo identificar al usuario autenticado.', 401);
    }

    if (!req.body.telefono || !dependencia) {
        throw new AppError('Todos los campos obligatorios del contrato (telefono, dependencia) deben estar diligenciados.', 400);
    }
    const telefono = normalizarTelefono(req.body.telefono);

    validarFechasContrato({ inicio: fecha_inicio, fin: fecha_fin });

    // El número de contrato lo asigna el sistema (consecutivo por vigencia). Solo integraciones
    // antiguas lo envían explícito.
    const numeroManual = numero ? String(numero).trim() : null;

    // Sin supervisor activo nadie podría revisar la solicitud y el trámite quedaría atascado
    const supervisorAsignado = await obtenerSupervisorActivo(req.usuario.supervisor_id);
    if (!supervisorAsignado) {
        throw new AppError('No tiene un supervisor activo asignado. Solicite al administrador que le asigne uno antes de crear la solicitud.', 409);
    }

    // Duplicado explícito: da un 400 claro en lugar de un 500 genérico
    if (numeroManual && await Contrato.exists({ numero_contrato: numeroManual })) {
        throw new AppError('Ya existe un contrato con ese número.', 400);
    }

    const dependenciaArea = await resolverDependencia(dependencia);

    if (!bienes || !Array.isArray(bienes) || bienes.length === 0) {
        throw new AppError('Debe incluir al menos un bien en el inventario.', 400);
    }

    for (const [index, bien] of bienes.entries()) {
        const descripcion = bien.descripcion || bien.nombre;
        const codigo = bien.codigo_inventario || bien.codigo || bien.placa;
        if (!descripcion || !String(descripcion).trim()) {
            throw new AppError(`El bien #${index + 1} no tiene descripción.`, 400);
        }
        if (!codigo || !String(codigo).trim()) {
            throw new AppError(`El bien #${index + 1} no tiene código de inventario.`, 400);
        }
    }

    let versionFormato = 1;
    try {
        const formato = await getFormatoVigente();
        if (formato && formato.numero_version) versionFormato = formato.numero_version;
    } catch (e) {
        console.warn('No se pudo obtener la versión del formato, usando 1:', e.message);
    }

    // La plantilla la define el Supervisor (Coordinador): se toma su predeterminada
    const plantillaPredeterminada = supervisorAsignado.plantilla_predeterminada || 'COMPLETA';

    const crearConBienes = async (numeroContrato) => {
        const nuevoContrato = new Contrato({
            numero_contrato: numeroContrato,
            nombre_contratista: req.usuario.nombre || req.usuario.nombre_completo || 'Contratista',
            correo_contratista: req.usuario.correo || req.usuario.correo_institucional || req.usuario.email,
            telefono,
            dependencia: dependenciaArea._id,
            usuario: usuarioId,
            supervisor: supervisorAsignado._id,
            objeto_contractual: objeto_contractual || null,
            fecha_inicio: fecha_inicio || null,
            fecha_fin: fecha_fin || null,
            adjunto_nombre: adjunto_nombre || null,
            estado: 'Borrador',
            version_formato: versionFormato,
            plantilla_tipo: plantillaPredeterminada
        });

        const bienesConContrato = bienes.map(bien => ({
            descripcion: bien.descripcion || bien.nombre,
            codigo_inventario: bien.codigo_inventario || bien.codigo || bien.placa,
            cantidad: bien.cantidad || 1,
            estado_bien: bien.estado_bien || 'Bueno',
            contrato_id: nuevoContrato._id
        }));

        // Intentar transacción atómica (requiere replica set en MongoDB)
        const session = await mongoose.startSession();
        let creado = false;

        try {
            await session.withTransaction(async () => {
                await nuevoContrato.save({ session });
                await BienEntregado.insertMany(bienesConContrato, { session });
            });
            creado = true;
        } catch (txError) {
            // Un duplicado o un error de validación NO es un problema de transacciones: se informa tal cual
            if (txError.code === 11000 || txError.name === 'ValidationError') {
                throw txError;
            }
            console.warn('Transacción fallida o no soportada, intentando fallback:', txError.message);
        } finally {
            try { await session.endSession(); } catch (e) { /* noop */ }
        }

        // Fallback secuencial con compensación manual (MongoDB standalone, sin replica set)
        if (!creado) {
            try {
                nuevoContrato.isNew = true;
                await nuevoContrato.save();
                await BienEntregado.insertMany(bienesConContrato);
            } catch (fallbackErr) {
                // Compensación: no se deja un contrato a medias (ni contrato sin bienes ni bienes huérfanos)
                await BienEntregado.deleteMany({ contrato_id: nuevoContrato._id }).catch(() => {});
                await Contrato.findByIdAndDelete(nuevoContrato._id).catch(() => {});
                if (fallbackErr.code === 11000 || fallbackErr.name === 'ValidationError') {
                    throw fallbackErr;
                }
                console.error('Error creando contrato (fallback):', fallbackErr);
                throw new AppError('Error interno del servidor al procesar el contrato.', 500);
            }
        }
        return { nuevoContrato, creado };
    };

    let nuevoContrato;
    let creado = false;
    for (let intento = 1; ; intento++) {
        const numeroContrato = numeroManual || await siguienteNumeroContrato(Contrato, vigencia);
        try {
            ({ nuevoContrato, creado } = await crearConBienes(numeroContrato));
            break;
        } catch (err) {
            const choqueConsecutivo = !numeroManual && err.code === 11000 && /numero_contrato/.test(String(err.message)) && intento < 5;
            if (!choqueConsecutivo) throw err;
        }
    }

    await registrar({
        usuario_id: usuarioId,
        accion: 'CREAR_CONTRATO',
        entidad_afectada: 'contratos_gccon_f088',
        detalles: { contrato_id: nuevoContrato._id, numero_contrato: nuevoContrato.numero_contrato, modo: creado ? 'transaccion' : 'fallback' }
    });

    res.status(201).json({
        mensaje: 'Registro contractual e inventario creado exitosamente en estado Borrador.',
        contrato: nuevoContrato
    });
});

// RF-005: Contratista consulta el estado de sus propias solicitudes
exports.misSolicitudes = asyncHandler(async (req, res) => {
    const usuarioId = req.usuario?.id;
    const contratos = await Contrato.find({ usuario: usuarioId })
        .select('-firma_contratista -firma_supervisor')
        .populate('dependencia', 'nombre_dependencia')
        .populate('supervisor', 'nombre_completo correo_institucional')
        .sort({ createdAt: -1 });

    const trazasPorContrato = await cargarTrazabilidad(contratos.map(contrato => contrato._id));
    const conAdjunto = await idsConAdjunto(contratos.map(contrato => contrato._id));

    res.status(200).json(contratos.map(contrato => {
        const trazabilidad = trazasPorContrato.get(String(contrato._id)) || [];
        return { ...contrato.toObject(), trazabilidad, firmas: trazabilidad, tiene_adjunto: conAdjunto.has(String(contrato._id)) };
    }));
});

// Listar contratos según el rol (Contratista: los suyos; Supervisor: asignados;
// ResponsableArea: con firma en su área; Admin: todos)
exports.listarContratos = asyncHandler(async (req, res) => {
    const rol = req.usuario?.rol;
    const usuarioId = req.usuario?.id;
    let filtro = {};

    if (rol === 'Contratista') {
        filtro = { usuario: usuarioId };
    } else if (rol === 'Supervisor') {
        // Sus contratos, los de los coordinadores a los que apoya y, si responde por alguna
        // dependencia, los que tienen casillero de ella
        const conCasillero = await contratosConCasilleroDe(usuarioId, req.usuario?.dependencia_id);
        const condiciones = [{ supervisor: { $in: [usuarioId, ...coordinadoresDe(req)] } }];
        if (conCasillero.length) condiciones.push({ _id: { $in: conCasillero } });
        filtro = { $or: condiciones };
    } else if (rol === 'ResponsableArea') {
        const idsDependencias = await obtenerIdsDependenciasVinculadas(
            usuarioId,
            req.usuario?.dependencia_id
        );
        const apoyados = coordinadoresDe(req);
        if (idsDependencias.length === 0 && apoyados.length === 0) {
            throw new AppError('No se pudo identificar el área del usuario.', 403);
        }
        const firmasPendientes = idsDependencias.length
            ? await TrazabilidadFirma.find({ area_id: { $in: idsDependencias } }).distinct('contrato_id')
            : [];
        // Además, las solicitudes de los coordinadores a los que apoya en la supervisión
        filtro = apoyados.length
            ? { $or: [{ _id: { $in: firmasPendientes } }, { supervisor: { $in: apoyados } }] }
            : { _id: { $in: firmasPendientes } };
    } else if (rol !== 'Administrador') {
        throw new AppError('Acceso denegado.', 403);
    }

    // Un borrador solo lo ve su contratista: los demás roles lo ven cuando él lo envía
    if (rol !== 'Contratista') {
        filtro = { $and: [filtro, { estado: { $ne: 'Borrador' } }] };
    }

    const contratos = await Contrato.find(filtro)
        .select('-firma_contratista -firma_supervisor')
        .populate('dependencia', 'nombre_dependencia')
        .populate('supervisor', 'nombre_completo correo_institucional')
        .sort({ createdAt: -1 });

    const trazasPorContrato = await cargarTrazabilidad(contratos.map(contrato => contrato._id));
    const conAdjunto = await idsConAdjunto(contratos.map(contrato => contrato._id));

    res.status(200).json(contratos.map(contrato => {
        const trazabilidad = trazasPorContrato.get(String(contrato._id)) || [];
        return {
            ...contrato.toObject(),
            trazabilidad,
            firmas: trazabilidad,
            tiene_adjunto: conAdjunto.has(String(contrato._id)),
            // Puede revisar, ajustar la plantilla, aprobar (firma fila 14) o devolver
            puede_supervisar: actuaComoSupervisor(req.usuario, contrato),
            como_apoyo_supervision: esApoyoDelSupervisor(req.usuario, contrato) && !esSupervisorAsignado(req.usuario, contrato)
        };
    }));
});

// Obtener detalle de un contrato (según permisos por rol)
exports.obtenerContrato = asyncHandler(async (req, res) => {
    const contrato = await Contrato.findById(req.params.id)
        .populate('dependencia', 'nombre_dependencia')
        .populate('supervisor', 'nombre_completo correo_institucional')
        .populate('firmante_supervisor', 'nombre_completo')
        .populate('usuario', 'nombre_completo correo_institucional');

    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }

    const rol = req.usuario?.rol;
    const usuarioId = req.usuario?.id;

    if (rol === 'Contratista' && String(contrato.usuario?._id || contrato.usuario) !== String(usuarioId)) {
        throw new AppError('Acceso denegado. Este contrato no te pertenece.', 403);
    }
    if (rol !== 'Contratista' && contrato.estado === 'Borrador') {
        throw new AppError('La solicitud está en borrador: solo el contratista puede verla hasta que la envíe.', 403);
    }

    // El Coordinador asignado o su apoyo de supervisión
    const puedeSupervisar = actuaComoSupervisor(req.usuario, contrato);

    if (rol === 'Supervisor' && !puedeSupervisar) {
        const conCasillero = await contratosConCasilleroDe(usuarioId, req.usuario?.dependencia_id, contrato._id);
        if (conCasillero.length === 0) {
            throw new AppError('Acceso denegado. No estás asignado a este contrato.', 403);
        }
    }

    // ResponsableArea: los contratos donde su dependencia tiene un casillero de firma, o los del
    // coordinador al que apoya en la supervisión
    if (rol === 'ResponsableArea' && !puedeSupervisar) {
        const idsDependencias = await obtenerIdsDependenciasVinculadas(
            usuarioId,
            req.usuario?.dependencia_id
        );
        const tieneCasillero = idsDependencias.length
            && await TrazabilidadFirma.exists({
                contrato_id: contrato._id,
                area_id: { $in: idsDependencias }
            });
        if (!tieneCasillero) {
            throw new AppError('Acceso denegado. Este contrato no está asignado a su área.', 403);
        }
    }

    // Cualquier otro rol no contemplado no tiene acceso
    if (!['Contratista', 'Supervisor', 'ResponsableArea', 'Administrador'].includes(rol)) {
        throw new AppError('Acceso denegado.', 403);
    }

    const bienes = await BienEntregado.find({ contrato_id: contrato._id });

    // Trazabilidad de firmas: el acceso ya se validó arriba (dueño, su supervisor, un responsable
    // con casillero en el contrato o el administrador). Todos ven el mismo formato con sus firmas.
    const trazabilidad = (await cargarTrazabilidad([contrato._id], { conImagen: true })).get(String(contrato._id)) || [];

    const tieneAdjunto = !!(await AdjuntoContrato.exists({ contrato_id: contrato._id }));

    res.status(200).json({
        contrato: {
            ...contrato.toObject(),
            trazabilidad,
            firmas: trazabilidad,
            tiene_adjunto: tieneAdjunto,
            puede_supervisar: puedeSupervisar,
            como_apoyo_supervision: puedeSupervisar && !esSupervisorAsignado(req.usuario, contrato)
        },
        bienes,
        trazabilidad,
        firmas: trazabilidad
    });
});

// RF-002: Contratista actualiza su contrato (solo en estado Borrador)
exports.actualizarContrato = asyncHandler(async (req, res) => {
    const contrato = await Contrato.findById(req.params.id);
    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }

    const usuarioId = req.usuario?.id;
    if (String(contrato.usuario) !== String(usuarioId)) {
        throw new AppError('Acceso denegado. Este contrato no te pertenece.', 403);
    }

    exigirEditableContratista(contrato);

    // El número de contrato lo asigna el sistema al crear la solicitud y no se modifica
    const { telefono, dependencia, objeto_contractual, fecha_inicio, fecha_fin } = req.body;
    if (telefono !== undefined) contrato.telefono = normalizarTelefono(telefono);
    if (dependencia !== undefined) {
        const dependenciaArea = await resolverDependencia(dependencia);
        contrato.dependencia = dependenciaArea._id;
    }
    if (objeto_contractual !== undefined) contrato.objeto_contractual = objeto_contractual;
    const aDiaISO = (f) => (f ? new Date(f).toISOString().slice(0, 10) : null);
    const inicioAnterior = aDiaISO(contrato.fecha_inicio);
    if (fecha_inicio !== undefined) contrato.fecha_inicio = fecha_inicio || null;
    const finAnterior = aDiaISO(contrato.fecha_fin);
    if (fecha_fin !== undefined) contrato.fecha_fin = fecha_fin || null;
    const finNuevo = aDiaISO(contrato.fecha_fin);
    const inicioCambio = aDiaISO(contrato.fecha_inicio) !== inicioAnterior;

    // La terminación "no pasada" y la duración (15 días a 1 mes) solo se exigen si las fechas cambian:
    // un borrador creado antes de estas reglas se puede seguir corrigiendo en sus otros campos.
    validarFechasContrato({
        inicio: contrato.fecha_inicio,
        fin: contrato.fecha_fin,
        validarFinFutura: finNuevo !== finAnterior,
        validarDuracion: inicioCambio || finNuevo !== finAnterior
    });

    await contrato.save();
    res.status(200).json({ mensaje: 'Contrato actualizado exitosamente.', contrato });
});

// Paso 2 del trámite: el contratista envía su solicitud al supervisor (Borrador/Rechazado -> EnProceso).
// Hasta este momento el supervisor no puede aprobarla: así no se aprueba algo que aún se está llenando.
exports.enviarARevision = asyncHandler(async (req, res) => {
    const contrato = await Contrato.findById(req.params.id);
    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }

    const usuarioId = req.usuario?.id;
    if (String(contrato.usuario) !== String(usuarioId)) {
        throw new AppError('Acceso denegado. Este contrato no te pertenece.', 403);
    }
    exigirEditableContratista(contrato);
    exigirHorarioOficina();

    const supervisor = await obtenerSupervisorActivo(contrato.supervisor);
    if (!supervisor) {
        throw new AppError('La solicitud no tiene un supervisor activo asignado. Comuníquese con el administrador.', 409);
    }
    if ((await BienEntregado.countDocuments({ contrato_id: contrato._id })) === 0) {
        throw new AppError('Debe registrar al menos un bien en el inventario antes de enviar la solicitud.', 400);
    }
    // Formato GCCON-F-088, fila ALMACÉN E INVENTARIOS: "Generar reporte de miinventario.sena.edu.co
    // y anexar al formato, garantizando que no tiene elementos a su cargo".
    if (!(await AdjuntoContrato.exists({ contrato_id: contrato._id }))) {
        throw new AppError('Adjunte el certificado de inventario de Mi Inventario (miinventario.sena.edu.co) en PDF antes de enviar la solicitud.', 400);
    }

    const estadoPrevio = contrato.estado;
    const enviado = await Contrato.findOneAndUpdate(
        { _id: contrato._id, estado: { $in: ESTADOS_EDITABLES_CONTRATISTA } },
        { $set: { estado: 'EnProceso' } },
        { returnDocument: 'after' }
    );
    if (!enviado) {
        throw new AppError('La solicitud cambió de estado. Recargue e intente de nuevo.', 409);
    }

    const correo = await enviarCorreo({
        to: supervisor.correo_institucional,
        subject: `Solicitud de paz y salvo para revisar - Contrato ${enviado.numero_contrato}`,
        text: `${enviado.nombre_contratista} envió la solicitud del contrato ${enviado.numero_contrato} para su revisión.`,
        html: plantillaHtml({
            titulo: 'Tiene una solicitud por revisar',
            etiqueta: 'Solicitud enviada a revisión',
            cuerpo: `Hola <strong>${escaparHtml(supervisor.nombre_completo)}</strong>,<br/><br/><strong>${escaparHtml(enviado.nombre_contratista)}</strong> envió su solicitud de paz y salvo para su revisión. Verifique los datos, el inventario y el certificado de Mi Inventario adjunto; luego <strong>apruébela con su firma</strong> para abrir las firmas de las dependencias, o <strong>devuélvala</strong> con sus observaciones.`,
            nota: estadoPrevio === 'Rechazado'
                ? { titulo: 'Solicitud corregida', texto: 'El contratista la corrigió después del rechazo de una dependencia.', color: '#1565c0', fondo: '#e8f1fb' }
                : undefined,
            detalles: [
                ['Contratista', enviado.nombre_contratista],
                ['Contrato', enviado.numero_contrato],
                ['Estado', 'En revisión']
            ],
            boton: { texto: 'Revisar solicitud' }
        })
    });

    await registrar({
        usuario_id: usuarioId,
        accion: 'ENVIAR_A_REVISION',
        entidad_afectada: 'contratos_gccon_f088',
        detalles: { contrato_id: enviado._id, estado_previo: estadoPrevio, correo_enviado: correo.ok }
    });

    // El apoyo de supervisión del coordinador también puede revisarla: se le avisa
    const apoyo = supervisor.apoyo_supervision_id
        ? await Usuario.findOne({ _id: supervisor.apoyo_supervision_id, activo: { $ne: false } })
            .select('nombre_completo correo_institucional')
        : null;
    if (apoyo?.correo_institucional) {
        await enviarCorreo({
            to: apoyo.correo_institucional,
            subject: `Solicitud de paz y salvo para revisar - Contrato ${enviado.numero_contrato}`,
            text: `${enviado.nombre_contratista} envió la solicitud del contrato ${enviado.numero_contrato} a ${supervisor.nombre_completo}. Como apoyo de supervisión puede revisarla y aprobarla o devolverla.`,
            html: plantillaHtml({
                titulo: 'Tiene una solicitud por revisar',
                etiqueta: 'Apoyo de supervisión',
                cuerpo: `Hola <strong>${escaparHtml(apoyo.nombre_completo)}</strong>,<br/><br/><strong>${escaparHtml(enviado.nombre_contratista)}</strong> envió su solicitud de paz y salvo a <strong>${escaparHtml(supervisor.nombre_completo)}</strong>. Como su <strong>apoyo de supervisión</strong>, usted también puede revisarla y <strong>aprobarla con su firma</strong> o <strong>devolverla</strong> con observaciones.`,
                detalles: [
                    ['Contratista', enviado.nombre_contratista],
                    ['Contrato', enviado.numero_contrato],
                    ['Coordinador', supervisor.nombre_completo],
                    ['Estado', 'En revisión']
                ],
                boton: { texto: 'Revisar solicitud' }
            })
        });
    }

    res.status(200).json({
        mensaje: 'Solicitud enviada a su supervisor para revisión.',
        contrato: enviado
    });
});

// RF-002 esc.4: Cancelar (eliminar) un contrato en estado Borrador
exports.cancelarContrato = asyncHandler(async (req, res) => {
    const contrato = await Contrato.findById(req.params.id);
    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }

    const usuarioId = req.usuario?.id;
    if (String(contrato.usuario) !== String(usuarioId)) {
        throw new AppError('Acceso denegado. Este contrato no te pertenece.', 403);
    }

    if (contrato.estado !== 'Borrador') {
        throw new AppError('Solo se puede cancelar un contrato en estado Borrador.', 400);
    }

    await BienEntregado.deleteMany({ contrato_id: contrato._id });
    await AdjuntoContrato.deleteMany({ contrato_id: contrato._id });
    await TrazabilidadFirma.deleteMany({ contrato_id: contrato._id });
    await Contrato.findByIdAndDelete(contrato._id);

    await registrar({
        usuario_id: usuarioId,
        accion: 'CANCELAR_CONTRATO',
        entidad_afectada: 'contratos_gccon_f088',
        detalles: { contrato_id: contrato._id }
    });

    res.status(200).json({ mensaje: 'Contrato cancelado exitosamente.' });
});

// RF-003 esc.4: Eliminar un bien del inventario (contrato en Borrador)
exports.eliminarBien = asyncHandler(async (req, res) => {
    const { id, bienId } = req.params;

    const contrato = await Contrato.findById(id);
    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }

    const usuarioId = req.usuario?.id;
    if (String(contrato.usuario) !== String(usuarioId)) {
        throw new AppError('Acceso denegado. Este contrato no te pertenece.', 403);
    }

    exigirEditableContratista(contrato);

    const totalBienes = await BienEntregado.countDocuments({ contrato_id: contrato._id });
    if (totalBienes <= 1) {
        throw new AppError('El contrato debe conservar al menos un bien en el inventario.', 400);
    }

    const bien = await BienEntregado.findOneAndDelete({ _id: bienId, contrato_id: contrato._id });
    if (!bien) {
        throw new AppError('Bien no encontrado en este contrato.', 404);
    }

    await registrar({
        usuario_id: usuarioId,
        accion: 'ELIMINAR_BIEN',
        entidad_afectada: 'bienes_entregados',
        detalles: { contrato_id: contrato._id, bien_id: bienId }
    });

    res.status(200).json({ mensaje: 'Bien eliminado exitosamente.' });
});

// RF-014 esc.4: Consultar todas las observaciones del trámite (supervisor + áreas)
exports.obtenerObservaciones = asyncHandler(async (req, res) => {
    const contrato = await Contrato.findById(req.params.id);
    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }

    const usuarioId = req.usuario?.id;
    const rol = req.usuario?.rol;
    const esDueno = String(contrato.usuario) === String(usuarioId);
    const esSupervisor = actuaComoSupervisor(req.usuario, contrato); // coordinador asignado o su apoyo

    if (!esDueno && !esSupervisor && rol !== 'Administrador') {
        throw new AppError('Acceso denegado.', 403);
    }

    const firmas = await TrazabilidadFirma.find({
        contrato_id: contrato._id,
        observacion_rechazo: { $ne: null }
    }).populate('area_id', 'nombre_dependencia');

    const observaciones_areas = firmas
        .filter(f => f.observacion_rechazo)
        .map(f => ({
            area: f.area_id?.nombre_dependencia || f.area_id,
            observacion: f.observacion_rechazo,
            estado: f.estado
        }));

    res.status(200).json({
        observaciones_supervisor: contrato.observaciones_supervisor || null,
        observaciones_areas
    });
});

// RF-15 / RF-16 (T9): guardar los datos del formato GCCON-F-088 (causal, ciudad, regional, etc.)
exports.actualizarDatosFormato = asyncHandler(async (req, res) => {
    const contrato = await Contrato.findById(req.params.id);
    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }

    const usuarioId = req.usuario?.id;
    const rol = req.usuario?.rol;
    const esDueno = String(contrato.usuario) === String(usuarioId);
    const esSupervisor = actuaComoSupervisor(req.usuario, contrato); // coordinador asignado o su apoyo
    if (!esDueno && !esSupervisor && rol !== 'Administrador') {
        throw new AppError('Acceso denegado.', 403);
    }

    // Los datos del formato solo cambian antes de la aprobación: las firmas de las áreas
    // se calculan sobre ellos. El contratista, además, solo mientras la solicitud está en sus manos.
    if (esDueno && rol === 'Contratista') {
        exigirEditableContratista(contrato);
    } else if (!ESTADOS_ANTES_DE_APROBAR.includes(contrato.estado)) {
        throw new AppError(
            `Los datos del formato ya no se pueden modificar (estado "${contrato.estado}"): la solicitud fue aprobada y está en firmas o finalizada.`,
            409
        );
    }

    const {
        causal_terminacion,
        clasificacion,
        ciudad,
        regional,
        identificacion_contratista,
        direccion_oficina,
        valor_obligaciones_pendientes
    } = req.body;

    if (causal_terminacion !== undefined) contrato.causal_terminacion = causal_terminacion;
    if (clasificacion !== undefined) contrato.clasificacion = clasificacion;
    if (ciudad !== undefined) contrato.ciudad = ciudad;
    if (regional !== undefined) contrato.regional = regional;
    if (identificacion_contratista !== undefined) contrato.identificacion_contratista = identificacion_contratista;
    if (direccion_oficina !== undefined) contrato.direccion_oficina = direccion_oficina;
    if (valor_obligaciones_pendientes !== undefined) contrato.valor_obligaciones_pendientes = valor_obligaciones_pendientes;

    await contrato.save();

    await registrar({
        usuario_id: usuarioId,
        accion: 'ACTUALIZAR_DATOS_FORMATO',
        entidad_afectada: 'contratos_gccon_f088',
        detalles: { contrato_id: contrato._id }
    });

    return res.status(200).json({ mensaje: 'Datos del formato actualizados.', contrato });
});

// RF-11 (T9): guardar la firma del contratista (PNG base64, máx. 512 KB) y su hash de verificación.
// La firma se conserva (retención) aunque el contrato sea rechazado: solo el contratista la gestiona.
exports.guardarFirmaContratista = asyncHandler(async (req, res) => {
    let contrato = await Contrato.findById(req.params.id);
    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }

    const usuarioId = req.usuario?.id;
    if (String(contrato.usuario) !== String(usuarioId)) {
        throw new AppError('Acceso denegado. Solo el contratista puede firmar este contrato.', 403);
    }

    // La firma del contratista es el paso que CIERRA el trámite: solo se acepta cuando todas las
    // dependencias ya firmaron ("Pendiente de Firma del Contratista"). Antes no tiene efecto y,
    // una vez cerrado, alterarla invalidaría el hash del PDF ya emitido.
    if (contrato.estado !== 'Pendiente de Firma del Contratista') {
        throw new AppError(
            ESTADOS_CERRADOS.includes(contrato.estado)
                ? `No se puede modificar la firma en estado "${contrato.estado}".`
                : `Podrá firmar cuando todas las dependencias hayan firmado (estado actual: "${contrato.estado}").`,
            409
        );
    }

    const { firma_contratista } = req.body;
    if (!firma_contratista) {
        throw new AppError('Debe adjuntar la imagen de la firma.', 400);
    }

    // Valida formato PNG/JPEG y tamaño máximo 512 KB
    const bufferFirma = decodificarFirma(firma_contratista);
    const base64 = String(firma_contratista).replace(/^data:image\/(png|jpe?g);base64,/i, '').replace(/\s/g, '');

    // Hash que ata la firma al contrato (integridad)
    const hash = calcularHashFirmaContratista(contrato, bufferFirma);

    // Se guarda la firma y se cierra (Finalizado) en una sola operación atómica:
    // con doble clic o peticiones simultáneas solo UNA genera PDF y correo.
    const finalizado = await Contrato.findOneAndUpdate(
        { _id: contrato._id, estado: 'Pendiente de Firma del Contratista' },
        { $set: { estado: 'Finalizado', firma_contratista: base64, hash_firma_contratista: hash } },
        { returnDocument: 'after' }
    );
    if (!finalizado) {
        throw new AppError('El contrato cambió de estado mientras se firmaba. Recargue e intente de nuevo.', 409);
    }
    contrato = finalizado;

    await registrar({
        usuario_id: usuarioId,
        accion: 'FIRMAR_CONTRATISTA',
        entidad_afectada: 'contratos_gccon_f088',
        detalles: { contrato_id: contrato._id, hash_firma_contratista: hash }
    });

    const bienes = await BienEntregado.find({ contrato_id: contrato._id });
    const firmas = await TrazabilidadFirma.find({ contrato_id: contrato._id }).populate('area_id', 'nombre_dependencia');
    const contratoPopulado = await Contrato.findById(contrato._id).populate('dependencia', 'nombre_dependencia').populate('supervisor', 'nombre_completo');
    const pdf = await generarPdf({ contrato: contratoPopulado, bienes, firmas, firma: bufferFirma });

    const correo = await enviarCorreo({
        to: contratoPopulado.correo_contratista,
        subject: `Paz y Salvo Finalizado - Contrato ${contratoPopulado.numero_contrato}`,
        text: 'Su paz y salvo ha finalizado. Adjunto encontrará el documento.',
        html: plantillaHtml({
            titulo: 'Su paz y salvo está listo',
            etiqueta: 'Trámite finalizado',
            color: '#2e7d32',
            cuerpo: `Hola <strong>${escaparHtml(contratoPopulado.nombre_contratista)}</strong>,<br/><br/>Su paz y salvo contractual quedó <strong>finalizado</strong>: el supervisor y todas las dependencias firmaron, y usted cerró el trámite con su firma. Encontrará el formato GCCON-F-088 firmado <strong>adjunto a este correo en PDF</strong>; también puede descargarlo en el sistema.`,
            detalles: [
                ['Contrato', contratoPopulado.numero_contrato],
                ['Contratista', contratoPopulado.nombre_contratista],
                ['Supervisor', contratoPopulado.supervisor?.nombre_completo],
                ['Fecha de cierre', new Date().toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'long', year: 'numeric' })]
            ],
            nota: {
                titulo: 'Verificación',
                texto: 'Cada firma del documento tiene un código de verificación y el PDF incluye un código QR para comprobar su autenticidad.',
                color: '#2e7d32',
                fondo: '#edf7ee'
            },
            boton: { texto: 'Ingresar al sistema' }
        }),
        attachments: [{ filename: `pazysalvo_${contratoPopulado._id}.pdf`, content: pdf, contentType: 'application/pdf' }]
    });

    await registrar({
        usuario_id: usuarioId,
        accion: 'FINALIZAR_CONTRATO',
        entidad_afectada: 'contratos_gccon_f088',
        detalles: { contrato_id: contrato._id, correo_enviado: correo.ok }
    });

    return res.status(200).json({
        mensaje: 'Paz y salvo cerrado: firma del contratista registrada y certificado PDF generado.',
        contrato: contratoPopulado,
        correo_enviado: correo.ok
    });
});

// RF-06 / T13: subir el adjunto PDF (máx. 5 MB)
const MAX_ADJUNTO_BYTES = 5 * 1024 * 1024; // 5 MB
const PDF_SIGNATURE = '%PDF-';

exports.subirAdjunto = asyncHandler(async (req, res) => {
    const contrato = await Contrato.findById(req.params.id);
    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }
    if (String(contrato.usuario) !== String(req.usuario?.id)) {
        throw new AppError('Acceso denegado. Solo el contratista puede adjuntar archivos.', 403);
    }
    exigirEditableContratista(contrato);

    const { nombre, archivo_base64 } = req.body;
    if (!archivo_base64 || typeof archivo_base64 !== 'string') {
        throw new AppError('Debe enviar el archivo en base64.', 400);
    }

    const limpio = archivo_base64.replace(/^data:application\/pdf;base64,/i, '').replace(/\s/g, '');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(limpio)) {
        throw new AppError('El archivo no es una cadena base64 válida.', 400);
    }

    const buffer = Buffer.from(limpio, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_ADJUNTO_BYTES) {
        throw new AppError('El adjunto debe ser un PDF de máximo 5 MB.', 400);
    }
    if (!buffer.subarray(0, 5).toString('latin1').startsWith(PDF_SIGNATURE)) {
        throw new AppError('El adjunto debe ser un archivo PDF válido.', 400);
    }

    const adjunto = await AdjuntoContrato.findOneAndUpdate(
        { contrato_id: contrato._id },
        { $set: { nombre: nombre || null, content_type: 'application/pdf', size: buffer.length, datos: buffer } },
        { returnDocument: 'after', upsert: true }
    );

    await registrar({
        usuario_id: req.usuario.id,
        accion: 'SUBIR_ADJUNTO',
        entidad_afectada: 'adjuntos_contrato',
        detalles: { contrato_id: contrato._id, nombre, size: buffer.length }
    });

    return res.status(200).json({
        mensaje: 'Adjunto guardado exitosamente.',
        adjunto: { contrato_id: adjunto.contrato_id, nombre: adjunto.nombre, size: adjunto.size, content_type: adjunto.content_type }
    });
});

// RF-06: descargar el adjunto PDF
exports.descargarAdjunto = asyncHandler(async (req, res) => {
    const contrato = await Contrato.findById(req.params.id);
    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }

    const usuarioId = req.usuario?.id;
    const rol = req.usuario?.rol;
    const esDueno = String(contrato.usuario) === String(usuarioId);
    const esSupervisor = actuaComoSupervisor(req.usuario, contrato); // coordinador asignado o su apoyo
    let esResponsableDelContrato = false;
    if (rol === 'ResponsableArea') {
        const idsDependencias = await obtenerIdsDependenciasVinculadas(usuarioId, req.usuario?.dependencia_id);
        esResponsableDelContrato = !!(await TrazabilidadFirma.exists({
            contrato_id: contrato._id,
            $or: [{ area_id: { $in: idsDependencias } }, { firmantes_autorizados: usuarioId }]
        }));
    }
    if (!esDueno && !esSupervisor && !esResponsableDelContrato && rol !== 'Administrador') {
        throw new AppError('Acceso denegado.', 403);
    }

    const adjunto = await AdjuntoContrato.findOne({ contrato_id: contrato._id });
    if (!adjunto || !adjunto.datos) {
        throw new AppError('Este contrato no tiene un adjunto.', 404);
    }

    const nombreSeguro = (String(adjunto.nombre || 'adjunto').replace(/[^A-Za-z0-9._-]/g, '_')) || 'adjunto';
    res.set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${nombreSeguro}"`,
        'Content-Length': adjunto.datos.length
    });
    return res.send(adjunto.datos);
});

// RF-06: eliminar el adjunto PDF
exports.eliminarAdjunto = asyncHandler(async (req, res) => {
    const contrato = await Contrato.findById(req.params.id);
    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }
    if (String(contrato.usuario) !== String(req.usuario?.id)) {
        throw new AppError('Acceso denegado. Solo el contratista puede eliminar el adjunto.', 403);
    }
    exigirEditableContratista(contrato);
    const adjunto = await AdjuntoContrato.findOneAndDelete({ contrato_id: contrato._id });
    if (!adjunto) {
        throw new AppError('Este contrato no tiene un adjunto.', 404);
    }
    return res.status(200).json({ mensaje: 'Adjunto eliminado.' });
});
