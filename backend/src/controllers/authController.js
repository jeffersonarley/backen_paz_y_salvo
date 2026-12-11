const Usuario = require('../models/Usuario');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const { enviarCorreo, plantillaHtml, escaparHtml, urlSistema } = require('../services/emailService');
const validarPassword = require('../utils/validarPassword');
const { hashPassword } = require('../utils/password');
const { HASH_FALSO, hashToken, generarJwt } = require('../utils/tokens');
const asyncHandler = require('../utils/asyncHandler');
const { normalizarDocumento } = require('../utils/documento');
const AppError = require('../utils/AppError');

const MAX_INTENTOS = 10;
const MINUTOS_BLOQUEO = 3;
const LONGITUD_MAX_PASSWORD = 128;

// Defensa contra inyección NoSQL: los campos deben ser texto, nunca objetos ({ "$ne": null })
const esTexto = (valor) => typeof valor === 'string';

// Busca la cuenta por correo institucional o por número de documento (cédula, único)
const buscarPorCorreoODocumento = async (identificador) => {
    if (identificador.includes('@')) {
        return Usuario.findOne({ correo_institucional: identificador.toLowerCase() });
    }
    const documento = normalizarDocumento(identificador);
    return documento ? Usuario.findOne({ documento }) : null;
};

// Aviso de seguridad: la contraseña de la cuenta cambió. Si no fue la persona, puede
// recuperarla de inmediato. No interrumpe el flujo si el correo falla.
const avisarCambioPassword = (usuario, como) => {
    const fecha = new Date().toLocaleString('es-CO', {
        timeZone: 'America/Bogota', dateStyle: 'long', timeStyle: 'short'
    });
    const urlRecuperar = urlSistema('/recuperar');
    return enviarCorreo({
        to: usuario.correo_institucional,
        subject: 'Su contraseña fue cambiada - Paz y Salvo SENA',
        text: `Hola ${usuario.nombre_completo},\n\nLa contraseña de su cuenta se cambió el ${fecha} (${como}). Las sesiones abiertas en otros equipos se cerraron.\n\nSi fue usted, no tiene que hacer nada. Si NO fue usted, recupere su contraseña de inmediato${urlRecuperar ? ` en ${urlRecuperar}` : ''} y avise al administrador.`,
        html: plantillaHtml({
            titulo: 'Su contraseña fue cambiada',
            etiqueta: 'Aviso de seguridad',
            color: '#1565c0',
            cuerpo: `Hola <strong>${escaparHtml(usuario.nombre_completo)}</strong>,<br/><br/>La contraseña de su cuenta en el Sistema de Paz y Salvo Contractual se cambió el <strong>${escaparHtml(fecha)}</strong> (${escaparHtml(como)}). Las sesiones abiertas en otros equipos se cerraron por seguridad.<br/><br/>Si fue usted, no tiene que hacer nada.`,
            nota: {
                titulo: '¿No fue usted?',
                texto: 'Recupere su contraseña de inmediato con el botón de abajo y avise al administrador del sistema.',
                color: '#c62828',
                fondo: '#fdecea'
            },
            boton: urlRecuperar ? { texto: 'Recuperar mi contraseña', url: urlRecuperar, color: '#1565c0' } : undefined
        })
    });
};

