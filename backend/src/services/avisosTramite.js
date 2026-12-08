// Avisos por correo de los pasos del trámite que antes no se notificaban:
//  - al aprobar el supervisor: a cada responsable con casillas por firmar (o a su apoyo de
//    supervisión si el responsable es un coordinador que no está disponible) y al contratista;
//  - cuando todas las áreas firman: al contratista, que debe dar la firma final.
// Un correo que falla no detiene el trámite: enviarCorreo devuelve { ok: false } y se sigue.
const Usuario = require('../models/Usuario');
const { enviarCorreo, plantillaHtml, escaparHtml } = require('./emailService');
const { ausenciaVigente } = require('../utils/apoyoSupervision');
const { aDMY } = require('../utils/reglasContrato');

const NARANJA = '#e65100';

// areas: [{ _id, nombre_dependencia }] recién abiertas; firmantes: Map(areaId -> [ids de usuario]);
// vinculados: [{ _id, dependencia_id }] responsables por su dependencia principal (si la casilla no
// restringe firmantes). Devuelve cuántos correos salieron bien.
async function avisarCasillasAbiertas(contrato, areas, firmantes, vinculados = [], aprobadoPor = null) {
    if (!areas.length) return 0;
    const porUsuario = new Map(); // id -> [nombres de dependencia]
    for (const area of areas) {
        let ids = (firmantes.get(String(area._id)) || []).map(String);
        if (!ids.length) {
            ids = vinculados.filter((u) => String(u.dependencia_id) === String(area._id)).map((u) => String(u._id));
        }
        for (const id of ids) {
            porUsuario.set(id, [...(porUsuario.get(id) || []), area.nombre_dependencia]);
        }
    }
    const usuarios = await Usuario.find({ _id: { $in: [...porUsuario.keys()] }, activo: { $ne: false } })
        .select('nombre_completo correo_institucional rol no_disponible apoyo_supervision_id');

    let enviados = 0;
    const avisadosApoyo = new Set();
    for (const u of usuarios) {
        const deps = porUsuario.get(String(u._id)) || [];
        const ausencia = ausenciaVigente(u);
        const apoyo = ausencia && u.apoyo_supervision_id
            ? await Usuario.findOne({ _id: u.apoyo_supervision_id, activo: { $ne: false } }).select('nombre_completo correo_institucional')
            : null;

        if (apoyo) {
            // El coordinador no está: firma su apoyo en su nombre
            const clave = `${apoyo._id}-${u._id}`;
            if (avisadosApoyo.has(clave)) continue;
            avisadosApoyo.add(clave);
            const r = await enviarCorreo({
                to: apoyo.correo_institucional,
                subject: `Casillas por firmar en nombre de ${u.nombre_completo} - Contrato ${contrato.numero_contrato}`,
                text: `${u.nombre_completo} no está disponible hasta el ${aDMY(ausencia.hasta)}. Como su apoyo de supervisión, firme o rechace en su nombre: ${deps.join(', ')} (contrato ${contrato.numero_contrato}, ${contrato.nombre_contratista}). Encuéntrelas en Firmas.`,
                html: plantillaHtml({
                    titulo: 'Casillas por firmar en nombre del coordinador',
                    etiqueta: 'Apoyo de supervisión',
                    color: NARANJA,
                    cuerpo: `Hola <strong>${escaparHtml(apoyo.nombre_completo)}</strong>,<br/><br/>El supervisor aprobó esta solicitud y se abrieron las firmas de las dependencias. <strong>${escaparHtml(u.nombre_completo)}</strong> no está disponible hasta el <strong>${aDMY(ausencia.hasta)}</strong>: como su apoyo de supervisión, <strong>firme o rechace en su nombre</strong> sus casillas desde la opción <strong>Firmas</strong>. En el certificado quedará que firmó usted como su apoyo.`,
                    detalles: [
                        ['Contratista', contrato.nombre_contratista],
                        ['Contrato', contrato.numero_contrato],
                        ['Casillas', deps.join(', ')],
                        ['En nombre de', u.nombre_completo]
                    ],
                    boton: { texto: 'Ir a Firmas' }
                })
            });
            if (r.ok) enviados++;
            continue;
        }

        // Quien aprobó (coordinador o su apoyo) también puede tener casillas propias: no se le dice «el supervisor aprobó»
        const esQuienAprobo = Boolean(aprobadoPor) && String(u._id) === String(aprobadoPor);
        const quienAprobo = esQuienAprobo ? 'Usted aprobó' : 'El supervisor aprobó';
        const r = await enviarCorreo({
            to: u.correo_institucional,
            subject: `Tiene ${deps.length === 1 ? 'una casilla' : 'casillas'} por firmar - Contrato ${contrato.numero_contrato}`,
            text: `${quienAprobo} la solicitud de paz y salvo del contrato ${contrato.numero_contrato} (${contrato.nombre_contratista}). Verifique con su área y firme o rechace: ${deps.join(', ')}. Encuéntrela en Firmas.`,
            html: plantillaHtml({
                titulo: 'Tiene una solicitud por firmar',
                etiqueta: 'Firma de dependencia',
                cuerpo: `Hola <strong>${escaparHtml(u.nombre_completo)}</strong>,<br/><br/>${quienAprobo} la solicitud de paz y salvo de <strong>${escaparHtml(contrato.nombre_contratista)}</strong>. Verifique con su área que el contratista esté a paz y salvo y <strong>firme la casilla</strong>, o <strong>recházela</strong> indicando la novedad, desde la opción <strong>Firmas</strong>.`,
                detalles: [
                    ['Contratista', contrato.nombre_contratista],
                    ['Contrato', contrato.numero_contrato],
                    [deps.length === 1 ? 'Casilla' : 'Casillas', deps.join(', ')]
                ],
                boton: { texto: 'Ir a Firmas' }
            })
        });
        if (r.ok) enviados++;
    }
    return enviados;
}

