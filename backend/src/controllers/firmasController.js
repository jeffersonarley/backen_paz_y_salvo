const mongoose = require('mongoose');
const Contrato = require('../models/Contrato');
const DependenciaArea = require('../models/DependenciaArea');
const TrazabilidadFirma = require('../models/TrazabilidadFirma');
const Usuario = require('../models/Usuario');
const BienEntregado = require('../models/BienEntregado');
const { enviarCorreo, plantillaHtml, escaparHtml } = require('../services/emailService');
const { registrar } = require('../services/auditoriaService');
const { decodificarFirma, calcularHashFirmaContratista, calcularHashFirmaSupervisor } = require('../utils/firma');
const { generarHashFirma, hashCoincide } = require('../utils/firmaHash');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');

// Nombre de quien firma, para guardarlo junto a la firma
const nombreFirmante = (req) => req.usuario?.nombre || req.usuario?.nombre_completo || null;

const ACCIONES = { aprobar: 'Aprobar', rechazar: 'Rechazar' };

// Dependencias vinculadas a un usuario: su dependencia principal y las dependencias
// donde está asignado como responsable (una persona puede tener varias).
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

// Diagrama 4: Dictamen de área, sello criptográfico y motor PDF
exports.procesarFirma = asyncHandler(async (req, res) => {
    const { contratoId, accion, firma_base64, observacion_rechazo, dependencia_id } = req.body;

    if (typeof contratoId !== 'string' || !mongoose.isValidObjectId(contratoId) || typeof accion !== 'string') {
        throw new AppError('Faltan campos obligatorios: contratoId o accion.', 400);
    }

    const accionNormalizada = ACCIONES[accion.trim().toLowerCase()];
    if (!accionNormalizada) {
        throw new AppError('Acción no reconocida. Use "Aprobar" o "Rechazar".', 400);
    }

    // Firma el Responsable de Área y también el Supervisor que es responsable de una dependencia
    // del formato (p. ej. Secretaría General o Coordinación Académica): solo en sus casilleros.
    const rol = req.usuario?.rol;
    if (rol !== 'ResponsableArea' && rol !== 'Supervisor') {
        throw new AppError('Acceso denegado. Solo el Responsable de Área puede aprobar o rechazar casilleros de firma.', 403);
    }

    const contrato = await Contrato.findById(contratoId);
    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }

    const usuarioId = req.usuario.id;

    // Dependencias que puede firmar el usuario: su dependencia principal y todas
    // las dependencias donde está asignado como responsable (pueden ser varias).
    const idsDependencias = await obtenerIdsDependenciasVinculadas(
        usuarioId,
        req.usuario?.dependencia_id
    );

    // Solo se puede firmar mientras el trámite espera firmas. Esto impide, por ejemplo,
    // seguir aprobando un contrato que otra área ya rechazó.
    if (contrato.estado !== 'Pendiente de Firmas') {
        throw new AppError(`El contrato no está pendiente de firmas (estado actual: ${contrato.estado}).`, 409);
    }

    // Si se indica la dependencia se apunta a ese casillero puntual; si no, se busca
    // cualquier casillero del usuario (dependencia vinculada o firmante autorizado).
    const dependenciaObjetivo = dependencia_id && mongoose.isValidObjectId(dependencia_id)
        ? String(dependencia_id)
        : null;

    const filtroCasillero = dependenciaObjetivo
        ? { contrato_id: contrato._id, area_id: dependenciaObjetivo }
        : {
            contrato_id: contrato._id,
            $or: [
                { area_id: { $in: idsDependencias } },
                { firmantes_autorizados: usuarioId }
            ]
        };

    // Primero el casillero aún Pendiente: un responsable con varias dependencias firma una
    // tras otra sin indicar cuál (antes se tomaba el ya firmado y respondía "ya realizó su acción").
    const traz = await TrazabilidadFirma.findOne({ ...filtroCasillero, estado: 'Pendiente' })
        || await TrazabilidadFirma.findOne(filtroCasillero);
    if (!traz) {
        if (idsDependencias.length === 0) {
            // Se informa quiénes están autorizados a firmar en este contrato
            const casilleros = await TrazabilidadFirma.find({
                contrato_id: contrato._id,
                estado: 'Pendiente'
            });
            const idsAutorizados = [
                ...new Set(casilleros.flatMap((c) => (c.firmantes_autorizados || []).map((id) => String(id))))
            ];
            if (idsAutorizados.length) {
                const usuarios = await Usuario.find({ _id: { $in: idsAutorizados } }).select('nombre_completo');
                const nombres = usuarios.map((u) => u.nombre_completo).filter(Boolean);
                throw new AppError(
                    nombres.length
                        ? `No tienes una casilla asignada. Este contrato solo puede firmarlo: ${nombres.join(', ')}.`
                        : 'No tienes una casilla de firma asignada en este contrato.',
                    403
                );
            }
            throw new AppError('No se pudo identificar el área del usuario.', 403);
        }
        if (rol === 'Supervisor') {
            // El Supervisor solo firma casillas de dependencias a su cargo
            throw new AppError('Acceso denegado. No tiene una casilla de firma de dependencia en este contrato.', 403);
        }
        throw new AppError('No existe un registro de firma para esta área y contrato.', 400);
    }

    const areaId = traz.area_id;

    // Si el casillero tiene firmantes autorizados, solo ellos pueden firmar
    const autorizados = (traz.firmantes_autorizados || []).map((id) => String(id));

    // Al indicar dependencia_id el casillero debe ser del usuario: de una de sus dependencias
    // o con él entre los firmantes autorizados (evita firmar el casillero de otra área).
    const esSuCasillero = idsDependencias.map(String).includes(String(areaId))
        || autorizados.includes(String(usuarioId));
    if (!esSuCasillero) {
        throw new AppError('Acceso denegado. Este casillero de firma no corresponde a su área.', 403);
    }
    if (autorizados.length > 0 && !autorizados.includes(String(usuarioId))) {
        const usuarios = await Usuario.find({ _id: { $in: autorizados } }).select('nombre_completo');
        const nombres = usuarios.map((u) => u.nombre_completo).filter(Boolean);
        throw new AppError(
            nombres.length
                ? `Esta casilla solo puede firmarla: ${nombres.join(', ')}.`
                : 'Esta casilla tiene firmantes autorizados y tu usuario no está entre ellos.',
            403
        );
    }

    if (traz.estado !== 'Pendiente') {
        throw new AppError(`Esta área ya realizó su acción: ${traz.estado}`, 400);
    }

    // ---------------- RECHAZO ----------------
    if (accionNormalizada === 'Rechazar') {
        const observacion = typeof observacion_rechazo === 'string' ? observacion_rechazo.trim() : '';
        if (!observacion) {
            throw new AppError('Debe indicar una observación al rechazar.', 400);
        }
        if (observacion.length > 1000) {
            throw new AppError('La observación no puede superar 1000 caracteres.', 400);
        }

        // Cambio atómico: solo prospera si el casillero sigue Pendiente
        const rechazada = await TrazabilidadFirma.findOneAndUpdate(
            { _id: traz._id, estado: 'Pendiente' },
            { $set: { estado: 'Rechazado', observacion_rechazo: observacion, usuario_id: usuarioId, nombre_firmante: nombreFirmante(req), fecha_firma: new Date() } },
            { returnDocument: 'after' }
        );
        if (!rechazada) {
            throw new AppError('Esta área ya realizó su acción.', 409);
        }

        // Un solo rechazo detiene todo el trámite: el contrato pasa a "Rechazado"
        // y ya no puede finalizarse aunque las demás áreas aprueben.
        await Contrato.updateOne(
            { _id: contrato._id, estado: 'Pendiente de Firmas' },
            { $set: { estado: 'Rechazado' } }
        );

        // Los casilleros que seguían pendientes se cancelan: de lo contrario las demás áreas
        // los verían en su bandeja como pendientes y al intentar firmar recibirían un 409.
        await TrazabilidadFirma.updateMany(
            { contrato_id: contrato._id, estado: 'Pendiente' },
            { $set: { estado: 'Cancelado' } }
        );

        const areaRechazo = await DependenciaArea.findById(areaId);
        const correo = await enviarCorreo({
            to: contrato.correo_contratista,
            subject: `Paz y Salvo Rechazado - Contrato ${contrato.numero_contrato}`,
            text: `Su trámite fue rechazado por el área. Motivo: ${observacion}

Corrija la novedad y vuelva a enviar la solicitud a su supervisor desde el sistema.`,
            html: plantillaHtml({
                titulo: 'Una dependencia rechazó su solicitud',
                etiqueta: 'Novedad en su trámite',
                color: '#c62828',
                cuerpo: `Hola <strong>${escaparHtml(contrato.nombre_contratista)}</strong>,<br/><br/>Al revisar su paz y salvo, una dependencia encontró una novedad y <strong>rechazó la solicitud</strong>. Resuelva lo indicado, corrija la solicitud en el sistema y vuelva a enviarla a su supervisor.`,
                nota: { titulo: 'Motivo del rechazo', texto: observacion },
                detalles: [
                    ['Contrato', contrato.numero_contrato],
                    ['Dependencia', areaRechazo?.nombre_dependencia],
                    ['Estado', 'Rechazado']
                ],
                boton: { texto: 'Corregir solicitud', color: '#c62828' }
            })
        });

        await registrar({
            usuario_id: usuarioId,
            accion: 'RECHAZAR_FIRMA',
            entidad_afectada: 'trazabilidad_firmas',
            detalles: { contrato_id: contrato._id, area_id: areaId, observacion_rechazo: observacion, correo_enviado: correo.ok }
        });

        const contratoActual = await Contrato.findById(contrato._id);
        return res.status(200).json({ mensaje: 'Firma procesada: Rechazado', contrato: contratoActual });
    }

    // ---------------- APROBACIÓN ----------------
    // La imagen de firma se valida ANTES de cambiar cualquier estado (formato PNG/JPEG y tamaño)
    // y se conserva en el servidor para mostrarla en el certificado.
    const firmaImagen = firma_base64 ? decodificarFirma(firma_base64).toString('base64') : null;

    const bienes = await BienEntregado.find({ contrato_id: contrato._id });
    const fechaFirma = new Date();
    const hash = generarHashFirma({
        contrato,
        bienes,
        area_id: areaId,
        usuario_id: usuarioId,
        fecha_firma: fechaFirma
    });

    // Cambio atómico: si dos peticiones llegan a la vez, solo una aprueba el casillero
    const aprobada = await TrazabilidadFirma.findOneAndUpdate(
        { _id: traz._id, estado: 'Pendiente' },
        { $set: { estado: 'Aprobado', usuario_id: usuarioId, nombre_firmante: nombreFirmante(req), fecha_firma: fechaFirma, hash_verificacion: hash, firma_imagen: firmaImagen } },
        { returnDocument: 'after' }
    );
    if (!aprobada) {
        throw new AppError('Esta área ya realizó su acción.', 409);
    }

    await registrar({
        usuario_id: usuarioId,
        accion: 'APROBAR_FIRMA',
        entidad_afectada: 'trazabilidad_firmas',
        detalles: { contrato_id: contrato._id, area_id: areaId, hash_verificacion: hash }
    });

    // Cuando TODAS las áreas firman, el trámite vuelve al contratista para su firma final.
    const noAprobadas = await TrazabilidadFirma.countDocuments({ contrato_id: contrato._id, estado: { $ne: 'Aprobado' } });
    if (noAprobadas > 0) {
        const pendientes = await TrazabilidadFirma.countDocuments({ contrato_id: contrato._id, estado: 'Pendiente' });
        return res.status(200).json({ mensaje: 'Firma aprobada. Aún quedan firmas pendientes.', pendientes });
    }

    // Transición atómica: si dos áreas firman a la vez, solo UNA avanza el estado
    const pendienteContratista = await Contrato.findOneAndUpdate(
        { _id: contrato._id, estado: 'Pendiente de Firmas' },
        { $set: { estado: 'Pendiente de Firma del Contratista' } },
        { returnDocument: 'after' }
    );

    if (!pendienteContratista) {
        return res.status(200).json({ mensaje: 'Firma aprobada.', pendientes: 0 });
    }

    await registrar({
        usuario_id: usuarioId,
        accion: 'FIRMAS_AREAS_COMPLETADAS',
        entidad_afectada: 'contratos_gccon_f088',
        detalles: { contrato_id: contrato._id, estado: 'Pendiente de Firma del Contratista' }
    });

    return res.status(200).json({
        mensaje: 'Todas las áreas firmaron. La solicitud vuelve al contratista para su firma final.',
        contrato: pendienteContratista
    });
});

