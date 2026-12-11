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
const { ausenciaVigente } = require('../utils/apoyoSupervision');
const { avisarFirmaFinalAlContratista } = require('../services/avisosTramite');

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

// Coordinadores en cuyo nombre el usuario (su apoyo de supervisión) puede firmar las casillas de
// este contrato: los que hoy están no disponibles, o el supervisor del contrato si le pidió a
// este apoyo que atendiera la solicitud. Devuelve [{ id, nombre, deps }] con sus dependencias.
async function suplenciasEn(usuario, contrato) {
    const apoyados = (usuario?.coordinadores_apoyados || []).map(String);
    if (!apoyados.length || !contrato) return [];
    const coordinadores = await Usuario.find({ _id: { $in: apoyados }, activo: { $ne: false } })
        .select('nombre_completo dependencia_id no_disponible');
    const pedido = contrato.atencion_apoyo;
    const resultado = [];
    for (const k of coordinadores) {
        // (supervisor y apoyo pueden venir poblados)
        const leDelego = !!pedido && String(contrato.supervisor?._id || contrato.supervisor) === String(k._id)
            && String(pedido.apoyo?._id || pedido.apoyo) === String(usuario.id);
        if (!ausenciaVigente(k) && !leDelego) continue;
        resultado.push({
            id: String(k._id),
            nombre: k.nombre_completo,
            deps: await obtenerIdsDependenciasVinculadas(k._id, k.dependencia_id)
        });
    }
    return resultado;
}

// Para la bandeja de firmas del apoyo: por cada coordinador que suple, la condición de las casillas
// que le tocan (todas las de sus dependencias si está no disponible; si no, solo las de las
// solicitudes que le pidió atender).
async function suplenciasPendientes(usuario) {
    const apoyados = (usuario?.coordinadores_apoyados || []).map(String);
    if (!apoyados.length) return [];
    const coordinadores = await Usuario.find({ _id: { $in: apoyados }, activo: { $ne: false } })
        .select('nombre_completo dependencia_id no_disponible');
    const resultado = [];
    for (const k of coordinadores) {
        const deps = await obtenerIdsDependenciasVinculadas(k._id, k.dependencia_id);
        if (!deps.length) continue;
        const base = { id: String(k._id), nombre: k.nombre_completo, deps };
        if (ausenciaVigente(k)) {
            resultado.push({ ...base, condicion: { area_id: { $in: deps } } });
            continue;
        }
        const pedidas = await Contrato.find({ supervisor: k._id, 'atencion_apoyo.apoyo': usuario.id }).distinct('_id');
        if (pedidas.length) {
            resultado.push({ ...base, condicion: { area_id: { $in: deps }, contrato_id: { $in: pedidas } } });
        }
    }
    return resultado;
}

