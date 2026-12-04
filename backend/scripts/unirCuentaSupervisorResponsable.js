// Une en una sola cuenta a una persona que tenía dos: una de Supervisor y otra de Responsable
// de Área (caso de Johon Fredy Sanabria Muñoz en el formato GCCON-F-088).
//
// - Se conserva la cuenta de Supervisor (sus aprobaciones firmadas siguen siendo válidas) y pasa
//   a usar el correo de la cuenta de Responsable.
// - Las dependencias, los casilleros PENDIENTES y las plantillas de los contratos que apuntaban
//   a la cuenta de Responsable pasan a la de Supervisor.
// - La cuenta de Responsable NO se borra: queda desactivada con otro correo, para que las firmas
//   que ya hizo (selladas con su id) sigan verificándose.
//
// La base se toma de DB_URI (nunca se imprime). Sin --confirmar solo muestra lo que haría.
//
//   $env:DB_URI = Read-Host "URI"; node scripts/unirCuentaSupervisorResponsable.js
//   node scripts/unirCuentaSupervisorResponsable.js --confirmar

const dns = require('dns');
const mongoose = require('mongoose');

const URI = process.env.DB_URI;
const CONFIRMAR = process.argv.includes('--confirmar');
const CORREO_SUPERVISOR = process.env.CORREO_SUPERVISOR || 'johon.sanabria.supervisor@sena.edu.co';
const CORREO_RESPONSABLE = process.env.CORREO_RESPONSABLE || 'johon.sanabria@sena.edu.co';
const CORREO_ANTERIOR = CORREO_RESPONSABLE.replace('@', '.cuenta-anterior@');

if (URI && URI.startsWith('mongodb+srv://')) {
    dns.setServers((process.env.DNS_SERVERS || '8.8.8.8,1.1.1.1').split(',').map((s) => s.trim()).filter(Boolean));
}

