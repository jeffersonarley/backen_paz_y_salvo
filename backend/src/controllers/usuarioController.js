const mongoose = require('mongoose');
const Usuario = require('../models/Usuario');
const DependenciaArea = require('../models/DependenciaArea');
const Contrato = require('../models/Contrato');
const TrazabilidadFirma = require('../models/TrazabilidadFirma');
const { hashPassword } = require('../utils/password');
const normalizarRol = require('../utils/normalizarRol');
const { registrar } = require('../services/auditoriaService');
const { enviarCorreo, plantillaHtml, escaparHtml, urlSistema } = require('../services/emailService');
const { ROLES_CREABLES_POR_ROL } = require('../middlewares/authMiddleware');
const validarPassword = require('../utils/validarPassword');
const { validarDocumento, exigirDocumentoDelRol } = require('../utils/documento');
const { validarNombre, validarTelefonoOpcional, validarCargoOpcional } = require('../utils/validarUsuario');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');
const { ROLES_QUE_PUEDEN_APOYAR } = require('../utils/apoyoSupervision');
const { ESTADOS_ANTES_DE_APROBAR, ESTADOS_CERRADOS } = require('../utils/flujo');
const { hoyColombia } = require('../utils/reglasContrato');
const { TEMPLATAS } = require('../constants/plantillas');

// Solo estos roles pueden quedar como responsables de una dependencia (igual que en Dependencias):
// antes un contratista con dependencia_id quedaba como responsable de esa área
const ROLES_RESPONSABLE_DEPENDENCIA = ['ResponsableArea', 'Supervisor'];
const {
    validarDependenciasDelUsuario,
    sincronizarDependenciasDelUsuario,
    dependenciasPorUsuario
} = require('../services/dependenciasUsuario');

const usuarioIdActual = (req) => req.usuario?.id;

// Texto de aviso al deshabilitar a alguien que tiene solicitudes o firmas pendientes
async function avisoTrabajoPendiente(usuario) {
    const avisos = [];
    const sinFinalizar = { $nin: ['Finalizado'] };

    // Contratista: sin cuenta activa no puede corregir ni dar la firma final de su paz y salvo
    if (usuario.rol === 'Contratista') {
        const enTramite = await Contrato.countDocuments({ usuario: usuario._id, estado: { $nin: ['Finalizado', 'Borrador'] } });
        if (enTramite) {
            avisos.push(`Tiene ${enTramite} solicitud(es) en trámite: mientras esté inactivo no podrá corregirlas `
                + 'ni firmar su paz y salvo.');
        }
    }

    if (usuario.rol === 'Supervisor') {
        const pendientes = await Contrato.countDocuments({ supervisor: usuario._id, estado: sinFinalizar });
        if (pendientes) {
            let apoyoActivo = false;
            if (usuario.apoyo_supervision_id) {
                apoyoActivo = await Usuario.exists({ _id: usuario.apoyo_supervision_id, activo: { $ne: false } });
            }
            avisos.push(apoyoActivo
                ? `Tiene ${pendientes} solicitud(es) sin finalizar; su apoyo de supervisión podrá seguir atendiéndolas.`
                : `Tiene ${pendientes} solicitud(es) sin finalizar y no tiene un apoyo de supervisión activo. `
                    + 'Asigne otro supervisor a sus contratistas para que las solicitudes no queden detenidas.');
        }
    }

    if (['Supervisor', 'ResponsableArea'].includes(usuario.rol)) {
        // Firmas de dependencia en las que es el único firmante activo
        const casillas = await TrazabilidadFirma.find({
            estado: 'Pendiente',
            firmantes_autorizados: usuario._id
        }).select('firmantes_autorizados area_id');
        if (casillas.length) {
            const otros = [...new Set(casillas.flatMap((c) => c.firmantes_autorizados.map(String)))]
                .filter((id) => id !== String(usuario._id));
            const activos = new Set(
                (await Usuario.find({ _id: { $in: otros }, activo: { $ne: false } }).select('_id')).map((u) => String(u._id))
            );
            const solas = casillas.filter((c) => !c.firmantes_autorizados.some((id) => activos.has(String(id)))).length;
            if (solas) {
                avisos.push(`Tiene ${solas} firma(s) pendiente(s) sin otro firmante activo. `
                    + 'Asigne otro responsable a la dependencia para que pueda firmarlas.');
            }
        }

        // Apoyo de un coordinador ya desactivado: era quien atendía sus solicitudes
        const apoyados = await Usuario.find({ apoyo_supervision_id: usuario._id, activo: false }).select('_id nombre_completo');
        if (apoyados.length) {
            const detenidas = await Contrato.countDocuments({ supervisor: { $in: apoyados.map((a) => a._id) }, estado: sinFinalizar });
            if (detenidas) {
                avisos.push(`Es el apoyo de supervisión de ${apoyados.map((a) => a.nombre_completo).join(', ')} (inactivo) `
                    + `y atendía ${detenidas} solicitud(es) sin finalizar. Asigne otro supervisor a esos contratistas.`);
            }
        }

        // Suple a un coordinador que marcó un periodo de no disponible, o tiene solicitudes que le pidieron atender
        const ausentes = await Usuario.find({
            apoyo_supervision_id: usuario._id,
            activo: { $ne: false },
            'no_disponible.hasta': { $gte: hoyColombia() }
        }).select('nombre_completo');
        if (ausentes.length) {
            avisos.push(`Suple a ${ausentes.map((a) => a.nombre_completo).join(', ')}, que marcó un periodo de no disponible: `
                + 'mientras esté inactivo nadie atenderá esas solicitudes.');
        }
        const pedidas = await Contrato.countDocuments({
            'atencion_apoyo.apoyo': usuario._id,
            estado: { $in: ['EnProceso', 'Pendiente de Firmas'] }
        });
        if (pedidas) {
            avisos.push(`Le pidieron atender ${pedidas} solicitud(es) como apoyo de supervisión: su coordinador debe retomarlas.`);
        }
    }
    return avisos.length ? avisos.join(' ') : null;
}

// Apoyo de supervisión: debe existir, ser Responsable de Área u otro Coordinador y estar activo
async function validarApoyoSupervision(apoyoId, coordinadorId = null) {
    if (!mongoose.isValidObjectId(apoyoId)) {
        throw new AppError('El apoyo de supervisión indicado no es válido.', 400);
    }
    if (coordinadorId && String(apoyoId) === String(coordinadorId)) {
        throw new AppError('El apoyo de supervisión no puede ser el mismo coordinador.', 400);
    }
    const apoyo = await Usuario.findById(apoyoId);
    if (!apoyo) {
        throw new AppError('El apoyo de supervisión no existe.', 404);
    }
    if (!ROLES_QUE_PUEDEN_APOYAR.includes(apoyo.rol)) {
        throw new AppError('El apoyo de supervisión debe ser un Responsable de Área u otro Coordinador.', 400);
    }
    if (apoyo.activo === false) {
        throw new AppError('El apoyo de supervisión indicado está desactivado.', 400);
    }
    return apoyo._id;
}

