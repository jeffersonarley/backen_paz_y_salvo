// Elimina la cuenta anterior (desactivada) de una persona que ya usa otra cuenta, sin perder nada:
// caso de "johon.sanabria.cuenta-anterior@sena.edu.co", que quedó al unir sus cuentas de
// Supervisor y Responsable de Área (scripts/unirCuentaSupervisorResponsable.js).
//
// Antes de borrarla:
// - En las firmas que hizo con esa cuenta guarda su nombre (nombre_firmante), para que se siga
//   viendo quién firmó. El id original de la firma NO se cambia: forma parte del hash de
//   verificación, así que los paz y salvo ya emitidos siguen verificándose.
// - Lo demás que apuntaba a ella (dependencias, plantillas de contratos, firmantes autorizados,
//   usuarios vinculados e historial de auditoría) pasa a la cuenta actual.
// El borrado de la cuenta anterior NO se puede deshacer.
//
// Uso (desde backend/):
//   $env:DB_URI = Read-Host "URI de Atlas"
//   node scripts/eliminarCuentaAnterior.js <correo-cuenta-anterior> <correo-cuenta-actual>
//   node scripts/eliminarCuentaAnterior.js <correo-cuenta-anterior> <correo-cuenta-actual> --confirmar
const dns = require('dns');
const mongoose = require('mongoose');

const URI = process.env.DB_URI;
const [correoAnterior, correoActual] = process.argv.slice(2).filter((a) => a.includes('@')).map((c) => c.trim().toLowerCase());
const confirmar = process.argv.includes('--confirmar');

if (!URI) {
    console.error('Defina DB_URI antes de ejecutar (no se muestra en pantalla).');
    process.exit(1);
}
if (!correoAnterior || !correoActual || correoAnterior === correoActual) {
    console.error('Indique el correo de la cuenta anterior y el de la cuenta actual (distintos).');
    process.exit(1);
}
if (URI.startsWith('mongodb+srv://')) dns.setServers(['8.8.8.8', '1.1.1.1']);