// Diagrama 4: Dictamen de área, sello criptográfico y motor PDF
exports.procesarFirma = asyncHandler(async (req, res) => {
    const { contratoId, accion, firma_base64, observacion_rechazo, dependencia_id, bienes_faltantes } = req.body;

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

    // Casillas que firma como apoyo de supervisión de un coordinador que no puede hacerlo
    const suplidos = await suplenciasEn(req.usuario, contrato);
    const idsSuplidas = [...new Set(suplidos.flatMap((s) => s.deps))];

    const filtroCasillero = dependenciaObjetivo
        ? { contrato_id: contrato._id, area_id: dependenciaObjetivo }
        : {
            contrato_id: contrato._id,
            $or: [
                { area_id: { $in: [...idsDependencias, ...idsSuplidas] } },
                { firmantes_autorizados: { $in: [usuarioId, ...suplidos.map((s) => s.id)] } }
            ]
        };

    // Primero el casillero aún Pendiente: un responsable con varias dependencias firma una
    // tras otra sin indicar cuál (antes se tomaba el ya firmado y respondía "ya realizó su acción").
    const traz = await TrazabilidadFirma.findOne({ ...filtroCasillero, estado: 'Pendiente' })
        || await TrazabilidadFirma.findOne(filtroCasillero);
    if (!traz) {
        if (idsDependencias.length === 0 && suplidos.length === 0) {
            // Se informa quiénes están autorizados a firmar en este contrato
            const casilleros = await TrazabilidadFirma.find({
                contrato_id: contrato._id,
                estado: 'Pendiente'
            });
            const idsAutorizados = [
                ...new Set(casilleros.flatMap((c) => (c.firmantes_autorizados || []).map((id) => String(id))))
            ];
            if (idsAutorizados.length) {
                const usuarios = await Usuario.find({ _id: { $in: idsAutorizados }, activo: { $ne: false } })
                    .select('nombre_completo');
                const nombres = usuarios.map((u) => u.nombre_completo).filter(Boolean);
                throw new AppError(
                    nombres.length
                        ? `No tiene una casilla asignada. Este contrato solo puede firmarlo: ${nombres.join(', ')}.`
                        : 'No tiene una casilla de firma asignada en este contrato.',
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
    // Si no es suya, puede ser la de un coordinador al que suple (no disponible o se la pidió)
    const suplido = esSuCasillero
        ? null
        : suplidos.find((s) => s.deps.includes(String(areaId)) || autorizados.includes(s.id)) || null;
    if (!esSuCasillero && !suplido) {
        throw new AppError('Acceso denegado. Este casillero de firma no corresponde a su área.', 403);
    }
    // Quien firma "es" el coordinador suplido a efectos de los firmantes autorizados
    const idQuienResponde = suplido ? suplido.id : String(usuarioId);
    const depsQuienResponde = suplido ? suplido.deps : idsDependencias.map(String);
    if (autorizados.length > 0 && !autorizados.includes(idQuienResponde)) {
        // Los firmantes se copian al aprobar. Si ninguno sigue activo y a cargo de esta dependencia
        // (salió de la entidad o pasó a otra área), firma quien hoy es su responsable: antes la
        // casilla quedaba atascada.
        const area = await DependenciaArea.findById(areaId).select('responsable_id responsables_ids');
        const aCargo = new Set(
            [area?.responsable_id, ...(area?.responsables_ids || [])].filter(Boolean).map(String)
        );
        const usuarios = (await Usuario.find({ _id: { $in: autorizados }, activo: { $ne: false } })
            .select('nombre_completo dependencia_id'))
            .filter((u) => aCargo.has(String(u._id)) || String(u.dependencia_id || '') === String(areaId));
        const firmaElResponsableActual = usuarios.length === 0
            && depsQuienResponde.includes(String(areaId));
        if (!firmaElResponsableActual) {
            const nombres = usuarios.map((u) => u.nombre_completo).filter(Boolean);
            throw new AppError(
                nombres.length
                    ? `Esta casilla solo puede firmarla: ${nombres.join(', ')}.`
                    : 'Esta casilla tiene firmantes autorizados y tu usuario no está entre ellos.',
                403
            );
        }
    }

    // Constancia de que firmó el apoyo en nombre del coordinador
    const enNombreDe = suplido
        ? { en_nombre_de: suplido.id, nombre_en_nombre_de: suplido.nombre }
        : { en_nombre_de: null, nombre_en_nombre_de: null };

    if (traz.estado !== 'Pendiente') {
        throw new AppError(`Esta área ya realizó su acción: ${traz.estado}`, 409);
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

        // Bienes marcados como pendientes de devolver: deben ser de esta solicitud. Se guarda una
        // copia de su descripción y código para mostrárselos al contratista.
        const idsFaltantes = Array.isArray(bienes_faltantes) ? [...new Set(bienes_faltantes.map(String))] : [];
        let bienesFaltantes = [];
        if (idsFaltantes.length > 0) {
            const bienes = await BienEntregado.find({ _id: { $in: idsFaltantes }, contrato_id: contrato._id })
                .select('descripcion codigo_inventario');
            if (bienes.length !== idsFaltantes.length) {
                throw new AppError('Uno o más de los bienes marcados no pertenecen a esta solicitud. Recargue e intente de nuevo.', 400);
            }
            const porId = new Map(bienes.map((b) => [String(b._id), b]));
            bienesFaltantes = idsFaltantes.map((id) => ({
                bien_id: porId.get(id)._id,
                descripcion: porId.get(id).descripcion || '',
                codigo_inventario: porId.get(id).codigo_inventario || ''
            }));
        }
        const listaFaltantes = bienesFaltantes
            .map((b) => (b.codigo_inventario ? `${b.descripcion} (${b.codigo_inventario})` : b.descripcion))
            .join(', ');

        // Cambio atómico: solo prospera si el casillero sigue Pendiente
        const rechazada = await TrazabilidadFirma.findOneAndUpdate(
            { _id: traz._id, estado: 'Pendiente' },
            { $set: { estado: 'Rechazado', observacion_rechazo: observacion, bienes_faltantes: bienesFaltantes, usuario_id: usuarioId, nombre_firmante: nombreFirmante(req), fecha_firma: new Date(), ...enNombreDe } },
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
${listaFaltantes ? `\nBienes pendientes de devolver: ${listaFaltantes}\n` : ''}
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
                    ['Bienes pendientes', listaFaltantes],
                    ['Estado', 'Rechazado']
                ],
                boton: { texto: 'Corregir solicitud', color: '#c62828' }
            })
        });

        // También se avisa al supervisor (y a su apoyo de supervisión) para que haga seguimiento
        const supervisor = contrato.supervisor
            ? await Usuario.findById(contrato.supervisor).select('nombre_completo correo_institucional apoyo_supervision_id activo')
            : null;
        const apoyo = supervisor?.apoyo_supervision_id
            ? await Usuario.findById(supervisor.apoyo_supervision_id).select('correo_institucional activo')
            : null;
        const destinosSupervision = [supervisor, apoyo]
            .filter((u) => u && u.activo !== false && u.correo_institucional)
            .map((u) => u.correo_institucional);
        const correoSupervision = destinosSupervision.length
            ? await enviarCorreo({
                to: destinosSupervision.join(', '),
                subject: `Novedad de un área - Contrato ${contrato.numero_contrato}`,
                text: `La dependencia ${areaRechazo?.nombre_dependencia || ''} rechazó la solicitud de paz y salvo de ${contrato.nombre_contratista} (contrato ${contrato.numero_contrato}).\n\nMotivo: ${observacion}\n\nEl trámite queda en espera de que el contratista corrija la novedad y vuelva a enviarla.`,
                html: plantillaHtml({
                    titulo: 'Un área rechazó una solicitud a su cargo',
                    etiqueta: 'Novedad en un trámite',
                    color: '#c62828',
                    cuerpo: `La dependencia <strong>${escaparHtml(areaRechazo?.nombre_dependencia || '')}</strong> encontró una novedad y <strong>rechazó</strong> la solicitud de paz y salvo de <strong>${escaparHtml(contrato.nombre_contratista)}</strong>. El contratista ya fue notificado; cuando la corrija y la reenvíe, volverá a su revisión.`,
                    nota: { titulo: 'Motivo del rechazo', texto: observacion },
                    detalles: [
                        ['Contrato', contrato.numero_contrato],
                        ['Contratista', contrato.nombre_contratista],
                        ['Dependencia', areaRechazo?.nombre_dependencia],
                        ['Bienes pendientes', listaFaltantes],
                        ['Estado', 'Rechazado']
                    ],
                    boton: { texto: 'Ver solicitudes', color: '#c62828' }
                })
            })
            : { ok: false };

        await registrar({
            usuario_id: usuarioId,
            accion: 'RECHAZAR_FIRMA',
            entidad_afectada: 'trazabilidad_firmas',
            detalles: { contrato_id: contrato._id, area_id: areaId, observacion_rechazo: observacion, bienes_faltantes: bienesFaltantes.map((b) => b.codigo_inventario || b.descripcion), correo_enviado: correo.ok, correo_supervision: correoSupervision.ok, en_nombre_de: suplido?.id || null, nombre_en_nombre_de: suplido?.nombre || null }
        });

        const contratoActual = await Contrato.findById(contrato._id);
        return res.status(200).json({ mensaje: 'Firma procesada: Rechazado', contrato: contratoActual });
    }

    // ---------------- APROBACIÓN ----------------
    // La imagen de firma se valida ANTES de cambiar cualquier estado (formato PNG/JPEG y tamaño)
    // y se conserva en el servidor para mostrarla en el certificado.
    // La firma es obligatoria: antes «Aprobar» sin imagen dejaba la casilla firmada y el
    // certificado mostraba la casilla aprobada en blanco (la interfaz siempre la envía)
    if (typeof firma_base64 !== 'string' || !firma_base64.trim()) {
        throw new AppError('Dibuje su firma para aprobar la casilla.', 400);
    }
    const firmaImagen = decodificarFirma(firma_base64).toString('base64');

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
        { $set: { estado: 'Aprobado', usuario_id: usuarioId, nombre_firmante: nombreFirmante(req), fecha_firma: fechaFirma, hash_verificacion: hash, firma_imagen: firmaImagen, ...enNombreDe } },
        { returnDocument: 'after' }
    );
    if (!aprobada) {
        throw new AppError('Esta área ya realizó su acción.', 409);
    }

    await registrar({
        usuario_id: usuarioId,
        accion: 'APROBAR_FIRMA',
        entidad_afectada: 'trazabilidad_firmas',
        detalles: { contrato_id: contrato._id, area_id: areaId, hash_verificacion: hash, en_nombre_de: suplido?.id || null, nombre_en_nombre_de: suplido?.nombre || null }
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

    // Se le avisa al contratista que falta su firma (antes tenía que entrar a revisar)
    try {
        await avisarFirmaFinalAlContratista(pendienteContratista);
    } catch (error) {
        console.error('No se pudo avisar al contratista:', error.message);
    }

    return res.status(200).json({
        mensaje: 'Todas las áreas firmaron. La solicitud vuelve al contratista para su firma final.',
        contrato: pendienteContratista
    });
});

// Verificación pública de una firma por su hash (p. ej. para validar un PDF impreso).
// Recalcula el HMAC con el contenido actual: si el contrato o el inventario cambiaron
// después de firmar, el hash deja de coincidir y la firma se reporta como NO válida.
// Id del área tal como se firmó, aunque su dependencia ya no exista (populate deja null):
// forma parte del hash de verificación
const idAreaOriginal = (traz) =>
    (typeof traz.populated === 'function' && traz.populated('area_id')) || traz.area_id?._id || traz.area_id;

exports.verificarFirma = asyncHandler(async (req, res) => {
    const { hash } = req.params;

    const traz = await TrazabilidadFirma.findOne({ hash_verificacion: hash, estado: 'Aprobado' })
        .populate('area_id', 'nombre_dependencia');
    // Firma adicional (opcional) de otro responsable de la misma dependencia
    const conAdicional = traz ? null : await TrazabilidadFirma.findOne({ 'firmas_adicionales.hash_verificacion': hash })
        .populate('area_id', 'nombre_dependencia');
    if (conAdicional) {
        const adicional = conAdicional.firmas_adicionales.find((f) => f.hash_verificacion === hash);
        const contratoAd = await Contrato.findById(conAdicional.contrato_id);
        if (!contratoAd) {
            return res.status(404).json({ valido: false, mensaje: 'El contrato asociado ya no existe.' });
        }
        const bienesAd = await BienEntregado.find({ contrato_id: contratoAd._id });
        const validoAd = hashCoincide(hash, generarHashFirma({
            contrato: contratoAd,
            bienes: bienesAd,
            area_id: idAreaOriginal(conAdicional),
            usuario_id: adicional.usuario_id,
            fecha_firma: adicional.fecha_firma
        }));
        return res.status(200).json({
            valido: validoAd,
            mensaje: validoAd ? 'La firma es auténtica y el contenido no ha sido alterado.' : 'El contenido del contrato cambió después de la firma.',
            numero_contrato: contratoAd.numero_contrato,
            area: conAdicional.area_id?.nombre_dependencia || conAdicional.nombre_area || null,
            firmado_por: adicional.nombre_firmante || null,
            fecha_firma: adicional.fecha_firma,
            estado_contrato: contratoAd.estado
        });
    }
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
        area_id: idAreaOriginal(traz),
        usuario_id: traz.usuario_id,
        fecha_firma: traz.fecha_firma
    });

    const valido = hashCoincide(hash, recalculado);

    // Solo datos mínimos: sin correos, teléfonos ni identificadores internos
    return res.status(200).json({
        valido,
        mensaje: valido ? 'La firma es auténtica y el contenido no ha sido alterado.' : 'El contenido del contrato cambió después de la firma.',
        numero_contrato: contrato.numero_contrato,
        area: traz.area_id?.nombre_dependencia || traz.nombre_area || null,
        fecha_firma: traz.fecha_firma,
        estado_contrato: contrato.estado,
        // Firmó el apoyo de supervisión en nombre del coordinador responsable
        ...(traz.nombre_en_nombre_de
            ? { firmado_por: traz.nombre_firmante || null, en_nombre_de: traz.nombre_en_nombre_de }
            : {})
    });
});

