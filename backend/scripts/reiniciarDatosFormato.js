// Reinicia la base de datos con los usuarios y dependencias del formato GCCON-F-088.
//
//   1. Borra TODOS los datos (contratos, bienes, firmas, adjuntos, auditoría, dependencias
//      y usuarios), conservando únicamente la(s) cuenta(s) de Administrador.
//   2. Crea las dependencias del formato con sus responsables oficiales.
//   3. Crea el Supervisor del contrato (fila 14) y 5 contratistas de PRUEBA asignados a él.
//
// Todas las cuentas nuevas quedan con la contraseña predeterminada 12345678 y deben
// cambiarla al iniciar sesión por primera vez (password_changed_at = null).
//
// La base se toma de DB_URI (nunca se imprime). Sin --confirmar solo muestra lo que haría.
//
//   PowerShell:  $env:DB_URI = "<uri>"; node scripts/reiniciarDatosFormato.js            (simulación)
//                $env:DB_URI = "<uri>"; node scripts/reiniciarDatosFormato.js --confirmar
//
// Si hay más de un Administrador, se conservan todos salvo que se indique cuál con
// CONSERVAR_ADMIN=<correo>.

const dns = require('dns');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');

const URI = process.env.DB_URI;

// Algunas redes no resuelven los registros SRV de mongodb+srv:// (querySrv ETIMEOUT):
// para esa consulta se usan DNS públicos (se pueden cambiar con DNS_SERVERS=ip1,ip2).
if (URI && URI.startsWith('mongodb+srv://')) {
    dns.setServers((process.env.DNS_SERVERS || '8.8.8.8,1.1.1.1').split(',').map((s) => s.trim()).filter(Boolean));
}
const CONFIRMAR = process.argv.includes('--confirmar');
const PASSWORD_PREDETERMINADA = '12345678';
const BCRYPT_ROUNDS = 12;

// Dependencias del formato (los nombres coinciden con los alias de src/constants/plantillas.js)
// [nombre de la dependencia, [correos de sus responsables]]
const DEPENDENCIAS = [
    ['Gestión de TIC', ['franklin.chacon@sena.edu.co']],
    ['Administración de Documentos', ['hilda.ramirez@sena.edu.co']],
    ['Entrega Carné / Secretaría General', ['johon.sanabria@sena.edu.co']],
    ['Almacén e Inventarios', ['almacen.inventarios@sena.edu.co']],
    ['Servicios Generales, Adquisiciones', ['juan.silva@sena.edu.co']],
    ['Contabilidad', ['zaida.melgarejo@sena.edu.co']],
    ['Tesorería', ['nelcy.mayorga@sena.edu.co']],
    ['Coordinación Académica', ['johon.sanabria@sena.edu.co']],
    ['Biblioteca', ['andrea.celis@sena.edu.co', 'yudith.martinez@sena.edu.co']],
    ['Líder SIGA', ['zaida.garcia@sena.edu.co']],
    ['Administración Educativa', ['erika.gomez@sena.edu.co']],
    ['Apoyo al Seguimiento de los Procesos Administrativos y Novedades', ['nelson.duarte@sena.edu.co', 'eileen.hurtado@sena.edu.co']],
    ['Apoyo Etapa Productiva', ['karen.garcia@sena.edu.co']],
];

// Responsables de área del formato: [nombre, correo, cargo]
const RESPONSABLES = [
    ['Franklin Rolando Chacon Lopez', 'franklin.chacon@sena.edu.co', 'Gestión de TIC'],
    ['Hilda Lucia Ramirez Alvarado', 'hilda.ramirez@sena.edu.co', 'Administración de Documentos'],
    // El formato no trae nombre para Almacén: cuenta genérica para que la fila tenga quién firme
    ['Responsable Almacén e Inventarios', 'almacen.inventarios@sena.edu.co', 'Almacén e Inventarios'],
    ['Juan David Silva Guierrez', 'juan.silva@sena.edu.co', 'Servicios Generales, Adquisiciones'],
    ['Zaida Leny Melgarejo Ballesteros', 'zaida.melgarejo@sena.edu.co', 'Contabilidad'],
    ['Nelcy Mabel Mayorga Pinto', 'nelcy.mayorga@sena.edu.co', 'Tesorería'],
    ['Andrea Juliana Celis Camacho', 'andrea.celis@sena.edu.co', 'Biblioteca'],
    ['Yudith Milagros Martinez Bautista', 'yudith.martinez@sena.edu.co', 'Biblioteca'],
    ['Zaida Jeleidy Garcia Jaimes', 'zaida.garcia@sena.edu.co', 'Líder SIGA'],
    ['Erika Johana Gómez Verdugo', 'erika.gomez@sena.edu.co', 'Administración Educativa'],
    ['Nelson Fabian Duarte Peñaloza', 'nelson.duarte@sena.edu.co', 'Apoyo al Seguimiento de Procesos Administrativos'],
    ['Eileen Erlensi Hurtado Ariza', 'eileen.hurtado@sena.edu.co', 'Apoyo al Seguimiento de Procesos Administrativos'],
    ['Karen Andrea Garcia Carreño', 'karen.garcia@sena.edu.co', 'Apoyo Etapa Productiva'],
];