// Supervisor que el Administrador asigna a un contratista: debe existir, tener rol Supervisor y estar activo
async function validarSupervisorAsignable(supervisorId) {
    if (!mongoose.isValidObjectId(supervisorId)) {
        throw new AppError('El supervisor indicado no es válido.', 400);
    }
    const supervisor = await Usuario.findById(supervisorId).select('rol activo');
    if (!supervisor || supervisor.rol !== 'Supervisor' || supervisor.activo === false) {
        throw new AppError('El supervisor indicado no existe o está desactivado.', 400);
    }
    return supervisor._id;
}

// El Supervisor es el Coordinador del contrato y siempre debe tener una dependencia propia:
// sin ella no puede figurar como responsable ni firmar su casilla (fila 14 del formato).
// Si no se le asignó ninguna, se le crea/asocia una dependencia de supervisión.
async function asegurarDependenciaPropia(usuario) {
    if (usuario.rol !== 'Supervisor' || usuario.dependencia_id) return usuario.dependencia_id;

    const nombreDependencia = `${usuario.nombre_completo} - Supervisión`;
    let dependencia = await DependenciaArea.findOne({ nombre_dependencia: nombreDependencia });
    if (!dependencia) {
        dependencia = await DependenciaArea.create({
            nombre_dependencia: nombreDependencia,
            activo: true,
            responsable_id: usuario._id,
            responsables_ids: [usuario._id],
        });
    } else {
        const ids = (dependencia.responsables_ids || []).map((id) => String(id));
        if (!ids.includes(String(usuario._id))) {
            ids.push(String(usuario._id));
            dependencia.responsables_ids = ids.map((id) => new mongoose.Types.ObjectId(id));
            if (!dependencia.responsable_id) dependencia.responsable_id = usuario._id;
            await dependencia.save();
        }
    }

    usuario.dependencia_id = dependencia._id;
    await usuario.save();
    return dependencia._id;
}

// Crear un usuario respetando la cadena jerárquica (RF-009, RF-011, RF-012)
exports.crearUsuario = asyncHandler(async (req, res) => {
    const {
        nombre_completo,
        correo_institucional,
        password,
        rol,
        dependencia_id,
        dependencias_ids,
        telefono,
        cargo,
        documento,
        apoyo_supervision_id
    } = req.body;

    if (!nombre_completo || !correo_institucional || !password || !rol) {
        throw new AppError('Faltan campos obligatorios: nombre_completo, correo_institucional, password, rol.', 400);
    }

    const nombreValido = validarNombre(nombre_completo);
    const correoNormalizado = String(correo_institucional).trim().toLowerCase();
    const telefonoValido = validarTelefonoOpcional(telefono);
    const cargoValido = validarCargoOpcional(cargo);

    const politica = validarPassword(password);
    if (!politica.valida) {
        throw new AppError(politica.mensaje, 400);
    }

    const usuarioExistente = await Usuario.findOne({ correo_institucional: correoNormalizado });
    if (usuarioExistente) {
        throw new AppError('El correo institucional ya está registrado.', 400);
    }

    // Documento (cédula) único e irrepetible. Opcional para no romper integraciones antiguas.
    const documentoNormalizado = documento !== undefined && documento !== null && String(documento).trim() !== ''
        ? validarDocumento(documento)
        : undefined;
    // Contratistas y responsables de área deben tener documento
    exigirDocumentoDelRol(rol, documentoNormalizado);
    if (documentoNormalizado && await Usuario.exists({ documento: documentoNormalizado })) {
        throw new AppError('Ya existe un usuario registrado con ese número de documento.', 400);
    }

    const password_hash = await hashPassword(password);

    const creadorId = usuarioIdActual(req);
    const supervisor_id = req.usuario.rol === 'Supervisor' ? creadorId : null;

    if (apoyo_supervision_id) {
        await validarApoyoSupervision(apoyo_supervision_id);
    }

    // Varias dependencias (supervisores y responsables): se validan antes de guardar; la primera
    // es la principal. Si llegan, reemplazan a dependencia_id.
    const dependenciasElegidas = dependencias_ids !== undefined
        ? await validarDependenciasDelUsuario(dependencias_ids, { rol: normalizarRol(rol) })
        : null;

    // La dependencia se valida ANTES de guardar: antes el usuario quedaba creado aunque se respondiera 404
    let dependencia = null;
    if (dependencia_id && !dependenciasElegidas) {
        if (!mongoose.isValidObjectId(dependencia_id)) {
            throw new AppError('La dependencia indicada no es válida.', 400);
        }
        dependencia = await DependenciaArea.findById(dependencia_id);
        if (!dependencia) {
            throw new AppError('La dependencia indicada no existe.', 404);
        }
    }

    const nuevoUsuario = new Usuario({
        nombre_completo: nombreValido,
        correo_institucional: correoNormalizado,
        password_hash,
        rol,
        dependencia_id: dependenciasElegidas ? dependenciasElegidas[0] : (dependencia_id || null),
        supervisor_id,
        apoyo_supervision_id: apoyo_supervision_id || null,
        telefono: telefonoValido,
        cargo: cargoValido,
        documento: documentoNormalizado
    });

    await nuevoUsuario.save();

    // Si se asignó una dependencia, el usuario queda como responsable de ella (solo los roles que
    // pueden serlo; para los demás es solo su dependencia de adscripción)
    if (dependencia && ROLES_RESPONSABLE_DEPENDENCIA.includes(nuevoUsuario.rol)) {
        const ids = (dependencia.responsables_ids || []).map((id) => String(id));
        if (!ids.includes(String(nuevoUsuario._id))) {
            dependencia.responsables_ids = [...dependencia.responsables_ids, nuevoUsuario._id];
            if (!dependencia.responsable_id) dependencia.responsable_id = nuevoUsuario._id;
            await dependencia.save();
        }
    }
    if (dependenciasElegidas) {
        await sincronizarDependenciasDelUsuario(nuevoUsuario._id, dependenciasElegidas);
    }

    // El Supervisor/Coordinador siempre queda con una dependencia propia
    if (nuevoUsuario.rol === 'Supervisor') {
        await asegurarDependenciaPropia(nuevoUsuario);
    }

    // Correo de bienvenida: cómo entrar, con la contraseña inicial asignada. Es temporal: el sistema
    // exige cambiarla en el primer ingreso.
    const creador = req.usuario?.nombre_completo || req.usuario?.nombre || 'su supervisor o el administrador';
    const nombreRol = { Contratista: 'Contratista', Supervisor: 'Supervisor', ResponsableArea: 'Responsable de Área', Administrador: 'Administrador' }[nuevoUsuario.rol] || nuevoUsuario.rol;
    const formasDeEntrar = nuevoUsuario.documento
        ? `su correo (${nuevoUsuario.correo_institucional}) o su número de documento`
        : `su correo (${nuevoUsuario.correo_institucional})`;
    const correoBienvenida = await enviarCorreo({
        to: nuevoUsuario.correo_institucional,
        subject: 'Bienvenido(a) al sistema de Paz y Salvo SENA',
        text: `Hola ${nuevoUsuario.nombre_completo},\n\nSe creó su cuenta en el sistema de Paz y Salvo (formato GCCON-F-088) con el rol ${nombreRol}.\n\nIngrese en ${urlSistema('/login')} con ${formasDeEntrar} y esta contraseña inicial, asignada por ${creador}:\n\n    ${password}\n\nEs temporal: al entrar por primera vez el sistema le pedirá cambiarla por una que solo usted conozca. No la comparta.`,
        html: plantillaHtml({
            titulo: `Bienvenido(a), ${escaparHtml(String(nuevoUsuario.nombre_completo).split(' ')[0])}`,
            etiqueta: 'Su cuenta está lista',
            cuerpo: `Se creó su cuenta en el sistema de <strong>Paz y Salvo</strong> (formato GCCON-F-088) con el rol <strong>${escaparHtml(nombreRol)}</strong>.<br/><br/>Ingrese con ${escaparHtml(formasDeEntrar)} y la <strong>contraseña inicial</strong> que le asignó ${escaparHtml(creador)} (abajo). Es temporal: al entrar por primera vez el sistema le pedirá cambiarla por una que solo usted conozca.`,
            nota: {
                titulo: 'Cuide su contraseña',
                texto: 'No la comparta con nadie. Si no le funciona, use «¿Olvidó su contraseña?» en la página de inicio de sesión para crear una nueva.',
                color: '#2b6b0e',
                fondo: '#eaf6e3'
            },
            detalles: [
                ['Nombre', nuevoUsuario.nombre_completo],
                ['Rol', nombreRol],
                ['Usuario', nuevoUsuario.correo_institucional],
                ['Contraseña inicial', password]
            ],
            boton: { texto: 'Ingresar al sistema', url: urlSistema('/login') }
        })
    });

    await registrar({
        usuario_id: creadorId,
        accion: 'CREAR_USUARIO',
        entidad_afectada: 'usuarios',
        detalles: { usuario_creado: nuevoUsuario._id, rol, correo_institucional, correo_bienvenida: correoBienvenida.ok }
    });

    res.status(201).json({
        mensaje: correoBienvenida.ok
            ? 'Usuario creado exitosamente. Se le envió un correo de bienvenida.'
            : 'Usuario creado exitosamente.',
        usuario: {
            id: nuevoUsuario._id,
            nombre_completo: nuevoUsuario.nombre_completo,
            correo_institucional: nuevoUsuario.correo_institucional,
            rol: nuevoUsuario.rol
        }
    });
});

