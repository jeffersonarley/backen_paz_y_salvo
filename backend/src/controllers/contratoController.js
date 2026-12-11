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
const { obtenerPlantillaContrato } = require('../services/plantillaService');
const { enviarCorreo, plantillaHtml, escaparHtml } = require('../services/emailService');
const { decodificarFirma, calcularHashFirmaContratista } = require('../utils/firma');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');
const {
    normalizarTelefono, validarFechasContrato, exigirHorarioOficina, siguienteNumeroContrato,
    hoyColombia, aDMY, validarAmpliacionPlazo
} = require('../utils/reglasContrato');
const { actuaComoSupervisor, esApoyoDelSupervisor, esSupervisorAsignado, ausenciaVigente } = require('../utils/apoyoSupervision');
const { ciudadValida, REGIONAL, normalizarNumeroSecop, normalizarFechaContrato } = require('../utils/datosFormato');

// Número SECOP y fecha del contrato: los errores de formato se responden como 400
const datosDelContrato = ({ numero_secop, fecha_contrato }) => {
    const datos = {};
    try {
        if (numero_secop !== undefined) datos.numero_secop = normalizarNumeroSecop(numero_secop);
        if (fecha_contrato !== undefined) {
            const dia = normalizarFechaContrato(fecha_contrato, hoyColombia());
            datos.fecha_contrato = dia ? new Date(`${dia}T12:00:00Z`) : null;
        }
    } catch (error) {
        throw new AppError(error.message, 400);
    }
    return datos;
};

// Un contrato de SECOP tiene un solo trámite de paz y salvo: antes se podían crear varias solicitudes
// con el mismo número y cada una terminaba en su propio paz y salvo. A otro contratista no se le
// muestra a quién pertenece la solicitud que ya existe.
async function exigirSecopLibre(numeroSecop, usuarioId, excluirId = null, { soloAnteriores = false } = {}) {
    if (!numeroSecop) return;
    const filtro = { numero_secop: numeroSecop };
    // soloAnteriores: entre dos duplicadas que ya existían, la más antigua puede seguir su trámite
    if (excluirId) filtro._id = soloAnteriores ? { $lt: excluirId } : { $ne: excluirId };
    const otra = await Contrato.findOne(filtro).select('numero_contrato usuario').lean();
    if (!otra) return;
    if (String(otra.usuario) === String(usuarioId)) {
        throw new AppError(`Ya tiene la solicitud ${otra.numero_contrato} para el contrato ${numeroSecop}: continúe o corrija esa solicitud en lugar de crear otra.`, 409);
    }
    throw new AppError(`El contrato ${numeroSecop} ya tiene una solicitud de paz y salvo registrada. Revise el número del contrato en SECOP.`, 409);
}

// Choque del índice único de secop_unico (dos solicitudes con el mismo contrato a la vez): se
// responde con el mismo 409 claro de exigirSecopLibre en lugar del «Registro duplicado» genérico.
const esChoqueSecop = (err) => err?.code === 11000 && /secop_unico/.test(String(err.message));
async function responderChoqueSecop(numeroSecop, usuarioId, excluirId) {
    await exigirSecopLibre(numeroSecop, usuarioId, excluirId);
    throw new AppError(`El contrato ${numeroSecop} ya tiene una solicitud de paz y salvo registrada. Revise el número del contrato en SECOP.`, 409);
}

// Datos del formato que elige el contratista; el resto sale de su cuenta o del trámite
const CAMPOS_FORMATO_EDITABLES = ['clasificacion', 'ciudad', 'causal_terminacion', 'direccion_oficina'];
const NOMBRES_CAMPOS_FORMATO = {
    identificacion_contratista: 'identificación',
    nombre_contratista: 'nombre',
    regional: 'regional',
    valor_obligaciones_pendientes: 'valor de obligaciones pendientes'
};
// La dirección u oficina cabe en una línea de su celda del formato impreso
const MAX_DIRECCION_OFICINA = 100;

// Dirección u oficina donde se ejecutó el contrato: texto de una línea. Vacía vuelve al valor por
// defecto del formato (Centro Agroturístico y jurisdicción).
const direccionOficinaValida = (valor) => {
    if (valor === null) return null;
    if (typeof valor !== 'string') {
        throw new AppError('La dirección u oficina debe ser texto.', 400);
    }
    const limpia = valor.replace(/\s+/g, ' ').trim();
    if (!limpia) return null;
    if (limpia.length > MAX_DIRECCION_OFICINA) {
        throw new AppError(`La dirección u oficina admite máximo ${MAX_DIRECCION_OFICINA} caracteres.`, 400);
    }
    return limpia;
};

// Coordinadores a los que el usuario autenticado apoya en la supervisión
const coordinadoresDe = (req) => req.usuario?.coordinadores_apoyados || [];

// Datos del supervisor que acompañan a una solicitud. De su ausencia solo las fechas: la nota es
// para su apoyo de supervisión.
const CAMPOS_SUPERVISOR = 'nombre_completo correo_institucional no_disponible.desde no_disponible.hasta';