// Fila 14: Supervisor de contrato. Johon Fredy usa una sola cuenta: es el Supervisor y además
// responde por Entrega Carné / Secretaría General y Coordinación Académica (firma esas filas).
const SUPERVISOR = ['Johon Fredy Sanabria Muñoz', 'johon.sanabria@sena.edu.co', 'Supervisor de Contrato / Secretaría General / Coordinación Académica'];

// Contratistas de PRUEBA (datos ficticios)
const CONTRATISTAS = [1, 2, 3, 4, 5].map((n) => [
    `Contratista Prueba ${n}`,
    `contratista${n}.prueba@correo.com`,
    'Contratista (PRUEBA)',
]);

// Colecciones que se vacían por completo (los usuarios se tratan aparte)
const COLECCIONES_A_VACIAR = [
    'contratos_gccon_f088',
    'bienes_entregados',
    'trazabilidad_firmas',
    'adjuntos_contrato',
    'historial_auditoria',
    'dependencias_areas',
];

async function main() {
    if (!URI) {
        console.error('Defina la variable de entorno DB_URI con la cadena de conexión de la base a reiniciar.');
        process.exit(1);
    }

    const conexion = mongoose.createConnection(URI, { serverSelectionTimeoutMS: 20000 });
    await conexion.asPromise();
    const db = conexion.db;
    console.log(`Base de datos: ${db.databaseName}${CONFIRMAR ? '' : '   (SIMULACIÓN: no se modifica nada; use --confirmar)'}`);

    const usuarios = db.collection('usuarios');

    // --- Administradores que se conservan ---
    const admins = await usuarios.find({ rol: 'Administrador' }).project({ nombre_completo: 1, correo_institucional: 1 }).toArray();
    if (admins.length === 0) {
        console.error('No hay ningún Administrador en esta base: no se borra nada.');
        await conexion.close();
        process.exit(1);
    }
    let conservar = admins;
    if (process.env.CONSERVAR_ADMIN) {
        conservar = admins.filter((a) => a.correo_institucional === process.env.CONSERVAR_ADMIN.toLowerCase().trim());
        if (conservar.length === 0) {
            console.error('CONSERVAR_ADMIN no coincide con ningún Administrador. Administradores:');
            admins.forEach((a) => console.error(`  - ${a.correo_institucional}`));
            await conexion.close();
            process.exit(1);
        }
    }
    console.log('Administrador(es) que se conservan:');
    conservar.forEach((a) => console.log(`  - ${a.nombre_completo} <${a.correo_institucional}>`));
    const idsConservar = conservar.map((a) => a._id);

    // --- Lo que se va a borrar ---
    const existentes = new Set((await db.listCollections().toArray()).map((c) => c.name));
    console.log('Se borrará:');
    for (const nombre of COLECCIONES_A_VACIAR) {
        const n = existentes.has(nombre) ? await db.collection(nombre).countDocuments() : 0;
        console.log(`  ${nombre.padEnd(24)} ${n} documento(s)`);
    }
    console.log(`  ${'usuarios'.padEnd(24)} ${await usuarios.countDocuments({ _id: { $nin: idsConservar } })} documento(s)`);
    const otras = [...existentes].filter((n) => !COLECCIONES_A_VACIAR.includes(n) && n !== 'usuarios' && !n.startsWith('system.'));
    if (otras.length) console.log(`No se tocan: ${otras.join(', ')}`);

    // Correos nuevos que choquen con un Administrador conservado
    const correosNuevos = [...RESPONSABLES, SUPERVISOR, ...CONTRATISTAS].map((u) => u[1]);
    const choque = conservar.find((a) => correosNuevos.includes(a.correo_institucional));
    if (choque) {
        console.error(`El correo ${choque.correo_institucional} ya es de un Administrador: ajuste la lista.`);
        await conexion.close();
        process.exit(1);
    }

    console.log(`Se crearán ${DEPENDENCIAS.length} dependencias, ${RESPONSABLES.length} responsables, 1 supervisor (también responsable de 2 dependencias) y ${CONTRATISTAS.length} contratistas.`);

    if (!CONFIRMAR) {
        await conexion.close();
        return;
    }

    // --- Borrado ---
    for (const nombre of COLECCIONES_A_VACIAR) {
        if (existentes.has(nombre)) await db.collection(nombre).deleteMany({});
    }
    await usuarios.deleteMany({ _id: { $nin: idsConservar } });
    // Los administradores conservados quedan sin dependencia ni supervisor colgando
    await usuarios.updateMany({ _id: { $in: idsConservar } }, { $set: { dependencia_id: null, supervisor_id: null, apoyo_supervision_id: null } });
    console.log('Datos borrados.');

    // --- Creación ---
    const password_hash = await bcrypt.hash(PASSWORD_PREDETERMINADA, BCRYPT_ROUNDS);
    const ahora = new Date();
    const base = (nombre, correo, cargo, rol) => ({
        nombre_completo: nombre,
        correo_institucional: correo,
        password_hash,
        rol,
        cargo,
        activo: true,
        intentos_fallidos: 0,
        bloqueado_hasta: null,
        token_recuperacion: null,
        token_expiracion: null,
        dependencia_id: null,
        supervisor_id: null,
        apoyo_supervision_id: null,
        plantilla_predeterminada: 'COMPLETA',
        // null = debe cambiar la contraseña al iniciar sesión
        password_changed_at: null,
        createdAt: ahora,
        updatedAt: ahora,
    });

    const ids = {};
    for (const [nombre, correo, cargo] of RESPONSABLES) {
        ids[correo] = (await usuarios.insertOne(base(nombre, correo, cargo, 'ResponsableArea'))).insertedId;
    }
    const supervisorId = (await usuarios.insertOne(base(...SUPERVISOR, 'Supervisor'))).insertedId;
    ids[SUPERVISOR[1]] = supervisorId;
    for (const [nombre, correo, cargo] of CONTRATISTAS) {
        await usuarios.insertOne({ ...base(nombre, correo, cargo, 'Contratista'), supervisor_id: supervisorId });
    }

    const dependencias = db.collection('dependencias_areas');
    for (const [nombre, correos] of DEPENDENCIAS) {
        const responsables = correos.map((c) => ids[c]);
        const { insertedId } = await dependencias.insertOne({
            nombre_dependencia: nombre,
            activo: true,
            responsable_id: responsables[0],
            responsables_ids: responsables,
            createdAt: ahora,
            updatedAt: ahora,
        });
        // Dependencia principal de cada responsable (la primera que tenga)
        await usuarios.updateMany({ _id: { $in: responsables }, dependencia_id: null }, { $set: { dependencia_id: insertedId } });
    }

    await db.collection('historial_auditoria').insertOne({
        usuario_id: idsConservar[0],
        accion: 'REINICIO_DATOS',
        entidad_afectada: 'Sistema',
        detalles: { script: 'reiniciarDatosFormato.js', dependencias: DEPENDENCIAS.length, usuarios_creados: RESPONSABLES.length + 1 + CONTRATISTAS.length },
        createdAt: ahora,
        updatedAt: ahora,
    });

    console.log('Listo. Cuentas creadas (contraseña predeterminada; deben cambiarla al ingresar):');
    for (const [, correo] of RESPONSABLES) console.log(`  ResponsableArea ${correo}`);
    console.log(`  Supervisor      ${SUPERVISOR[1]}`);
    for (const [, correo] of CONTRATISTAS) console.log(`  Contratista     ${correo}`);

    await conexion.close();
}

main().catch(async (error) => {
    console.error('Error:', error.message);
    process.exit(1);
});
