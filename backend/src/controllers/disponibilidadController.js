// Disponibilidad del coordinador (Supervisor): entre las fechas que marca, su apoyo de supervisión
// atiende sus solicitudes (le llegan como responsable principal). Fuera del rango todo vuelve a ser
// normal solo; también puede quitarlo antes.
const Usuario = require('../models/Usuario');
const Contrato = require('../models/Contrato');
const { registrar } = require('../services/auditoriaService');
const { enviarCorreo, plantillaHtml, escaparHtml } = require('../services/emailService');
const { hoyColombia, aDMY } = require('../utils/reglasContrato');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');

const MAX_DIAS_NO_DISPONIBLE = 180;
const NARANJA = '#e65100';

const fechaValida = (texto) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(texto || ''))) return false;
    const fecha = new Date(`${texto}T00:00:00Z`);
    return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === texto;
};

const textoPeriodo = (desde, hasta) => (desde === hasta ? `el ${aDMY(desde)}` : `del ${aDMY(desde)} al ${aDMY(hasta)}`);

const apoyoActivoDe = (usuario) => (usuario?.apoyo_supervision_id
    ? Usuario.findOne({ _id: usuario.apoyo_supervision_id, activo: { $ne: false } }).select('nombre_completo correo_institucional no_disponible')
    : null);

exports.marcarNoDisponible = asyncHandler(async (req, res) => {
    const desde = String(req.body?.desde || '').trim();
    const hasta = String(req.body?.hasta || '').trim();
    const nota = String(req.body?.nota ?? '').trim();
    if (!fechaValida(desde) || !fechaValida(hasta)) {
        throw new AppError('Indique la fecha de inicio y la de fin.', 400);
    }
    if (desde > hasta) {
        throw new AppError('La fecha de fin no puede ser anterior a la de inicio.', 400);
    }
    if (hasta < hoyColombia()) {
        throw new AppError('La fecha de fin ya pasó.', 400);
    }
    const dias = (new Date(`${hasta}T00:00:00Z`) - new Date(`${desde}T00:00:00Z`)) / 86400000 + 1;
    if (dias > MAX_DIAS_NO_DISPONIBLE) {
        throw new AppError(`El periodo no puede superar ${MAX_DIAS_NO_DISPONIBLE} días.`, 400);
    }
    if (nota.length > 300) {
        throw new AppError('La nota admite hasta 300 caracteres.', 400);
    }

    const usuario = await Usuario.findById(req.usuario?.id);
    if (!usuario) {
        throw new AppError('Usuario no encontrado.', 404);
    }
    // Sin apoyo nadie atendería sus solicitudes mientras no esté
    const apoyo = await apoyoActivoDe(usuario);
    if (!apoyo) {
        throw new AppError('No tiene un apoyo de supervisión activo que atienda sus solicitudes. Elíjalo en Mi perfil.', 409);
    }

    // Si el apoyo tampoco está en esas fechas, nadie atendería las solicitudes
    const suyo = apoyo.no_disponible;
    if (suyo?.desde && suyo?.hasta && suyo.hasta >= hoyColombia() && suyo.desde <= hasta && suyo.hasta >= desde) {
        throw new AppError(`Su apoyo de supervisión, ${apoyo.nombre_completo}, tampoco está disponible ${textoPeriodo(suyo.desde, suyo.hasta)}. Elija otro apoyo o ajuste las fechas.`, 409);
    }

    usuario.no_disponible = { desde, hasta, nota };
    await usuario.save();

    const enRevision = await Contrato.countDocuments({ supervisor: usuario._id, estado: 'EnProceso' });
    const periodo = textoPeriodo(desde, hasta);
    const correo = await enviarCorreo({
        to: apoyo.correo_institucional,
        subject: `${usuario.nombre_completo} no estará disponible ${periodo}`,
        text: `${usuario.nombre_completo} no estará disponible ${periodo}. Como su apoyo de supervisión, en ese periodo usted atiende sus solicitudes de paz y salvo: revíselas y apruébelas con su firma, o devuélvalas con observaciones; y en las que ya estén en firmas de las áreas, firme en su nombre las casillas que él tenga pendientes (p. ej. la de entrega del carné).`
            + (enRevision ? `\n\nHoy hay ${enRevision} solicitud(es) esperando revisión.` : '')
            + (nota ? `\n\nNota: ${nota}` : ''),
        html: plantillaHtml({
            titulo: 'Usted atenderá las solicitudes del coordinador',
            etiqueta: 'Apoyo de supervisión',
            color: NARANJA,
            cuerpo: `Hola <strong>${escaparHtml(apoyo.nombre_completo)}</strong>,<br/><br/><strong>${escaparHtml(usuario.nombre_completo)}</strong> no estará disponible <strong>${escaparHtml(periodo)}</strong>. Como su <strong>apoyo de supervisión</strong>, en ese periodo usted atiende sus solicitudes de paz y salvo: revíselas y <strong>apruébelas con su firma</strong>, o <strong>devuélvalas</strong> con observaciones. En las que ya estén en firmas de las áreas, <strong>firme en su nombre</strong> las casillas que él tenga pendientes (p. ej. la de entrega del carné). Las que lleguen mientras tanto se le avisarán a usted como responsable.`,
            nota: nota ? { titulo: `Nota de ${usuario.nombre_completo}`, texto: nota, color: NARANJA, fondo: '#fff3e0' } : undefined,
            detalles: [
                ['Coordinador', usuario.nombre_completo],
                ['Desde', aDMY(desde)],
                ['Hasta', aDMY(hasta)],
                ['Esperando revisión hoy', String(enRevision)]
            ],
            boton: { texto: 'Ver solicitudes' }
        })
    });

    await registrar({
        usuario_id: usuario._id,
        accion: 'MARCAR_NO_DISPONIBLE',
        entidad_afectada: 'usuarios',
        detalles: { desde, hasta, apoyo_id: apoyo._id, correo_enviado: correo.ok }
    });

    res.status(200).json({
        mensaje: correo.ok
            ? `Quedó como no disponible ${periodo}. Se le avisó por correo a ${apoyo.nombre_completo}.`
            : `Quedó como no disponible ${periodo} (no se pudo enviar el correo a ${apoyo.nombre_completo}; avísele por otro medio).`,
        no_disponible: { desde, hasta, nota },
        apoyo: { _id: apoyo._id, nombre_completo: apoyo.nombre_completo }
    });
});