// Verificación pública de una firma por su hash (p. ej. para validar un PDF impreso).
// Recalcula el HMAC con el contenido actual: si el contrato o el inventario cambiaron
// después de firmar, el hash deja de coincidir y la firma se reporta como NO válida.
exports.verificarFirma = asyncHandler(async (req, res) => {
    const { hash } = req.params;

    const traz = await TrazabilidadFirma.findOne({ hash_verificacion: hash, estado: 'Aprobado' })
        .populate('area_id', 'nombre_dependencia');
    if (!traz) {
        // Firma del supervisor (fila 14, al aprobar la solicitud)
        const aprobadoSup = await Contrato.findOne({ hash_firma_supervisor: hash })
            .populate('supervisor', 'nombre_completo')
            .populate('firmante_supervisor', 'nombre_completo');
        if (aprobadoSup && aprobadoSup.firma_supervisor) {
            // Firmó el Coordinador o su apoyo de supervisión (solicitudes antiguas: el supervisor asignado)
            const firmante = aprobadoSup.firmante_supervisor || aprobadoSup.supervisor;
            const firmoComoApoyo = !!aprobadoSup.firmante_supervisor && String(firmante?._id || firmante)
                !== String(aprobadoSup.supervisor?._id || aprobadoSup.supervisor);
            const recalculadoSup = calcularHashFirmaSupervisor(
                aprobadoSup,
                firmante?._id || firmante,
                Buffer.from(aprobadoSup.firma_supervisor, 'base64')
            );
            const validoSup = hashCoincide(hash, recalculadoSup);
            return res.status(200).json({
                valido: validoSup,
                mensaje: validoSup
                    ? 'La firma del supervisor es auténtica.'
                    : 'La firma del supervisor no coincide con el contrato.',
                numero_contrato: aprobadoSup.numero_contrato,
                area: firmoComoApoyo
                    ? `Supervisor del contrato (apoyo de supervisión de ${aprobadoSup.supervisor?.nombre_completo || 'el coordinador'})`
                    : 'Supervisor del contrato',
                firmado_por: firmante?.nombre_completo || null,
                fecha_firma: aprobadoSup.fecha_firma_supervisor || null,
                estado_contrato: aprobadoSup.estado
            });
        }

        // También se verifica la firma del contratista (cierre del paz y salvo)
        const firmado = await Contrato.findOne({ hash_firma_contratista: hash });
        if (!firmado || !firmado.firma_contratista) {
            return res.status(404).json({ valido: false, mensaje: 'No existe una firma con ese hash.' });
        }
        const recalculadoContratista = calcularHashFirmaContratista(
            firmado,
            Buffer.from(firmado.firma_contratista, 'base64')
        );
        const validoContratista = hashCoincide(hash, recalculadoContratista);
        return res.status(200).json({
            valido: validoContratista,
            mensaje: validoContratista
                ? 'La firma del contratista es auténtica y el contenido no ha sido alterado.'
                : 'El contenido del contrato cambió después de la firma.',
            numero_contrato: firmado.numero_contrato,
            area: 'Contratista',
            fecha_firma: firmado.updatedAt || null,
            estado_contrato: firmado.estado
        });
    }

    const contrato = await Contrato.findById(traz.contrato_id);
    if (!contrato) {
        return res.status(404).json({ valido: false, mensaje: 'El contrato asociado ya no existe.' });
    }

    const bienes = await BienEntregado.find({ contrato_id: contrato._id });
    const recalculado = generarHashFirma({
        contrato,
        bienes,
        area_id: traz.area_id?._id || traz.area_id,
        usuario_id: traz.usuario_id,
        fecha_firma: traz.fecha_firma
    });

    const valido = hashCoincide(hash, recalculado);

    // Solo datos mínimos: sin correos, teléfonos ni identificadores internos
    return res.status(200).json({
        valido,
        mensaje: valido ? 'La firma es auténtica y el contenido no ha sido alterado.' : 'El contenido del contrato cambió después de la firma.',
        numero_contrato: contrato.numero_contrato,
        area: traz.area_id?.nombre_dependencia || null,
        fecha_firma: traz.fecha_firma,
        estado_contrato: contrato.estado
    });
});