// Consultar usuarios (Admin: todos; Supervisor: solo los que creó)
exports.obtenerUsuarios = asyncHandler(async (req, res) => {
    const filtro = {};

    // Comparación exacta con el rol normalizado (antes se armaba una regex con texto del usuario: ReDoS/inyección)
    if (typeof req.query.rol === 'string' && req.query.rol.trim()) {
        filtro.rol = normalizarRol(req.query.rol);
    }

    if (req.usuario.rol === 'Supervisor') {
        // El Supervisor sí puede ver el personal de la institución (Supervisores y
        // Responsables de área) porque debe asignarlos a las dependencias y a las
        // plantillas; los contratistas siguen siendo exclusivos de su jerarquía.
        if (filtro.rol === 'Contratista') {
            filtro.supervisor_id = usuarioIdActual(req);
        } else if (filtro.rol) {
            // sin filtro por supervisor_id
        } else {
            filtro.$or = [
                { rol: { $in: ['Supervisor', 'ResponsableArea'] } },
                { supervisor_id: usuarioIdActual(req) },
            ];
        }
    }

    const usuarios = await Usuario.find(filtro, '-password_hash -token_recuperacion -token_expiracion')
        .populate('dependencia_id', 'nombre_dependencia')
        .populate('apoyo_supervision_id', 'nombre_completo correo_institucional rol')
        .populate('supervisor_id', 'nombre_completo correo_institucional rol');

    // Contratistas: cuántas solicitudes tienen en revisión (con ellas no se les cambia el supervisor)
    const idsContratistas = usuarios.filter((u) => u.rol === 'Contratista').map((u) => u._id);
    const enRevision = new Map();
    if (idsContratistas.length) {
        const conteo = await Contrato.aggregate([
            { $match: { usuario: { $in: idsContratistas }, estado: 'EnProceso' } },
            { $group: { _id: '$usuario', total: { $sum: 1 } } }
        ]);
        conteo.forEach((c) => enRevision.set(String(c._id), c.total));
    }
    // Contratistas con historial (solicitudes o casillas de firma): no se pueden eliminar, así que la
    // vista no ofrece el botón. Misma regla que DELETE /usuarios/:id para este rol.
    const conHistorial = new Set();
    if (idsContratistas.length) {
        const [conContratos, conFirmas] = await Promise.all([
            Contrato.distinct('usuario', { usuario: { $in: idsContratistas } }),
            TrazabilidadFirma.distinct('usuario_id', { usuario_id: { $in: idsContratistas } })
        ]);
        [...conContratos, ...conFirmas].forEach((id) => conHistorial.add(String(id)));
    }
    // Supervisores y responsables: todas las dependencias por las que responden (principal primero)
    const dependencias = await dependenciasPorUsuario(usuarios);
    res.status(200).json(usuarios.map((u) => {
        if (u.rol === 'Contratista') {
            return {
                ...u.toObject(),
                solicitudes_en_revision: enRevision.get(String(u._id)) || 0,
                tiene_historial: conHistorial.has(String(u._id))
            };
        }
        const suyas = dependencias.get(String(u._id));
        return suyas?.length ? { ...u.toJSON(), dependencias: suyas } : u;
    }));
});

// Consultar un usuario específico
exports.obtenerUsuario = asyncHandler(async (req, res) => {
    // Con los nombres de su dependencia, su supervisor y su apoyo (la vista Perfil los muestra)
    const usuario = await Usuario.findById(req.params.id, '-password_hash -token_recuperacion -token_expiracion')
        .populate('dependencia_id', 'nombre_dependencia')
        .populate('supervisor_id', 'nombre_completo correo_institucional')
        .populate('apoyo_supervision_id', 'nombre_completo correo_institucional');
    if (!usuario) {
        throw new AppError('Usuario no encontrado.', 404);
    }

    const esPropio = String(usuario._id) === String(usuarioIdActual(req));
    const rolActual = req.usuario.rol;

    // Cada usuario puede ver su propio perfil; otros requieren Admin/Supervisor
    if (!esPropio && !['Administrador', 'Supervisor'].includes(rolActual)) {
        throw new AppError('Acceso denegado.', 403);
    }

    if (
        !esPropio &&
        rolActual === 'Supervisor' &&
        usuario.rol === 'Contratista' &&
        String(usuario.supervisor_id?._id || usuario.supervisor_id) !== String(usuarioIdActual(req))
    ) {
        throw new AppError('Acceso denegado. Este usuario no está a su cargo.', 403);
    }

    const dependencias = (await dependenciasPorUsuario([usuario])).get(String(usuario._id));
    res.status(200).json(dependencias?.length ? { ...usuario.toJSON(), dependencias } : usuario);
});