(async () => {
    await mongoose.connect(URI);
    const db = mongoose.connection.db;
    const usuarios = db.collection('usuarios');
    const firmas = db.collection('trazabilidad_firmas');
    const dependencias = db.collection('dependencias_areas');
    const contratos = db.collection('contratos_gccon_f088');
    const auditoria = db.collection('historial_auditoria');

    const anterior = await usuarios.findOne({ correo_institucional: correoAnterior });
    const actual = await usuarios.findOne({ correo_institucional: correoActual });
    if (!anterior) { console.log(`No existe la cuenta ${correoAnterior}.`); return; }
    if (!actual) { console.log(`No existe la cuenta ${correoActual}.`); return; }
    if (anterior.activo !== false) {
        console.log('La cuenta anterior está ACTIVA: desactívela primero. No se modificó nada.');
        return;
    }
    if (actual.activo === false) {
        console.log('La cuenta actual está desactivada: no se le pueden pasar los vínculos. No se modificó nada.');
        return;
    }
    const A = anterior._id;
    const N = actual._id;

    const [firmasHechas, autorizadas, deps, plantillas, contratosDirectos, vinculados, eventos] = await Promise.all([
        firmas.countDocuments({ usuario_id: A }),
        firmas.countDocuments({ firmantes_autorizados: A }),
        dependencias.find({ $or: [{ responsable_id: A }, { responsables_ids: A }] }).project({ nombre_dependencia: 1 }).toArray(),
        contratos.countDocuments({ 'plantilla_firmantes.responsables': A }),
        contratos.countDocuments({ $or: [{ usuario: A }, { supervisor: A }, { firmante_supervisor: A }] }),
        usuarios.countDocuments({ $or: [{ supervisor_id: A }, { apoyo_supervision_id: A }] }),
        auditoria.countDocuments({ usuario_id: A })
    ]);

    console.log(`Cuenta anterior: ${anterior.nombre_completo} · ${anterior.rol} · ${correoAnterior} (desactivada)`);
    console.log(`Cuenta actual:   ${actual.nombre_completo} · ${actual.rol} · ${correoActual}`);
    if (anterior.nombre_completo !== actual.nombre_completo) {
        console.log('ATENCIÓN: los nombres no coinciden. Verifique que sean la misma persona.');
    }
    console.log('Se hará:');
    console.log(`  Firmas hechas con la cuenta anterior: ${firmasHechas} -> se les guarda el nombre "${anterior.nombre_completo}" (siguen verificándose)`);
    console.log(`  Casillas donde estaba autorizada: ${autorizadas} -> pasan a la cuenta actual`);
    console.log(`  Dependencias a cargo: ${deps.map((d) => d.nombre_dependencia).join(', ') || 'ninguna'} -> pasan a la cuenta actual`);
    console.log(`  Plantillas de contratos: ${plantillas} · contratos propios o supervisados: ${contratosDirectos} -> pasan a la cuenta actual`);
    console.log(`  Usuarios vinculados (supervisor o apoyo): ${vinculados} -> pasan a la cuenta actual`);
    console.log(`  Eventos de auditoría: ${eventos} -> pasan a la cuenta actual (se anota la cuenta original)`);
    console.log(`  Luego se ELIMINA la cuenta ${correoAnterior}. No se puede deshacer.`);

    if (!confirmar) {
        console.log('Vista previa: no se modificó nada. Para hacerlo, agregue --confirmar.');
        return;
    }

    // 1. Nombre en las firmas (el usuario_id se conserva por el hash)
    await firmas.updateMany({ usuario_id: A, $or: [{ nombre_firmante: null }, { nombre_firmante: { $exists: false } }] },
        { $set: { nombre_firmante: anterior.nombre_completo } });
    // 2. Reemplazos en el mismo lugar del arreglo (las plantillas guardan los nombres por posición)
    await firmas.updateMany({ firmantes_autorizados: A }, { $set: { 'firmantes_autorizados.$[r]': N } }, { arrayFilters: [{ r: A }] });
    await dependencias.updateMany({ responsables_ids: A }, { $set: { 'responsables_ids.$[r]': N } }, { arrayFilters: [{ r: A }] });
    await dependencias.updateMany({ responsable_id: A }, { $set: { responsable_id: N } });
    await contratos.updateMany({ 'plantilla_firmantes.responsables': A },
        { $set: { 'plantilla_firmantes.$[].responsables.$[r]': N } }, { arrayFilters: [{ r: A }] });
    for (const campo of ['usuario', 'supervisor', 'firmante_supervisor']) {
        await contratos.updateMany({ [campo]: A }, { $set: { [campo]: N } });
    }
    for (const campo of ['supervisor_id', 'apoyo_supervision_id']) {
        await usuarios.updateMany({ [campo]: A }, { $set: { [campo]: N } });
    }
    await auditoria.updateMany({ usuario_id: A }, [{
        $set: { usuario_id: N, detalles: { $mergeObjects: [{ $ifNull: ['$detalles', {}] }, { cuenta_anterior: A }] } }
    }]);

    // 3. Comprobar que solo quedan las firmas (que deben conservar el id original)
    const pendientes = await Promise.all([
        firmas.countDocuments({ firmantes_autorizados: A }),
        dependencias.countDocuments({ $or: [{ responsable_id: A }, { responsables_ids: A }] }),
        contratos.countDocuments({ $or: [{ 'plantilla_firmantes.responsables': A }, { usuario: A }, { supervisor: A }, { firmante_supervisor: A }] }),
        usuarios.countDocuments({ $or: [{ supervisor_id: A }, { apoyo_supervision_id: A }] }),
        firmas.countDocuments({ usuario_id: A, nombre_firmante: null })
    ]);
    if (pendientes.some((n) => n > 0)) {
        console.log('Quedaron vínculos sin pasar; NO se eliminó la cuenta. Revise y vuelva a ejecutar.', pendientes);
        return;
    }

    // 4. Eliminar la cuenta anterior
    await usuarios.deleteOne({ _id: A, activo: false });
    const ahora = new Date();
    await auditoria.insertOne({
        usuario_id: N,
        accion: 'ELIMINAR_CUENTA_ANTERIOR',
        entidad_afectada: 'usuarios',
        detalles: { usuario_eliminado: A, correo: correoAnterior, nombre: anterior.nombre_completo, vinculos_pasados_a: N, origen: 'scripts/eliminarCuentaAnterior.js' },
        createdAt: ahora,
        updatedAt: ahora
    });
    console.log(`Listo: se eliminó ${correoAnterior}. Sus firmas conservan el nombre y siguen verificándose.`);
})()
    .catch((err) => {
        console.error('Error:', err.message);
        process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