// RF-013: Listar solicitudes de firma pendientes asignadas al responsable de área
exports.listarPendientes = asyncHandler(async (req, res) => {
    const rol = req.usuario?.rol;
    const filtro = { estado: 'Pendiente' };

    if (rol !== 'Administrador') {
        const ids = await obtenerIdsDependenciasVinculadas(
            req.usuario?.id,
            req.usuario?.dependencia_id
        );
        // Un Supervisor sin dependencias a cargo simplemente no tiene casilleros
        if (ids.length === 0 && rol === 'Supervisor') return res.status(200).json([]);
        if (ids.length === 0) {
            throw new AppError(
                'No tienes ninguna dependencia asignada. Solicita que te asignen una dependencia para ver tus casilleros de firma.',
                403
            );
        }
        filtro.area_id = { $in: ids };
    }

    const pendientes = await TrazabilidadFirma.find(filtro)
        .populate({ path: 'contrato_id', model: 'Contrato' })
        .populate({ path: 'area_id', model: 'DependenciaArea' });

    res.status(200).json(pendientes);
});

// RF-013: Listar historial de solicitudes ya gestionadas por el responsable de área
exports.listarHistorial = asyncHandler(async (req, res) => {
    const rol = req.usuario?.rol;
    const filtro = { estado: { $ne: 'Pendiente' } };

    if (rol !== 'Administrador') {
        const ids = await obtenerIdsDependenciasVinculadas(
            req.usuario?.id,
            req.usuario?.dependencia_id
        );
        if (ids.length === 0 && rol === 'Supervisor') return res.status(200).json([]);
        if (ids.length === 0) {
            throw new AppError(
                'No tienes ninguna dependencia asignada. Solicita que te asignen una dependencia para ver tus casilleros de firma.',
                403
            );
        }
        filtro.area_id = { $in: ids };
    }

    const historial = await TrazabilidadFirma.find(filtro)
        .populate({ path: 'contrato_id', model: 'Contrato' })
        .populate({ path: 'area_id', model: 'DependenciaArea' })
        .populate({ path: 'usuario_id', model: 'Usuario', select: 'nombre_completo' });

    res.status(200).json(historial);
});