// Eliminar un usuario (solo Administrador)
exports.eliminarUsuario = asyncHandler(async (req, res) => {
    const usuario = await Usuario.findById(req.params.id);
    if (!usuario) {
        throw new AppError('Usuario no encontrado.', 404);
    }

    const actualId = usuarioIdActual(req);
    if (String(usuario._id) === String(actualId)) {
        throw new AppError('No puede eliminar su propia cuenta.', 400);
    }

    // Borrar una cuenta con historial rompe sus vínculos (firmas, solicitudes, dependencias a cargo,
    // apoyo de supervisión): en ese caso se desactiva (PATCH /usuarios/estado/:id), no se borra.
    const id = usuario._id;
    const [contratos, firmas, depsACargo, usuariosVinculados] = await Promise.all([
        Contrato.exists({ $or: [{ usuario: id }, { supervisor: id }, { firmante_supervisor: id }, { 'plantilla_firmantes.responsables': id }] }),
        TrazabilidadFirma.exists({ $or: [{ usuario_id: id }, { firmantes_autorizados: id }] }),
        DependenciaArea.find({ $or: [{ responsable_id: id }, { responsables_ids: id }] }).select('nombre_dependencia responsables_ids'),
        Usuario.exists({ $or: [{ supervisor_id: id }, { apoyo_supervision_id: id }] })
    ]);
    // Al crear un coordinador se le crea sola la dependencia «<nombre> - Supervisión». Si nadie más
    // la usa (otro responsable, casillas, solicitudes, plantillas o usuarios), no es historial: se
    // elimina con la cuenta. Antes un coordinador creado por error no se podía eliminar nunca.
    const dependenciasPropiasSinUso = [];
    let dependencias = false;
    for (const dep of depsACargo) {
        const automatica = dep.nombre_dependencia === `${usuario.nombre_completo} - Supervisión`
            && (dep.responsables_ids || []).every((r) => String(r) === String(id));
        const enUso = !automatica || (await Promise.all([
            TrazabilidadFirma.exists({ area_id: dep._id }),
            Contrato.exists({ $or: [{ dependencia: dep._id }, { 'plantilla_firmantes.dependencia_id': dep._id }] }),
            Usuario.exists({ _id: { $ne: id }, dependencia_id: dep._id })
        ])).some(Boolean);
        if (enUso) dependencias = true;
        else dependenciasPropiasSinUso.push(dep._id);
    }
    if (contratos || firmas || dependencias || usuariosVinculados) {
        const sugerencia = usuario.activo === false
            ? 'Ya está desactivado: así se queda, con su historial, y puede reactivarlo.'
            : 'Desactívelo: su historial se conserva y puede reactivarlo.';
        throw new AppError(`Este usuario tiene historial (solicitudes, firmas, dependencias a cargo o usuarios vinculados) y no se puede eliminar. ${sugerencia}`, 409);
    }

    // Dos clics a la vez: solo la petición que de verdad borra sigue (y deja un único registro).
    const borrado = await Usuario.findByIdAndDelete(id);
    if (!borrado) {
        throw new AppError('Usuario no encontrado.', 404);
    }
    if (dependenciasPropiasSinUso.length) {
        await DependenciaArea.deleteMany({ _id: { $in: dependenciasPropiasSinUso } });
    }

    await registrar({
        usuario_id: actualId,
        accion: 'ELIMINAR_USUARIO',
        entidad_afectada: 'usuarios',
        detalles: {
            usuario_eliminado: id,
            correo: usuario.correo_institucional,
            nombre: usuario.nombre_completo,
            rol: usuario.rol,
            ...(dependenciasPropiasSinUso.length ? { dependencias_eliminadas: dependenciasPropiasSinUso } : {})
        }
    });

    res.status(200).json({ mensaje: 'Usuario eliminado exitosamente.' });
});

// Un cambio de rol no puede dejar trabajo huérfano: solicitudes del contratista sin terminar,
// contratistas o solicitudes en curso del coordinador, coordinadores que lo tienen de apoyo, o
// casillas de firma que solo él puede firmar.
async function validarCambioDeRol(usuario, rolNuevo) {
    const id = usuario._id;
    const plural = (n, uno, varios) => (n === 1 ? uno : `${n} ${varios}`);
    if (usuario.rol === 'Contratista') {
        const abiertas = await Contrato.countDocuments({ usuario: id, estado: { $ne: 'Finalizado' } });
        if (abiertas) {
            throw new AppError(`No se puede cambiar el rol: tiene ${plural(abiertas, 'una solicitud', 'solicitudes')} sin finalizar.`, 409);
        }
    }
    if (usuario.rol === 'Supervisor') {
        const [contratistas, enCurso] = await Promise.all([
            Usuario.countDocuments({ rol: 'Contratista', supervisor_id: id, activo: { $ne: false } }),
            Contrato.countDocuments({ supervisor: id, estado: { $in: ['Borrador', 'EnProceso', 'Rechazado'] } })
        ]);
        if (contratistas || enCurso) {
            throw new AppError(
                `No se puede cambiar el rol: ${contratistas ? `supervisa ${plural(contratistas, 'un contratista activo', 'contratistas activos')}` : ''}` +
                `${contratistas && enCurso ? ' y ' : ''}${enCurso ? `tiene ${plural(enCurso, 'una solicitud', 'solicitudes')} por revisar` : ''}. ` +
                'Asigne primero otro supervisor a sus contratistas.',
                409
            );
        }
    }
    if (!ROLES_QUE_PUEDEN_APOYAR.includes(rolNuevo)) {
        const apoyados = await Usuario.find({ apoyo_supervision_id: id }).select('nombre_completo');
        if (apoyados.length) {
            throw new AppError(
                `No se puede cambiar el rol: es el apoyo de supervisión de ${apoyados.map((a) => a.nombre_completo).join(', ')}. ` +
                'Asígnele primero otro apoyo.',
                409
            );
        }
    }
    if (['Supervisor', 'ResponsableArea'].includes(usuario.rol) && !['Supervisor', 'ResponsableArea'].includes(rolNuevo)) {
        const pendientes = await TrazabilidadFirma.countDocuments({ estado: 'Pendiente', firmantes_autorizados: id });
        if (pendientes) {
            throw new AppError(`No se puede cambiar el rol: tiene ${plural(pendientes, 'una firma pendiente', 'firmas pendientes')} en solicitudes en curso.`, 409);
        }
    }
}