// Flujo 1: Login con bloqueo por intentos fallidos
exports.login = asyncHandler(async (req, res) => {
    const { correo_institucional, password } = req.body;

    if (!esTexto(correo_institucional) || !esTexto(password) || !correo_institucional.trim() || !password) {
        throw new AppError('Por favor, ingrese su correo o número de documento y la contraseña.', 400);
    }
    if (password.length > LONGITUD_MAX_PASSWORD) {
        throw new AppError('Credenciales inválidas.', 401);
    }

    // Se ingresa con el correo institucional o con el número de documento (cédula, único)
    const usuario = await buscarPorCorreoODocumento(correo_institucional.trim());
    if (!usuario) {
        // Se gasta el mismo tiempo que con un usuario real (evita enumerar cuentas por latencia)
        await bcrypt.compare(password, HASH_FALSO);
        throw new AppError('Credenciales inválidas.', 401);
    }

    const ahora = new Date();

    if (usuario.bloqueado_hasta && ahora < usuario.bloqueado_hasta) {
        const minutosRestantes = Math.ceil((usuario.bloqueado_hasta - ahora) / (1000 * 60));
        throw new AppError(`Cuenta bloqueada por intentos fallidos. Intente de nuevo en ${minutosRestantes} minuto(s).`, 403);
    }

    const esCorrecta = await bcrypt.compare(password, usuario.password_hash);

    if (!esCorrecta) {
        // Incremento atómico: dos intentos simultáneos no se pisan el contador
        const actualizado = await Usuario.findOneAndUpdate(
            { _id: usuario._id },
            { $inc: { intentos_fallidos: 1 } },
            { returnDocument: 'after' }
        );

        if (actualizado && actualizado.intentos_fallidos >= MAX_INTENTOS) {
            await Usuario.updateOne(
                { _id: usuario._id },
                { $set: { intentos_fallidos: 0, bloqueado_hasta: new Date(ahora.getTime() + MINUTOS_BLOQUEO * 60 * 1000) } }
            );
            throw new AppError(`Ha superado los ${MAX_INTENTOS} intentos fallidos. Cuenta bloqueada por ${MINUTOS_BLOQUEO} minutos.`, 403);
        }

        // Mensaje genérico: no revela si el correo existe ni cuántos intentos quedan
        throw new AppError('Credenciales inválidas.', 401);
    }

    // El estado de la cuenta solo se revela a quien conoce la contraseña
    if (usuario.activo === false) {
        throw new AppError('Usuario deshabilitado. Contacte al administrador.', 401);
    }

    await Usuario.updateOne({ _id: usuario._id }, { $set: { intentos_fallidos: 0, bloqueado_hasta: null } });

    res.status(200).json({
        mensaje: 'Inicio de sesión exitoso.',
        token: generarJwt(usuario),
        // M-16: si el usuario nunca ha cambiado su contraseña, el frontend lo obliga a hacerlo.
        debe_cambiar_password: !usuario.password_changed_at,
        usuario: {
            id: usuario._id,
            nombre: usuario.nombre_completo,
            correo: usuario.correo_institucional,
            documento: usuario.documento || '',
            rol: usuario.rol
        }
    });
});

// Flujo 5: Solicitar recuperación de contraseña (genera token efímero)
exports.recuperar = asyncHandler(async (req, res) => {
    const { correo_institucional } = req.body;
    const respuestaGenerica = { mensaje: 'Si la cuenta existe, se ha enviado un enlace de recuperación a su correo.' };

    if (!esTexto(correo_institucional) || !correo_institucional.trim()) {
        throw new AppError('Por favor, ingrese su correo o número de documento.', 400);
    }

    // Igual que en el login: con el correo institucional o con el número de documento.
    // El enlace siempre se envía al correo registrado de la cuenta.
    const usuario = await buscarPorCorreoODocumento(correo_institucional.trim());

    // Anti-enumeración: siempre responde 200 con mensaje genérico
    if (!usuario || usuario.activo === false) {
        return res.status(200).json(respuestaGenerica);
    }

    // El token en claro solo viaja por correo; en la BD se guarda su hash SHA-256
    const token = crypto.randomBytes(32).toString('hex');
    usuario.token_recuperacion = hashToken(token);
    usuario.token_expiracion = new Date(Date.now() + 15 * 60 * 1000);
    await usuario.save();

    // Primera URL de FRONTEND_URL (puede traer varias separadas por coma), sin "/" final
    const baseFrontend =
        String(process.env.FRONTEND_URL || '').split(',')[0].trim().replace(/\/+$/, '') ||
        'http://localhost:5173';
    const enlace = `${baseFrontend}/restablecer?token=${token}`;
    await enviarCorreo({
        to: usuario.correo_institucional,
        subject: 'Recuperación de contraseña - Paz y Salvo SENA',
        text: `Hola ${usuario.nombre_completo},\n\nPara restablecer su contraseña ingrese al siguiente enlace (válido por 15 minutos y de un solo uso):\n${enlace}\n\nSi el enlace no abre, entre a «¿Olvidó su contraseña?» > «Ya tengo un código» y pegue este código:\n${token}\n\nSi no solicitó este cambio, ignore este mensaje.`,
        html: plantillaHtml({
            titulo: 'Restablezca su contraseña',
            etiqueta: 'Recuperación de contraseña',
            color: '#1565c0',
            cuerpo: `Hola <strong>${escaparHtml(usuario.nombre_completo)}</strong>,<br/><br/>Recibimos una solicitud para restablecer la contraseña de su cuenta en el Sistema de Paz y Salvo Contractual. Haga clic en el botón para crear una nueva. El enlace es válido por <strong>15 minutos</strong> y solo se puede usar una vez.`,
            boton: { texto: 'Restablecer contraseña', url: enlace, color: '#1565c0' },
            codigo: {
                texto: 'Si el botón no funciona, entre a «¿Olvidó su contraseña?» → «Ya tengo un código» y pegue este código (vence a los mismos 15 minutos):',
                valor: token
            },
            nota: {
                titulo: '¿No fue usted?',
                texto: 'Si no solicitó este cambio, ignore este mensaje: su contraseña actual sigue siendo válida.',
                color: '#1565c0',
                fondo: '#e8f1fb'
            }
        })
    });

    return res.status(200).json(respuestaGenerica);
});