// Pedido del coordinador a su apoyo. La nota es entre ellos dos: el contratista no la recibe.
const atencionApoyoPara = (contrato, rol) => {
    const atencion = contrato.atencion_apoyo?.toObject?.() || contrato.atencion_apoyo || null;
    if (!atencion || rol !== 'Contratista') return atencion;
    const { nota: _nota, ...resto } = atencion;
    return resto;
};
const {
    exigirQueNoSeaBorrador,
    ESTADOS_EDITABLES_CONTRATISTA,
    ESTADOS_EN_CURSO,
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

// Estados posibles de un bien del inventario
const ESTADOS_BIEN = ['Bueno', 'Regular', 'Malo'];

// Valida y limpia la lista de bienes (crear o editar la solicitud): mínimo uno, cada uno con
// descripción y código; cantidad entera >= 1 (1 por defecto) y estado Bueno/Regular/Malo.
function normalizarBienes(bienes) {
    if (!Array.isArray(bienes) || bienes.length === 0) {
        throw new AppError('Debe incluir al menos un bien en el inventario.', 400);
    }
    return bienes.map((bien, index) => {
        const descripcion = String(bien?.descripcion || bien?.nombre || '').trim();
        const codigo = String(bien?.codigo_inventario || bien?.codigo || bien?.placa || '').trim();
        if (!descripcion) throw new AppError(`El bien #${index + 1} no tiene descripción.`, 400);
        if (!codigo) throw new AppError(`El bien #${index + 1} no tiene código de inventario.`, 400);
        const cantidad = bien?.cantidad === undefined || bien?.cantidad === null || bien?.cantidad === ''
            ? 1
            : Number(bien.cantidad);
        if (!Number.isInteger(cantidad) || cantidad < 1) {
            throw new AppError(`La cantidad del bien #${index + 1} debe ser un número entero mayor a 0.`, 400);
        }
        const estado = bien?.estado_bien || 'Bueno';
        if (!ESTADOS_BIEN.includes(estado)) {
            throw new AppError(`El estado del bien #${index + 1} debe ser Bueno, Regular o Malo.`, 400);
        }
        return { descripcion, codigo_inventario: codigo, cantidad, estado_bien: estado };
    });
}

// Quién revisa una solicitud al enviarla: el Coordinador asignado y su apoyo de supervisión.
// Si el Coordinador fue desactivado, su apoyo (activo) continúa con sus solicitudes.
async function obtenerRevisores(supervisorId) {
    if (!supervisorId) return null;
    const supervisor = await Usuario.findById(supervisorId)
        .select('nombre_completo correo_institucional rol activo plantilla_predeterminada apoyo_supervision_id no_disponible');
    if (!supervisor || supervisor.rol !== 'Supervisor') return null;
    const apoyo = supervisor.apoyo_supervision_id
        ? await Usuario.findOne({ _id: supervisor.apoyo_supervision_id, activo: { $ne: false } })
            .select('nombre_completo correo_institucional')
        : null;
    const supervisorActivo = supervisor.activo !== false;
    if (!supervisorActivo && !apoyo) return null;
    return { supervisor, supervisorActivo, apoyo };
}

// Helper: resolver la dependencia por su ObjectId o por su nombre.
// Solo se aceptan dependencias activas; idActual permite conservar la que la solicitud ya tenía
// aunque se haya desactivado después (el modal de edición la reenvía tal cual).
async function resolverDependencia(valor, idActual = null) {
    const dependencia = await buscarDependencia(valor);
    if (dependencia.activo === false && String(dependencia._id) !== String(idActual || '')) {
        throw new AppError(`La dependencia "${dependencia.nombre_dependencia}" está desactivada. Elija otra.`, 400);
    }
    return dependencia;
}

async function buscarDependencia(valor) {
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
        .select(conImagen ? '+firma_imagen +firmas_adicionales.firma_imagen' : '')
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
            area: traza.area_id?.nombre_dependencia || traza.nombre_area || null,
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
    const datosContrato = datosDelContrato(req.body);
    await exigirSecopLibre(datosContrato.numero_secop, usuarioId);

    // El número de contrato lo asigna el sistema (consecutivo por vigencia). Solo integraciones
    // antiguas lo envían explícito.
    const numeroManual = numero ? String(numero).trim() : null;

    // Sin supervisor activo ni apoyo de supervisión nadie podría revisar la solicitud
    const revisores = await obtenerRevisores(req.usuario.supervisor_id);
    if (!revisores) {
        throw new AppError('No tiene un supervisor activo asignado. Solicite al administrador que le asigne uno antes de crear la solicitud.', 409);
    }
    const supervisorAsignado = revisores.supervisor;

    // Duplicado explícito: da un 400 claro en lugar de un 500 genérico
    if (numeroManual && await Contrato.exists({ numero_contrato: numeroManual })) {
        throw new AppError('Ya existe un contrato con ese número.', 400);
    }

    const dependenciaArea = await resolverDependencia(dependencia);

    const bienesValidos = normalizarBienes(bienes);

    let versionFormato = 1;
    try {
        const formato = await getFormatoVigente();
        if (formato && formato.numero_version) versionFormato = formato.numero_version;
    } catch (e) {
        console.warn('No se pudo obtener la versión del formato, usando 1:', e.message);
    }

    // La plantilla la define el Supervisor (Coordinador): se toma su predeterminada
    const plantillaPredeterminada = supervisorAsignado.plantilla_predeterminada || 'COMPLETA';

    // La cédula del formato es la de la cuenta del contratista (no se escribe a mano)
    const cuentaContratista = await Usuario.findById(usuarioId).select('documento nombre_completo');

    const crearConBienes = async (numeroContrato) => {
        const nuevoContrato = new Contrato({
            numero_contrato: numeroContrato,
            ...datosContrato,
            secop_unico: datosContrato.numero_secop || undefined,
            nombre_contratista: cuentaContratista?.nombre_completo || req.usuario.nombre || req.usuario.nombre_completo || 'Contratista',
            identificacion_contratista: cuentaContratista?.documento || null,
            regional: REGIONAL,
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

        const bienesConContrato = bienesValidos.map((bien) => ({ ...bien, contrato_id: nuevoContrato._id }));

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
            // Varias solicitudes creadas a la vez pueden tomar el mismo consecutivo: se reintenta con
            // una pequeña espera aleatoria para que no vuelvan a chocar entre ellas
            if (esChoqueSecop(err)) await responderChoqueSecop(datosContrato.numero_secop, usuarioId);
            const choqueConsecutivo = !numeroManual && err.code === 11000 && /numero_contrato/.test(String(err.message)) && intento < 15;
            if (!choqueConsecutivo) throw err;
            await new Promise((r) => setTimeout(r, Math.floor(Math.random() * 40 * intento)));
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
        .populate('supervisor', CAMPOS_SUPERVISOR)
        .populate('atencion_apoyo.apoyo', 'nombre_completo')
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
            supervisor_no_disponible: ausenciaVigente(contrato.supervisor),
            atencion_apoyo: atencionApoyoPara(contrato, req.usuario?.rol)
        };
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
        // Y las que firma como apoyo en nombre de un coordinador que no puede hacerlo
        const suplidos = await require('./firmasController').contratosSuplidos(req.usuario);
        if (suplidos.length) condiciones.push({ _id: { $in: suplidos } });
        filtro = { $or: condiciones };
    } else if (rol === 'ResponsableArea') {
        const idsDependencias = await obtenerIdsDependenciasVinculadas(
            usuarioId,
            req.usuario?.dependencia_id
        );
        const apoyados = coordinadoresDe(req);
        if (idsDependencias.length === 0 && apoyados.length === 0) {
            throw new AppError('No tiene ninguna dependencia asignada. Pida al administrador que le asigne una para ver las solicitudes de su área.', 403);
        }
        const firmasPendientes = [
            ...(idsDependencias.length
                ? await TrazabilidadFirma.find({ area_id: { $in: idsDependencias } }).distinct('contrato_id')
                : []),
            // Y las que firma como apoyo en nombre de un coordinador que no puede hacerlo
            ...(await require('./firmasController').contratosSuplidos(req.usuario))
        ];
        // Además, las solicitudes de los coordinadores a los que apoya en la supervisión
        filtro = apoyados.length
            ? { $or: [{ _id: { $in: firmasPendientes } }, { supervisor: { $in: apoyados } }] }
            : { _id: { $in: firmasPendientes } };
    } else if (rol !== 'Administrador') {
        throw new AppError('Acceso denegado.', 403);
    }

    // Un borrador solo lo ve su contratista, también el que devolvió el supervisor: los demás
    // roles lo vuelven a ver cuando él lo envía (corregido) a revisión.
    if (rol !== 'Contratista') {
        filtro = { $and: [filtro, { estado: { $ne: 'Borrador' } }] };
    }

    const contratos = await Contrato.find(filtro)
        .select('-firma_contratista -firma_supervisor')
        .populate('dependencia', 'nombre_dependencia')
        .populate('supervisor', CAMPOS_SUPERVISOR)
        .populate('atencion_apoyo.apoyo', 'nombre_completo')
        .sort({ createdAt: -1 });

    const trazasPorContrato = await cargarTrazabilidad(contratos.map(contrato => contrato._id));
    const conAdjunto = await idsConAdjunto(contratos.map(contrato => contrato._id));
    // Áreas del coordinador o del responsable: para saber si le falta firmar alguna casilla
    // (el coordinador además puede pedírselas a su apoyo)
    const misAreas = new Set();
    if (rol === 'Supervisor' || rol === 'ResponsableArea') {
        const deps = await DependenciaArea.find({
            $or: [{ responsable_id: usuarioId }, { responsables_ids: usuarioId }]
        }).distinct('_id');
        deps.forEach(id => misAreas.add(String(id)));
        if (req.usuario.dependencia_id) misAreas.add(String(req.usuario.dependencia_id));
    }
    const tieneCasillaPendiente = (trazabilidad) => trazabilidad.some(t => t.estado === 'Pendiente' && (
        misAreas.has(String(t.area_id?._id || t.area_id)) ||
        (t.firmantes_autorizados || []).some(f => String(f) === String(usuarioId))
    ));
    // Casillas que firma como apoyo en nombre de un coordinador que no puede hacerlo (las mismas
    // que le muestra la bandeja de Firmas): también cuentan como casillas suyas por firmar
    let conCasillaSuplida = new Set();
    if ((rol === 'Supervisor' || rol === 'ResponsableArea') && coordinadoresDe(req).length && contratos.length) {
        const suplencias = await require('./firmasController').suplenciasPendientes(req.usuario);
        if (suplencias.length) {
            const ids = await TrazabilidadFirma.find({
                estado: 'Pendiente',
                contrato_id: { $in: contratos.map(c => c._id) },
                $or: suplencias.map(s => s.condicion)
            }).distinct('contrato_id');
            conCasillaSuplida = new Set(ids.map(String));
        }
    }

    res.status(200).json(contratos.map(contrato => {
        const trazabilidad = trazasPorContrato.get(String(contrato._id)) || [];
        return {
            ...contrato.toObject(),
            trazabilidad,
            firmas: trazabilidad,
            tiene_adjunto: conAdjunto.has(String(contrato._id)),
            // El coordinador tiene casillas por firmar (en firmas de las áreas): puede pedírselas al apoyo
            coordinador_casilla_pendiente: rol === 'Supervisor' && contrato.estado === 'Pendiente de Firmas' &&
                tieneCasillaPendiente(trazabilidad),
            // Tiene una casilla propia por firmar (los avisos lo usan para pedirle la firma)
            mi_casilla_pendiente: ['Supervisor', 'ResponsableArea'].includes(rol) && contrato.estado === 'Pendiente de Firmas' &&
                (tieneCasillaPendiente(trazabilidad) || conCasillaSuplida.has(String(contrato._id))),
            // Puede revisar, aprobar (firma fila 14) o devolver
            puede_supervisar: actuaComoSupervisor(req.usuario, contrato),
            como_apoyo_supervision: esApoyoDelSupervisor(req.usuario, contrato) && !esSupervisorAsignado(req.usuario, contrato),
            supervisor_no_disponible: ausenciaVigente(contrato.supervisor),
            atencion_apoyo: atencionApoyoPara(contrato, req.usuario?.rol)
        };
    }));
});

// Obtener detalle de un contrato (según permisos por rol)
exports.obtenerContrato = asyncHandler(async (req, res) => {
    const contrato = await Contrato.findById(req.params.id)
        .populate('dependencia', 'nombre_dependencia')
        .populate('supervisor', CAMPOS_SUPERVISOR)
        .populate('atencion_apoyo.apoyo', 'nombre_completo')
        .populate('firmante_supervisor', 'nombre_completo')
        .populate('usuario', 'nombre_completo correo_institucional');

    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }

    const rol = req.usuario?.rol;
    const usuarioId = req.usuario?.id;

    if (rol === 'Contratista' && String(contrato.usuario?._id || contrato.usuario) !== String(usuarioId)) {
        throw new AppError('Acceso denegado. Este contrato no le pertenece.', 403);
    }
    // El Coordinador asignado o su apoyo de supervisión
    const puedeSupervisar = actuaComoSupervisor(req.usuario, contrato);

    // Un borrador (también el devuelto por el supervisor) solo lo ve su contratista
    exigirQueNoSeaBorrador(contrato, rol);

    if (rol === 'Supervisor' && !puedeSupervisar) {
        const conCasillero = await contratosConCasilleroDe(usuarioId, req.usuario?.dependencia_id, contrato._id);
        if (conCasillero.length === 0 && (await require('./firmasController').contratosSuplidos(req.usuario, contrato._id)).length === 0) {
            throw new AppError('Acceso denegado. No está asignado a este contrato.', 403);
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
        if (!tieneCasillero && (await require('./firmasController').contratosSuplidos(req.usuario, contrato._id)).length === 0) {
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

    // Casillas pendientes que este usuario puede firmar en nombre de un coordinador (como su apoyo)
    let casillasEnNombreDe = [];
    if (contrato.estado === 'Pendiente de Firmas' && ['ResponsableArea', 'Supervisor'].includes(rol)) {
        const { suplenciasEn } = require('./firmasController');
        const suplidos = await suplenciasEn(req.usuario, contrato);
        casillasEnNombreDe = trazabilidad
            .filter((t) => t.estado === 'Pendiente')
            .map((t) => {
                const areaId = String(t.area_id?._id || t.area_id);
                const firmantes = (t.firmantes_autorizados || []).map(String);
                const s = suplidos.find((x) => x.deps.includes(areaId) || firmantes.includes(x.id));
                return s ? { area_id: areaId, en_nombre_de: { _id: s.id, nombre_completo: s.nombre } } : null;
            })
            .filter(Boolean);
    }

    res.status(200).json({
        contrato: {
            ...contrato.toObject(),
            trazabilidad,
            firmas: trazabilidad,
            tiene_adjunto: tieneAdjunto,
            puede_supervisar: puedeSupervisar,
            como_apoyo_supervision: puedeSupervisar && !esSupervisorAsignado(req.usuario, contrato),
            casillas_en_nombre_de: casillasEnNombreDe,
            supervisor_no_disponible: ausenciaVigente(contrato.supervisor),
            atencion_apoyo: atencionApoyoPara(contrato, req.usuario?.rol)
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
        throw new AppError('Acceso denegado. Este contrato no le pertenece.', 403);
    }

    exigirEditableContratista(contrato);

    // El número de contrato lo asigna el sistema al crear la solicitud y no se modifica
    const { telefono, dependencia, objeto_contractual, fecha_inicio, fecha_fin } = req.body;
    const datosContrato = datosDelContrato(req.body);
    const cambiaSecop = datosContrato.numero_secop !== undefined && datosContrato.numero_secop !== contrato.numero_secop;
    if (cambiaSecop && datosContrato.numero_secop) {
        await exigirSecopLibre(datosContrato.numero_secop, usuarioId, contrato._id);
    }
    Object.assign(contrato, datosContrato);
    // Solo si el número cambia: una duplicada antigua que se edita sin cambiarlo no choca con su pareja
    if (cambiaSecop) contrato.secop_unico = datosContrato.numero_secop || undefined;
    if (telefono !== undefined) contrato.telefono = normalizarTelefono(telefono);
    if (dependencia !== undefined) {
        const dependenciaArea = await resolverDependencia(dependencia, contrato.dependencia);
        contrato.dependencia = dependenciaArea._id;
    }
    if (objeto_contractual !== undefined) contrato.objeto_contractual = objeto_contractual;
    if ((fecha_inicio !== undefined && !fecha_inicio) || (fecha_fin !== undefined && !fecha_fin)) {
        throw new AppError('La fecha de inicio y la de terminación son obligatorias.', 400);
    }
    const aDiaISO = (f) => (f ? new Date(f).toISOString().slice(0, 10) : null);
    const inicioAnterior = aDiaISO(contrato.fecha_inicio);
    if (fecha_inicio !== undefined) contrato.fecha_inicio = fecha_inicio || null;
    const finAnterior = aDiaISO(contrato.fecha_fin);
    if (fecha_fin !== undefined) contrato.fecha_fin = fecha_fin || null;
    const finNuevo = aDiaISO(contrato.fecha_fin);
    const inicioCambio = aDiaISO(contrato.fecha_inicio) !== inicioAnterior;

    // "No pasada" y la duración (15 días a 1 mes) solo se exigen si las fechas cambian:
    // un borrador creado antes de estas reglas se puede seguir corrigiendo en sus otros campos.
    validarFechasContrato({
        inicio: contrato.fecha_inicio,
        fin: contrato.fecha_fin,
        validarInicioFutura: inicioCambio,
        validarFinFutura: finNuevo !== finAnterior,
        validarDuracion: inicioCambio || finNuevo !== finAnterior
    });

    // Inventario (opcional): si llega, reemplaza la lista completa de bienes del contrato
    const bienesNuevos = req.body.bienes !== undefined ? normalizarBienes(req.body.bienes) : null;

    // Protección ante peticiones simultáneas (enviar o cancelar mientras se edita):
    // 1) se insertan los bienes nuevos sin tocar los anteriores (la solicitud nunca queda sin bienes);
    // 2) los datos se guardan solo si la solicitud sigue editable ($where se suma al filtro del save);
    // 3) se confirma que sigue editable y existe antes de quitar los bienes anteriores.
    // Si en el camino se envió o canceló, se deshace lo insertado y se responde 409.
    const filtroEditable = { _id: contrato._id, estado: { $in: ESTADOS_EDITABLES_CONTRATISTA } };
    let idsNuevos = [];
    const deshacer = async () => {
        if (idsNuevos.length) await BienEntregado.deleteMany({ _id: { $in: idsNuevos } }).catch(() => {});
    };
    const cambioDeEstado = () => new AppError('La solicitud cambió de estado (se envió o se canceló) mientras la editaba. Recargue la página.', 409);

    if (bienesNuevos) {
        const insertados = await BienEntregado.insertMany(bienesNuevos.map((b) => ({ ...b, contrato_id: contrato._id })));
        idsNuevos = insertados.map((b) => b._id);
    }
    contrato.$where = { estado: { $in: ESTADOS_EDITABLES_CONTRATISTA } };
    try {
        await contrato.save();
    } catch (error) {
        await deshacer();
        if (error.name === 'DocumentNotFoundError') throw cambioDeEstado();
        if (esChoqueSecop(error)) await responderChoqueSecop(datosContrato.numero_secop, usuarioId, contrato._id);
        throw error;
    }
    if (bienesNuevos) {
        if (!(await Contrato.exists(filtroEditable))) {
            await deshacer();
            throw cambioDeEstado();
        }
        await BienEntregado.deleteMany({ contrato_id: contrato._id, _id: { $nin: idsNuevos } });
        await registrar({
            usuario_id: usuarioId,
            accion: 'ACTUALIZAR_BIENES',
            entidad_afectada: 'bienes_entregados',
            detalles: { contrato_id: contrato._id, total: bienesNuevos.length }
        });
    }
    const bienes = await BienEntregado.find({ contrato_id: contrato._id });
    res.status(200).json({ mensaje: 'Contrato actualizado exitosamente.', contrato, bienes });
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
        throw new AppError('Acceso denegado. Este contrato no le pertenece.', 403);
    }
    exigirEditableContratista(contrato);
    exigirHorarioOficina();

    const revisores = await obtenerRevisores(contrato.supervisor);
    if (!revisores) {
        throw new AppError('La solicitud no tiene un supervisor activo asignado (ni un apoyo de supervisión). Solicite al administrador que le asigne otro supervisor.', 409);
    }
    const { supervisor, supervisorActivo, apoyo } = revisores;
    if ((await BienEntregado.countDocuments({ contrato_id: contrato._id })) === 0) {
        throw new AppError('Debe registrar al menos un bien en el inventario antes de enviar la solicitud.', 400);
    }
    // Formato GCCON-F-088, fila ALMACÉN E INVENTARIOS: "Generar reporte de miinventario.sena.edu.co
    // y anexar al formato, garantizando que no tiene elementos a su cargo".
    if (!(await AdjuntoContrato.exists({ contrato_id: contrato._id }))) {
        throw new AppError('Adjunte el certificado de inventario de Mi Inventario (miinventario.sena.edu.co) en PDF antes de enviar la solicitud.', 400);
    }
    // Un borrador puede guardarse incompleto, pero sin fechas no se envía (el PDF las necesita)
    if (!contrato.fecha_inicio || !contrato.fecha_fin) {
        throw new AppError('Indique la fecha de inicio y la de terminación del contrato antes de enviar la solicitud.', 400);
    }
    const finISO = new Date(contrato.fecha_fin).toISOString().slice(0, 10);
    if (finISO < hoyColombia()) {
        throw new AppError(`El plazo de la solicitud venció el ${aDMY(finISO)}. Actualice la fecha de inicio y la de terminación antes de enviarla.`, 400);
    }

    // Datos del contrato que el formulario exige y el formato GCCON-F-088 imprime: sin ellos el
    // supervisor revisaría un formato incompleto. Una solicitud antigua sin ellos se completa al editarla.
    const faltan = [
        !String(contrato.objeto_contractual || '').trim() && 'el objeto contractual',
        !String(contrato.numero_secop || '').trim() && 'el número del contrato en SECOP',
        !contrato.fecha_contrato && 'la fecha del contrato'
    ].filter(Boolean);
    if (faltan.length) {
        const lista = faltan.length === 1 ? faltan[0] : `${faltan.slice(0, -1).join(', ')} y ${faltan[faltan.length - 1]}`;
        throw new AppError(`Complete ${lista} antes de enviar la solicitud.`, 400);
    }
    // También al enviar: cubre las solicitudes duplicadas que se crearon antes de esta regla
    await exigirSecopLibre(contrato.numero_secop, contrato.usuario, contrato._id, { soloAnteriores: true });

    const estadoPrevio = contrato.estado;
    const enviado = await Contrato.findOneAndUpdate(
        { _id: contrato._id, estado: { $in: ESTADOS_EDITABLES_CONTRATISTA } },
        // Cada envío es una revisión nueva: un pedido anterior al apoyo ya no aplica
        { $set: { estado: 'EnProceso', atencion_apoyo: null, fecha_envio: new Date() } },
        { returnDocument: 'after' }
    );
    if (!enviado) {
        throw new AppError('La solicitud cambió de estado. Recargue e intente de nuevo.', 409);
    }
    // El coordinador marcó que no está disponible: su apoyo la atiende
    const ausencia = supervisorActivo && apoyo ? ausenciaVigente(supervisor) : null;

    // Coordinador desactivado: solo se avisa a su apoyo (abajo)
    const correo = !supervisorActivo ? { ok: false } : await enviarCorreo({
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
    if (apoyo?.correo_institucional) {
        const leToca = ausencia
            ? `${supervisor.nombre_completo} no está disponible hasta el ${aDMY(ausencia.hasta)}: como su apoyo de supervisión, atiéndala usted (apruébela con su firma o devuélvala).`
            : `Como apoyo de supervisión puede revisarla y aprobarla o devolverla.`;
        await enviarCorreo({
            to: apoyo.correo_institucional,
            subject: ausencia
                ? `Solicitud para atender (el coordinador no está disponible) - Contrato ${enviado.numero_contrato}`
                : `Solicitud de paz y salvo para revisar - Contrato ${enviado.numero_contrato}`,
            text: `${enviado.nombre_contratista} envió la solicitud del contrato ${enviado.numero_contrato} a ${supervisor.nombre_completo}. ${leToca}`,
            html: plantillaHtml({
                titulo: ausencia ? 'Le corresponde atender esta solicitud' : 'Tiene una solicitud por revisar',
                etiqueta: 'Apoyo de supervisión',
                cuerpo: ausencia
                    ? `Hola <strong>${escaparHtml(apoyo.nombre_completo)}</strong>,<br/><br/><strong>${escaparHtml(enviado.nombre_contratista)}</strong> envió su solicitud de paz y salvo a <strong>${escaparHtml(supervisor.nombre_completo)}</strong>, que <strong>no está disponible hasta el ${aDMY(ausencia.hasta)}</strong>. Como su apoyo de supervisión, <strong>atiéndala usted</strong>: revísela y apruébela con su firma, o devuélvala con observaciones.`
                    : `Hola <strong>${escaparHtml(apoyo.nombre_completo)}</strong>,<br/><br/><strong>${escaparHtml(enviado.nombre_contratista)}</strong> envió su solicitud de paz y salvo a <strong>${escaparHtml(supervisor.nombre_completo)}</strong>. Como su <strong>apoyo de supervisión</strong>, usted también puede revisarla y <strong>aprobarla con su firma</strong> o <strong>devolverla</strong> con observaciones.`,
                color: ausencia ? '#e65100' : undefined,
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
        mensaje: ausencia
            ? `Solicitud enviada. Su supervisor no está disponible hasta el ${aDMY(ausencia.hasta)}; la revisará su apoyo de supervisión, ${apoyo.nombre_completo}.`
            : 'Solicitud enviada a su supervisor para revisión.',
        contrato: enviado
    });
});

// El Coordinador le pide a su apoyo de supervisión que atienda una solicitud en revisión (no puede
// firmarla en ese momento). Al apoyo le llega un correo y la solicitud queda marcada, para que no la
// atiendan los dos. Pedirla otra vez actualiza la nota y reenvía el correo.
exports.pedirApoyo = asyncHandler(async (req, res) => {
    const contrato = await Contrato.findById(req.params.id);
    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }
    if (!esSupervisorAsignado(req.usuario, contrato)) {
        throw new AppError('Solo el coordinador asignado puede pedirle a su apoyo que atienda la solicitud.', 403);
    }
    // En revisión: el apoyo la revisa y aprueba o devuelve. En firmas de áreas: firma en su nombre
    // la casilla que el coordinador tenga pendiente (p. ej. la de entrega del carné).
    const enFirmas = contrato.estado === 'Pendiente de Firmas';
    if (contrato.estado !== 'EnProceso' && !enFirmas) {
        throw new AppError('Solo se le puede pedir al apoyo una solicitud en revisión del supervisor o en firmas de las áreas.', 409);
    }
    if (enFirmas) {
        const misDeps = await DependenciaArea.find({
            $or: [{ responsable_id: req.usuario.id }, { responsables_ids: req.usuario.id }]
        }).distinct('_id');
        const ids = [...misDeps.map(String), ...(req.usuario.dependencia_id ? [String(req.usuario.dependencia_id)] : [])];
        const tieneCasilla = await TrazabilidadFirma.exists({
            contrato_id: contrato._id,
            estado: 'Pendiente',
            $or: [{ area_id: { $in: ids } }, { firmantes_autorizados: req.usuario.id }]
        });
        if (!tieneCasilla) {
            throw new AppError('Usted no tiene casillas pendientes en esta solicitud: no hay nada que pedirle a su apoyo.', 409);
        }
    }
    const nota = String(req.body?.nota ?? '').trim();
    if (nota.length > 300) {
        throw new AppError('La nota admite hasta 300 caracteres.', 400);
    }
    const supervisor = await Usuario.findById(req.usuario.id).select('nombre_completo apoyo_supervision_id');
    const apoyo = supervisor?.apoyo_supervision_id
        ? await Usuario.findOne({ _id: supervisor.apoyo_supervision_id, activo: { $ne: false } })
            .select('nombre_completo correo_institucional')
        : null;
    if (!apoyo) {
        throw new AppError('No tiene un apoyo de supervisión activo. Elíjalo en Mi perfil.', 409);
    }

    const actualizado = await Contrato.findOneAndUpdate(
        { _id: contrato._id, estado: contrato.estado },
        { $set: { atencion_apoyo: { solicitada_por: supervisor._id, apoyo: apoyo._id, nota, fecha: new Date() } } },
        { returnDocument: 'after' }
    );
    if (!actualizado) {
        throw new AppError('La solicitud cambió de estado. Recargue e intente de nuevo.', 409);
    }

    const queHacer = enFirmas
        ? 'firme o rechace en su nombre la casilla que él tiene pendiente en esta solicitud (en Firmas).'
        : 'revísela y apruébela con su firma, o devuélvala con observaciones.';
    const correo = await enviarCorreo({
        to: apoyo.correo_institucional,
        subject: `${supervisor.nombre_completo} le pide atender una solicitud - Contrato ${actualizado.numero_contrato}`,
        text: `${supervisor.nombre_completo} no puede atender por ahora la solicitud del contrato ${actualizado.numero_contrato} (${actualizado.nombre_contratista}) y le pide que la atienda usted como su apoyo de supervisión: ${queHacer}${nota ? `\n\nNota: ${nota}` : ''}`,
        html: plantillaHtml({
            titulo: 'Le piden atender una solicitud',
            etiqueta: 'Apoyo de supervisión',
            color: '#e65100',
            cuerpo: `Hola <strong>${escaparHtml(apoyo.nombre_completo)}</strong>,<br/><br/><strong>${escaparHtml(supervisor.nombre_completo)}</strong> no puede atender por ahora esta solicitud de paz y salvo y le pide que la atienda usted como su <strong>apoyo de supervisión</strong>: ${escaparHtml(queHacer)}`,
            nota: nota ? { titulo: `Nota de ${supervisor.nombre_completo}`, texto: nota, color: '#e65100', fondo: '#fff3e0' } : undefined,
            detalles: [
                ['Contratista', actualizado.nombre_contratista],
                ['Contrato', actualizado.numero_contrato],
                ['Coordinador', supervisor.nombre_completo],
                ['Estado', enFirmas ? 'En firmas de las áreas' : 'En revisión']
            ],
            boton: { texto: 'Atender solicitud' }
        })
    });

    await registrar({
        usuario_id: req.usuario.id,
        accion: 'PEDIR_APOYO_SUPERVISION',
        entidad_afectada: 'contratos_gccon_f088',
        detalles: { contrato_id: actualizado._id, apoyo_id: apoyo._id, nota, correo_enviado: correo.ok }
    });

    res.status(200).json({
        mensaje: correo.ok
            ? `Le pidió a ${apoyo.nombre_completo} que atienda la solicitud. Se le envió un correo.`
            : `Le pidió a ${apoyo.nombre_completo} que atienda la solicitud (no se pudo enviar el correo; avísele por otro medio).`,
        atencion_apoyo: { ...actualizado.atencion_apoyo.toObject(), apoyo: { _id: apoyo._id, nombre_completo: apoyo.nombre_completo } }
    });
});

// El Coordinador retoma la solicitud que le había pedido a su apoyo: se le avisa para que no la atienda.
exports.retirarPedidoApoyo = asyncHandler(async (req, res) => {
    const contrato = await Contrato.findById(req.params.id).populate('atencion_apoyo.apoyo', 'nombre_completo correo_institucional');
    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }
    if (!esSupervisorAsignado(req.usuario, contrato)) {
        throw new AppError('Solo el coordinador asignado puede retomar la solicitud.', 403);
    }
    const apoyo = contrato.atencion_apoyo?.apoyo;
    if (!contrato.atencion_apoyo) {
        return res.status(200).json({ mensaje: 'La solicitud no estaba pedida a su apoyo.' });
    }
    await Contrato.updateOne({ _id: contrato._id }, { $set: { atencion_apoyo: null } });

    let correo = { ok: false };
    if (['EnProceso', 'Pendiente de Firmas'].includes(contrato.estado) && apoyo?.correo_institucional) {
        correo = await enviarCorreo({
            to: apoyo.correo_institucional,
            subject: `Ya no necesita atender la solicitud - Contrato ${contrato.numero_contrato}`,
            text: `${req.usuario.nombre_completo} retomó la solicitud del contrato ${contrato.numero_contrato} (${contrato.nombre_contratista}). Ya no necesita atenderla.`,
            html: plantillaHtml({
                titulo: 'El coordinador retomó la solicitud',
                etiqueta: 'Apoyo de supervisión',
                cuerpo: `Hola <strong>${escaparHtml(apoyo.nombre_completo)}</strong>,<br/><br/><strong>${escaparHtml(req.usuario.nombre_completo)}</strong> retomó esta solicitud de paz y salvo: <strong>ya no necesita atenderla</strong>.`,
                detalles: [
                    ['Contratista', contrato.nombre_contratista],
                    ['Contrato', contrato.numero_contrato]
                ]
            })
        });
    }

    await registrar({
        usuario_id: req.usuario.id,
        accion: 'RETIRAR_PEDIDO_APOYO',
        entidad_afectada: 'contratos_gccon_f088',
        detalles: { contrato_id: contrato._id, apoyo_id: apoyo?._id || null, correo_enviado: correo.ok }
    });

    res.status(200).json({ mensaje: 'Retomó la solicitud: ya no aparece como pedida a su apoyo.' });
});

// RF-002 esc.4: Cancelar (eliminar) un contrato en estado Borrador
exports.cancelarContrato = asyncHandler(async (req, res) => {
    const contrato = await Contrato.findById(req.params.id);
    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }

    const usuarioId = req.usuario?.id;
    if (String(contrato.usuario) !== String(usuarioId)) {
        throw new AppError('Acceso denegado. Este contrato no le pertenece.', 403);
    }

    if (contrato.estado !== 'Borrador') {
        throw new AppError('Solo se puede cancelar un contrato en estado Borrador.', 400);
    }

    // Borrado condicionado: si en el mismo instante se envió a revisión, no se borra nada
    const borrado = await Contrato.findOneAndDelete({ _id: contrato._id, usuario: contrato.usuario, estado: 'Borrador' });
    if (!borrado) {
        throw new AppError('La solicitud cambió de estado mientras se cancelaba. Recargue la página.', 409);
    }
    // Se borran después de la solicitud: una edición simultánea que insertó bienes los retira
    // ella misma al ver que la solicitud ya no existe
    await BienEntregado.deleteMany({ contrato_id: contrato._id });
    await AdjuntoContrato.deleteMany({ contrato_id: contrato._id });
    await TrazabilidadFirma.deleteMany({ contrato_id: contrato._id });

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
        throw new AppError('Acceso denegado. Este contrato no le pertenece.', 403);
    }

    exigirEditableContratista(contrato);

    // Primero, que el bien sea de esta solicitud: antes un id ajeno respondía «debe conservar al
    // menos un bien», como si se hubiera intentado borrar el último
    if (!mongoose.isValidObjectId(bienId) || !(await BienEntregado.exists({ _id: bienId, contrato_id: contrato._id }))) {
        throw new AppError('Bien no encontrado en este contrato.', 404);
    }
    const totalBienes = await BienEntregado.countDocuments({ contrato_id: contrato._id });
    if (totalBienes <= 1) {
        throw new AppError('El contrato debe conservar al menos un bien en el inventario.', 400);
    }

    const bien = await BienEntregado.findOneAndDelete({ _id: bienId, contrato_id: contrato._id });
    if (!bien) {
        throw new AppError('Bien no encontrado en este contrato.', 404);
    }
    // Comprobación posterior (borrados simultáneos o envío a revisión en el mismo instante):
    // si el inventario quedó vacío o la solicitud ya no es editable, el bien se restaura
    const sigueEditable = await Contrato.exists({ _id: contrato._id, estado: { $in: ESTADOS_EDITABLES_CONTRATISTA } });
    const quedan = await BienEntregado.countDocuments({ contrato_id: contrato._id });
    if (!sigueEditable || quedan === 0) {
        await BienEntregado.create(bien.toObject());
        throw sigueEditable
            ? new AppError('El contrato debe conservar al menos un bien en el inventario.', 400)
            : new AppError('La solicitud cambió de estado mientras se quitaba el bien. Recargue la página.', 409);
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
    if (!esDueno) exigirQueNoSeaBorrador(contrato, rol);

    const firmas = await TrazabilidadFirma.find({
        contrato_id: contrato._id,
        observacion_rechazo: { $ne: null }
    }).populate('area_id', 'nombre_dependencia');

    const observaciones_areas = firmas
        .filter(f => f.observacion_rechazo)
        .map(f => ({
            area: f.area_id?.nombre_dependencia || f.nombre_area || f.area_id,
            observacion: f.observacion_rechazo,
            estado: f.estado
        }));

    res.status(200).json({
        observaciones_supervisor: contrato.observaciones_supervisor || null,
        observaciones_areas
    });
});

// RF-15 / RF-16 (T9): guardar los datos del formato GCCON-F-088 que elige el contratista
exports.actualizarDatosFormato = asyncHandler(async (req, res) => {
    const contrato = await Contrato.findById(req.params.id);
    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }

    const usuarioId = req.usuario?.id;
    // Solo el contratista dueño llena los datos del formato; la supervisión, si algo está mal,
    // devuelve la solicitud con la observación para que él lo corrija.
    if (String(contrato.usuario) !== String(usuarioId) || req.usuario?.rol !== 'Contratista') {
        throw new AppError(
            'Solo el contratista puede modificar los datos del formato. Si hay algo que corregir, devuelva la solicitud con la observación.',
            403
        );
    }
    // Mientras la solicitud está en sus manos (Borrador o Rechazado)
    exigirEditableContratista(contrato);

    // Del formato, el contratista elige la clasificación, la ciudad, la dirección u oficina y la
    // causal. El nombre y la identificación salen de su cuenta (si están mal, los corrige el
    // supervisor o el administrador en la cuenta y la solicitud abierta se actualiza sola); la
    // regional, del trámite.
    const noEditables = Object.keys(req.body || {}).filter((campo) => !CAMPOS_FORMATO_EDITABLES.includes(campo));
    if (noEditables.length > 0) {
        throw new AppError(
            `Del formato solo puede modificar la clasificación de la información, la ciudad, la dirección u oficina y la causal de terminación (no: ${noEditables.map((c) => NOMBRES_CAMPOS_FORMATO[c] || c).join(', ')}). El nombre y la identificación salen de su cuenta: si están mal, pida a su supervisor o al administrador que los corrijan.`,
            400
        );
    }
    const { causal_terminacion, clasificacion, ciudad, direccion_oficina } = req.body;

    if (causal_terminacion !== undefined) contrato.causal_terminacion = causal_terminacion;
    if (clasificacion !== undefined) contrato.clasificacion = clasificacion;
    if (ciudad !== undefined) contrato.ciudad = ciudadValida(ciudad);
    if (direccion_oficina !== undefined) contrato.direccion_oficina = direccionOficinaValida(direccion_oficina);

    // La cédula de la cuenta (por si la solicitud se creó sin ella)
    const dueno = await Usuario.findById(usuarioId).select('documento');
    if (dueno?.documento) contrato.identificacion_contratista = dueno.documento;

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
    const firmas = await TrazabilidadFirma.find({ contrato_id: contrato._id }).select('+firma_imagen +firmas_adicionales.firma_imagen').populate('area_id', 'nombre_dependencia');
    // Filas del formato (dependencias y responsables), con el contrato sin poblar
    const { filas } = await obtenerPlantillaContrato(contrato);
    const contratoPopulado = await Contrato.findById(contrato._id)
        .populate('dependencia', 'nombre_dependencia')
        .populate('supervisor', 'nombre_completo')
        .populate('firmante_supervisor', 'nombre_completo');
    const pdf = await generarPdf({ contrato: contratoPopulado, bienes, firmas, filas });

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

// RF-06 / T13: subir el adjunto PDF (máx. 3 MB). En Vercel una petición no puede pasar de
// 4,5 MB y el PDF viaja en base64 (un tercio más grande): con 5 MB fallaba desde unos 3,2 MB.
const MAX_ADJUNTO_BYTES = 3 * 1024 * 1024; // 3 MB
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
        throw new AppError('El adjunto debe ser un PDF de máximo 3 MB.', 400);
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
    // Quien firma una casilla del contrato (responsable de área o coordinador que responde por una
    // dependencia), o el apoyo que la firma en nombre de un coordinador que no puede hacerlo
    if (!esSupervisor && ['ResponsableArea', 'Supervisor'].includes(rol)) {
        const idsDependencias = await obtenerIdsDependenciasVinculadas(usuarioId, req.usuario?.dependencia_id);
        esResponsableDelContrato = !!(await TrazabilidadFirma.exists({
            contrato_id: contrato._id,
            $or: [{ area_id: { $in: idsDependencias } }, { firmantes_autorizados: usuarioId }]
        })) || (await require('./firmasController').contratosSuplidos(req.usuario, contrato._id)).length > 0;
    }
    if (!esDueno && !esSupervisor && !esResponsableDelContrato && rol !== 'Administrador') {
        throw new AppError('Acceso denegado.', 403);
    }
    if (!esDueno) exigirQueNoSeaBorrador(contrato, rol);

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

// Ampliar el plazo (fecha de terminación) de un trámite en curso. Lo hace el Coordinador asignado,
// su apoyo de supervisión o el Administrador. El contratista lo hace él mismo en Borrador/Rechazado
// editando las fechas, así que aquí solo se aceptan los estados en curso.
exports.ampliarPlazo = asyncHandler(async (req, res) => {
    const contrato = await Contrato.findById(req.params.id);
    if (!contrato) {
        throw new AppError('Contrato no encontrado.', 404);
    }
    const esAdministrador = req.usuario?.rol === 'Administrador';
    if (!esAdministrador && !actuaComoSupervisor(req.usuario, contrato)) {
        throw new AppError('Acceso denegado. Solo el supervisor del contrato, su apoyo o el administrador pueden ampliar el plazo.', 403);
    }
    if (!ESTADOS_EN_CURSO.includes(contrato.estado)) {
        throw new AppError(
            ESTADOS_EDITABLES_CONTRATISTA.includes(contrato.estado)
                ? 'La solicitud está en manos del contratista: él actualiza las fechas al corregirla.'
                : `El plazo no se puede ampliar en estado "${contrato.estado}".`,
            409
        );
    }

    const nuevaFin = validarAmpliacionPlazo(req.body?.fecha_fin);
    const finAnterior = contrato.fecha_fin ? new Date(contrato.fecha_fin).toISOString().slice(0, 10) : null;
    if (finAnterior && nuevaFin <= finAnterior) {
        throw new AppError(`La nueva fecha debe ser posterior a la actual (${aDMY(finAnterior)}).`, 400);
    }
    // Motivo opcional de máximo 500 caracteres: antes uno más largo se cortaba sin avisar
    const motivo = req.body?.motivo;
    if (motivo !== undefined && motivo !== null && typeof motivo !== 'string') {
        throw new AppError('El motivo debe ser texto.', 400);
    }
    const observacion = typeof motivo === 'string' ? motivo.trim() : '';
    if (observacion.length > 500) {
        throw new AppError('El motivo no puede superar 500 caracteres.', 400);
    }

    const actualizado = await Contrato.findOneAndUpdate(
        { _id: contrato._id, estado: { $in: ESTADOS_EN_CURSO } },
        { $set: { fecha_fin: new Date(`${nuevaFin}T12:00:00Z`) } },
        { returnDocument: 'after' }
    );
    if (!actualizado) {
        throw new AppError('La solicitud cambió de estado. Recargue e intente de nuevo.', 409);
    }

    const quien = req.usuario.nombre_completo || req.usuario.nombre || 'El supervisor';
    const correo = await enviarCorreo({
        to: actualizado.correo_contratista,
        subject: `Plazo ampliado - Contrato ${actualizado.numero_contrato}`,
        text: `${quien} amplió el plazo de su paz y salvo hasta el ${aDMY(nuevaFin)}.${observacion ? ` Motivo: ${observacion}` : ''}`,
        html: plantillaHtml({
            titulo: 'Se amplió el plazo de su paz y salvo',
            etiqueta: 'Plazo ampliado',
            cuerpo: `Hola <strong>${escaparHtml(actualizado.nombre_contratista)}</strong>,<br/><br/><strong>${escaparHtml(quien)}</strong> amplió el plazo de su trámite de paz y salvo.${observacion ? `<br/><br/><strong>Motivo:</strong> ${escaparHtml(observacion)}` : ''}`,
            detalles: [
                ['Contrato', actualizado.numero_contrato],
                ['Plazo anterior', finAnterior ? aDMY(finAnterior) : '—'],
                ['Nuevo plazo', aDMY(nuevaFin)]
            ],
            boton: { texto: 'Ver mi solicitud' }
        })
    });

    await registrar({
        usuario_id: req.usuario.id,
        accion: 'AMPLIAR_PLAZO',
        entidad_afectada: 'contratos_gccon_f088',
        detalles: {
            contrato_id: actualizado._id,
            numero_contrato: actualizado.numero_contrato,
            fecha_fin_anterior: finAnterior,
            fecha_fin_nueva: nuevaFin,
            motivo: observacion || null,
            correo_enviado: correo.ok
        }
    });

    res.status(200).json({
        mensaje: `Plazo ampliado hasta el ${aDMY(nuevaFin)}.`,
        contrato: actualizado,
        correo_enviado: correo.ok
    });
});