// RF-013: Listar solicitudes de firma pendientes asignadas al responsable de área
exports.listarPendientes = asyncHandler(async (req, res) => {
    const rol = req.usuario?.rol;
    const filtro = { estado: 'Pendiente' };
    let ids = [];
    let suplencias = [];

    if (rol !== 'Administrador') {
        ids = await obtenerIdsDependenciasVinculadas(
            req.usuario?.id,
            req.usuario?.dependencia_id
        );
        // Como apoyo de supervisión: casillas de coordinadores que hoy no pueden firmarlas
        suplencias = await suplenciasPendientes(req.usuario);
        const condiciones = [
            ...(ids.length ? [{ area_id: { $in: ids } }] : []),
            ...suplencias.map((s) => s.condicion)
        ];
        // Un Supervisor sin dependencias a cargo simplemente no tiene casilleros
        if (condiciones.length === 0 && rol === 'Supervisor') return res.status(200).json([]);
        if (condiciones.length === 0) {
            throw new AppError(
                'No tiene ninguna dependencia asignada. Pida al administrador que le asigne una para ver sus casillas de firma.',
                403
            );
        }
        filtro.$or = condiciones;
    }

    const pendientes = await TrazabilidadFirma.find(filtro)
        .populate({ path: 'contrato_id', model: 'Contrato' })
        .populate({ path: 'area_id', model: 'DependenciaArea' });

    // Se indica en nombre de quién firmaría cuando la casilla no es suya
    res.status(200).json(pendientes.map((p) => {
        const areaId = String(p.area_id?._id || p.area_id);
        if (rol === 'Administrador' || ids.includes(areaId)) return p.toObject();
        const s = suplencias.find((x) => x.deps.includes(areaId));
        return { ...p.toObject(), en_nombre_de: s ? { _id: s.id, nombre_completo: s.nombre } : null };
    }));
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
        // También lo que firmó él en nombre de un coordinador (como su apoyo de supervisión)
        const firmoEnNombre = await TrazabilidadFirma.exists({ usuario_id: req.usuario?.id, en_nombre_de: { $ne: null } });
        if (ids.length === 0 && !firmoEnNombre && rol === 'Supervisor') return res.status(200).json([]);
        if (ids.length === 0 && !firmoEnNombre) {
            throw new AppError(
                'No tiene ninguna dependencia asignada. Pida al administrador que le asigne una para ver sus casillas de firma.',
                403
            );
        }
        filtro.$or = [
            ...(ids.length ? [{ area_id: { $in: ids } }] : []),
            ...(firmoEnNombre ? [{ usuario_id: req.usuario?.id, en_nombre_de: { $ne: null } }] : [])
        ];
    }

    const historial = await TrazabilidadFirma.find(filtro)
        .populate({ path: 'contrato_id', model: 'Contrato' })
        .populate({ path: 'area_id', model: 'DependenciaArea' })
        .populate({ path: 'usuario_id', model: 'Usuario', select: 'nombre_completo' });

    res.status(200).json(historial);
});