// Flujo 5: Comprobar un enlace o código de recuperación antes de mostrar el formulario
// (body { token }). Así la página avisa de inmediato si venció o ya se usó.
exports.validarRecuperacion = asyncHandler(async (req, res) => {
    const { token } = req.body;
    if (!esTexto(token) || !token.trim()) {
        throw new AppError('El enlace es inválido o ha expirado.', 400);
    }
    const usuario = await Usuario.findOne({
        token_recuperacion: hashToken(token.trim()),
        token_expiracion: { $gt: new Date() }
    }).select('token_expiracion');
    if (!usuario) {
        throw new AppError('El enlace es inválido o ha expirado.', 400);
    }
    return res.status(200).json({ valido: true, expira: usuario.token_expiracion });
});

// Flujo 5: Restablecer contraseña con token efímero (body { token, nueva_password })
exports.restablecer = asyncHandler(async (req, res) => {
    const { token, nueva_password } = req.body;

    if (!esTexto(token) || !esTexto(nueva_password) || !token || !nueva_password) {
        throw new AppError('Faltan campos: token y nueva_password.', 400);
    }

    const usuario = await Usuario.findOne({
        token_recuperacion: hashToken(token),
        token_expiracion: { $gt: new Date() }
    });

    if (!usuario) {
        throw new AppError('El enlace es inválido o ha expirado.', 400);
    }

    const politica = validarPassword(nueva_password);
    if (!politica.valida) {
        throw new AppError(politica.mensaje, 400);
    }
    // Igual que al cambiarla con sesión iniciada: la nueva no puede ser la misma de antes
    if (await bcrypt.compare(nueva_password, usuario.password_hash)) {
        throw new AppError('La contraseña nueva debe ser diferente de la anterior.', 400);
    }

    // El enlace es de un solo uso: se consume de forma atómica (con el mismo token aún guardado),
    // así dos envíos a la vez no restablecen dos veces
    const restablecido = await Usuario.findOneAndUpdate(
        { _id: usuario._id, token_recuperacion: hashToken(token), token_expiracion: { $gt: new Date() } },
        {
            $set: {
                password_hash: await hashPassword(nueva_password),
                password_changed_at: new Date(),
                token_recuperacion: null,
                token_expiracion: null,
                intentos_fallidos: 0,
                bloqueado_hasta: null
            }
        },
        { returnDocument: 'after' }
    );
    if (!restablecido) {
        throw new AppError('El enlace es inválido o ha expirado.', 400);
    }

    await avisarCambioPassword(restablecido, 'con el enlace de recuperación');

    // El correo se devuelve para dejarlo escrito en el inicio de sesión (quien tiene el
    // enlace ya demostró ser el dueño de la cuenta)
    return res.status(200).json({
        mensaje: 'Contraseña restablecida exitosamente.',
        correo: usuario.correo_institucional
    });
});

// RF-015: Cambiar contraseña (autenticado)
exports.cambiarPassword = asyncHandler(async (req, res) => {
    const { password_actual, nueva_password } = req.body;

    if (!esTexto(password_actual) || !esTexto(nueva_password) || !password_actual || !nueva_password) {
        throw new AppError('Debe indicar la contraseña actual y la nueva.', 400);
    }

    const usuario = await Usuario.findById(req.usuario.id);
    if (!usuario) {
        throw new AppError('Usuario no encontrado.', 404);
    }

    const esCorrecta = await bcrypt.compare(password_actual, usuario.password_hash);
    if (!esCorrecta) {
        throw new AppError('La contraseña actual no coincide.', 400);
    }

    const politica = validarPassword(nueva_password);
    if (!politica.valida) {
        throw new AppError(politica.mensaje, 400);
    }

    if (nueva_password === password_actual) {
        throw new AppError('La nueva contraseña debe ser diferente de la actual.', 400);
    }

    // El primer cambio (contraseña inicial asignada) no se avisa: lo hace la propia persona al entrar
    const eraCambioObligatorio = !usuario.password_changed_at;
    usuario.password_hash = await hashPassword(nueva_password);
    // Invalida todos los tokens emitidos antes de este momento (incluido el actual)
    usuario.password_changed_at = new Date();
    await usuario.save();

    if (!eraCambioObligatorio) await avisarCambioPassword(usuario, 'desde Mi perfil');

    // Se entrega un token nuevo para que la sesión actual continúe sin volver a iniciar sesión
    return res.status(200).json({
        mensaje: 'Contraseña actualizada exitosamente.',
        token: generarJwt(usuario)
    });
});
