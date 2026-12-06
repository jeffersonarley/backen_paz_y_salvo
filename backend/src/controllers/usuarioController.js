const mongoose = require('mongoose');
const Usuario = require('../models/Usuario');
const DependenciaArea = require('../models/DependenciaArea');
const Contrato = require('../models/Contrato');
const TrazabilidadFirma = require('../models/TrazabilidadFirma');
const { hashPassword } = require('../utils/password');
const normalizarRol = require('../utils/normalizarRol');
const { registrar } = require('../services/auditoriaService');
const { ROLES_CREABLES_POR_ROL } = require('../middlewares/authMiddleware');
const validarPassword = require('../utils/validarPassword');
const { validarDocumento } = require('../utils/documento');
const { validarNombre, validarTelefonoOpcional } = require('../utils/validarUsuario');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');

const usuarioIdActual = (req) => req.usuario?.id;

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
    if (documentoNormalizado && await Usuario.exists({ documento: documentoNormalizado })) {
        throw new AppError('Ya existe un usuario registrado con ese número de documento.', 400);
    }

    const password_hash = await hashPassword(password);

    const creadorId = usuarioIdActual(req);
    const supervisor_id = req.usuario.rol === 'Supervisor' ? creadorId : null;

    if (apoyo_supervision_id && !mongoose.isValidObjectId(apoyo_supervision_id)) {
        throw new AppError('El apoyo de supervisión indicado no es válido.', 400);
    }

    // La dependencia se valida ANTES de guardar: antes el usuario quedaba creado aunque se respondiera 404
    let dependencia = null;
    if (dependencia_id) {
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
        dependencia_id: dependencia_id || null,
        supervisor_id,
        apoyo_supervision_id: apoyo_supervision_id || null,
        telefono: telefonoValido,
        cargo,
        documento: documentoNormalizado
    });

    await nuevoUsuario.save();

    // Si se asignó una dependencia, el usuario queda como responsable de ella
    if (dependencia) {
        const ids = (dependencia.responsables_ids || []).map((id) => String(id));
        if (!ids.includes(String(nuevoUsuario._id))) {
            dependencia.responsables_ids = [...dependencia.responsables_ids, nuevoUsuario._id];
            if (!dependencia.responsable_id) dependencia.responsable_id = nuevoUsuario._id;
            await dependencia.save();
        }
    }

    // El Supervisor/Coordinador siempre queda con una dependencia propia
    if (nuevoUsuario.rol === 'Supervisor') {
        await asegurarDependenciaPropia(nuevoUsuario);
    }

    await registrar({
        usuario_id: creadorId,
        accion: 'CREAR_USUARIO',
        entidad_afectada: 'usuarios',
        detalles: { usuario_creado: nuevoUsuario._id, rol, correo_institucional }
    });

    res.status(201).json({
        mensaje: 'Usuario creado exitosamente.',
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
    res.status(200).json(usuarios);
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
        throw new AppError('Acceso denegado. Este usuario no te pertenece.', 403);
    }

    res.status(200).json(usuario);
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
    const [contratos, firmas, dependencias, usuariosVinculados] = await Promise.all([
        Contrato.exists({ $or: [{ usuario: id }, { supervisor: id }, { firmante_supervisor: id }, { 'plantilla_firmantes.responsables': id }] }),
        TrazabilidadFirma.exists({ $or: [{ usuario_id: id }, { firmantes_autorizados: id }] }),
        DependenciaArea.exists({ $or: [{ responsable_id: id }, { responsables_ids: id }] }),
        Usuario.exists({ $or: [{ supervisor_id: id }, { apoyo_supervision_id: id }] })
    ]);
    if (contratos || firmas || dependencias || usuariosVinculados) {
        throw new AppError('Este usuario tiene historial (solicitudes, firmas, dependencias a cargo o usuarios vinculados) y no se puede eliminar. Desactívelo: su historial se conserva y puede reactivarlo.', 409);
    }

    await Usuario.findByIdAndDelete(id);

    await registrar({
        usuario_id: actualId,
        accion: 'ELIMINAR_USUARIO',
        entidad_afectada: 'usuarios',
        detalles: {
            usuario_eliminado: id,
            correo: usuario.correo_institucional,
            nombre: usuario.nombre_completo,
            rol: usuario.rol
        }
    });

    res.status(200).json({ mensaje: 'Usuario eliminado exitosamente.' });
});

