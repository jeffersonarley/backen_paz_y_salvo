// Restaura una cuenta borrada por error con "Desactivar usuario" (antes ese botón la eliminaba).
// La recrea con el MISMO _id que tenía: así vuelven a funcionar sus vínculos (dependencias que
// tiene a cargo, plantillas de los contratos, firmas registradas y apoyo de supervisión).
//
// El _id se toma del historial de auditoría (acción ELIMINAR_USUARIO). El nombre, el rol y la
// dependencia se deducen de esos vínculos. La cuenta queda ACTIVA con una contraseña aleatoria
// que nadie conoce: luego el Administrador le asigna una en Usuarios > Editar (se le exigirá
// cambiarla al ingresar). No muestra ni guarda secretos.
//
// Uso (desde backend/):
//   $env:DB_URI = Read-Host "URI de Atlas"
//   node scripts/restaurarUsuarioEliminado.js <correo>               (solo muestra lo que haría)
//   node scripts/restaurarUsuarioEliminado.js <correo> --confirmar   (restaura)
// Opcionales: --nombre "Nombre completo"  --rol ResponsableArea|Supervisor|Contratista
const crypto = require('crypto');
const dns = require('dns');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');

const URI = process.env.DB_URI;
const args = process.argv.slice(2);
const correo = String(args.find((a) => a.includes('@')) || '').trim().toLowerCase();
const confirmar = args.includes('--confirmar');
const valorDe = (opcion) => {
    const i = args.indexOf(opcion);
    return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1].trim() : '';
};
const ROLES = ['Administrador', 'Supervisor', 'ResponsableArea', 'Contratista'];

if (!URI) {
    console.error('Defina DB_URI antes de ejecutar (no se muestra en pantalla).');
    process.exit(1);
}
if (!correo) {
    console.error('Indique el correo de la cuenta eliminada.');
    process.exit(1);
}
if (valorDe('--rol') && !ROLES.includes(valorDe('--rol'))) {
    console.error(`Rol no válido. Use uno de: ${ROLES.join(', ')}`);
    process.exit(1);
}
if (URI.startsWith('mongodb+srv://')) dns.setServers(['8.8.8.8', '1.1.1.1']);

(async () => {
    await mongoose.connect(URI);
    const db = mongoose.connection.db;
    const usuarios = db.collection('usuarios');

    // 1. _id que tenía la cuenta, según la auditoría del borrado
    const borrado = await db.collection('historial_auditoria')
        .find({ accion: 'ELIMINAR_USUARIO', 'detalles.correo': correo })
        .sort({ createdAt: -1 })
        .limit(1)
        .next();
    if (!borrado?.detalles?.usuario_eliminado) {
        console.log(`No hay registro de borrado para ${correo} en el historial de auditoría.`);
        return;
    }
    const id = new mongoose.Types.ObjectId(String(borrado.detalles.usuario_eliminado));
    const fechaBorrado = new Date(borrado.createdAt).toLocaleString('es-CO', { timeZone: 'America/Bogota' });
    console.log(`Cuenta eliminada el ${fechaBorrado} (_id original: ${id})`);

    if (await usuarios.findOne({ _id: id })) {
        console.log('La cuenta ya existe con su _id original: no hay nada que restaurar.');
        return;
    }
    const otra = await usuarios.findOne({ correo_institucional: correo });
    if (otra) {
        console.log(`Ya hay otra cuenta con ese correo (_id ${otra._id}), creada después del borrado.`);
        console.log('No se restaura para no duplicar el correo. Esa cuenta nueva no tiene los vínculos de la original.');
        return;
    }

    // 2. Vínculos que siguen apuntando al _id original
    const dependencias = await db.collection('dependencias_areas')
        .find({ $or: [{ responsable_id: id }, { responsables_ids: id }] })
        .project({ nombre_dependencia: 1 })
        .toArray();
    const contratos = db.collection('contratos_gccon_f088');
    const [comoSupervisor, comoContratista, enPlantillas, firmas, apoyaA] = await Promise.all([
        contratos.countDocuments({ supervisor: id }),
        contratos.countDocuments({ usuario: id }),
        contratos.find({ 'plantilla_firmantes.responsables': id }).project({ plantilla_firmantes: 1 }).toArray(),
        db.collection('trazabilidad_firmas').countDocuments({ $or: [{ usuario_id: id }, { firmantes_autorizados: id }] }),
        usuarios.find({ apoyo_supervision_id: id }).project({ nombre_completo: 1 }).toArray()
    ]);

    // Nombre: el que guardan las plantillas junto a su _id
    let nombre = valorDe('--nombre');
    if (!nombre) {
        for (const c of enPlantillas) {
            for (const fila of c.plantilla_firmantes || []) {
                const i = (fila.responsables || []).findIndex((r) => String(r) === String(id));
                if (i >= 0 && fila.nombres?.[i]) { nombre = fila.nombres[i]; break; }
            }
            if (nombre) break;
        }
    }
    const rol = valorDe('--rol') ||
        (comoSupervisor > 0 ? 'Supervisor' : dependencias.length || apoyaA.length ? 'ResponsableArea' : comoContratista > 0 ? 'Contratista' : '');

    console.log('Vínculos encontrados:');
    console.log(`  Dependencias a cargo: ${dependencias.map((d) => d.nombre_dependencia).join(', ') || 'ninguna'}`);
    console.log(`  Contratos que supervisa: ${comoSupervisor} · contratos propios: ${comoContratista}`);
    console.log(`  Plantillas donde firma: ${enPlantillas.length} · casillas de firma: ${firmas}`);
    console.log(`  Apoyo de supervisión de: ${apoyaA.map((u) => u.nombre_completo).join(', ') || 'nadie'}`);
    console.log(`Se restaurará como: ${nombre || '(sin nombre)'} · ${rol || '(sin rol)'} · ${correo}`);

    if (!nombre || !rol) {
        console.log('Falta el nombre o el rol: indíquelos con --nombre "..." y --rol ...');
        return;
    }
    if (!confirmar) {
        console.log('Vista previa: no se modificó nada. Para restaurar, agregue --confirmar.');
        return;
    }

    // 3. Recrear la cuenta con el mismo _id y una contraseña aleatoria que no se muestra
    const ahora = new Date();
    await usuarios.insertOne({
        _id: id,
        nombre_completo: nombre,
        correo_institucional: correo,
        password_hash: await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10),
        rol,
        dependencia_id: dependencias[0]?._id || null,
        supervisor_id: null,
        apoyo_supervision_id: null,
        plantilla_predeterminada: 'COMPLETA',
        activo: true,
        intentos_fallidos: 0,
        bloqueado_hasta: null,
        token_recuperacion: null,
        token_expiracion: null,
        password_changed_at: null,
        createdAt: ahora,
        updatedAt: ahora
    });
    await db.collection('historial_auditoria').insertOne({
        accion: 'RESTAURAR_USUARIO',
        entidad_afectada: 'usuarios',
        detalles: { usuario_restaurado: id, correo, origen: 'scripts/restaurarUsuarioEliminado.js' },
        createdAt: ahora,
        updatedAt: ahora
    });
    console.log('Cuenta restaurada y activa. Asígnele una contraseña en Usuarios > Editar.');
    console.log('Si tenía cédula, teléfono o cargo, complételos también ahí (el borrado no los conservó).');
})()
    .catch((err) => {
        console.error('Error:', err.message);
        process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
