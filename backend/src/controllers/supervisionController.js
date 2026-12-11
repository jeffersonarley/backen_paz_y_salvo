const Contrato = require('../models/Contrato');
const DependenciaArea = require('../models/DependenciaArea');
const TrazabilidadFirma = require('../models/TrazabilidadFirma');
const BienEntregado = require('../models/BienEntregado');
const Usuario = require('../models/Usuario');
const { obtenerPlantillaContrato, esNombreDeFilaFija } = require('../services/plantillaService');
const { enviarCorreo, plantillaHtml, escaparHtml } = require('../services/emailService');
const { registrar } = require('../services/auditoriaService');
const { avisarCasillasAbiertas, avisarAprobacionAlContratista } = require('../services/avisosTramite');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');
const { decodificarFirma, calcularHashFirmaSupervisor } = require('../utils/firma');
const { generarHashFirma, hashCoincide } = require('../utils/firmaHash');
const { actuaComoSupervisor, esApoyoDelSupervisor } = require('../utils/apoyoSupervision');

const { ESTADOS_APROBABLES, ESTADOS_DEVOLVIBLES } = require('../utils/flujo');

// Trámite lineal (utils/flujo.js): el supervisor aprueba solo lo que el contratista le envió
// (EnProceso) y puede devolver al contratista lo que está en su revisión o en firmas.
// Un Borrador o un Rechazado están en manos del contratista: él corrige y vuelve a enviar.
const ESTADOS_EVALUABLES = ESTADOS_APROBABLES;
const ESTADOS_RECHAZABLES = ESTADOS_DEVOLVIBLES;