// Actualizar datos de un usuario (RF-009)
exports.actualizarUsuario = asyncHandler(async (req, res) => {
    const usuario = await Usuario.findById(req.params.id);
    if (!usuario) {
        throw new AppError('Usuario no encontrado.', 404);
    }

    const esPropio = String(usuario._id) === String(usuarioIdActual(req));
    if (
        req.usuario.rol === 'Supervisor' &&
        !esPropio &&
        String(usuario.supervisor_id) !== String(usuarioIdActual(req))
    ) {
        throw new AppError('Acceso denegado. Este usuario no te pertenece.', 403);
    }

    const {
        nombre_completo,
        telefono,
        cargo,
        documento,
        correo_institucional,
        password,
        dependencia_id,
        rol,
        apoyo_supervision_id,
        plantilla_predeterminada,
        supervisor_id: supervisorSolicitado
    } = req.body;

    // Cambio de rol (RF-009 esc.2): re-validar con la jerarquía
    if (rol !== undefined && rol !== usuario.rol) {
        if (String(usuario._id) === String(usuarioIdActual(req))) {
            throw new AppError('No puedes cambiar tu propio rol.', 400);
        }
        const permitidos = ROLES_CREABLES_POR_ROL[req.usuario.rol] || [];
        if (!permitidos.includes(rol)) {
            throw new AppError(`Tu rol (${req.usuario.rol}) no puede asignar el rol ${rol}.`, 403);
        }
        usuario.rol = rol;
    }

    if (nombre_completo !== undefined && nombre_completo !== usuario.nombre_completo) {
        usuario.nombre_completo = validarNombre(nombre_completo);
    }
    if (telefono !== undefined && String(telefono ?? '').trim() !== String(usuario.telefono ?? '')) {
        usuario.telefono = validarTelefonoOpcional(telefono);
    }
    if (cargo !== undefined) usuario.cargo = cargo;
    let dependenciaALiberar = null;
    // Correo: formato válido y sin duplicados (antes el formulario lo mostraba editable pero se ignoraba)
    if (correo_institucional !== undefined && correo_institucional !== usuario.correo_institucional) {
        const correo = typeof correo_institucional === 'string' ? correo_institucional.trim().toLowerCase() : '';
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
            usuario.documento = undefined; // sin documento: campo ausente (no choca con el índice único)
        } else {
            const nuevoDocumento = validarDocumento(documento);
            if (nuevoDocumento !== usuario.documento
                && await Usuario.exists({ documento: nuevoDocumento, _id: { $ne: usuario._id } })) {
                throw new AppError('Ya existe un usuario registrado con ese número de documento.', 400);
            }
            usuario.documento = nuevoDocumento;
        }
    }
    if (dependencia_id !== undefined) {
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
        if (dependencia) {
            const ids = (dependencia.responsables_ids || []).map((id) => String(id));
            if (!ids.includes(String(usuario._id))) {
                dependencia.responsables_ids = [...dependencia.responsables_ids, usuario._id];
                if (!dependencia.responsable_id) dependencia.responsable_id = usuario._id;
                await dependencia.save();
            }
        }
    }

    // Asignación de apoyo de supervisión (persona que apoya al coordinador)
    if (apoyo_supervision_id !== undefined) {
        const apoyoId = apoyo_supervision_id || null;
        if (apoyoId) {
            if (!mongoose.isValidObjectId(apoyoId)) {
                throw new AppError('El apoyo de supervisión indicado no es válido.', 400);
            }
            if (String(apoyoId) === String(usuario._id)) {
                throw new AppError('El apoyo de supervisión no puede ser el mismo coordinador.', 400);
            }
            const apoyo = await Usuario.findById(apoyoId);
            if (!apoyo) {
                throw new AppError('El apoyo de supervisión no existe.', 404);
            }
        }
        usuario.apoyo_supervision_id = apoyoId;
    }

    if (plantilla_predeterminada !== undefined) {
        usuario.plantilla_predeterminada = plantilla_predeterminada;
    }

    // Solo el Administrador cambia el supervisor de un contratista (antes el formulario lo mostraba
    // pero no se guardaba). Sus solicitudes ya creadas conservan el supervisor con que se crearon.
    if (supervisorSolicitado !== undefined && req.usuario.rol === 'Administrador' && usuario.rol === 'Contratista') {
        if (!supervisorSolicitado) {
            throw new AppError('El contratista debe tener un supervisor asignado.', 400);
        }
        usuario.supervisor_id = await validarSupervisorAsignable(supervisorSolicitado);
    }

    await usuario.save();

    if (dependenciaALiberar) {
        await DependenciaArea.updateOne({ _id: dependenciaALiberar }, { $pull: { responsables_ids: usuario._id } });
        await DependenciaArea.updateOne(
            { _id: dependenciaALiberar, responsable_id: usuario._id },
            { $set: { responsable_id: null } }
        );
    }

    // Si es Supervisor y se quedó sin dependencia, se le asigna una propia
    if (usuario.rol === 'Supervisor') {
        await asegurarDependenciaPropia(usuario);
    }

    await registrar({
        usuario_id: usuarioIdActual(req),
        accion: 'ACTUALIZAR_USUARIO',
        entidad_afectada: 'usuarios',
        detalles: { usuario_modificado: usuario._id }
    });

    res.status(200).json({ mensaje: 'Usuario actualizado exitosamente.', usuario });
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
        throw new AppError('No puedes deshabilitar tu propia cuenta.', 400);
    }

    // El Supervisor solo gestiona las cuentas que él creó (contratistas y responsables de área)
    if (req.usuario.rol === 'Supervisor') {
        const esSuyo = String(usuario.supervisor_id) === String(usuarioIdActual(req));
        if (!esSuyo || !['Contratista', 'ResponsableArea'].includes(usuario.rol)) {
            throw new AppError('Acceso denegado. Este usuario no te pertenece.', 403);
        }
    }

    usuario.activo = !!activo;
    await usuario.save();

    await registrar({
        usuario_id: usuarioIdActual(req),
        accion: activo ? 'ACTIVAR_USUARIO' : 'DESACTIVAR_USUARIO',
        entidad_afectada: 'usuarios',
        detalles: { usuario_afectado: usuario._id }
    });

    res.status(200).json({
        mensaje: `Usuario ${activo ? 'habilitado' : 'deshabilitado'} exitosamente.`,
        usuario: { id: usuario._id, correo_institucional: usuario.correo_institucional, activo: usuario.activo }
    });
});