// Actualizar datos de un usuario (RF-009)
exports.actualizarUsuario = asyncHandler(async (req, res) => {
    const usuario = await Usuario.findById(req.params.id);
    if (!usuario) {
        throw new AppError('Usuario no encontrado.', 404);
    }

    const esPropio = String(usuario._id) === String(usuarioIdActual(req));
    const esSuyo = String(usuario.supervisor_id) === String(usuarioIdActual(req));
    // El Supervisor gestiona los usuarios que creó y, además, a todos los Responsables de Área
    // (los asigna a dependencias y plantillas). En los que creó otro no cambia el rol, el correo
    // ni la contraseña: con el correo se recupera la cuenta y con la contraseña se entra en ella.
    const responsableAjeno = req.usuario.rol === 'Supervisor' && !esPropio && !esSuyo && usuario.rol === 'ResponsableArea';
    if (req.usuario.rol === 'Supervisor' && !esPropio && !esSuyo && !responsableAjeno) {
        throw new AppError('Acceso denegado. Este usuario no está a su cargo.', 403);
    }

    const {
        nombre_completo,
        telefono,
        cargo,
        documento,
        correo_institucional,
        password,
        dependencia_id,
        dependencias_ids,
        rol,
        apoyo_supervision_id,
        plantilla_predeterminada,
        supervisor_id: supervisorSolicitado
    } = req.body;

    // Quien se edita a sí mismo (el coordinador ajusta su plantilla) no cambia los datos con los que
    // firma: nombre, correo, documento y dependencias los corrige el administrador (así lo dice Perfil)
    if (esPropio && req.usuario.rol !== 'Administrador') {
        const propios = [];
        if (nombre_completo !== undefined && nombre_completo !== usuario.nombre_completo) propios.push('el nombre');
        if (correo_institucional !== undefined
            && (typeof correo_institucional !== 'string' || correo_institucional.trim().toLowerCase() !== usuario.correo_institucional)) propios.push('el correo');
        if (documento !== undefined && String(documento ?? '').trim() !== String(usuario.documento ?? '')) propios.push('el documento');
        if (dependencias_ids !== undefined || (dependencia_id !== undefined && String(dependencia_id || '') !== String(usuario.dependencia_id || ''))) propios.push('las dependencias');
        if (propios.length) {
            throw new AppError(`No puede cambiar ${propios.join(', ')} de su propia cuenta: pídaselo al administrador.`, 403);
        }
    }

    if (responsableAjeno) {
        const correoNuevo = typeof correo_institucional === 'string' ? correo_institucional.trim().toLowerCase() : correo_institucional;
        const cambia = [];
        if (rol !== undefined && rol !== usuario.rol) cambia.push('el rol');
        if (correoNuevo !== undefined && correoNuevo !== usuario.correo_institucional) cambia.push('el correo');
        if (typeof password === 'string' && password.length > 0) cambia.push('la contraseña');
        if (cambia.length) {
            throw new AppError(
                `No puede cambiar ${cambia.join(', ')} de un responsable que no creó: lo hace quien lo creó o el administrador.`,
                403
            );
        }
    }

    // Cambio de rol (RF-009 esc.2): re-validar con la jerarquía
    let cambioDeRol = false;
    if (rol !== undefined && rol !== usuario.rol) {
        if (String(usuario._id) === String(usuarioIdActual(req))) {
            throw new AppError('No puede cambiar su propio rol.', 400);
        }
        const permitidos = ROLES_CREABLES_POR_ROL[req.usuario.rol] || [];
        if (!permitidos.includes(rol)) {
            throw new AppError(`Tu rol (${req.usuario.rol}) no puede asignar el rol ${rol}.`, 403);
        }
        await validarCambioDeRol(usuario, rol);
        usuario.rol = rol;
        cambioDeRol = true;
    }

    if (supervisorSolicitado && req.usuario.rol === 'Administrador' && usuario.rol === 'Contratista'
        && String(supervisorSolicitado) !== String(usuario.supervisor_id || '')) {
        // Con solicitudes en revisión no se cambia: las debe resolver (aprobar o devolver) quien
        // las está revisando. Solo si ni el coordinador actual ni su apoyo están activos (nadie
        // podría resolverlas) se permite, y pasan al nuevo supervisor.
        const enRevision = await Contrato.countDocuments({ usuario: usuario._id, estado: 'EnProceso' });
        if (enRevision && usuario.supervisor_id) {
            const actual = await Usuario.findById(usuario.supervisor_id).select('activo apoyo_supervision_id');
            const apoyoActivo = actual?.apoyo_supervision_id
                ? await Usuario.exists({ _id: actual.apoyo_supervision_id, activo: { $ne: false } })
                : null;
            if ((actual && actual.activo !== false) || apoyoActivo) {
                throw new AppError(
                    `No se puede cambiar el supervisor: el contratista tiene ${enRevision === 1 ? 'una solicitud' : `${enRevision} solicitudes`} en revisión. ` +
                    'Espere a que su supervisor actual (o su apoyo de supervisión) la apruebe o la devuelva.',
                    409
                );
            }
        }
    }

    // El nombre y la cédula del contratista también van en sus solicitudes abiertas (ver más abajo)
    let cambioIdentidad = false;
    if (nombre_completo !== undefined && nombre_completo !== usuario.nombre_completo) {
        usuario.nombre_completo = validarNombre(nombre_completo);
        cambioIdentidad = true;
    }
    if (telefono !== undefined && String(telefono ?? '').trim() !== String(usuario.telefono ?? '')) {
        usuario.telefono = validarTelefonoOpcional(telefono);
    }
    if (cargo !== undefined) usuario.cargo = validarCargoOpcional(cargo);
    let dependenciaALiberar = null;
    // Correo: formato válido y sin duplicados (antes el formulario lo mostraba editable pero se ignoraba)
    if (correo_institucional !== undefined && correo_institucional !== usuario.correo_institucional) {
        const correo = typeof correo_institucional === 'string' ? correo_institucional.trim().toLowerCase() : '';
        // El formato completo (isEmail, igual que al crear) se revisa en la ruta; esto cubre llamadas directas
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) {
            throw new AppError('Correo institucional inválido.', 400);
        }
        if (await Usuario.exists({ correo_institucional: correo, _id: { $ne: usuario._id } })) {
            throw new AppError('El correo institucional ya está registrado.', 400);
        }
        usuario.correo_institucional = correo;
    }

    // Nueva contraseña asignada por el Administrador o el Supervisor del usuario: misma política que al
    // crear y se exige cambiarla al ingresar. La propia se cambia en /auth/cambiar-password (pide la actual).
    if (typeof password === 'string' && password.length > 0) {
        if (esPropio) {
            throw new AppError('Para cambiar su propia contraseña use la opción "Cambiar contraseña".', 400);
        }
        const politica = validarPassword(password);
        if (!politica.valida) {
            throw new AppError(politica.mensaje, 400);
        }
        usuario.password_hash = await hashPassword(password);
        usuario.password_changed_at = null;
    }

    if (documento !== undefined) {
        if (documento === null || String(documento).trim() === '') {
            exigirDocumentoDelRol(usuario.rol, null);
            if (usuario.documento) cambioIdentidad = true;
            usuario.documento = undefined; // sin documento: campo ausente (no choca con el índice único)
        } else {
            const nuevoDocumento = validarDocumento(documento, usuario.documento);
            if (nuevoDocumento !== usuario.documento
                && await Usuario.exists({ documento: nuevoDocumento, _id: { $ne: usuario._id } })) {
                throw new AppError('Ya existe un usuario registrado con ese número de documento.', 400);
            }
            if (nuevoDocumento !== usuario.documento) cambioIdentidad = true;
            usuario.documento = nuevoDocumento;
        }
    }
    // Varias dependencias (supervisores y responsables): la primera es la principal. Se aplican
    // después de guardar; si llegan, reemplazan a dependencia_id.
    let dependenciasElegidas = null;
    if (dependencias_ids !== undefined) {
        dependenciasElegidas = await validarDependenciasDelUsuario(dependencias_ids, { rol: usuario.rol, usuarioId: usuario._id });
        usuario.dependencia_id = dependenciasElegidas[0];
    }
    if (dependencia_id !== undefined && !dependenciasElegidas) {
        // Debe ser un id (antes un objeto {label, value} del formulario llegaba tal cual)
        if (dependencia_id && (typeof dependencia_id !== 'string' || !mongoose.isValidObjectId(dependencia_id))) {
            throw new AppError('La dependencia indicada no es válida.', 400);
        }
        const anterior = usuario.dependencia_id ? String(usuario.dependencia_id) : null;
        const nueva = dependencia_id ? String(dependencia_id) : null;
        const dependencia = nueva ? await DependenciaArea.findById(nueva) : null;
        if (nueva && !dependencia) {
            throw new AppError('La dependencia indicada no existe.', 404);
        }
        // Al cambiar de dependencia deja de ser responsable de la anterior (tras guardar)
        if (anterior && anterior !== nueva) dependenciaALiberar = anterior;
        usuario.dependencia_id = nueva;
        // Al asignar una dependencia al responsable, se agrega a la lista de responsables
        if (dependencia && ROLES_RESPONSABLE_DEPENDENCIA.includes(usuario.rol)) {
            const ids = (dependencia.responsables_ids || []).map((id) => String(id));
            if (!ids.includes(String(usuario._id))) {
                dependencia.responsables_ids = [...dependencia.responsables_ids, usuario._id];
                if (!dependencia.responsable_id) dependencia.responsable_id = usuario._id;
                await dependencia.save();
            }
        }
    }

    // Asignación de apoyo de supervisión (persona que apoya al coordinador)
    let apoyoAnterior = null;
    if (apoyo_supervision_id !== undefined) {
        const apoyoId = apoyo_supervision_id || null;
        if (String(apoyoId || '') !== String(usuario.apoyo_supervision_id || '')) {
            if (apoyoId) {
                await validarApoyoSupervision(apoyoId, usuario._id);
            } else if (usuario.no_disponible?.hasta && usuario.no_disponible.hasta >= hoyColombia()) {
                // Sin apoyo nadie atendería sus solicitudes durante el periodo de no disponible
                throw new AppError('El coordinador tiene un periodo de no disponible marcado: no puede quedarse sin apoyo de supervisión.', 409);
            }
            apoyoAnterior = usuario.apoyo_supervision_id || null;
            usuario.apoyo_supervision_id = apoyoId;
        }
    }

    if (plantilla_predeterminada !== undefined) {
        // Debe ser una plantilla que exista: con un valor inventado las solicitudes nuevas de sus
        // contratistas quedaban con una plantilla desconocida
        const tipo = String(plantilla_predeterminada || '').trim().toUpperCase();
        if (!TEMPLATAS[tipo]) {
            throw new AppError('La plantilla indicada no existe.', 400);
        }
        usuario.plantilla_predeterminada = tipo;
    }

    // Solo el Administrador cambia el supervisor de un contratista. Sus solicitudes que el supervisor
    // aún no ha firmado (Borrador, En revisión, Rechazado) pasan al nuevo: si el anterior salió, nadie
    // más podría revisarlas. Las que ya firmó conservan a quien firmó (así lo muestra el PDF).
    let supervisorAnterior = null;
    if (supervisorSolicitado !== undefined && req.usuario.rol === 'Administrador' && usuario.rol === 'Contratista') {
        if (!supervisorSolicitado) {
            throw new AppError('El contratista debe tener un supervisor asignado.', 400);
        }
        // Si no cambia, no se valida: así se pueden editar otros datos aunque su supervisor
        // actual esté desactivado (el formulario lo reenvía tal cual)
        if (String(supervisorSolicitado) !== String(usuario.supervisor_id || '')) {
            const nuevoSupervisor = await validarSupervisorAsignable(supervisorSolicitado);
            supervisorAnterior = usuario.supervisor_id || null;
            usuario.supervisor_id = nuevoSupervisor;
        }
    }

    // Pasar a contratista o responsable exige que la cuenta tenga documento (las cuentas antiguas
    // sin documento se pueden seguir editando; el formulario pide completarlo)
    if (cambioDeRol) exigirDocumentoDelRol(usuario.rol, usuario.documento);

    await usuario.save();

    // El nombre y la cédula del formato salen de la cuenta del contratista: si se corrigen en la
    // cuenta, sus solicitudes aún no finalizadas se actualizan (el PDF emitido no cambia).
    if (cambioIdentidad && usuario.rol === 'Contratista') {
        await Contrato.updateMany(
            { usuario: usuario._id, estado: { $nin: ESTADOS_CERRADOS } },
            { $set: { identificacion_contratista: usuario.documento || null, nombre_contratista: usuario.nombre_completo } }
        );
    }

    // Lo que el coordinador le había pedido al apoyo anterior ya no le corresponde
    if (apoyoAnterior) {
        await Contrato.updateMany(
            { supervisor: usuario._id, 'atencion_apoyo.apoyo': apoyoAnterior },
            { $set: { atencion_apoyo: null } }
        );
    }

    let solicitudesReasignadas = 0;
    if (supervisorAnterior !== null) {
        const resultado = await Contrato.updateMany(
            { usuario: usuario._id, estado: { $in: ESTADOS_ANTES_DE_APROBAR }, supervisor: { $ne: usuario.supervisor_id } },
            { $set: { supervisor: usuario.supervisor_id, atencion_apoyo: null } }
        );
        solicitudesReasignadas = resultado.modifiedCount || 0;
        if (solicitudesReasignadas) {
            await registrar({
                usuario_id: usuarioIdActual(req),
                accion: 'REASIGNAR_SOLICITUDES',
                entidad_afectada: 'contratos_gccon_f088',
                detalles: {
                    contratista: usuario._id,
                    supervisor_anterior: supervisorAnterior,
                    supervisor_nuevo: usuario.supervisor_id,
                    total: solicitudesReasignadas
                }
            });
        }
    }

    // Con un rol que no puede ser responsable, deja de serlo en todas las dependencias (las firmas
    // pendientes ya se revisaron en validarCambioDeRol)
    if (cambioDeRol && !ROLES_RESPONSABLE_DEPENDENCIA.includes(usuario.rol)) {
        await DependenciaArea.updateMany({ responsables_ids: usuario._id }, { $pull: { responsables_ids: usuario._id } });
        // El responsable principal pasa al siguiente de la lista (o queda vacío si no hay otro)
        await DependenciaArea.updateMany(
            { responsable_id: usuario._id },
            [{ $set: { responsable_id: { $ifNull: [{ $arrayElemAt: ['$responsables_ids', 0] }, null] } } }],
            { updatePipeline: true }
        );
    }
    if (dependenciaALiberar) {
        await DependenciaArea.updateOne({ _id: dependenciaALiberar }, { $pull: { responsables_ids: usuario._id } });
        await DependenciaArea.updateOne(
            { _id: dependenciaALiberar, responsable_id: usuario._id },
            { $set: { responsable_id: null } }
        );
    }
    const avisoDependencias = dependenciasElegidas
        ? await sincronizarDependenciasDelUsuario(usuario._id, dependenciasElegidas)
        : undefined;

    // Si es Supervisor y se quedó sin dependencia, se le asigna una propia
    if (usuario.rol === 'Supervisor') {
        await asegurarDependenciaPropia(usuario);
    }

    await registrar({
        usuario_id: usuarioIdActual(req),
        accion: 'ACTUALIZAR_USUARIO',
        entidad_afectada: 'usuarios',
        detalles: { usuario_modificado: usuario._id, ...(dependenciasElegidas ? { dependencias: dependenciasElegidas } : {}) }
    });

    res.status(200).json({
        mensaje: solicitudesReasignadas
            ? `Usuario actualizado exitosamente. ${solicitudesReasignadas === 1 ? 'Su solicitud en curso pasó' : `Sus ${solicitudesReasignadas} solicitudes en curso pasaron`} al nuevo supervisor.`
            : 'Usuario actualizado exitosamente.',
        usuario,
        solicitudes_reasignadas: solicitudesReasignadas,
        ...(avisoDependencias ? { aviso: avisoDependencias } : {})
    });
});