// Diagrama 3: Validación del Supervisor y apertura de firmas
exports.evaluarContrato = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { aprobado, observaciones_supervisor, firma_supervisor } = req.body;

    const esAdministrador = req.usuario.rol === 'Administrador';
    if (!['Supervisor', 'Administrador', 'ResponsableArea'].includes(req.usuario.rol)) {
        throw new AppError('Acceso denegado. Se requiere rol de Supervisor o Administrador.', 403);
    }

    if (typeof aprobado !== 'boolean') {
        throw new AppError('El campo "aprobado" debe ser true o false.', 400);
    }

    const contrato = await Contrato.findById(id);
    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }

    if (!contrato.supervisor && !esAdministrador) {
        throw new AppError('Acceso denegado. Este contrato no tiene un supervisor asignado.', 403);
    }

    const usuarioId = req.usuario.id;
    // El Coordinador asignado o su apoyo de supervisión (actúa en su nombre)
    if (!esAdministrador && !actuaComoSupervisor(req.usuario, contrato)) {
        throw new AppError('Acceso denegado. No está asignado como supervisor de este contrato.', 403);
    }
    const actuaComoApoyo = !esAdministrador && esApoyoDelSupervisor(req.usuario, contrato)
        && String(contrato.supervisor) !== String(usuarioId);

    const estadosPermitidos = aprobado ? ESTADOS_EVALUABLES : ESTADOS_RECHAZABLES;
    if (!estadosPermitidos.includes(contrato.estado)) {
        const enManosDelContratista = ['Borrador', 'Rechazado'].includes(contrato.estado);
        throw new AppError(
            enManosDelContratista
                ? `La solicitud está en estado "${contrato.estado}": el contratista debe corregirla y enviarla a revisión.`
                : `El contrato no se puede evaluar en estado "${contrato.estado}".`,
            409
        );
    }

    const estadoPrevio = contrato.estado;

    if (aprobado === false) {
        // --- DEVUELTO: vuelve a Borrador con la observación para que el contratista corrija ---
        // El contratista necesita saber qué corregir: la observación es obligatoria
        const observaciones = typeof observaciones_supervisor === 'string'
            ? observaciones_supervisor.trim()
            : '';
        if (!observaciones) {
            throw new AppError('Debe indicar una observación para devolver la solicitud al contratista.', 400);
        }
        // Igual que el rechazo de un área: antes se cortaba en silencio y se perdía el final del texto
        if (observaciones.length > 1000) {
            throw new AppError('La observación no puede superar 1000 caracteres.', 400);
        }

        // Transición atómica: solo si el contrato sigue en un estado rechazable
        const actualizado = await Contrato.findOneAndUpdate(
            { _id: contrato._id, estado: { $in: ESTADOS_RECHAZABLES } },
            {
                $set: { estado: 'Borrador', observaciones_supervisor: observaciones, atencion_apoyo: null },
                $unset: { firma_supervisor: '', hash_firma_supervisor: '', fecha_firma_supervisor: '', firmante_supervisor: '' }
            },
            { returnDocument: 'after' }
        );
        if (!actualizado) {
            throw new AppError('El contrato cambió de estado mientras se evaluaba. Recargue e intente de nuevo.', 409);
        }

        if (estadoPrevio === 'Pendiente de Firmas') {
            await TrazabilidadFirma.updateMany(
                { contrato_id: contrato._id, estado: 'Pendiente' },
                { $set: { estado: 'Cancelado' } }
            );
        }

        const correo = await enviarCorreo({
            to: actualizado.correo_contratista,
            subject: `Solicitud devuelta para corrección - Contrato ${actualizado.numero_contrato}`,
            text: `Estimado(a) ${actualizado.nombre_contratista},\n\nSu supervisor devolvió la solicitud de paz y salvo con estas observaciones:\n"${observaciones}"\n\nCorríjala y vuelva a enviarla desde el sistema.`,
            html: plantillaHtml({
                titulo: 'Su supervisor devolvió la solicitud',
                etiqueta: 'Solicitud devuelta para corrección',
                color: '#e65100',
                cuerpo: `Hola <strong>${escaparHtml(actualizado.nombre_contratista)}</strong>,<br/><br/>Su supervisor revisó la solicitud de paz y salvo y la <strong>devolvió para corrección</strong>. Revise las observaciones, haga los ajustes en el sistema y vuelva a enviarla.`,
                nota: { titulo: 'Observaciones del supervisor', texto: observaciones, color: '#e65100', fondo: '#fff3e0' },
                detalles: [
                    ['Contrato', actualizado.numero_contrato],
                    [actuaComoApoyo ? 'Apoyo de supervisión' : 'Supervisor', req.usuario?.nombre_completo || req.usuario?.nombre],
                    ['Estado', 'Borrador (devuelta)']
                ],
                boton: { texto: 'Corregir solicitud', color: '#e65100' }
            })
        });

        await registrar({
            usuario_id: usuarioId,
            accion: 'RECHAZAR_CONTRATO',
            entidad_afectada: 'contratos_gccon_f088',
            detalles: { contrato_id: actualizado._id, observaciones_supervisor: observaciones, correo_enviado: correo.ok, como_apoyo_de: actuaComoApoyo ? String(contrato.supervisor) : undefined }
        });

        return res.status(200).json({
            mensaje: 'Solicitud devuelta al contratista para corrección. Volverá a verla cuando él la corrija y la reenvíe.',
            contrato: actualizado
        });
    }

    // --- APROBADO ---
    // El supervisor firma la fila 14 del formato al aprobar: sin firma no se aprueba.
    if (!firma_supervisor) {
        throw new AppError('Debe firmar para aprobar la solicitud (fila 14 del formato: Supervisor del contrato).', 400);
    }
    const bufferFirmaSupervisor = decodificarFirma(firma_supervisor);

    // Las dependencias que firman son las de la plantilla aplicada por el Supervisor
    // (si el contrato no tiene plantilla guardada, se usan todas las dependencias activas).
    const plantilla = await obtenerPlantillaContrato(contrato);
    // Las filas sin casilla de firma (Almacén: se cumple con el reporte de Miinventario anexo) no abren casillero
    const dependenciasFirmantes = plantilla.filas.filter((fila) => fila.aplica && !fila.sin_firma);

    if (dependenciasFirmantes.length === 0) {
        throw new AppError('La plantilla del contrato no tiene dependencias aplicables para firmar.', 409);
    }

    const idsDependencias = dependenciasFirmantes
        .map((fila) => fila.dependencia_id)
        .filter(Boolean)
        .map((id) => String(id));

    const areasActivas = idsDependencias.length
        ? await DependenciaArea.find({ _id: { $in: idsDependencias }, activo: true })
        : (await DependenciaArea.find({ activo: true })).filter((dep) => !esNombreDeFilaFija(dep.nombre_dependencia));

    if (areasActivas.length === 0) {
        // Sin áreas no habría quién firme y el contrato quedaría "Pendiente de Firmas" para siempre
        throw new AppError('No hay dependencias activas para abrir las firmas. Cree o active al menos una.', 409);
    }

    // Responsables autorizados de cada dependencia (para saber quién puede firmar):
    // unión de los asignados por el coordinador en la plantilla y los responsables de la dependencia.
    const responsablesPorDependencia = new Map();
    for (const area of areasActivas) {
        const idsResponsables = (area.responsables_ids || []).map((id) => String(id));
        if (area.responsable_id) idsResponsables.push(String(area.responsable_id));

        const fila = dependenciasFirmantes.find(
            (f) => f.dependencia_id && String(f.dependencia_id) === String(area._id)
        );
        if (fila?.responsables?.length) {
            fila.responsables.forEach((r) => idsResponsables.push(String(r.id || r._id || r)));
        }

        responsablesPorDependencia.set(String(area._id), [...new Set(idsResponsables)]);
    }

    // Solo un Responsable de Área activo puede firmar un casillero. Las dependencias cuyos únicos
    // responsables son Supervisores (p. ej. "<nombre> - Supervisión", fila 14) quedan cubiertas por
    // esta misma aprobación del supervisor y no abren casillero: antes quedaban sin quién firmar y el
    // trámite se atascaba en "Pendiente de Firmas".
    const todosLosIds = [...new Set([...responsablesPorDependencia.values()].flat())];
    const usuariosResponsables = await Usuario.find({ _id: { $in: todosLosIds } }).select('rol activo');
    const rolPorId = new Map(usuariosResponsables.map((u) => [String(u._id), u]));
    const puedeFirmar = (id) => {
        const u = rolPorId.get(String(id));
        return u && ['ResponsableArea', 'Supervisor'].includes(u.rol) && u.activo !== false;
    };
    // Exentas: dependencias propias de supervisión (fila 14 o sin fila del formato) cuyos únicos
    // responsables son Supervisores. Si un Supervisor responde por una fila 1 a 13 (p. ej.
    // Secretaría General), esa fila sí abre casillero y la firma él.
    const filaDeArea = (area) => dependenciasFirmantes.find(
        (f) => f.dependencia_id && String(f.dependencia_id) === String(area._id)
    );
    const esDeSupervision = (area, ids) => {
        const fila = filaDeArea(area);
        if (fila && Number(fila.id_fila ?? fila.id) !== 14) return false;
        return ids.length > 0 && ids.every((id) => rolPorId.get(String(id))?.rol === 'Supervisor');
    };

    // Responsables vinculados solo por su propia dependencia_id (también pueden firmar si el
    // casillero no restringe firmantes)
    const vinculados = await Usuario.find({
        dependencia_id: { $in: areasActivas.map((a) => a._id) },
        rol: { $in: ['ResponsableArea', 'Supervisor'] },
        activo: { $ne: false }
    }).select('dependencia_id');
    const areasConVinculado = new Set(vinculados.map((u) => String(u.dependencia_id)));

    const areasConCasillero = areasActivas.filter(
        (area) => !esDeSupervision(area, responsablesPorDependencia.get(String(area._id)) || [])
    );
    const sinFirmante = areasConCasillero.filter((area) => {
        const ids = responsablesPorDependencia.get(String(area._id)) || [];
        // Con firmantes autorizados solo ellos firman; sin ellos, cualquier responsable vinculado
        return ids.length ? !ids.some(puedeFirmar) : !areasConVinculado.has(String(area._id));
    });
    if (sinFirmante.length) {
        throw new AppError(
            `Estas dependencias no tienen un Responsable de Área activo que pueda firmar: ${sinFirmante
                .map((a) => a.nombre_dependencia)
                .join(', ')}. Asigne un responsable o márquelas como N/A en la plantilla.`,
            409
        );
    }
    if (areasConCasillero.length === 0) {
        throw new AppError('No hay dependencias con Responsable de Área para abrir las firmas.', 409);
    }


    const actualizado = await Contrato.findOneAndUpdate(
        { _id: contrato._id, estado: { $in: ESTADOS_EVALUABLES } },
        // Al aprobar se limpian las observaciones de devoluciones anteriores (RF-13)
        // y se guarda la firma del supervisor con su hash de verificación
        {
            $set: {
                estado: 'Pendiente de Firmas',
                observaciones_supervisor: null,
                firma_supervisor: bufferFirmaSupervisor.toString('base64'),
                // El hash ata la firma a quien firmó (Coordinador o su apoyo de supervisión)
                hash_firma_supervisor: calcularHashFirmaSupervisor(contrato, usuarioId, bufferFirmaSupervisor),
                fecha_firma_supervisor: new Date(),
                firmante_supervisor: usuarioId
            }
        },
        { returnDocument: 'after' }
    );
    if (!actualizado) {
        throw new AppError('El contrato cambió de estado mientras se evaluaba. Recargue e intente de nuevo.', 409);
    }

    // Si el contrato vuelve a aprobarse tras una corrección, se conservan las firmas de las áreas
    // que ya habían aprobado, siempre que lo que firmaron no haya cambiado: su hash sella el
    // contrato, la versión del formato y el inventario. Si algo de eso cambió, el área firma de
    // nuevo. El área que rechazó y las que estaban pendientes vuelven a quedar pendientes.
    const bienesActuales = await BienEntregado.find({ contrato_id: contrato._id });
    const anteriores = await TrazabilidadFirma.find({ contrato_id: contrato._id, estado: 'Aprobado' });
    const conservadas = anteriores.filter((t) =>
        areasConCasillero.some((area) => String(area._id) === String(t.area_id))
        && hashCoincide(t.hash_verificacion, generarHashFirma({
            contrato: actualizado,
            bienes: bienesActuales,
            area_id: t.area_id,
            usuario_id: t.usuario_id,
            fecha_firma: t.fecha_firma
        }))
    );
    // Si ya no queda ninguna área por firmar (p. ej. el área que rechazó salió de la plantilla),
    // se abren todas de nuevo para que el trámite siga su curso normal.
    const idsConservadas = conservadas.length < areasConCasillero.length
        ? new Set(conservadas.map((t) => String(t.area_id)))
        : new Set();

    try {
        // Se limpian los demás casilleros anteriores (antes se duplicaban). La trazabilidad de lo
        // ocurrido queda en historial_auditoria.
        await TrazabilidadFirma.deleteMany({
            contrato_id: contrato._id,
            _id: { $nin: conservadas.filter((t) => idsConservadas.has(String(t.area_id))).map((t) => t._id) }
        });

        await TrazabilidadFirma.insertMany(areasConCasillero.filter((area) => !idsConservadas.has(String(area._id))).map(area => ({
            contrato_id: contrato._id,
            area_id: area._id,
            estado: 'Pendiente',
            hash_verificacion: '',
            firmantes_autorizados: responsablesPorDependencia.get(String(area._id)) || []
        })));
    } catch (error) {
        // Compensación: si no se pudieron abrir las firmas, el contrato vuelve a su estado anterior
        await Contrato.updateOne(
            { _id: contrato._id },
            {
                $set: { estado: estadoPrevio },
                $unset: { firma_supervisor: '', hash_firma_supervisor: '', fecha_firma_supervisor: '', firmante_supervisor: '' }
            }
        ).catch(() => {});
        throw error;
    }

    await registrar({
        usuario_id: usuarioId,
        accion: 'APROBAR_CONTRATO',
        entidad_afectada: 'contratos_gccon_f088',
        detalles: { contrato_id: actualizado._id, casilleros_abiertos: areasConCasillero.length - idsConservadas.size, firmas_conservadas: idsConservadas.size, como_apoyo_de: actuaComoApoyo ? String(contrato.supervisor) : undefined }
    });

    // Avisos: a quien debe firmar cada casilla nueva (o a su apoyo si es un coordinador que no está
    // disponible) y al contratista. Un fallo de correo no deshace la aprobación.
    const abiertas = areasConCasillero.filter((area) => !idsConservadas.has(String(area._id)));
    try {
        await avisarCasillasAbiertas(actualizado, abiertas, responsablesPorDependencia, vinculados, req.usuario?.id);
        await avisarAprobacionAlContratista(actualizado, abiertas.length);
    } catch (error) {
        console.error('No se pudieron enviar los avisos de la aprobación:', error.message);
    }

    return res.status(200).json({
        mensaje: idsConservadas.size
            ? `Solicitud aprobada con su firma. Se habilitaron las firmas pendientes; se conservaron las de ${idsConservadas.size} ${idsConservadas.size === 1 ? 'dependencia que ya había firmado' : 'dependencias que ya habían firmado'}.`
            : 'Solicitud aprobada con su firma. Se habilitaron las firmas de las dependencias.',
        contrato: actualizado
    });
});
