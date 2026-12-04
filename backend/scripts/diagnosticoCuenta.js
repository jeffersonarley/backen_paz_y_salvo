// Diagnóstico de una cuenta (solo lectura): muestra correo, rol, estado y bloqueo, y comprueba
// si una contraseña escrita coincide con la guardada. No modifica nada ni muestra secretos.
//
// Uso (desde backend/):
//   $env:DB_URI = Read-Host "URI de Atlas"
//   node scripts/diagnosticoCuenta.js <id | correo | documento>
const dns = require('dns');
const readline = require('readline');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');

const URI = process.env.DB_URI;
const buscado = (process.argv[2] || '').trim();

if (!URI) {
    console.error('Defina DB_URI antes de ejecutar (no se muestra en pantalla).');
    process.exit(1);
}
if (!buscado) {
    console.error('Indique el id, el correo o el documento de la cuenta.');
    process.exit(1);
}
if (URI.startsWith('mongodb+srv://')) dns.setServers(['8.8.8.8', '1.1.1.1']);

// Pide la contraseña sin mostrarla en pantalla
const preguntarOculto = (texto) => new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(texto)) rl.output.write(s); };
    rl.question(texto, (respuesta) => { rl.close(); process.stdout.write('\n'); resolve(respuesta); });
});

const fecha = (d) => (d ? new Date(d).toLocaleString('es-CO', { timeZone: 'America/Bogota' }) : '—');

(async () => {
    await mongoose.connect(URI);
    const usuarios = mongoose.connection.db.collection('usuarios');

    let filtro;
    if (mongoose.isValidObjectId(buscado) && /^[a-f0-9]{24}$/i.test(buscado)) filtro = { _id: new mongoose.Types.ObjectId(buscado) };
    else if (buscado.includes('@')) filtro = { correo_institucional: buscado.toLowerCase() };
    else filtro = { documento: buscado.replace(/\D/g, '') };

    const u = await usuarios.findOne(filtro);
    if (!u) {
        console.log('No existe ninguna cuenta con ese dato.');
    } else {
        const ahora = new Date();
        console.log('Cuenta encontrada:');
        console.log('  id ..................', String(u._id));
        console.log('  nombre ..............', u.nombre_completo);
        console.log('  correo (para ingresar)', u.correo_institucional);
        console.log('  documento ...........', u.documento || '—');
        console.log('  rol .................', u.rol);
        console.log('  activa ..............', u.activo === false ? 'NO (deshabilitada: el ingreso responde "Usuario deshabilitado")' : 'sí');
        console.log('  bloqueada hasta .....', u.bloqueado_hasta && ahora < u.bloqueado_hasta ? fecha(u.bloqueado_hasta) : 'no está bloqueada');
        console.log('  intentos fallidos ...', u.intentos_fallidos || 0);
        console.log('  creada ..............', fecha(u._id.getTimestamp()));
        console.log('  última modificación .', fecha(u.updatedAt));
        console.log('  debe cambiar clave ..', u.password_changed_at ? 'no' : 'sí (la asignó un administrador)');

        const clave = await preguntarOculto('Escriba la contraseña que intenta usar (Enter para omitir): ');
        if (clave) {
            const coincide = await bcrypt.compare(clave, u.password_hash || '');
            console.log(coincide ? '  → La contraseña COINCIDE con la guardada.' : '  → La contraseña NO coincide con la guardada.');
        }
    }
    await mongoose.disconnect();
    process.exit(0);
})().catch((e) => {
    console.error('Error:', e.message);
    process.exit(1);
});