// Flujo 7: Habilitar/deshabilitar cuenta en tiempo real (Admin; Supervisor sobre sus propios usuarios)
exports.cambiarEstadoUsuario = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { activo } = req.body;

    // Debe ser booleano: antes el texto "false" se tomaba como verdadero y activaba la cuenta
    if (typeof activo !== 'boolean') {
        throw new AppError('Debe indicar el campo "activo" (true/false).', 400);
    }

    const usuario = await Usuario.findById(id);
    if (!usuario) {
        throw new AppError('Usuario no encontrado.', 404);
    }

    if (String(usuario._id) === String(usuarioIdActual(req))) {
        throw new AppError('No puede desactivar su propia cuenta.', 400);
    }

    // El Supervisor gestiona los contratistas que creó y a todos los Responsables de Área
    if (req.usuario.rol === 'Supervisor') {
        const esSuyo = String(usuario.supervisor_id) === String(usuarioIdActual(req));
        const permitido = usuario.rol === 'ResponsableArea' || (esSuyo && usuario.rol === 'Contratista');
        if (!permitido) {
            throw new AppError('Acceso denegado. Este usuario no está a su cargo.', 403);
        }
    }

    // Quien suple a un coordinador con un periodo de no disponible (vigente o programado) no se
    // desactiva: el coordinador quedaría sin nadie que atienda sus solicitudes en esas fechas.
    if (!activo && usuario.activo !== false) {
        const suplidos = await Usuario.find({
            apoyo_supervision_id: usuario._id,
            activo: { $ne: false },
            'no_disponible.hasta': { $gte: hoyColombia() }
        }).select('nombre_completo');
        if (suplidos.length) {
            throw new AppError(
                `No se puede desactivar: es el apoyo de supervisión de ${suplidos.map((s) => s.nombre_completo).join(', ')}, `
                + 'que marcó un periodo de no disponible. Primero el coordinador debe elegir otro apoyo o terminar ese periodo.',
                409
            );
        }
    }

    usuario.activo = !!activo;
    await usuario.save();

    // Al deshabilitar se avisa del trabajo que queda pendiente de esa persona
    // (es informativo: si falla, el cambio de estado ya quedó hecho)
    const aviso = activo ? null : await avisoTrabajoPendiente(usuario).catch(() => null);

    await registrar({
        usuario_id: usuarioIdActual(req),
        accion: activo ? 'ACTIVAR_USUARIO' : 'DESACTIVAR_USUARIO',
        entidad_afectada: 'usuarios',
        detalles: { usuario_afectado: usuario._id }
    });

    res.status(200).json({
        mensaje: `Usuario ${activo ? 'habilitado' : 'deshabilitado'} exitosamente.`,
        usuario: { id: usuario._id, correo_institucional: usuario.correo_institucional, activo: usuario.activo },
        ...(aviso ? { aviso } : {})
    });
});