exports.quitarNoDisponible = asyncHandler(async (req, res) => {
    const usuario = await Usuario.findById(req.usuario?.id);
    if (!usuario) {
        throw new AppError('Usuario no encontrado.', 404);
    }
    const previo = usuario.no_disponible?.desde
        ? { desde: usuario.no_disponible.desde, hasta: usuario.no_disponible.hasta }
        : null;
    usuario.no_disponible = { desde: null, hasta: null, nota: '' };
    await usuario.save();

    // Si el periodo estaba en curso o por venir, se avisa al apoyo de que ya no aplica
    let correo = { ok: false };
    const apoyo = previo && previo.hasta >= hoyColombia() ? await apoyoActivoDe(usuario) : null;
    if (apoyo) {
        const periodo = textoPeriodo(previo.desde, previo.hasta);
        correo = await enviarCorreo({
            to: apoyo.correo_institucional,
            subject: `${usuario.nombre_completo} vuelve a estar disponible`,
            text: `${usuario.nombre_completo} anuló su periodo de no disponible (${periodo}) y vuelve a atender sus solicitudes. Usted sigue pudiendo apoyarlo como siempre.`,
            html: plantillaHtml({
                titulo: 'El coordinador vuelve a estar disponible',
                etiqueta: 'Apoyo de supervisión',
                cuerpo: `Hola <strong>${escaparHtml(apoyo.nombre_completo)}</strong>,<br/><br/><strong>${escaparHtml(usuario.nombre_completo)}</strong> anuló su periodo de no disponible y <strong>vuelve a atender sus solicitudes</strong>. Usted sigue pudiendo apoyarlo como siempre.`,
                detalles: [
                    ['Coordinador', usuario.nombre_completo],
                    ['Periodo anulado', periodo]
                ]
            })
        });
    }

    await registrar({
        usuario_id: usuario._id,
        accion: 'QUITAR_NO_DISPONIBLE',
        entidad_afectada: 'usuarios',
        detalles: { previo, correo_enviado: correo.ok }
    });

    res.status(200).json({ mensaje: 'Volvió a quedar disponible.', no_disponible: null });
});