async function main() {
    if (!URI) {
        console.error('Defina la variable de entorno DB_URI con la cadena de conexión.');
        process.exit(1);
    }
    const conexion = mongoose.createConnection(URI, { serverSelectionTimeoutMS: 20000 });
    await conexion.asPromise();
    const db = conexion.db;
    console.log(`Base de datos: ${db.databaseName}${CONFIRMAR ? '' : '   (SIMULACIÓN: no se modifica nada; use --confirmar)'}`);

    const usuarios = db.collection('usuarios');
    const sup = await usuarios.findOne({ correo_institucional: CORREO_SUPERVISOR });
    const resp = await usuarios.findOne({ correo_institucional: CORREO_RESPONSABLE });

    if (!sup && resp?.rol === 'Supervisor') {
        console.log(`Ya está unificada: ${CORREO_RESPONSABLE} es una sola cuenta de Supervisor. No hay nada que hacer.`);
        await conexion.close();
        return;
    }
    if (!sup || sup.rol !== 'Supervisor' || !resp || resp.rol !== 'ResponsableArea') {
        console.error(`Se esperaba ${CORREO_SUPERVISOR} (Supervisor) y ${CORREO_RESPONSABLE} (Responsable de Área).`);
        console.error(`Encontrado: supervisor=${sup ? sup.rol : 'no existe'}, responsable=${resp ? resp.rol : 'no existe'}. No se modifica nada.`);
        await conexion.close();
        process.exit(1);
    }

    const dependencias = db.collection('dependencias_areas');
    const trazas = db.collection('trazabilidad_firmas');
    const contratos = db.collection('contratos_gccon_f088');

    const depsDelResp = await dependencias.find({ $or: [{ responsable_id: resp._id }, { responsables_ids: resp._id }] }).project({ nombre_dependencia: 1 }).toArray();
    const pendientes = await trazas.countDocuments({ estado: 'Pendiente', firmantes_autorizados: resp._id });
    const firmadas = await trazas.countDocuments({ estado: { $ne: 'Pendiente' }, usuario_id: resp._id });
    const plantillas = await contratos.countDocuments({ 'plantilla_firmantes.responsables': resp._id });
    const apoyos = await usuarios.countDocuments({ apoyo_supervision_id: resp._id });

    console.log(`Cuenta que queda: ${sup.nombre_completo} (Supervisor) con el correo ${CORREO_RESPONSABLE}`);
    console.log(`Dependencias que pasan a su cargo: ${depsDelResp.map((d) => d.nombre_dependencia).join(', ') || 'ninguna'}`);
    console.log(`Casillas pendientes que pasan a su cargo: ${pendientes}`);
    console.log(`Plantillas de contratos actualizadas: ${plantillas}; apoyos de supervisión: ${apoyos}`);
    console.log(`Firmas ya hechas con la cuenta anterior (se conservan tal cual): ${firmadas}`);
    console.log(`La cuenta anterior queda desactivada como ${CORREO_ANTERIOR}`);

    if (!CONFIRMAR) {
        await conexion.close();
        return;
    }

    const ahora = new Date();
    for (const dep of depsDelResp) {
        const d = await dependencias.findOne({ _id: dep._id });
        const lista = (d.responsables_ids || []).map(String).map((id) => (id === String(resp._id) ? String(sup._id) : id));
        const unicos = [...new Set(lista)].map((id) => new mongoose.Types.ObjectId(id));
        await dependencias.updateOne(
            { _id: d._id },
            {
                $set: {
                    responsables_ids: unicos,
                    responsable_id: String(d.responsable_id) === String(resp._id) ? sup._id : d.responsable_id,
                    updatedAt: ahora,
                },
            }
        );
    }
    // Casillas pendientes: el firmante autorizado pasa a ser la cuenta unificada
    await trazas.updateMany({ estado: 'Pendiente', firmantes_autorizados: resp._id }, { $addToSet: { firmantes_autorizados: sup._id } });
    await trazas.updateMany({ estado: 'Pendiente', firmantes_autorizados: resp._id }, { $pull: { firmantes_autorizados: resp._id } });
    // Plantillas guardadas en los contratos
    await contratos.updateMany({ 'plantilla_firmantes.responsables': resp._id }, { $addToSet: { 'plantilla_firmantes.$[f].responsables': sup._id } }, { arrayFilters: [{ 'f.responsables': resp._id }] });
    await contratos.updateMany({ 'plantilla_firmantes.responsables': resp._id }, { $pull: { 'plantilla_firmantes.$[].responsables': resp._id } });
    await usuarios.updateMany({ apoyo_supervision_id: resp._id }, { $set: { apoyo_supervision_id: sup._id } });

    // La cuenta anterior se desactiva (libera su correo y su documento) y la de Supervisor los toma
    await usuarios.updateOne(
        { _id: resp._id },
        { $set: { activo: false, correo_institucional: CORREO_ANTERIOR, updatedAt: ahora }, $unset: { documento: '' } }
    );
    const cambios = { correo_institucional: CORREO_RESPONSABLE, updatedAt: ahora };
    if (!sup.dependencia_id && resp.dependencia_id) cambios.dependencia_id = resp.dependencia_id;
    if (!sup.documento && resp.documento) cambios.documento = resp.documento;
    if (resp.cargo && !(sup.cargo || '').includes(resp.cargo)) cambios.cargo = [sup.cargo, resp.cargo].filter(Boolean).join(' / ');
    await usuarios.updateOne({ _id: sup._id }, { $set: cambios });

    const admin = await usuarios.findOne({ rol: 'Administrador' });
    await db.collection('historial_auditoria').insertOne({
        usuario_id: admin?._id || sup._id,
        accion: 'UNIR_CUENTAS',
        entidad_afectada: 'Usuario',
        detalles: { conservada: String(sup._id), desactivada: String(resp._id), dependencias: depsDelResp.length, pendientes },
        createdAt: ahora,
        updatedAt: ahora,
    });

    console.log(`Listo. ${sup.nombre_completo} entra con ${CORREO_RESPONSABLE} y la contraseña de su cuenta de Supervisor.`);
    await conexion.close();
}

main().catch((error) => {
    console.error('Error:', error.message);
    process.exit(1);
});