// ---------------------------------------------------------------------------
// El coordinador (Supervisor) elige su propio apoyo de supervisión desde Mi perfil
// ---------------------------------------------------------------------------

// Quiénes pueden ser su apoyo: Responsables de Área y otros coordinadores activos
exports.candidatosApoyo = asyncHandler(async (req, res) => {
    const candidatos = await Usuario.find({
        _id: { $ne: usuarioIdActual(req) },
        rol: { $in: ROLES_QUE_PUEDEN_APOYAR },
        activo: { $ne: false }
    })
        .select('nombre_completo correo_institucional rol dependencia_id')
        .populate('dependencia_id', 'nombre_dependencia')
        .sort({ nombre_completo: 1 });
    res.status(200).json(candidatos.map((c) => ({
        _id: c._id,
        nombre_completo: c.nombre_completo,
        correo_institucional: c.correo_institucional,
        rol: c.rol,
        dependencia: c.dependencia_id?.nombre_dependencia || ''
    })));
});

// Personas que pueden firmar una fila de la plantilla (Responsables de Área y Supervisores activos),
// con lo justo para elegirlas: nombre, correo institucional y rol. La consultan el administrador, los
// supervisores y el apoyo de supervisión de un coordinador, que también ajusta plantillas (este no
// tiene acceso a la lista de usuarios).
const ROLES_FIRMANTES = ['ResponsableArea', 'Supervisor'];
exports.firmantesPlantilla = asyncHandler(async (req, res) => {
    const rol = req.usuario?.rol;
    const esApoyo = (req.usuario?.coordinadores_apoyados || []).length > 0;
    if (rol !== 'Administrador' && rol !== 'Supervisor' && !esApoyo) {
        throw new AppError('Solo el supervisor, su apoyo de supervisión o el administrador consultan los firmantes.', 403);
    }
    let roles = ROLES_FIRMANTES;
    if (typeof req.query.rol === 'string' && req.query.rol.trim()) {
        const pedido = normalizarRol(req.query.rol);
        if (!ROLES_FIRMANTES.includes(pedido)) {
            throw new AppError('Rol inválido: use ResponsableArea o Supervisor.', 400);
        }
        roles = [pedido];
    }
    const firmantes = await Usuario.find({ rol: { $in: roles }, activo: { $ne: false } })
        .select('nombre_completo correo_institucional rol')
        .sort({ nombre_completo: 1 })
        .lean();
    res.status(200).json(firmantes.map((u) => ({
        _id: u._id,
        nombre_completo: u.nombre_completo,
        correo_institucional: u.correo_institucional,
        rol: u.rol
    })));
});