// Estados en que otro responsable puede agregar su firma a una casilla ya firmada. Cuando el
// contratista firma, el paz y salvo queda emitido y ya no cambia.
const ESTADOS_FIRMA_ADICIONAL = ['Pendiente de Firmas', 'Pendiente de Firma del Contratista'];

// Firma opcional: la casilla ya la completó un responsable y otro de la misma dependencia agrega
// la suya. No cambia el avance del trámite; queda en el certificado con su propio código.
exports.firmarAdicional = asyncHandler(async (req, res) => {
    const { contratoId, dependencia_id, firma_base64 } = req.body;
    const usuarioId = String(req.usuario.id);

    const contrato = await Contrato.findById(contratoId);
    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }
    if (!ESTADOS_FIRMA_ADICIONAL.includes(contrato.estado)) {
        throw new AppError(
            contrato.estado === 'Finalizado'
                ? 'El paz y salvo ya fue emitido: no se pueden agregar firmas.'
                : `No se pueden agregar firmas en este estado (${contrato.estado}).`,
            409
        );
    }

    const traz = await TrazabilidadFirma.findOne({ contrato_id: contrato._id, area_id: dependencia_id });
    if (!traz) {
        throw new AppError('Esta dependencia no tiene casilla de firma en la solicitud.', 404);
    }
    if (traz.estado !== 'Aprobado') {
        throw new AppError('La casilla aún no está firmada: fírmela primero desde sus firmas pendientes.', 409);
    }

    // Solo otro responsable de la misma dependencia (a cargo hoy o autorizado al abrir la casilla)
    const idsDependencias = (await obtenerIdsDependenciasVinculadas(usuarioId, req.usuario?.dependencia_id)).map(String);
    const autorizados = (traz.firmantes_autorizados || []).map(String);
    if (!idsDependencias.includes(String(traz.area_id)) && !autorizados.includes(usuarioId)) {
        throw new AppError('Acceso denegado. Esta casilla no corresponde a su dependencia.', 403);
    }
    const yaFirmo = String(traz.usuario_id) === usuarioId
        || (traz.firmas_adicionales || []).some((f) => String(f.usuario_id) === usuarioId);
    if (yaFirmo) {
        throw new AppError('Usted ya firmó esta casilla.', 409);
    }
    if (!firma_base64) {
        throw new AppError('Debe enviar su firma.', 400);
    }
    const firmaImagen = decodificarFirma(firma_base64).toString('base64');

    const bienes = await BienEntregado.find({ contrato_id: contrato._id });
    const fechaFirma = new Date();
    const hash = generarHashFirma({ contrato, bienes, area_id: traz.area_id, usuario_id: usuarioId, fecha_firma: fechaFirma });

    // Atómico: si firma dos veces a la vez (o la casilla cambió), solo una prospera
    const actualizada = await TrazabilidadFirma.findOneAndUpdate(
        {
            _id: traz._id,
            estado: 'Aprobado',
            usuario_id: { $ne: usuarioId },
            'firmas_adicionales.usuario_id': { $ne: usuarioId }
        },
        {
            $push: {
                firmas_adicionales: {
                    usuario_id: usuarioId,
                    nombre_firmante: nombreFirmante(req),
                    firma_imagen: firmaImagen,
                    hash_verificacion: hash,
                    fecha_firma: fechaFirma
                }
            }
        },
        { returnDocument: 'after' }
    );
    if (!actualizada) {
        throw new AppError('Usted ya firmó esta casilla.', 409);
    }

    await registrar({
        usuario_id: usuarioId,
        accion: 'FIRMA_ADICIONAL',
        entidad_afectada: 'trazabilidad_firmas',
        detalles: { contrato_id: contrato._id, area_id: traz.area_id, hash_verificacion: hash }
    });

    res.status(200).json({ mensaje: 'Su firma se agregó a la casilla.', hash_verificacion: hash });
});

// Para el detalle de la solicitud: casillas que el usuario puede firmar en nombre de un coordinador
exports.suplenciasEn = suplenciasEn;
exports.suplenciasPendientes = suplenciasPendientes;

// Contratos con casillas que el usuario firma como apoyo de supervisión en nombre de un coordinador
// (no disponible, o que le pidió atender la solicitud). Opcionalmente, restringido a un contrato.
// Sirve para dejarle ver esas solicitudes (lista, detalle y plantilla) aunque no sean de su área.
exports.contratosSuplidos = async function contratosSuplidos(usuario, contratoId = null) {
    if (!(usuario?.coordinadores_apoyados || []).length) return [];
    const suplencias = await suplenciasPendientes(usuario);
    if (!suplencias.length) return [];
    const filtro = { $or: suplencias.map(s => s.condicion) };
    if (contratoId) filtro.contrato_id = contratoId;
    return TrazabilidadFirma.find(filtro).distinct('contrato_id');
};