// Al contratista: el supervisor aprobó y ahora firman las dependencias
async function avisarAprobacionAlContratista(contrato, totalAreas) {
    if (!contrato?.correo_contratista) return { ok: false };
    return enviarCorreo({
        to: contrato.correo_contratista,
        subject: `Solicitud aprobada por el supervisor - Contrato ${contrato.numero_contrato}`,
        text: `Su supervisor aprobó la solicitud de paz y salvo del contrato ${contrato.numero_contrato}. Ahora firman las dependencias (${totalAreas}). Le avisaremos cuando le toque firmar a usted.`,
        html: plantillaHtml({
            titulo: 'Su supervisor aprobó la solicitud',
            etiqueta: 'Solicitud en firmas',
            cuerpo: `Hola <strong>${escaparHtml(contrato.nombre_contratista)}</strong>,<br/><br/>Su supervisor <strong>aprobó</strong> su solicitud de paz y salvo. Ahora cada dependencia verifica y firma su casilla. Le avisaremos por correo cuando todas firmen y le toque <strong>dar su firma final</strong>.`,
            detalles: [
                ['Contrato', contrato.numero_contrato],
                ['Dependencias por firmar', String(totalAreas)],
                ['Estado', 'En firmas de las áreas']
            ],
            boton: { texto: 'Ver mi solicitud' }
        })
    });
}

// Al contratista: todas las áreas firmaron, falta su firma
async function avisarFirmaFinalAlContratista(contrato) {
    if (!contrato?.correo_contratista) return { ok: false };
    return enviarCorreo({
        to: contrato.correo_contratista,
        subject: `Falta su firma para cerrar el paz y salvo - Contrato ${contrato.numero_contrato}`,
        text: `Todas las dependencias firmaron su solicitud de paz y salvo del contrato ${contrato.numero_contrato}. Ingrese al sistema y firme para cerrar el trámite y recibir el certificado.`,
        html: plantillaHtml({
            titulo: 'Todas las dependencias firmaron',
            etiqueta: 'Falta su firma',
            cuerpo: `Hola <strong>${escaparHtml(contrato.nombre_contratista)}</strong>,<br/><br/><strong>Todas las dependencias firmaron</strong> su solicitud de paz y salvo. Ingrese al sistema y <strong>dé su firma final</strong> para cerrar el trámite: recibirá el certificado en PDF por correo.`,
            detalles: [
                ['Contrato', contrato.numero_contrato],
                ['Estado', 'Pendiente de su firma']
            ],
            boton: { texto: 'Firmar mi paz y salvo' }
        })
    });
}

module.exports = { avisarCasillasAbiertas, avisarAprobacionAlContratista, avisarFirmaFinalAlContratista };