// Elige (o quita, con apoyo_id null) su apoyo. Se avisa por correo al nuevo y al anterior; los
// pedidos que tenía hechos al anterior dejan de aplicar.
exports.elegirApoyo = asyncHandler(async (req, res) => {
    const coordinador = await Usuario.findById(usuarioIdActual(req));
    if (!coordinador) {
        throw new AppError('Usuario no encontrado.', 404);
    }
    const apoyoId = req.body?.apoyo_id || null;
    const anteriorId = coordinador.apoyo_supervision_id ? String(coordinador.apoyo_supervision_id) : null;
    if (String(apoyoId || '') === String(anteriorId || '')) {
        return res.status(200).json({ mensaje: 'Su apoyo de supervisión no cambió.' });
    }

    let nuevo = null;
    if (apoyoId) {
        await validarApoyoSupervision(apoyoId, coordinador._id);
        nuevo = await Usuario.findById(apoyoId).select('nombre_completo correo_institucional rol no_disponible');
        // Si el coordinador está en un periodo de no disponible, el nuevo apoyo debe estar en esas fechas
        const mio = coordinador.no_disponible;
        const suyo = nuevo?.no_disponible;
        const hoy = hoyColombia();
        if (mio?.hasta && mio.hasta >= hoy && suyo?.hasta && suyo.hasta >= hoy
            && suyo.desde <= mio.hasta && suyo.hasta >= mio.desde) {
            throw new AppError(`${nuevo.nombre_completo} tampoco está disponible durante su periodo de no disponible. Elija a otra persona.`, 409);
        }
    } else {
        // Sin apoyo nadie atendería sus solicitudes durante un periodo de no disponible
        const hoy = hoyColombia();
        if (coordinador.no_disponible?.hasta && coordinador.no_disponible.hasta >= hoy) {
            throw new AppError('Tiene un periodo de no disponible marcado: quítelo antes de quedarse sin apoyo de supervisión.', 409);
        }
    }
    const anterior = anteriorId
        ? await Usuario.findById(anteriorId).select('nombre_completo correo_institucional activo')
        : null;

    coordinador.apoyo_supervision_id = nuevo ? nuevo._id : null;
    await coordinador.save();

    // Lo que le había pedido al anterior ya no le corresponde
    const pedidosRetirados = anteriorId
        ? (await Contrato.updateMany(
            { supervisor: coordinador._id, 'atencion_apoyo.apoyo': anteriorId },
            { $set: { atencion_apoyo: null } }
        )).modifiedCount || 0
        : 0;

    const correos = {};
    if (nuevo) {
        const enRevision = await Contrato.countDocuments({ supervisor: coordinador._id, estado: 'EnProceso' });
        correos.nuevo = (await enviarCorreo({
            to: nuevo.correo_institucional,
            subject: `${coordinador.nombre_completo} lo eligió como apoyo de supervisión`,
            text: `${coordinador.nombre_completo} lo eligió como su apoyo de supervisión. Desde ahora puede ver sus solicitudes de paz y salvo, revisarlas, aprobarlas con su firma o devolverlas, y le llegarán los avisos de las que reciba.${enRevision ? `\n\nHoy hay ${enRevision} solicitud(es) esperando revisión.` : ''}`,
            html: plantillaHtml({
                titulo: 'Lo eligieron como apoyo de supervisión',
                etiqueta: 'Apoyo de supervisión',
                cuerpo: `Hola <strong>${escaparHtml(nuevo.nombre_completo)}</strong>,<br/><br/><strong>${escaparHtml(coordinador.nombre_completo)}</strong> lo eligió como su <strong>apoyo de supervisión</strong>. Desde ahora puede ver sus solicitudes de paz y salvo, revisarlas, <strong>aprobarlas con su firma</strong> o <strong>devolverlas</strong>, y le llegarán los avisos de las que reciba. Cuando él no pueda atender alguna, se la pedirá a usted por correo.`,
                detalles: [
                    ['Coordinador', coordinador.nombre_completo],
                    ['Esperando revisión hoy', String(enRevision)]
                ],
                boton: { texto: 'Ver solicitudes' }
            })
        })).ok;
    }
    if (anterior && anterior.activo !== false) {
        correos.anterior = (await enviarCorreo({
            to: anterior.correo_institucional,
            subject: `Ya no es apoyo de supervisión de ${coordinador.nombre_completo}`,
            text: `${coordinador.nombre_completo} ${nuevo ? `eligió a ${nuevo.nombre_completo} como su apoyo de supervisión` : 'quitó su apoyo de supervisión'}. Usted ya no revisa sus solicitudes.`,
            html: plantillaHtml({
                titulo: 'Ya no es apoyo de supervisión',
                etiqueta: 'Apoyo de supervisión',
                cuerpo: `Hola <strong>${escaparHtml(anterior.nombre_completo)}</strong>,<br/><br/><strong>${escaparHtml(coordinador.nombre_completo)}</strong> ${nuevo ? `eligió a <strong>${escaparHtml(nuevo.nombre_completo)}</strong> como su apoyo de supervisión` : 'quitó su apoyo de supervisión'}. Usted <strong>ya no revisa sus solicitudes</strong>. Gracias por su apoyo.`
            })
        })).ok;
    }

    await registrar({
        usuario_id: coordinador._id,
        accion: 'ELEGIR_APOYO_SUPERVISION',
        entidad_afectada: 'usuarios',
        detalles: { anterior: anteriorId, nuevo: nuevo?._id || null, pedidos_retirados: pedidosRetirados, correos }
    });

    res.status(200).json({
        mensaje: nuevo
            ? `${nuevo.nombre_completo} es ahora su apoyo de supervisión.${correos.nuevo ? ' Se le avisó por correo.' : ''}`
            : 'Quitó su apoyo de supervisión.',
        apoyo: nuevo ? { _id: nuevo._id, nombre_completo: nuevo.nombre_completo, correo_institucional: nuevo.correo_institucional } : null
    });
});
