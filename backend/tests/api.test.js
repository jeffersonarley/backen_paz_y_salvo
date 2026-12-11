process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_secret';
process.env.EMAIL_USER = '';
process.env.EMAIL_PASS = '';
process.env.RATE_LIMIT_MAX = '1000';
process.env.CORS_ORIGIN = '';

const mongoose = require('mongoose');
const request = require('supertest');
const bcrypt = require('bcrypt');
const app = require('../src/app');

const Usuario = require('../src/models/Usuario');
const DependenciaArea = require('../src/models/DependenciaArea');
const Contrato = require('../src/models/Contrato');
const BienEntregado = require('../src/models/BienEntregado');
const TrazabilidadFirma = require('../src/models/TrazabilidadFirma');
const HistorialAuditoria = require('../src/models/HistorialAuditoria');
const { hashToken } = require('../src/utils/tokens');

// Cuentas de prueba como si ya hubieran cambiado su contraseña inicial; las que deben
// cambiarla se crean con password_changed_at: null
const crearUsuario = (datos) => Usuario.create({ password_changed_at: new Date(Date.now() - 60000), ...datos });

const TEST_DB = process.env.MONGODB_URI_TEST || 'mongodb://127.0.0.1:27017/pazysalvo_sena_test';
const PASS = 'ClaveSegura123!';

// Certificado de Mi Inventario (PDF mínimo) que el contratista adjunta antes de enviar
const PDF_CERTIFICADO = Buffer.from('%PDF-1.4 certificado Mi Inventario PRUEBA').toString('base64');
const { esDiaHabil } = require('../src/utils/festivos');
// Lunes (al menos 7 días adelante) tal que él y los días a esas distancias sean hábiles: así
// las pruebas no fallan cuando cae un festivo (en Colombia muchos se trasladan al lunes)
function lunesHabilFuturo(distancias = [18]) {
  const d = new Date(Date.now() + 7 * 86400000);
  const texto = (base, dias) => new Date(base.getTime() + dias * 86400000).toISOString().slice(0, 10);
  while (d.getUTCDay() !== 1 || ![0, ...distancias].every((n) => esDiaHabil(texto(d, n)))) {
    d.setTime(d.getTime() + 86400000);
  }
  return d;
}
// Las fechas del contrato son obligatorias para enviar; los borradores de prueba que no las
// traen reciben unas válidas (lunes y viernes hábiles de semanas futuras)
// (también el objeto contractual, el número SECOP y la fecha del contrato, que se exigen al enviar)
// Un número SECOP distinto por solicitud: un contrato de SECOP tiene un solo trámite
let siguienteSecopPrueba = 8100000;
async function asegurarFechas(id) {
  const c = await Contrato.findById(id).select('fecha_inicio fecha_fin objeto_contractual numero_secop fecha_contrato');
  if (!c) return;
  const datos = {};
  if (!c.objeto_contractual) datos.objeto_contractual = 'Objeto contractual PRUEBA';
  if (!c.numero_secop) datos.numero_secop = `CO1.PCCNTR.${siguienteSecopPrueba++}`;
  if (!c.fecha_contrato) datos.fecha_contrato = new Date(Date.now() - 30 * 86400000);
  if (!c.fecha_inicio || !c.fecha_fin) {
    const inicio = lunesHabilFuturo([18]);
    datos.fecha_inicio = inicio;
    datos.fecha_fin = new Date(inicio.getTime() + 18 * 86400000);
  }
  if (Object.keys(datos).length) await Contrato.updateOne({ _id: id }, { $set: datos });
}
async function enviarConCertificado(id, token) {
  await asegurarFechas(id);
  await request(app).post(`/api/contratos/${id}/adjunto`).set('Authorization', `Bearer ${token}`)
    .send({ nombre: 'certificado-miinventario.pdf', archivo_base64: PDF_CERTIFICADO });
  return request(app).put(`/api/contratos/${id}/enviar`).set('Authorization', `Bearer ${token}`);
}


let admin, supervisor, contratista, responsable, area;

async function login(correo, password = PASS) {
  return request(app).post('/api/auth/login').send({ correo_institucional: correo, password });
}

beforeAll(async () => {
  await mongoose.connect(TEST_DB);
  await mongoose.connection.dropDatabase();
  // Al borrar la base se pierden los índices que Mongoose crea al conectar (por ejemplo, el único
  // de numero_contrato); sin ellos las pruebas de solicitudes simultáneas fallaban a veces
  await Promise.all(mongoose.modelNames().map((nombre) => mongoose.model(nombre).syncIndexes()));

  const hash = await bcrypt.hash(PASS, 8);

  area = await DependenciaArea.create({ nombre_dependencia: 'Area Prueba', activo: true });

  admin = await crearUsuario({ nombre_completo: 'Admin Test', correo_institucional: 'admin.test@institucion.edu.co', password_hash: hash, rol: 'Administrador' });
  supervisor = await crearUsuario({ nombre_completo: 'Supervisor Test', correo_institucional: 'sup.test@institucion.edu.co', password_hash: hash, rol: 'Supervisor' });
  contratista = await crearUsuario({ nombre_completo: 'Contratista Test', correo_institucional: 'cont.test@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
  responsable = await crearUsuario({ nombre_completo: 'Responsable Test', correo_institucional: 'resp.test@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea', dependencia_id: area._id });
});

afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

describe('Autenticación (Flujo 1)', () => {
  test('login exitoso devuelve token y rol', async () => {
    const res = await login(admin.correo_institucional);
    expect(res.status).toBe(200);
    expect(res.body.token).toBeDefined();
    expect(res.body.usuario.rol).toBe('Administrador');
  });

  test('login con credenciales inválidas devuelve 401', async () => {
    const res = await login('noexiste@institucion.edu.co');
    expect(res.status).toBe(401);
  });

  test('usuario deshabilitado no puede iniciar sesión', async () => {
    await crearUsuario({ nombre_completo: 'Inactivo', correo_institucional: 'inactivo@institucion.edu.co', password_hash: await bcrypt.hash(PASS, 8), rol: 'Contratista', activo: false });
    const res = await login('inactivo@institucion.edu.co');
    expect(res.status).toBe(401);
  });

  test('bloqueo tras 10 intentos fallidos (403)', async () => {
    await crearUsuario({ nombre_completo: 'Bloqueo', correo_institucional: 'bloqueo@institucion.edu.co', password_hash: await bcrypt.hash(PASS, 8), rol: 'Contratista' });
    for (let i = 0; i < 10; i++) {
      await login('bloqueo@institucion.edu.co', 'ClaveMala123!');
    }
    const res = await login('bloqueo@institucion.edu.co', 'ClaveMala123!');
    expect(res.status).toBe(403);
  });
});

describe('Jerarquía de usuarios (RF-009, RF-011)', () => {
  test('admin crea supervisor (201)', async () => {
    const token = (await login(admin.correo_institucional)).body.token;
    const res = await request(app).post('/api/usuarios').set('Authorization', `Bearer ${token}`).send({ nombre_completo: 'Sup Nuevo', correo_institucional: 'sup.nuevo@institucion.edu.co', password: PASS, rol: 'Supervisor', documento: '1095888016' });
    expect(res.status).toBe(201);
    // Crear un Supervisor auto-genera una dependencia activa "X - Supervisión". Se desactiva para
    // que no contamine los flujos de firma posteriores, que asumen un número conocido de áreas.
    await DependenciaArea.updateOne({ nombre_dependencia: 'Sup Nuevo - Supervisión' }, { activo: false });
  });

  test('supervisor crea contratista (201)', async () => {
    const token = (await login(supervisor.correo_institucional)).body.token;
    const res = await request(app).post('/api/usuarios').set('Authorization', `Bearer ${token}`).send({ nombre_completo: 'Cont Nuevo', correo_institucional: 'cont.nuevo@empresa.edu', password: PASS, rol: 'Contratista', documento: '1095888002' });
    expect(res.status).toBe(201);
  });

  test('supervisor NO crea administrador (403)', async () => {
    const token = (await login(supervisor.correo_institucional)).body.token;
    const res = await request(app).post('/api/usuarios').set('Authorization', `Bearer ${token}`).send({ nombre_completo: 'X', correo_institucional: 'x@institucion.edu.co', password: PASS, rol: 'Administrador' });
    expect(res.status).toBe(403);
  });

  test('contraseña débil es rechazada (400)', async () => {
    const token = (await login(supervisor.correo_institucional)).body.token;
    const res = await request(app).post('/api/usuarios').set('Authorization', `Bearer ${token}`).send({ nombre_completo: 'Usuario Debil', correo_institucional: 'debil@empresa.edu', password: 'abc', rol: 'Contratista' });
    expect(res.status).toBe(400);
  });
});

describe('Flujo contractual completo (Flujos 2-4)', () => {
  let contratoId;
  let tokenC, tokenS, tokenR, tokenA;

  beforeAll(async () => {
    tokenA = (await login(admin.correo_institucional)).body.token;
    tokenS = (await login(supervisor.correo_institucional)).body.token;
    tokenC = (await login(contratista.correo_institucional)).body.token;
    tokenR = (await login(responsable.correo_institucional)).body.token;
  });

  test('crear contrato con bienes (201)', async () => {
    const res = await request(app).post('/api/contratos/nuevo').set('Authorization', `Bearer ${tokenC}`).send({
      numero: 'CT-TEST-001', telefono: '3001112233', dependencia: area._id.toString(),
      bienes: [{ descripcion: 'Laptop', codigo_inventario: 'INV-T-1', estado_bien: 'Bueno' }]
    });
    expect(res.status).toBe(201);
    contratoId = res.body.contrato._id;
  });

  test('rechaza bien sin código (400)', async () => {
    const res = await request(app).post('/api/contratos/nuevo').set('Authorization', `Bearer ${tokenC}`).send({
      numero: 'CT-TEST-002', telefono: '3000000000', dependencia: area._id.toString(),
      bienes: [{ descripcion: 'Sin código' }]
    });
    expect(res.status).toBe(400);
  });

  test('el supervisor no puede aprobar un Borrador: primero el contratista lo envía (409)', async () => {
    const res = await request(app).put(`/api/contratos/evaluar/${contratoId}`).set('Authorization', `Bearer ${tokenS}`).send({ aprobado: true, firma_supervisor: PNG_1X1 });
    expect(res.status).toBe(409);
    expect(res.body.mensaje).toMatch(/enviarla a revisión/i);
    expect((await Contrato.findById(contratoId)).estado).toBe('Borrador');
  });

  test('el contratista envía su solicitud a revisión (200, EnProceso) y ya no puede editarla', async () => {
    const res = await enviarConCertificado(contratoId, tokenC);
    expect(res.status).toBe(200);
    expect(res.body.contrato.estado).toBe('EnProceso');
    const editar = await request(app).put(`/api/contratos/${contratoId}`).set('Authorization', `Bearer ${tokenC}`).send({ telefono: '3009999999' });
    expect(editar.status).toBe(409);
    const formato = await request(app).put(`/api/contratos/${contratoId}/formato`).set('Authorization', `Bearer ${tokenC}`).send({ ciudad: 'Socorro' });
    expect(formato.status).toBe(409);
    expect((await enviarConCertificado(contratoId, tokenC)).status).toBe(409);
  });

  test('admin no puede evaluar (403)', async () => {
    const res = await request(app).put(`/api/contratos/evaluar/${contratoId}`).set('Authorization', `Bearer ${tokenA}`).send({ aprobado: true, firma_supervisor: PNG_1X1 });
    expect(res.status).toBe(403);
  });

  test('supervisor evalúa y abre firmas (200)', async () => {
    const res = await request(app).put(`/api/contratos/evaluar/${contratoId}`).set('Authorization', `Bearer ${tokenS}`).send({ aprobado: true, firma_supervisor: PNG_1X1 });
    expect(res.status).toBe(200);
    expect(res.body.contrato.estado).toBe('Pendiente de Firmas');
  });

  test('responsable aprueba firma y pasa a firma del contratista (200)', async () => {
    // Sin la imagen de la firma no se aprueba (antes quedaba aprobada en blanco)
    const sinFirma = await request(app).post('/api/firmas/procesar').set('Authorization', `Bearer ${tokenR}`).send({ contratoId, accion: 'Aprobar' });
    expect(sinFirma.status).toBe(400);
    expect(sinFirma.body.mensaje).toMatch(/Dibuje su firma/);
    expect((await Contrato.findById(contratoId)).estado).toBe('Pendiente de Firmas');

    const res = await request(app).post('/api/firmas/procesar').set('Authorization', `Bearer ${tokenR}`).send({ contratoId, accion: 'Aprobar', firma_base64: PNG_1X1 });
    expect(res.status).toBe(200);
    const c = await Contrato.findById(contratoId);
    expect(c.estado).toBe('Pendiente de Firma del Contratista');
  });

  test('contratista firma y cierra el paz y salvo (200)', async () => {
    const res = await request(app).put(`/api/contratos/${contratoId}/firma-contratista`).set('Authorization', `Bearer ${tokenC}`).send({ firma_contratista: PNG_1X1 });
    expect(res.status).toBe(200);
    const c = await Contrato.findById(contratoId);
    expect(c.estado).toBe('Finalizado');
  });

  test('un trámite Finalizado no admite cambios de firma, datos del formato ni adjunto (409)', async () => {
    const auth = { Authorization: `Bearer ${tokenC}` };
    const antes = await Contrato.findById(contratoId);

    const firma = await request(app).put(`/api/contratos/${contratoId}/firma-contratista`).set(auth).send({ firma_contratista: null });
    expect(firma.status).toBe(409);
    const formato = await request(app).put(`/api/contratos/${contratoId}/formato`).set(auth).send({ ciudad: 'Socorro' });
    expect(formato.status).toBe(409);
    const adjunto = await request(app).post(`/api/contratos/${contratoId}/adjunto`).set(auth)
      .send({ nombre: 'x.pdf', archivo_base64: Buffer.from('%PDF-1.4 prueba').toString('base64') });
    expect(adjunto.status).toBe(409);

    const despues = await Contrato.findById(contratoId);
    expect(despues.hash_firma_contratista).toBe(antes.hash_firma_contratista);
    expect(despues.ciudad).toBe(antes.ciudad);
    // Solo hubo una finalización
    const finalizaciones = await HistorialAuditoria.countDocuments({ accion: 'FINALIZAR_CONTRATO', 'detalles.contrato_id': antes._id });
    expect(finalizaciones).toBe(1);
  });

  test('contratista consulta sus solicitudes (200)', async () => {
    const res = await request(app).get('/api/contratos/mis-solicitudes').set('Authorization', `Bearer ${tokenC}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  test('descargar PDF (200)', async () => {
    const res = await request(app).get(`/api/contratos/${contratoId}/pdf`).set('Authorization', `Bearer ${tokenC}`);
    expect(res.status).toBe(200);
  });
});

describe('Recuperación y cambio de contraseña (Flujo 5, RF-015)', () => {
  test('recuperar genera token efímero', async () => {
    const res = await request(app).post('/api/auth/recuperar').send({ correo_institucional: contratista.correo_institucional });
    expect(res.status).toBe(200);
    const u = await Usuario.findOne({ correo_institucional: contratista.correo_institucional });
    expect(u.token_recuperacion).toBeTruthy();
    // Se guarda el hash SHA-256 (64 hex), no el token en claro
    expect(u.token_recuperacion).toMatch(/^[a-f0-9]{64}$/);
  });

  test('restablecer con token válido (200)', async () => {
    // El token en claro solo viaja por correo: se simula uno y se guarda su hash
    const tokenClaro = 'a'.repeat(64);
    await Usuario.updateOne(
      { correo_institucional: contratista.correo_institucional },
      { token_recuperacion: hashToken(tokenClaro), token_expiracion: new Date(Date.now() + 60000) }
    );
    const res = await request(app).post('/api/auth/restablecer').send({ token: tokenClaro, nueva_password: 'NuevaClave123!' });
    expect(res.status).toBe(200);
    // El propio hash guardado NO sirve como token (no se puede usar una BD filtrada)
    const reuso = await request(app).post('/api/auth/restablecer').send({ token: hashToken(tokenClaro), nueva_password: 'OtraClave123!' });
    expect(reuso.status).toBe(400);
  });

  test('el enlace se comprueba al abrirlo: vigente, vencido a los 15 minutos y ya usado', async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const u = await crearUsuario({ nombre_completo: 'Recupera PRUEBA', correo_institucional: 'recupera.prueba@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    const tokenClaro = 'c'.repeat(64);

    // Vigente: la página puede mostrar el formulario
    await Usuario.updateOne({ _id: u._id }, { token_recuperacion: hashToken(tokenClaro), token_expiracion: new Date(Date.now() + 60000) });
    const vigente = await request(app).post('/api/auth/restablecer/validar').send({ token: tokenClaro });
    expect(vigente.status).toBe(200);
    expect(vigente.body.valido).toBe(true);

    // Vencido: ni se valida ni permite cambiar la contraseña
    await Usuario.updateOne({ _id: u._id }, { token_expiracion: new Date(Date.now() - 1000) });
    const vencido = await request(app).post('/api/auth/restablecer/validar').send({ token: tokenClaro });
    expect(vencido.status).toBe(400);
    expect(vencido.body.mensaje).toMatch(/expirado/i);
    const cambio = await request(app).post('/api/auth/restablecer').send({ token: tokenClaro, nueva_password: 'Vencida123!' });
    expect(cambio.status).toBe(400);
    expect((await Usuario.findById(u._id)).password_hash).toBe(hash);

    // Ya usado: tras restablecer, el mismo enlace deja de ser válido
    await Usuario.updateOne({ _id: u._id }, { token_expiracion: new Date(Date.now() + 60000) });
    expect((await request(app).post('/api/auth/restablecer').send({ token: tokenClaro, nueva_password: 'Usada1234!' })).status).toBe(200);
    expect((await request(app).post('/api/auth/restablecer/validar').send({ token: tokenClaro })).status).toBe(400);

    // Un objeto en lugar de texto no sirve para adivinar
    expect((await request(app).post('/api/auth/restablecer/validar').send({ token: { $ne: null } })).status).toBe(400);
    await Usuario.deleteOne({ _id: u._id });
  });

  test('el mismo enlace enviado dos veces a la vez restablece una sola vez', async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const u = await crearUsuario({ nombre_completo: 'Recupera Doble PRUEBA', correo_institucional: 'recupera.doble@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    const tokenClaro = 'd'.repeat(64);
    await Usuario.updateOne({ _id: u._id }, { token_recuperacion: hashToken(tokenClaro), token_expiracion: new Date(Date.now() + 60000) });
    const rs = await Promise.all(['DobleUno123!', 'DobleDos123!'].map((p) => request(app).post('/api/auth/restablecer').send({ token: tokenClaro, nueva_password: p })));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 400]);
    const ganadora = rs[0].status === 200 ? 'DobleUno123!' : 'DobleDos123!';
    expect(await bcrypt.compare(ganadora, (await Usuario.findById(u._id)).password_hash)).toBe(true);
    await Usuario.deleteOne({ _id: u._id });
  });

  test('se puede recuperar con el número de documento, igual que en el login', async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const u = await crearUsuario({ nombre_completo: 'Documento PRUEBA', correo_institucional: 'documento.prueba@institucion.edu.co', documento: '1095777666', password_hash: hash, rol: 'Contratista' });
    const res = await request(app).post('/api/auth/recuperar').send({ correo_institucional: '1.095.777.666' });
    expect(res.status).toBe(200);
    expect((await Usuario.findById(u._id)).token_recuperacion).toMatch(/^[a-f0-9]{64}$/);
    // Un documento que no existe responde igual (no revela qué cuentas hay)
    const otro = await request(app).post('/api/auth/recuperar').send({ correo_institucional: '9999999999' });
    expect(otro.status).toBe(200);
    expect(otro.body.mensaje).toBe(res.body.mensaje);
    await Usuario.deleteOne({ _id: u._id });
  });

  test('al restablecer no se acepta la misma contraseña y se devuelve el correo para el login', async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const u = await crearUsuario({ nombre_completo: 'Repite PRUEBA', correo_institucional: 'repite.prueba@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    const tokenClaro = 'd'.repeat(64);
    await Usuario.updateOne({ _id: u._id }, { token_recuperacion: hashToken(tokenClaro), token_expiracion: new Date(Date.now() + 60000) });

    const igual = await request(app).post('/api/auth/restablecer').send({ token: tokenClaro, nueva_password: PASS });
    expect(igual.status).toBe(400);
    expect(igual.body.mensaje).toMatch(/diferente de la anterior/i);
    // El enlace sigue sirviendo para intentarlo con otra
    const ok = await request(app).post('/api/auth/restablecer').send({ token: tokenClaro, nueva_password: 'Distinta123!' });
    expect(ok.status).toBe(200);
    expect(ok.body.correo).toBe('repite.prueba@institucion.edu.co');
    await Usuario.deleteOne({ _id: u._id });
  });

  test('cambiar contraseña con política (200/400)', async () => {
    const token = (await login(contratista.correo_institucional, 'NuevaClave123!')).body.token;
    const debil = await request(app).put('/api/auth/cambiar-password').set('Authorization', `Bearer ${token}`).send({ password_actual: 'NuevaClave123!', nueva_password: 'corta' });
    expect(debil.status).toBe(400);
  });
});


// ---------------------------------------------------------------------------
// Pruebas de las correcciones de seguridad y de flujo
// ---------------------------------------------------------------------------
const PNG_1X1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('Seguridad', () => {
  test('los errores de validación se unen sin doble punto', async () => {
    const res = await request(app).post('/api/auth/login').send({});
    expect(res.status).toBe(400);
    expect(res.body.mensaje).not.toMatch(/\.\./);
    expect(res.body.mensaje).toMatch(/documento\. La contraseña es obligatoria\.$/);
  });

  test('activar/desactivar exige un booleano: el texto "false" no activa la cuenta', async () => {
    const tokenA = (await login(admin.correo_institucional)).body.token;
    const res = await request(app).patch(`/api/usuarios/estado/${responsable._id}`)
      .set({ Authorization: `Bearer ${tokenA}` }).send({ activo: 'false' });
    expect(res.status).toBe(400);
    expect((await Usuario.findById(responsable._id)).activo).not.toBe(false);
  });

  test('/api/test-db ya no existe (404)', async () => {
    const res = await request(app).get('/api/test-db');
    expect(res.status).toBe(404);
  });

  test('login con objeto NoSQL en lugar de correo es rechazado (400)', async () => {
    const res = await request(app).post('/api/auth/login').send({ correo_institucional: { $ne: null }, password: { $ne: null } });
    expect(res.status).toBe(400);
    expect(res.body.token).toBeUndefined();
  });

  test('recuperar con objeto NoSQL es rechazado (400) y no genera tokens', async () => {
    await Usuario.updateMany({}, { token_recuperacion: null, token_expiracion: null });
    const res = await request(app).post('/api/auth/recuperar').send({ correo_institucional: { $ne: null } });
    expect(res.status).toBe(400);
    expect(await Usuario.countDocuments({ token_recuperacion: { $ne: null } })).toBe(0);
  });

  test('restablecer con {"$ne":null} NO permite tomar la cuenta de otro usuario', async () => {
    const victima = await crearUsuario({
      nombre_completo: 'Victima', correo_institucional: 'victima@empresa.edu', password_hash: await bcrypt.hash(PASS, 8), rol: 'Contratista',
      token_recuperacion: hashToken('t'.repeat(64)), token_expiracion: new Date(Date.now() + 60000)
    });
    const res = await request(app).post('/api/auth/restablecer').send({ token: { $ne: null }, nueva_password: 'HackeoClave123!' });
    expect(res.status).toBe(400);
    const intento = await login('victima@empresa.edu', 'HackeoClave123!');
    expect(intento.status).toBe(401);
    expect((await login(victima.correo_institucional)).status).toBe(200);
  });

  test('credenciales inválidas no revelan intentos restantes ni si el correo existe', async () => {
    const existente = await login('cont.test@empresa.edu', 'ClaveMala123!');
    const inexistente = await login('nadie@empresa.edu', 'ClaveMala123!');
    expect(existente.status).toBe(401);
    expect(inexistente.status).toBe(401);
    expect(existente.body.mensaje).toBe(inexistente.body.mensaje);
    expect(existente.body.mensaje).not.toMatch(/intentos/i);
  });

  test('token con algoritmo "none" es rechazado (401)', async () => {
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const falso = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ id: admin._id, rol: 'Administrador' })}.`;
    const res = await request(app).get('/api/auditoria').set('Authorization', `Bearer ${falso}`);
    expect(res.status).toBe(401);
  });

  test('auditoría: filtra por acción y por días de Colombia, y rechaza filtros inválidos', async () => {
    const token = (await login(admin.correo_institucional)).body.token;
    const auth = { Authorization: `Bearer ${token}` };
    // 4 de diciembre 23:30 en Colombia = 5 de diciembre 04:30 UTC
    await HistorialAuditoria.create([
      { accion: 'PRUEBA_FILTRO', entidad_afectada: 'pruebas', createdAt: new Date('2026-12-05T04:30:00Z') },
      { accion: 'PRUEBA_FILTRO', entidad_afectada: 'pruebas', createdAt: new Date('2026-12-05T15:00:00Z') },
      { accion: 'OTRA_PRUEBA', entidad_afectada: 'pruebas', createdAt: new Date('2026-12-05T16:00:00Z') },
    ]);

    const delDia4 = await request(app).get('/api/auditoria?accion=PRUEBA_FILTRO&desde=2026-12-04&hasta=2026-12-04').set(auth);
    expect(delDia4.status).toBe(200);
    expect(delDia4.body).toHaveLength(1);
    const delDia5 = await request(app).get('/api/auditoria?accion=PRUEBA_FILTRO&desde=2026-12-05&hasta=2026-12-05').set(auth);
    expect(delDia5.body).toHaveLength(1);
    expect(delDia5.body.every((r) => r.accion === 'PRUEBA_FILTRO')).toBe(true);

    expect((await request(app).get('/api/auditoria?accion=borrar;todo').set(auth)).status).toBe(400);
    expect((await request(app).get('/api/auditoria?desde=05/12/2026').set(auth)).status).toBe(400);
    expect((await request(app).get('/api/auditoria?desde=2026-12-06&hasta=2026-12-05').set(auth)).status).toBe(400);
  });

  test('el Administrador crea Responsables de Área, pero no contratistas', async () => {
    const token = (await login(admin.correo_institucional)).body.token;
    const auth = { Authorization: `Bearer ${token}` };
    const depPropia = await DependenciaArea.create({ nombre_dependencia: 'Dependencia Responsable Nuevo PRUEBA' });
    const resp = await request(app).post('/api/usuarios').set(auth).send({
      nombre_completo: 'Responsable Nuevo PRUEBA', correo_institucional: 'resp.nuevo@empresa.edu', password: PASS,
      rol: 'ResponsableArea', documento: '1095888010', dependencia_id: depPropia._id.toString()
    });
    expect(resp.status).toBe(201);
    const creado = await Usuario.findOne({ correo_institucional: 'resp.nuevo@empresa.edu' });
    expect((await DependenciaArea.findById(depPropia._id)).responsables_ids.map(String)).toContain(String(creado._id));

    const cont = await request(app).post('/api/usuarios').set(auth).send({
      nombre_completo: 'Contratista Admin PRUEBA', correo_institucional: 'cont.admin@empresa.edu', password: PASS, rol: 'Contratista'
    });
    expect(cont.status).toBe(403);

    // Una dependencia activa entra en la cadena de firmas: se retira para no afectar otras pruebas
    await DependenciaArea.deleteOne({ _id: depPropia._id });
    await Usuario.deleteOne({ _id: creado._id });
  });

  test('el Supervisor crea Responsables de Área y edita o desactiva cualquier responsable (sin tocar correo, clave ni rol de los ajenos)', async () => {
    const token = (await login(supervisor.correo_institucional)).body.token;
    const auth = { Authorization: `Bearer ${token}` };
    const resp = await request(app).post('/api/usuarios').set(auth).send({
      nombre_completo: 'Responsable Del Supervisor PRUEBA', correo_institucional: 'resp.sup@empresa.edu', password: PASS,
      rol: 'ResponsableArea', documento: '1095888011'
    });
    expect(resp.status).toBe(201);
    const creado = await Usuario.findOne({ correo_institucional: 'resp.sup@empresa.edu' });
    try {
      expect(String(creado.supervisor_id)).toBe(String(supervisor._id));

      // Ve a todos los responsables (para asignarlos), con quién creó cada uno
      const lista = await request(app).get('/api/usuarios?rol=ResponsableArea').set(auth);
      expect(lista.status).toBe(200);
      const fila = lista.body.find((u) => u.correo_institucional === 'resp.sup@empresa.edu');
      expect(fila.supervisor_id.nombre_completo).toBe(supervisor.nombre_completo);
      expect(lista.body.some((u) => String(u._id) === String(responsable._id))).toBe(true);

      // Gestiona el suyo
      expect((await request(app).patch(`/api/usuarios/${creado._id}`).set(auth).send({ telefono: '3001234567' })).status).toBe(200);
      expect((await request(app).patch(`/api/usuarios/estado/${creado._id}`).set(auth).send({ activo: false })).status).toBe(200);

      // También edita y desactiva responsables que creó otra persona...
      const telefonoAntes = (await Usuario.findById(responsable._id)).telefono;
      const editado = await request(app).patch(`/api/usuarios/${responsable._id}`).set(auth).send({ telefono: '3007654321' });
      expect(editado.status).toBe(200);
      expect((await Usuario.findById(responsable._id)).telefono).toBe('3007654321');

      // ...pero no su correo, su contraseña ni su rol (con el correo se recupera la cuenta)
      const correoAntes = (await Usuario.findById(responsable._id)).correo_institucional;
      const correo = await request(app).patch(`/api/usuarios/${responsable._id}`).set(auth).send({ correo_institucional: 'otro.correo@empresa.edu' });
      expect(correo.status).toBe(403);
      expect(correo.body.mensaje).toMatch(/no puede cambiar el correo/i);
      const clave = await request(app).patch(`/api/usuarios/${responsable._id}`).set(auth).send({ password: 'OtraClave123!' });
      expect(clave.status).toBe(403);
      const rol = await request(app).patch(`/api/usuarios/${responsable._id}`).set(auth).send({ rol: 'Contratista' });
      expect(rol.status).toBe(403);
      // Enviar el mismo correo que ya tiene (el formulario lo manda) no cuenta como cambio
      expect((await request(app).patch(`/api/usuarios/${responsable._id}`).set(auth)
        .send({ correo_institucional: correoAntes.toUpperCase(), nombre_completo: 'Responsable Test' })).status).toBe(200);
      expect((await Usuario.findById(responsable._id)).correo_institucional).toBe(correoAntes);

      const off = await request(app).patch(`/api/usuarios/estado/${responsable._id}`).set(auth).send({ activo: false });
      expect(off.status).toBe(200);
      expect((await Usuario.findById(responsable._id)).activo).toBe(false);
      expect((await request(app).patch(`/api/usuarios/estado/${responsable._id}`).set(auth).send({ activo: true })).status).toBe(200);
      await Usuario.updateOne({ _id: responsable._id }, { $set: { telefono: telefonoAntes } });

      // Supervisores (otros coordinadores) siguen siendo solo del administrador
      const otroSup = await Usuario.findOne({ rol: 'Supervisor', _id: { $ne: supervisor._id } });
      if (otroSup) {
        expect((await request(app).patch(`/api/usuarios/${otroSup._id}`).set(auth).send({ telefono: '3001234567' })).status).toBe(403);
        expect((await request(app).patch(`/api/usuarios/estado/${otroSup._id}`).set(auth).send({ activo: false })).status).toBe(403);
      }
    } finally {
      await Usuario.deleteOne({ _id: creado._id });
      await Usuario.updateOne({ _id: responsable._id }, { $set: { activo: true } });
    }
  });

  test('las respuestas nunca incluyen el hash de la contraseña ni el token de recuperación', async () => {
    const token = (await login(admin.correo_institucional)).body.token;
    const auth = { Authorization: `Bearer ${token}` };
    await Usuario.updateOne({ _id: responsable._id }, { $set: { token_recuperacion: 'hash_de_prueba', token_expiracion: new Date(Date.now() + 60000) } });
    try {
      const editado = await request(app).patch(`/api/usuarios/${responsable._id}`).set(auth).send({ telefono: '3007654321' });
      expect(editado.status).toBe(200);
      expect(editado.body.usuario.telefono).toBe('3007654321');
      for (const campo of ['password_hash', 'token_recuperacion', 'token_expiracion']) {
        expect(editado.body.usuario).not.toHaveProperty(campo);
      }
      // Ni en el texto completo de la respuesta
      expect(JSON.stringify(editado.body)).not.toMatch(/password_hash|token_recuperacion|hash_de_prueba|\$2[aby]\$/);
    } finally {
      await Usuario.updateOne({ _id: responsable._id }, { $set: { token_recuperacion: null, token_expiracion: null } });
    }
  });

  test('perfil: muestra los nombres de la dependencia y del supervisor, y solo su supervisor ve al contratista', async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const supPropio = await crearUsuario({ nombre_completo: 'Supervisor Perfil PRUEBA', correo_institucional: 'sup.perfil@institucion.edu.co', password_hash: hash, rol: 'Supervisor', dependencia_id: area._id });
    const supAjeno = await crearUsuario({ nombre_completo: 'Supervisor Ajeno PRUEBA', correo_institucional: 'sup.ajeno@institucion.edu.co', password_hash: hash, rol: 'Supervisor' });
    const cont = await crearUsuario({ nombre_completo: 'Contratista Perfil PRUEBA', correo_institucional: 'cont.perfil@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supPropio._id });
    try {
      const tokenCont = (await login(cont.correo_institucional)).body.token;
      const propio = await request(app).get(`/api/usuarios/${cont._id}`).set({ Authorization: `Bearer ${tokenCont}` });
      expect(propio.status).toBe(200);
      expect(propio.body.supervisor_id.nombre_completo).toBe('Supervisor Perfil PRUEBA');
      expect(propio.body.password_hash).toBeUndefined();

      const tokenSup = (await login(supPropio.correo_institucional)).body.token;
      const delSup = await request(app).get(`/api/usuarios/${supPropio._id}`).set({ Authorization: `Bearer ${tokenSup}` });
      expect(delSup.body.dependencia_id.nombre_dependencia).toBe('Area Prueba');
      expect((await request(app).get(`/api/usuarios/${cont._id}`).set({ Authorization: `Bearer ${tokenSup}` })).status).toBe(200);

      const tokenAjeno = (await login(supAjeno.correo_institucional)).body.token;
      expect((await request(app).get(`/api/usuarios/${cont._id}`).set({ Authorization: `Bearer ${tokenAjeno}` })).status).toBe(403);
    } finally {
      await Usuario.deleteMany({ _id: { $in: [supPropio._id, supAjeno._id, cont._id] } });
    }
  });

  test('un cambio de rol aplica de inmediato aunque el token siga vigente', async () => {
    const temp = await crearUsuario({ nombre_completo: 'Temp Admin', correo_institucional: 'temp.admin@institucion.edu.co', password_hash: await bcrypt.hash(PASS, 8), rol: 'Administrador' });
    const token = (await login(temp.correo_institucional)).body.token;
    expect((await request(app).get('/api/auditoria').set('Authorization', `Bearer ${token}`)).status).toBe(200);
    await Usuario.updateOne({ _id: temp._id }, { rol: 'Contratista' });
    expect((await request(app).get('/api/auditoria').set('Authorization', `Bearer ${token}`)).status).toBe(403);
  });

  test('cambiar la contraseña invalida los tokens anteriores y entrega uno nuevo', async () => {
    await crearUsuario({ nombre_completo: 'Cambio Pass', correo_institucional: 'cambio.pass@empresa.edu', password_hash: await bcrypt.hash(PASS, 8), rol: 'Contratista' });
    const viejo = (await login('cambio.pass@empresa.edu')).body.token;
    // El token se emite con segundos de precisión: se espera al siguiente segundo para distinguirlos
    await new Promise((r) => setTimeout(r, 1100));
    const cambio = await request(app).put('/api/auth/cambiar-password').set('Authorization', `Bearer ${viejo}`).send({ password_actual: PASS, nueva_password: 'OtraClave456!' });
    expect(cambio.status).toBe(200);
    expect(cambio.body.token).toBeDefined();
    expect((await request(app).get('/api/contratos/mis-solicitudes').set('Authorization', `Bearer ${viejo}`)).status).toBe(401);
    expect((await request(app).get('/api/contratos/mis-solicitudes').set('Authorization', `Bearer ${cambio.body.token}`)).status).toBe(200);
  });
});

describe('Flujo de firmas: rechazo, IDOR, concurrencia y verificación', () => {
  let area2, area3, responsable2, responsable3, cont2, tokenC, tokenS, tokenR, tokenR2, tokenR3;

  const crearContrato = async (numero) => {
    const res = await request(app).post('/api/contratos/nuevo').set('Authorization', `Bearer ${tokenC}`).send({
      numero, telefono: '3000000000', dependencia: area._id.toString(),
      bienes: [{ descripcion: 'Monitor', codigo_inventario: `INV-${numero}`, cantidad: 2 }]
    });
    expect(res.status).toBe(201);
    return res.body.contrato._id;
  };
  const evaluar = (id, aprobado = true, extra = {}) =>
    request(app).put(`/api/contratos/evaluar/${id}`).set('Authorization', `Bearer ${tokenS}`)
      .send({ aprobado, ...(aprobado ? { firma_supervisor: PNG_1X1 } : {}), ...extra });
  const enviar = (id) => enviarConCertificado(id, tokenC);
  const firmar = (token, contratoId, accion, extra = {}) =>
    request(app).post('/api/firmas/procesar').set('Authorization', `Bearer ${token}`).send({ contratoId, accion, ...extra });

  // Crea, aprueba y firma un contrato con todas las áreas activas, una tras otra (sin concurrencia)
  const finalizarEnSecuencia = async (numero) => {
    const id = await crearContrato(numero);
    expect((await enviar(id)).status).toBe(200);
    expect((await evaluar(id)).status).toBe(200);
    expect((await firmar(tokenR, id, 'Aprobar', { firma_base64: PNG_1X1 })).status).toBe(200);
    expect((await firmar(tokenR2, id, 'Aprobar', { firma_base64: PNG_1X1 })).status).toBe(200);
    expect((await Contrato.findById(id)).estado).toBe('Pendiente de Firma del Contratista');
    // El contratista firma para cerrar el paz y salvo
    expect((await request(app).put(`/api/contratos/${id}/firma-contratista`).set('Authorization', `Bearer ${tokenC}`).send({ firma_contratista: PNG_1X1 })).status).toBe(200);
    expect((await Contrato.findById(id)).estado).toBe('Finalizado');
    return id;
  };

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    area2 = await DependenciaArea.create({ nombre_dependencia: 'Area Dos', activo: true });
    area3 = await DependenciaArea.create({ nombre_dependencia: 'Area Inactiva', activo: false });
    responsable2 = await crearUsuario({ nombre_completo: 'Resp Dos', correo_institucional: 'resp2.test@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea', dependencia_id: area2._id });
    responsable3 = await crearUsuario({ nombre_completo: 'Resp Tres', correo_institucional: 'resp3.test@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea', dependencia_id: area3._id });
    cont2 = await crearUsuario({ nombre_completo: 'Contratista Dos', correo_institucional: 'cont2.test@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    tokenC = (await login(cont2.correo_institucional)).body.token;
    tokenS = (await login(supervisor.correo_institucional)).body.token;
    tokenR = (await login(responsable.correo_institucional)).body.token;
    tokenR2 = (await login(responsable2.correo_institucional)).body.token;
    tokenR3 = (await login(responsable3.correo_institucional)).body.token;
  });

  test('número de contrato duplicado responde 400 (no 500)', async () => {
    await crearContrato('CT-DUP-1');
    const res = await request(app).post('/api/contratos/nuevo').set('Authorization', `Bearer ${tokenC}`).send({
      numero: 'CT-DUP-1', telefono: '3000000000', dependencia: area._id.toString(),
      bienes: [{ descripcion: 'Otro', codigo_inventario: 'INV-X' }]
    });
    expect(res.status).toBe(400);
  });

  test('cada envío a revisión guarda su fecha (los avisos de un reenvío salen como nuevos)', async () => {
    const id = await crearContrato('CT-ENVIO-1');
    expect((await Contrato.findById(id)).fecha_envio).toBeNull();
    expect((await enviar(id)).status).toBe(200);
    const primero = (await Contrato.findById(id)).fecha_envio;
    expect(primero).toBeInstanceOf(Date);
    expect((await evaluar(id, false, { observaciones_supervisor: 'Corregir PRUEBA' })).status).toBe(200);
    await new Promise((r) => setTimeout(r, 5));
    expect((await enviar(id)).status).toBe(200);
    const segundo = (await Contrato.findById(id)).fecha_envio;
    expect(segundo.getTime()).toBeGreaterThan(primero.getTime());
    // La lista del contratista la incluye (el panel arma el id del aviso con ella)
    const lista = await request(app).get('/api/contratos').set('Authorization', `Bearer ${tokenC}`);
    const enLista = (Array.isArray(lista.body) ? lista.body : lista.body.contratos).find((c) => c._id === id);
    expect(new Date(enLista.fecha_envio).getTime()).toBe(segundo.getTime());
  });

  test('la observación al devolver admite máximo 1000 caracteres (no se corta en silencio)', async () => {
    const id = await crearContrato('CT-OBS-1');
    expect((await enviar(id)).status).toBe(200);
    const larga = await evaluar(id, false, { observaciones_supervisor: 'O'.repeat(1001) });
    expect(larga.status).toBe(400);
    expect(larga.body.mensaje).toBe('La observación no puede superar 1000 caracteres.');
    expect((await Contrato.findById(id)).estado).toBe('EnProceso');
    expect((await evaluar(id, false, { observaciones_supervisor: 'O'.repeat(1000) })).status).toBe(200);
  });

  test('textos demasiado largos al editar responden con un mensaje en español', async () => {
    const id = await crearContrato('CT-LARGO-1');
    const editar = (datos) => request(app).put(`/api/contratos/${id}`).set('Authorization', `Bearer ${tokenC}`).send(datos);
    const objeto = await editar({ objeto_contractual: 'A'.repeat(2001) });
    expect(objeto.status).toBe(400);
    expect(objeto.body.mensaje).toBe('El objeto contractual es demasiado largo (máximo 2000 caracteres).');
    const telefono = await editar({ telefono: '3'.repeat(31) });
    expect(telefono.status).toBe(400);
    expect(telefono.body.mensaje).toBe('El teléfono es demasiado largo.');
    expect((await editar({ objeto_contractual: 'A'.repeat(2000) })).status).toBe(200);
  });

  test('cantidad inválida y fechas incoherentes son rechazadas (400)', async () => {
    const base = { telefono: '3000000000', dependencia: area._id.toString() };
    const cantidad = await request(app).post('/api/contratos/nuevo').set('Authorization', `Bearer ${tokenC}`).send({ ...base, numero: 'CT-VAL-1', bienes: [{ descripcion: 'A', codigo_inventario: 'B', cantidad: -3 }] });
    expect(cantidad.status).toBe(400);
    const fechas = await request(app).post('/api/contratos/nuevo').set('Authorization', `Bearer ${tokenC}`).send({ ...base, numero: 'CT-VAL-2', fecha_inicio: '2026-06-01', fecha_fin: '2026-01-01', bienes: [{ descripcion: 'A', codigo_inventario: 'B' }] });
    expect(fechas.status).toBe(400);
  });

  test('un código de inventario repetido en la misma solicitud se rechaza (400), salvo «N/A» o «S/N»', async () => {
    const base = { telefono: '3000000000', dependencia: area._id.toString() };
    const repetido = await request(app).post('/api/contratos/nuevo').set('Authorization', `Bearer ${tokenC}`).send({
      ...base, bienes: [{ descripcion: 'Portátil', codigo_inventario: 'INV-77' }, { descripcion: 'Mouse', codigo_inventario: ' inv-77 ' }]
    });
    expect(repetido.status).toBe(400);
    expect(repetido.body.mensaje).toMatch(/INV-77.*repetido/i);
    const sinPlaca = await request(app).post('/api/contratos/nuevo').set('Authorization', `Bearer ${tokenC}`).send({
      ...base, bienes: [{ descripcion: 'Silla', codigo_inventario: 'N/A' }, { descripcion: 'Mesa', codigo_inventario: 'n/a' }, { descripcion: 'Lámpara', codigo_inventario: 'S/N' }]
    });
    expect(sinPlaca.status).toBe(201);
  });

  test('al rechazar se guardan los bienes faltantes marcados (copia de descripción y código)', async () => {
    const id = await crearContrato('CT-FALT-1');
    expect((await enviar(id)).status).toBe(200);
    expect((await evaluar(id)).status).toBe(200);
    const bien = await BienEntregado.findOne({ contrato_id: id });
    const res = await firmar(tokenR, id, 'Rechazar', {
      observacion_rechazo: 'Falta devolver el monitor',
      // Repetido a propósito: se guarda una sola vez
      bienes_faltantes: [String(bien._id), String(bien._id)]
    });
    expect(res.status).toBe(200);
    const traz = await TrazabilidadFirma.findOne({ contrato_id: id, estado: 'Rechazado' }).lean();
    expect(traz.bienes_faltantes).toEqual([
      { bien_id: bien._id, descripcion: 'Monitor', codigo_inventario: 'INV-CT-FALT-1' }
    ]);
    // El contratista los recibe con su solicitud aunque luego edite o borre el bien
    await BienEntregado.deleteOne({ _id: bien._id });
    const detalle = await request(app).get(`/api/contratos/${id}`).set('Authorization', `Bearer ${tokenC}`);
    expect(detalle.status).toBe(200);
    const rechazo = detalle.body.trazabilidad.find((t) => t.estado === 'Rechazado');
    expect(rechazo.bienes_faltantes).toEqual([
      { bien_id: String(bien._id), descripcion: 'Monitor', codigo_inventario: 'INV-CT-FALT-1' }
    ]);
    // Rechazar sin marcar bienes sigue funcionando (motivos que no son de inventario)
    const id2 = await crearContrato('CT-FALT-2');
    expect((await enviar(id2)).status).toBe(200);
    expect((await evaluar(id2)).status).toBe(200);
    expect((await firmar(tokenR, id2, 'Rechazar', { observacion_rechazo: 'Falta el carnet institucional' })).status).toBe(200);
    expect((await TrazabilidadFirma.findOne({ contrato_id: id2, estado: 'Rechazado' }).lean()).bienes_faltantes).toEqual([]);
  });

  test('un bien de otra solicitud o un id no válido no se acepta y la casilla sigue pendiente', async () => {
    const id = await crearContrato('CT-FALT-3');
    const ajeno = await crearContrato('CT-FALT-4');
    expect((await enviar(id)).status).toBe(200);
    expect((await evaluar(id)).status).toBe(200);
    const bienAjeno = await BienEntregado.findOne({ contrato_id: ajeno });

    const otro = await firmar(tokenR, id, 'Rechazar', { observacion_rechazo: 'Novedad PRUEBA', bienes_faltantes: [String(bienAjeno._id)] });
    expect(otro.status).toBe(400);
    expect(otro.body.mensaje).toMatch(/no pertenecen a esta solicitud/i);
    const invalido = await firmar(tokenR, id, 'Rechazar', { observacion_rechazo: 'Novedad PRUEBA', bienes_faltantes: ['no-es-un-id'] });
    expect(invalido.status).toBe(400);
    const noLista = await firmar(tokenR, id, 'Rechazar', { observacion_rechazo: 'Novedad PRUEBA', bienes_faltantes: 'texto' });
    expect(noLista.status).toBe(400);

    expect((await Contrato.findById(id)).estado).toBe('Pendiente de Firmas');
    expect(await TrazabilidadFirma.countDocuments({ contrato_id: id, estado: 'Pendiente' })).toBeGreaterThan(0);
  });

  test('sin objeto contractual, número SECOP ni fecha del contrato no se envía a revisión; al completarlos sí', async () => {
    const id = await crearContrato('CT-DATOS-1');
    await request(app).post(`/api/contratos/${id}/adjunto`).set('Authorization', `Bearer ${tokenC}`)
      .send({ nombre: 'certificado-miinventario.pdf', archivo_base64: PDF_CERTIFICADO });
    const inicio = lunesHabilFuturo([18]);
    await Contrato.updateOne({ _id: id }, { $set: { fecha_inicio: inicio, fecha_fin: new Date(inicio.getTime() + 18 * 86400000) } });

    const sinDatos = await request(app).put(`/api/contratos/${id}/enviar`).set('Authorization', `Bearer ${tokenC}`);
    expect(sinDatos.status).toBe(400);
    expect(sinDatos.body.mensaje).toBe('Complete el objeto contractual, el número del contrato en SECOP y la fecha del contrato antes de enviar la solicitud.');
    expect((await Contrato.findById(id)).estado).toBe('Borrador');

    const fechaContrato = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10);
    const editar = (datos) => request(app).put(`/api/contratos/${id}`).set('Authorization', `Bearer ${tokenC}`).send(datos);
    expect((await editar({ objeto_contractual: 'Objeto PRUEBA', numero_secop: 'CO1.PCCNTR.7654321' })).status).toBe(200);
    const falta1 = await request(app).put(`/api/contratos/${id}/enviar`).set('Authorization', `Bearer ${tokenC}`);
    expect(falta1.status).toBe(400);
    expect(falta1.body.mensaje).toBe('Complete la fecha del contrato antes de enviar la solicitud.');

    expect((await editar({ fecha_contrato: fechaContrato })).status).toBe(200);
    expect((await request(app).put(`/api/contratos/${id}/enviar`).set('Authorization', `Bearer ${tokenC}`)).status).toBe(200);
  });

  test('un rechazo de un área deja el contrato Rechazado y NO puede finalizarse', async () => {
    const id = await crearContrato('CT-RECH-1');
    expect((await enviar(id)).status).toBe(200);
    expect((await evaluar(id)).status).toBe(200);
    expect(await TrazabilidadFirma.countDocuments({ contrato_id: id })).toBeGreaterThanOrEqual(2);

    const rechazo = await firmar(tokenR, id, 'Rechazar', { observacion_rechazo: 'Falta devolver el equipo' });
    expect(rechazo.status).toBe(200);
    expect((await Contrato.findById(id)).estado).toBe('Rechazado');
    // Las demás áreas ya no ven el casillero como pendiente
    expect(await TrazabilidadFirma.countDocuments({ contrato_id: id, estado: 'Pendiente' })).toBe(0);

    // Aunque otra área quiera aprobar, ya no se puede: el trámite está detenido
    const aprobar = await firmar(tokenR2, id, 'Aprobar');
    expect(aprobar.status).toBe(409);
    expect((await Contrato.findById(id)).estado).toBe('Rechazado');
    expect((await request(app).get(`/api/contratos/${id}/pdf`).set('Authorization', `Bearer ${tokenC}`)).status).toBe(400);
  });

  test('tras el rechazo el contratista corrige y reenvía; el supervisor re-aprueba sin duplicar casilleros', async () => {
    const id = (await Contrato.findOne({ numero_contrato: 'CT-RECH-1' }))._id.toString();
    // El rechazo está en manos del contratista: el supervisor no puede aprobarlo directamente
    expect((await evaluar(id)).status).toBe(409);
    // El contratista puede corregir su solicitud rechazada
    expect((await request(app).put(`/api/contratos/${id}`).set('Authorization', `Bearer ${tokenC}`).send({ telefono: '3001234567' })).status).toBe(200);
    const antes = await TrazabilidadFirma.countDocuments({ contrato_id: id });
    expect((await enviar(id)).status).toBe(200);
    expect((await evaluar(id)).status).toBe(200);
    const despues = await TrazabilidadFirma.countDocuments({ contrato_id: id });
    expect(despues).toBe(antes);
    expect(await TrazabilidadFirma.countDocuments({ contrato_id: id, estado: 'Pendiente' })).toBe(despues);
  });

  test('el supervisor no puede evaluar un contrato ya en firma o finalizado (409)', async () => {
    const id = (await Contrato.findOne({ numero_contrato: 'CT-RECH-1' }))._id.toString(); // ahora "Pendiente de Firmas"
    expect((await evaluar(id)).status).toBe(409);
    const finalizado = (await Contrato.findOne({ numero_contrato: 'CT-TEST-001' }))._id.toString();
    expect((await evaluar(finalizado, false)).status).toBe(409);
  });

  test('firma con imagen inválida se rechaza (400) sin cambiar el estado de la firma', async () => {
    const id = (await Contrato.findOne({ numero_contrato: 'CT-RECH-1' }))._id.toString();
    const res = await firmar(tokenR, id, 'Aprobar', { firma_base64: Buffer.from('esto no es una imagen').toString('base64') });
    expect(res.status).toBe(400);
    expect((await TrazabilidadFirma.findOne({ contrato_id: id, area_id: area._id })).estado).toBe('Pendiente');
  });

  test('IDOR: un ResponsableArea sin casillero en el contrato no puede consultarlo (403)', async () => {
    const id = (await Contrato.findOne({ numero_contrato: 'CT-RECH-1' }))._id.toString();
    expect((await request(app).get(`/api/contratos/${id}`).set('Authorization', `Bearer ${tokenR3}`)).status).toBe(403);
    expect((await request(app).get(`/api/contratos/${id}`).set('Authorization', `Bearer ${tokenR}`)).status).toBe(200);
  });

  // Requiere atomicidad real de findOneAndUpdate (MongoDB la garantiza por documento). Emuladores como
  // FerretDB no la ofrecen: ejecute con MONGO_EMULADO=1 para omitir SOLO esta prueba en ese entorno.
  const testConcurrencia = process.env.MONGO_EMULADO === '1' ? test.skip : test;
  testConcurrencia('firmas simultáneas: el contrato avanza a la firma del contratista UNA sola vez', async () => {
    const id = await crearContrato('CT-CONC-1');
    expect((await enviar(id)).status).toBe(200);
    expect((await evaluar(id)).status).toBe(200);

    const [a, b] = await Promise.all([
      firmar(tokenR, id, 'Aprobar', { firma_base64: PNG_1X1 }),
      firmar(tokenR2, id, 'Aprobar', { firma_base64: PNG_1X1 })
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect((await Contrato.findById(id)).estado).toBe('Pendiente de Firma del Contratista');

    // El contratista firma y cierra el paz y salvo (genera PDF + correo UNA sola vez)
    expect((await request(app).put(`/api/contratos/${id}/firma-contratista`).set('Authorization', `Bearer ${tokenC}`).send({ firma_contratista: PNG_1X1 })).status).toBe(200);
    expect((await Contrato.findById(id)).estado).toBe('Finalizado');

    const finalizaciones = await HistorialAuditoria.countDocuments({ accion: 'FINALIZAR_CONTRATO', 'detalles.contrato_id': new mongoose.Types.ObjectId(id) });
    expect(finalizaciones).toBe(1);
    // Ya no se expone la ruta interna del servidor
    expect([a.body.pdf_path, b.body.pdf_path]).toEqual([undefined, undefined]);
  });

  test('PDF se genera en memoria con el nombre de la dependencia', async () => {
    const id = await finalizarEnSecuencia('CT-PDF-1');
    const res = await request(app).get(`/api/contratos/${id}/pdf`).set('Authorization', `Bearer ${tokenC}`).buffer(true).parse((r, cb) => {
      const partes = []; r.on('data', (c) => partes.push(c)); r.on('end', () => cb(null, Buffer.concat(partes)));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/pdf/);
    expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
  });

  test('verificación pública del hash: válido y luego inválido si se altera el inventario', async () => {
    const id = await finalizarEnSecuencia('CT-HASH-1');
    const traz = await TrazabilidadFirma.findOne({ contrato_id: id, estado: 'Aprobado' });
    expect(traz.hash_verificacion).toMatch(/^[a-f0-9]{64}$/);

    const ok = await request(app).get(`/api/firmas/verificar/${traz.hash_verificacion}`);
    expect(ok.status).toBe(200);
    expect(ok.body.valido).toBe(true);
    expect(ok.body.correo_contratista).toBeUndefined();

    await BienEntregado.updateOne({ contrato_id: id }, { descripcion: 'Monitor ADULTERADO' });
    const alterado = await request(app).get(`/api/firmas/verificar/${traz.hash_verificacion}`);
    expect(alterado.body.valido).toBe(false);

    expect((await request(app).get('/api/firmas/verificar/no-es-un-hash')).status).toBe(400);
    expect((await request(app).get(`/api/firmas/verificar/${'0'.repeat(64)}`)).status).toBe(404);
  });

  test('no se puede eliminar el último bien del inventario (400)', async () => {
    const id = await crearContrato('CT-BIEN-1');
    const bien = await BienEntregado.findOne({ contrato_id: id });
    const res = await request(app).delete(`/api/contratos/${id}/bienes/${bien._id}`).set('Authorization', `Bearer ${tokenC}`);
    expect(res.status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
// Filtrado de solicitudes por rol y cadena de firmas (RF-005)
// ---------------------------------------------------------------------------
describe('Filtrado por rol y cadena de firmas', () => {
  let contPropio, contAjeno, responsable2;
  let tokenPropio, tokenAjeno, tokenA, tokenS, tokenR, tokenR2;
  let idPropio, idAjeno, idCadena;

  const crear = (token, numero) => request(app)
    .post('/api/contratos/nuevo')
    .set('Authorization', `Bearer ${token}`)
    .send({
      numero, telefono: '3000000000', dependencia: area._id.toString(),
      bienes: [{ descripcion: 'Equipo', codigo_inventario: `INV-${numero}` }]
    });

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    // El bloque se autoabastece: no depende de datos creados por otros describe
    if (!(await DependenciaArea.findOne({ nombre_dependencia: 'Area Dos' }))) {
      await DependenciaArea.create({ nombre_dependencia: 'Area Dos', activo: true });
    }
    contPropio = await crearUsuario({ nombre_completo: 'Cont Rol Propio', correo_institucional: 'cont.rol@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    contAjeno = await crearUsuario({ nombre_completo: 'Cont Rol Ajeno', correo_institucional: 'cont.rol.ajeno@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    responsable2 = await Usuario.findOne({ correo_institucional: 'resp2.test@institucion.edu.co' })
      || await crearUsuario({ nombre_completo: 'Resp Dos Rol', correo_institucional: 'resp2.test@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea', dependencia_id: (await DependenciaArea.findOne({ nombre_dependencia: 'Area Dos' }))._id });

    tokenPropio = (await login(contPropio.correo_institucional)).body.token;
    tokenAjeno = (await login(contAjeno.correo_institucional)).body.token;
    tokenA = (await login(admin.correo_institucional)).body.token;
    tokenS = (await login(supervisor.correo_institucional)).body.token;
    tokenR = (await login(responsable.correo_institucional)).body.token;
    tokenR2 = (await login(responsable2.correo_institucional)).body.token;
    expect(tokenPropio).toBeDefined();

    const propio = await crear(tokenPropio, 'CT-ROL-1');
    expect(propio.status).toBe(201);
    idPropio = propio.body.contrato._id;

    const ajeno = await crear(tokenAjeno, 'CT-ROL-2');
    expect(ajeno.status).toBe(201);
    idAjeno = ajeno.body.contrato._id;

    const cadena = await crear(tokenPropio, 'CT-ROL-3');
    expect(cadena.status).toBe(201);
    idCadena = cadena.body.contrato._id;
  });

  test('GET /contratos acepta al Contratista y solo devuelve sus propias solicitudes', async () => {
    const res = await request(app).get('/api/contratos').set('Authorization', `Bearer ${tokenPropio}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThan(0);
    for (const contrato of res.body) {
      expect(String(contrato.usuario)).toBe(String(contPropio._id));
      expect(Array.isArray(contrato.firmas)).toBe(true);
      expect(Array.isArray(contrato.trazabilidad)).toBe(true);
    }
    const numeros = res.body.map(c => c.numero_contrato);
    expect(numeros).toContain('CT-ROL-1');
    expect(numeros).toContain('CT-ROL-3');
    expect(numeros).not.toContain('CT-ROL-2');
    expect(numeros).not.toContain('CT-TEST-001');
    expect(numeros).not.toContain('CT-RECH-1');
  });

  test('un segundo contratista tampoco ve solicitudes ajenas', async () => {
    const res = await request(app).get('/api/contratos').set('Authorization', `Bearer ${tokenAjeno}`);
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(1);
    expect(String(res.body[0].usuario)).toBe(String(contAjeno._id));
    expect(res.body[0].numero_contrato).toBe('CT-ROL-2');
  });

  test('un borrador solo lo ve su contratista; al enviarlo lo ven el admin y el supervisor', async () => {
    const antes = await request(app).get('/api/contratos').set('Authorization', `Bearer ${tokenA}`);
    expect(antes.status).toBe(200);
    expect(antes.body.map(c => c.numero_contrato)).not.toContain('CT-ROL-2');
    expect(antes.body.some(c => c.estado === 'Borrador')).toBe(false);
    const detalle = await request(app).get(`/api/contratos/${idAjeno}`).set('Authorization', `Bearer ${tokenA}`);
    expect(detalle.status).toBe(403);
    expect(detalle.body.mensaje).toMatch(/borrador/i);
    const supAntes = await request(app).get('/api/contratos').set('Authorization', `Bearer ${tokenS}`);
    expect(supAntes.body.some(c => c.estado === 'Borrador')).toBe(false);

    expect((await enviarConCertificado(idAjeno, tokenAjeno)).status).toBe(200);
    const despues = await request(app).get('/api/contratos').set('Authorization', `Bearer ${tokenA}`);
    expect(despues.body.map(c => c.numero_contrato)).toContain('CT-ROL-2');
    expect((await request(app).get(`/api/contratos/${idAjeno}`).set('Authorization', `Bearer ${tokenA}`)).status).toBe(200);
  });

  test('admin y supervisor conservan su visibilidad global/asignada', async () => {
    const admin = await request(app).get('/api/contratos').set('Authorization', `Bearer ${tokenA}`);
    expect(admin.status).toBe(200);
    const numerosAdmin = admin.body.map(c => c.numero_contrato);
    expect(numerosAdmin).toContain('CT-ROL-2');

    const sup = await request(app).get('/api/contratos').set('Authorization', `Bearer ${tokenS}`);
    expect(sup.status).toBe(200);
    expect(sup.body.length).toBeGreaterThan(0);
    for (const contrato of sup.body) {
      expect(String(contrato.supervisor?._id)).toBe(String(supervisor._id));
      expect(Array.isArray(contrato.trazabilidad)).toBe(true);
    }
  });

  test('mis-solicitudes adjunta trazabilidad con área, estado, observación y fecha', async () => {
    expect((await enviarConCertificado(idPropio, tokenPropio)).status).toBe(200);
    const evaluar = await request(app).put(`/api/contratos/evaluar/${idPropio}`).set('Authorization', `Bearer ${tokenS}`).send({ aprobado: true, firma_supervisor: PNG_1X1 });
    expect(evaluar.status).toBe(200);

    const rechazo = await request(app).post('/api/firmas/procesar').set('Authorization', `Bearer ${tokenR}`)
      .send({ contratoId: idPropio, accion: 'Rechazar', observacion_rechazo: 'Falta devolver el equipo' });
    expect(rechazo.status).toBe(200);

    const res = await request(app).get('/api/contratos/mis-solicitudes').set('Authorization', `Bearer ${tokenPropio}`);
    expect(res.status).toBe(200);
    expect(res.body.every(c => String(c.usuario) === String(contPropio._id))).toBe(true);

    const contrato = res.body.find(c => String(c._id) === String(idPropio));
    expect(contrato).toBeDefined();
    expect(contrato.estado).toBe('Rechazado');
    expect(Array.isArray(contrato.trazabilidad)).toBe(true);
    expect(contrato.trazabilidad.length).toBeGreaterThanOrEqual(2);

    const rechazada = contrato.trazabilidad.find(t => t.estado === 'Rechazado');
    expect(rechazada).toBeDefined();
    expect(rechazada.area).toBe('Area Prueba');
    expect(rechazada.area_id).toMatchObject({ nombre_dependencia: 'Area Prueba' });
    expect(rechazada.observacion_rechazo).toBe('Falta devolver el equipo');
    expect(rechazada.fecha).toBeTruthy();

    // El casillero que seguía pendiente en la otra área se cancela al rechazar
    const cancelado = contrato.trazabilidad.find(t => t.area === 'Area Dos');
    expect(cancelado).toBeDefined();
    expect(cancelado.estado).toBe('Cancelado');
  });

  test('la cadena de firmas completa se recupera con área, estado y fecha', async () => {
    expect((await enviarConCertificado(idCadena, tokenPropio)).status).toBe(200);
    expect((await request(app).put(`/api/contratos/evaluar/${idCadena}`).set('Authorization', `Bearer ${tokenS}`).send({ aprobado: true, firma_supervisor: PNG_1X1 })).status).toBe(200);
    expect((await request(app).post('/api/firmas/procesar').set('Authorization', `Bearer ${tokenR}`)
      .send({ contratoId: idCadena, accion: 'Aprobar', firma_base64: PNG_1X1 })).status).toBe(200);
    const segunda = await request(app).post('/api/firmas/procesar').set('Authorization', `Bearer ${tokenR2}`)
      .send({ contratoId: idCadena, accion: 'Aprobar', firma_base64: PNG_1X1 });
    expect(segunda.status).toBe(200);
    expect((await Contrato.findById(idCadena)).estado).toBe('Pendiente de Firma del Contratista');
    // El contratista firma para cerrar el trámite
    expect((await request(app).put(`/api/contratos/${idCadena}/firma-contratista`).set('Authorization', `Bearer ${tokenPropio}`).send({ firma_contratista: PNG_1X1 })).status).toBe(200);
    expect((await Contrato.findById(idCadena)).estado).toBe('Finalizado');

    // Las imágenes de firma de las áreas quedan en el servidor: el detalle las devuelve,
    // los listados no (para no inflar la respuesta)
    const detalle = await request(app).get(`/api/contratos/${idCadena}`).set('Authorization', `Bearer ${tokenPropio}`);
    expect(detalle.status).toBe(200);
    const firmadas = detalle.body.trazabilidad.filter(t => t.estado === 'Aprobado');
    expect(firmadas.length).toBeGreaterThanOrEqual(2);
    firmadas.forEach(t => expect(t.firma_imagen).toBeTruthy());
    expect(detalle.body.contrato.firma_contratista).toBeTruthy();

    const res = await request(app).get('/api/contratos/mis-solicitudes').set('Authorization', `Bearer ${tokenPropio}`);
    const contrato = res.body.find(c => String(c._id) === String(idCadena));
    expect(contrato).toBeDefined();

    const aprobadas = contrato.trazabilidad.filter(t => t.estado === 'Aprobado');
    expect(aprobadas.length).toBe(2);
    expect(aprobadas.map(t => t.area).sort()).toEqual(['Area Dos', 'Area Prueba']);
    for (const firma of aprobadas) {
      expect(firma.fecha).toBeTruthy();
      expect(firma.fecha_firma).toBeTruthy();
      expect(firma.area_id.nombre_dependencia).toBeTruthy();
      expect(String(firma.usuario_id._id)).toBeTruthy();
    }
  });

  test('el detalle incluye la traza de firmas para propietario, supervisor y administrador', async () => {
    const accesos = [
      ['propietario', tokenPropio],
      ['supervisor', tokenS],
      ['administrador', tokenA]
    ];

    for (const [rol, token] of accesos) {
      const res = await request(app).get(`/api/contratos/${idPropio}`).set('Authorization', `Bearer ${token}`);
      expect(`${rol}:${res.status}`).toBe(`${rol}:200`);
      expect(Array.isArray(res.body.bienes)).toBe(true);
      expect(Array.isArray(res.body.trazabilidad)).toBe(true);
      expect(res.body.trazabilidad.length).toBeGreaterThanOrEqual(2);
      expect(res.body.contrato.trazabilidad.length).toBe(res.body.trazabilidad.length);
      expect(res.body.trazabilidad.some(t => t.estado === 'Rechazado' && t.observacion_rechazo)).toBe(true);
      expect(res.body.trazabilidad.some(t => t.area === 'Area Prueba')).toBe(true);
    }

    const ajeno = await request(app).get(`/api/contratos/${idPropio}`).set('Authorization', `Bearer ${tokenAjeno}`);
    expect(ajeno.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// Datos del formato y firma del contratista (T9 / RF-15, RF-16, RF-11)
// ---------------------------------------------------------------------------
describe('Datos del formato y firma del contratista (T9)', () => {
  let tokenC, tokenS, id;

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const cont = await crearUsuario({ nombre_completo: 'Cont Formato', correo_institucional: 'cont.formato@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id, documento: '123456789' });
    tokenC = (await login(cont.correo_institucional)).body.token;
    tokenS = (await login(supervisor.correo_institucional)).body.token;
    const res = await request(app).post('/api/contratos/nuevo').set('Authorization', `Bearer ${tokenC}`).send({
      numero: 'CT-FORMATO-1', telefono: '3000000000', dependencia: area._id.toString(),
      bienes: [{ descripcion: 'Laptop', codigo_inventario: 'INV-F1' }]
    });
    id = res.body.contrato._id;
  });

  test('la solicitud nueva toma la cédula de la cuenta del contratista', async () => {
    expect((await Contrato.findById(id)).identificacion_contratista).toBe('123456789');
  });

  test('guarda la clasificación, la ciudad y la causal, y se devuelven al consultar (sobrevive a recargar)', async () => {
    const res = await request(app).put(`/api/contratos/${id}/formato`).set('Authorization', `Bearer ${tokenC}`).send({
      causal_terminacion: 'CESION', ciudad: 'San Gil', clasificacion: 'Publica Clasificada'
    });
    expect(res.status).toBe(200);
    expect(res.body.contrato.causal_terminacion).toBe('CESION');

    const det = await request(app).get(`/api/contratos/${id}`).set('Authorization', `Bearer ${tokenC}`);
    expect(det.body.contrato.ciudad).toBe('San Gil');
    expect(det.body.contrato.clasificacion).toBe('Publica Clasificada');
    expect(det.body.contrato.identificacion_contratista).toBe('123456789');
    expect(det.body.contrato.regional).toBe('Santander');
  });

  test('el contratista no cambia identificación, nombre ni regional (400 y nada cambia)', async () => {
    const put = (datos) => request(app).put(`/api/contratos/${id}/formato`).set('Authorization', `Bearer ${tokenC}`).send(datos);
    for (const datos of [
      { identificacion_contratista: '999999999' },
      { nombre_contratista: 'Otro Nombre' },
      { regional: 'Antioquia' },
      { valor_obligaciones_pendientes: '0' },
      { ciudad: 'Socorro', identificacion_contratista: '123456789' }
    ]) {
      const r = await put(datos);
      expect(r.status).toBe(400);
      expect(r.body.mensaje).toMatch(/solo puede modificar la clasificación/i);
    }
    const c = await Contrato.findById(id);
    expect(c.identificacion_contratista).toBe('123456789');
    expect(c.nombre_contratista).toBe('Cont Formato');
    expect(c.regional).toBe('Santander');
    expect(c.direccion_oficina).toBeFalsy();
    expect(c.ciudad).toBe('San Gil');
  });

  test('el contratista escribe la dirección u oficina; vacía vuelve al valor por defecto', async () => {
    const put = (datos) => request(app).put(`/api/contratos/${id}/formato`).set('Authorization', `Bearer ${tokenC}`).send(datos);
    const ok = await put({ direccion_oficina: '  Sede   Comercial PRUEBA,  Calle 10 #5-20 ' });
    expect(ok.status).toBe(200);
    expect((await Contrato.findById(id)).direccion_oficina).toBe('Sede Comercial PRUEBA, Calle 10 #5-20');
    const det = await request(app).get(`/api/contratos/${id}`).set('Authorization', `Bearer ${tokenC}`);
    expect(det.body.contrato.direccion_oficina).toBe('Sede Comercial PRUEBA, Calle 10 #5-20');

    // Más de 100 caracteres o algo que no es texto: 400 y no cambia
    const larga = await put({ direccion_oficina: 'x'.repeat(101) });
    expect(larga.status).toBe(400);
    expect(larga.body.mensaje).toMatch(/máximo 100/);
    expect((await put({ direccion_oficina: 12345 })).status).toBe(400);
    expect((await put({ direccion_oficina: { $ne: null } })).status).toBe(400);
    expect((await Contrato.findById(id)).direccion_oficina).toBe('Sede Comercial PRUEBA, Calle 10 #5-20');

    // Vacía (o null): el formato vuelve a mostrar el valor por defecto
    expect((await put({ direccion_oficina: '   ' })).status).toBe(200);
    expect((await Contrato.findById(id)).direccion_oficina).toBeNull();
    expect((await put({ direccion_oficina: 'Otra sede PRUEBA' })).status).toBe(200);
    expect((await put({ direccion_oficina: null })).status).toBe(200);
    expect((await Contrato.findById(id)).direccion_oficina).toBeNull();
  });

  test('la supervisión no cambia la dirección u oficina (403)', async () => {
    const r = await request(app).put(`/api/contratos/${id}/formato`).set('Authorization', `Bearer ${tokenS}`).send({ direccion_oficina: 'Sede PRUEBA' });
    expect(r.status).toBe(403);
    expect((await Contrato.findById(id)).direccion_oficina).toBeNull();
  });

  test('la ciudad debe ser un municipio de Santander de la lista (400 si no)', async () => {
    const put = (datos) => request(app).put(`/api/contratos/${id}/formato`).set('Authorization', `Bearer ${tokenC}`).send(datos);
    expect((await put({ ciudad: 'Medellín' })).status).toBe(400);
    expect((await put({ ciudad: '' })).status).toBe(400);
    // Sin tildes ni mayúsculas se guarda el nombre oficial
    expect((await put({ ciudad: 'curiti' })).status).toBe(200);
    expect((await Contrato.findById(id)).ciudad).toBe('Curití');
  });

  test('si el administrador corrige la cédula o el nombre en la cuenta, la solicitud abierta se actualiza', async () => {
    const tokenA = (await login(admin.correo_institucional)).body.token;
    const cont = await Usuario.findOne({ correo_institucional: 'cont.formato@empresa.edu' });
    const res = await request(app).put(`/api/usuarios/${cont._id}`).set('Authorization', `Bearer ${tokenA}`)
      .send({ documento: '123456780', nombre_completo: 'Cont Formato Corregido' });
    expect(res.status).toBe(200);
    const c = await Contrato.findById(id);
    expect(c.identificacion_contratista).toBe('123456780');
    expect(c.nombre_contratista).toBe('Cont Formato Corregido');
    // La cuenta vuelve a su cédula para las demás pruebas
    await request(app).put(`/api/usuarios/${cont._id}`).set('Authorization', `Bearer ${tokenA}`).send({ documento: '123456789' });
    expect((await Contrato.findById(id)).identificacion_contratista).toBe('123456789');
  });

  test('la causal solo acepta las cuatro del formato (400 para inválida)', async () => {
    const res = await request(app).put(`/api/contratos/${id}/formato`).set('Authorization', `Bearer ${tokenC}`).send({ causal_terminacion: 'INVALIDA' });
    expect(res.status).toBe(400);
  });

  test('la firma del contratista no se acepta mientras las áreas no hayan firmado (409)', async () => {
    const res = await request(app).put(`/api/contratos/${id}/firma-contratista`).set('Authorization', `Bearer ${tokenC}`).send({ firma_contratista: PNG_1X1 });
    expect(res.status).toBe(409);
    expect(res.body.mensaje).toMatch(/todas las dependencias/i);

    const det = await request(app).get(`/api/contratos/${id}`).set('Authorization', `Bearer ${tokenC}`);
    expect(det.body.contrato.firma_contratista).toBeFalsy();
    expect(det.body.contrato.estado).toBe('Borrador');
  });

  test('el supervisor no edita los datos del formato ni firma por el contratista (403)', async () => {
    const edit = await request(app).put(`/api/contratos/${id}/formato`).set('Authorization', `Bearer ${tokenS}`).send({ ciudad: 'Bucaramanga' });
    expect(edit.status).toBe(403);
    expect((await Contrato.findById(id)).ciudad).not.toBe('Bucaramanga');
    const firma = await request(app).put(`/api/contratos/${id}/firma-contratista`).set('Authorization', `Bearer ${tokenS}`).send({ firma_contratista: PNG_1X1 });
    expect(firma.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// Adjunto PDF (T13 / RF-06)
// ---------------------------------------------------------------------------
describe('Adjunto PDF (T13)', () => {
  let tokenC, id;
  const PDF_MIN = Buffer.from('%PDF-1.4\n%test\n').toString('base64');

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const cont = await crearUsuario({ nombre_completo: 'Cont Adjunto', correo_institucional: 'cont.adjunto@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    tokenC = (await login(cont.correo_institucional)).body.token;
    const res = await request(app).post('/api/contratos/nuevo').set('Authorization', `Bearer ${tokenC}`).send({
      numero: 'CT-ADJUNTO-1', telefono: '3000000000', dependencia: area._id.toString(),
      bienes: [{ descripcion: 'Laptop', codigo_inventario: 'INV-A1' }]
    });
    id = res.body.contrato._id;
  });

  test('sube un PDF válido (200)', async () => {
    const res = await request(app).post(`/api/contratos/${id}/adjunto`).set('Authorization', `Bearer ${tokenC}`).send({ nombre: 'acta.pdf', archivo_base64: PDF_MIN });
    expect(res.status).toBe(200);
    expect(res.body.adjunto.size).toBeGreaterThan(0);
  });

  test('rechaza un archivo que no es PDF (400)', async () => {
    const res = await request(app).post(`/api/contratos/${id}/adjunto`).set('Authorization', `Bearer ${tokenC}`).send({ nombre: 'x.docx', archivo_base64: Buffer.from('esto no es pdf').toString('base64') });
    expect(res.status).toBe(400);
  });

  test('el PDF puede pesar hasta 3 MB: en base64 cabe en el límite de 4,5 MB por petición de Vercel', async () => {
    const pdf = (bytes) => Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(bytes - 9, 0x20)]).toString('base64');
    const limite = pdf(3 * 1024 * 1024);
    // El cuerpo JSON completo debe quedar por debajo de lo que acepta Vercel
    expect(Buffer.byteLength(JSON.stringify({ nombre: 'certificado.pdf', archivo_base64: limite }))).toBeLessThan(4.4 * 1024 * 1024);
    const ok = await request(app).post(`/api/contratos/${id}/adjunto`).set('Authorization', `Bearer ${tokenC}`).send({ nombre: 'certificado.pdf', archivo_base64: limite });
    expect(ok.status).toBe(200);
    const grande = await request(app).post(`/api/contratos/${id}/adjunto`).set('Authorization', `Bearer ${tokenC}`).send({ nombre: 'grande.pdf', archivo_base64: pdf(3 * 1024 * 1024 + 1) });
    expect(grande.status).toBe(400);
    expect(grande.body.mensaje).toMatch(/máximo 3 MB/);
  });

  test('descarga el adjunto (200, application/pdf)', async () => {
    const res = await request(app).get(`/api/contratos/${id}/adjunto`).set('Authorization', `Bearer ${tokenC}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/pdf/);
  });
});

// ---------------------------------------------------------------------------
// CORS: en desarrollo/test se permite cualquier origen (no bloquear el login)
// ---------------------------------------------------------------------------
describe('CORS', () => {
  test('permite un origen cruzado en modo test (corsAbierto), no responde 403', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:9000')
      .send({ correo_institucional: 'cors.test@empresa.edu', password: 'ClaveSegura123!' });
    expect(res.status).toBe(401); // credenciales inválidas, no bloqueo por CORS (403)
  });

  test('una petición de la misma-origen no es bloqueada', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'http://127.0.0.1:3000')
      .send({ correo_institucional: 'cors.test@empresa.edu', password: 'ClaveSegura123!' });
    expect(res.status).not.toBe(403);
  });
});

// ---------------------------------------------------------------------------
// Cambio de contraseña obligatorio (T14 / M-16)
// ---------------------------------------------------------------------------
describe('Cambio de contraseña obligatorio (T14)', () => {
  test('login exige cambio de contraseña si password_changed_at es null', async () => {
    const u = await crearUsuario({ nombre_completo: 'Sin Cambio', correo_institucional: 'sin.cambio@institucion.edu.co', password_hash: await bcrypt.hash(PASS, 8), rol: 'Contratista', password_changed_at: null });
    const res = await login(u.correo_institucional);
    expect(res.status).toBe(200);
    expect(res.body.debe_cambiar_password).toBe(true);
  });

  test('con la contraseña inicial la API solo deja cambiarla; después funciona normal', async () => {
    await crearUsuario({ nombre_completo: 'Inicial Sin Cambio', correo_institucional: 'inicial.sin.cambio@institucion.edu.co', password_hash: await bcrypt.hash(PASS, 8), rol: 'Contratista', password_changed_at: null });
    const { body } = await login('inicial.sin.cambio@institucion.edu.co');
    const bloqueada = await request(app).get('/api/contratos').set('Authorization', `Bearer ${body.token}`);
    expect(bloqueada.status).toBe(403);
    expect(bloqueada.body.codigo).toBe('DEBE_CAMBIAR_PASSWORD');
    const cambio = await request(app).put('/api/auth/cambiar-password').set('Authorization', `Bearer ${body.token}`)
      .send({ password_actual: PASS, nueva_password: 'NuevaClave456!' });
    expect(cambio.status).toBe(200);
    const nuevo = await login('inicial.sin.cambio@institucion.edu.co', 'NuevaClave456!');
    const libre = await request(app).get('/api/contratos').set('Authorization', `Bearer ${nuevo.body.token}`);
    expect(libre.status).toBe(200);
  });

  test('login NO exige cambio si la contraseña ya se cambió', async () => {
    const u = await crearUsuario({ nombre_completo: 'Ya Cambiado', correo_institucional: 'ya.cambiado@institucion.edu.co', password_hash: await bcrypt.hash(PASS, 8), rol: 'Contratista', password_changed_at: new Date(Date.now() - 60000) });
    const res = await login(u.correo_institucional);
    expect(res.status).toBe(200);
    expect(res.body.debe_cambiar_password).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Brechas del flujo multi-rol (escenarios E2E con todos los responsables)
// ---------------------------------------------------------------------------
describe('Flujo multi-área: brechas cerradas', () => {
  let tokenC, tokenS, tokenRA, tokenRB, tesoreria, biblioteca, siga, almacen, depSupervision, respA, respB, id;
  const auth = (t) => ({ Authorization: `Bearer ${t}` });
  const firmar = (token, extra = {}) => request(app).post('/api/firmas/procesar').set(auth(token))
    .send({ contratoId: id, accion: 'Aprobar', firma_base64: PNG_1X1, ...extra });

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    respA = await crearUsuario({ nombre_completo: 'Resp Gap A', correo_institucional: 'resp.gap.a@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    respB = await crearUsuario({ nombre_completo: 'Resp Gap B', correo_institucional: 'resp.gap.b@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    // respA responde por DOS dependencias; respB por una
    tesoreria = await DependenciaArea.create({ nombre_dependencia: 'Tesoreria Gap', activo: true, responsable_id: respA._id, responsables_ids: [respA._id] });
    biblioteca = await DependenciaArea.create({ nombre_dependencia: 'Biblioteca Gap', activo: true, responsable_id: respA._id, responsables_ids: [respA._id] });
    siga = await DependenciaArea.create({ nombre_dependencia: 'Apoyo a Novedades Gap', activo: true, responsable_id: respB._id, responsables_ids: [respB._id] });
    // Almacén no firma (fila con la instrucción de Miinventario), aunque tenga responsable
    almacen = await DependenciaArea.create({ nombre_dependencia: 'Almacen Gap', activo: true, responsable_id: respB._id, responsables_ids: [respB._id] });
    await Usuario.updateOne({ _id: respA._id }, { $set: { dependencia_id: tesoreria._id } });
    await Usuario.updateOne({ _id: respB._id }, { $set: { dependencia_id: siga._id } });
    // Dependencia propia del supervisor (fila 14): solo la "firma" un Supervisor
    depSupervision = await DependenciaArea.create({ nombre_dependencia: 'Supervisor Test - Supervision', activo: true, responsable_id: supervisor._id, responsables_ids: [supervisor._id] });

    // Contratista propio: otro bloque cambia la contraseña del contratista compartido
    const contGap = await crearUsuario({ nombre_completo: 'Cont Gap', correo_institucional: 'cont.gap@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    tokenC = (await login(contGap.correo_institucional)).body.token;
    tokenS = (await login(supervisor.correo_institucional)).body.token;
    tokenRA = (await login(respA.correo_institucional)).body.token;
    tokenRB = (await login(respB.correo_institucional)).body.token;

    const res = await request(app).post('/api/contratos/nuevo').set(auth(tokenC)).send({
      numero: 'CT-GAP-1', telefono: '3000000000', dependencia: siga._id.toString(),
      bienes: [{ descripcion: 'Portatil', codigo_inventario: 'INV-GAP-1' }]
    });
    expect(res.status).toBe(201);
    id = res.body.contrato._id;
    expect((await enviarConCertificado(id, tokenC)).status).toBe(200);
  });

  afterAll(async () => {
    // No alterar otros bloques: estas dependencias coinciden con filas del formato
    await DependenciaArea.updateMany(
      { _id: { $in: [tesoreria._id, biblioteca._id, siga._id, almacen._id, depSupervision._id] } },
      { $set: { activo: false } }
    );
  });

  test('devolver sin observación no se permite (400)', async () => {
    const res = await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenS)).send({ aprobado: false, observaciones_supervisor: '  ' });
    expect(res.status).toBe(400);
    expect((await Contrato.findById(id)).estado).toBe('EnProceso');
  });

  test('aprobar con un área sin Responsable de Área activo da 409 indicando cuál', async () => {
    const sinResp = await DependenciaArea.create({ nombre_dependencia: 'Contabilidad Gap', activo: true });
    const res = await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenS)).send({ aprobado: true, firma_supervisor: PNG_1X1 });
    expect(res.status).toBe(409);
    expect(res.body.mensaje).toMatch(/Contabilidad Gap/);
    expect((await Contrato.findById(id)).estado).toBe('EnProceso');
    expect(await TrazabilidadFirma.countDocuments({ contrato_id: id })).toBe(0);
    await DependenciaArea.updateOne({ _id: sinResp._id }, { $set: { activo: false } });
  });

  test('la plantilla guarda como texto plano los nombres escritos a mano (sin HTML) y rechaza filas fuera del formato', async () => {
    const antes = (await Contrato.findById(id).lean()).plantilla_firmantes;
    // La plantilla se cambia durante la revisión del supervisor (la solicitud está en EnProceso)
    expect((await Contrato.findById(id)).estado).toBe('EnProceso');
    try {
      const filaValida = { id_fila: 2, aplica: true, nombres: ['<img src=x onerror=alert(1)>Ana Pérez', 'x'.repeat(500)], dependencia_nombre: '<script>alert(1)</script>Archivo' };
      // Una fila que no existe en el formato se rechaza sin guardar nada (antes se descartaba y respondía 200)
      const conFilaMala = await request(app).put(`/api/contratos/${id}/plantilla`).set(auth(tokenS)).send({
        plantilla_tipo: 'PERSONALIZADA',
        filas: [filaValida, { id_fila: 99, aplica: true, nombres: ['Fila inexistente'] }]
      });
      expect(conFilaMala.status).toBe(400);
      expect(conFilaMala.body.mensaje).toMatch(/La fila 99 no existe/);
      expect((await Contrato.findById(id).lean()).plantilla_firmantes).toEqual(antes);

      const res = await request(app).put(`/api/contratos/${id}/plantilla`).set(auth(tokenS)).send({
        plantilla_tipo: 'PERSONALIZADA',
        filas: [filaValida]
      });
      expect(res.status).toBe(200);
      const guardado = (await Contrato.findById(id).lean()).plantilla_firmantes;
      expect(guardado.map((f) => f.id_fila)).toEqual([2]);
      expect(JSON.stringify(guardado)).not.toMatch(/[<>]/);
      expect(guardado[0].nombres[0]).toBe('img src=x onerror=alert(1)Ana Pérez');
      expect(guardado[0].nombres[1]).toHaveLength(120);
    } finally {
      await Contrato.updateOne({ _id: id }, { $set: { plantilla_firmantes: antes, estado: 'EnProceso' } });
    }
  });

  test('la dependencia propia del supervisor (fila 14) no abre un casillero imposible de firmar', async () => {
    // En revisión, antes de aprobar, el supervisor ajusta la plantilla
    expect((await Contrato.findById(id)).estado).toBe('EnProceso');
    const plantilla = await request(app).put(`/api/contratos/${id}/plantilla`).set(auth(tokenS)).send({
      plantilla_tipo: 'PERSONALIZADA',
      filas: [{ id_fila: 14, dependencia_id: depSupervision._id.toString(), aplica: true, responsables: [supervisor._id.toString()] }]
    });
    expect(plantilla.status).toBe(200);
    const res = await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenS)).send({ aprobado: true, firma_supervisor: PNG_1X1 });
    expect(res.status).toBe(200);
    const areas = (await TrazabilidadFirma.find({ contrato_id: id })).map((t) => String(t.area_id));
    expect(areas).not.toContain(String(depSupervision._id));
    expect(areas.sort()).toEqual([tesoreria._id, biblioteca._id, siga._id].map(String).sort());
    // Almacén no abre casillero: se cumple con el reporte de Miinventario anexo
    expect(areas).not.toContain(String(almacen._id));
  });

  test('el contratista no puede firmar mientras faltan firmas de áreas (409)', async () => {
    const res = await request(app).put(`/api/contratos/${id}/firma-contratista`).set(auth(tokenC)).send({ firma_contratista: PNG_1X1 });
    expect(res.status).toBe(409);
  });

  test('un responsable no puede firmar el casillero de otra área indicando dependencia_id (403)', async () => {
    const res = await firmar(tokenRB, { dependencia_id: tesoreria._id.toString() });
    expect(res.status).toBe(403);
    expect((await TrazabilidadFirma.findOne({ contrato_id: id, area_id: tesoreria._id })).estado).toBe('Pendiente');
  });

  test('el responsable de área ve la trazabilidad del contrato que firma', async () => {
    const res = await request(app).get(`/api/contratos/${id}`).set(auth(tokenRB));
    expect(res.status).toBe(200);
    expect(res.body.trazabilidad).toHaveLength(3);

    // Sin la plantilla el certificado no puede ubicar la firma en su fila (antes respondía 403)
    const plantilla = await request(app).get(`/api/contratos/${id}/plantilla`).set(auth(tokenRB));
    expect(plantilla.status).toBe(200);
    const fila = plantilla.body.filas.find((f) => String(f.dependencia_id) === String(siga._id));
    expect(fila && fila.aplica).toBe(true);
    // La fila de Almacén aplica pero no tiene firma: lleva la instrucción de Miinventario
    const filaAlmacen = plantilla.body.filas.find((f) => f.id_fila === 4);
    expect(filaAlmacen).toMatchObject({ aplica: true, sin_firma: true });
    expect(filaAlmacen.instruccion).toMatch(/miinventario\.sena\.edu\.co/);
  });

  test('un responsable con dos dependencias firma ambas sin indicar cuál; con la última pasa al contratista', async () => {
    const pendiente = async (token) => (await request(app).get('/api/contratos').set(auth(token))).body
      .find((c) => String(c._id) === String(id))?.mi_casilla_pendiente;
    expect(await pendiente(tokenRA)).toBe(true);
    expect((await firmar(tokenRA)).status).toBe(200);
    expect((await firmar(tokenRA)).status).toBe(200);
    expect((await Contrato.findById(id)).estado).toBe('Pendiente de Firmas');
    // Al responsable que ya firmó sus casillas los avisos dejan de pedirle la firma
    expect(await pendiente(tokenRA)).toBe(false);
    expect(await pendiente(tokenRB)).toBe(true);
    expect((await firmar(tokenRB)).status).toBe(200);
    expect((await Contrato.findById(id)).estado).toBe('Pendiente de Firma del Contratista');
    expect((await firmar(tokenRA)).status).toBe(409);
  });

  test('otro responsable de la dependencia agrega su firma (opcional) a la casilla ya firmada', async () => {
    const respC = await crearUsuario({ nombre_completo: 'Resp Gap C', correo_institucional: 'resp.gap.c@institucion.edu.co', password_hash: await bcrypt.hash(PASS, 8), rol: 'ResponsableArea', dependencia_id: biblioteca._id });
    await DependenciaArea.updateOne({ _id: biblioteca._id }, { $push: { responsables_ids: respC._id } });
    const tokenRC = (await login(respC.correo_institucional)).body.token;
    const adicional = (token, dep = biblioteca._id) => request(app).post('/api/firmas/adicional').set(auth(token))
      .send({ contratoId: id, dependencia_id: dep.toString(), firma_base64: PNG_1X1 });

    // Quien no es de la dependencia no puede; quien ya firmó tampoco
    expect((await adicional(tokenRB)).status).toBe(403);
    const repetida = await adicional(tokenRA);
    expect(repetida.status).toBe(409);
    expect(repetida.body.mensaje).toMatch(/ya firmó/);
    // Sin firma no se acepta
    const sinFirma = await request(app).post('/api/firmas/adicional').set(auth(tokenRC))
      .send({ contratoId: id, dependencia_id: biblioteca._id.toString() });
    expect(sinFirma.status).toBe(400);

    const ok = await adicional(tokenRC);
    expect(ok.status).toBe(200);
    expect((await adicional(tokenRC)).status).toBe(409);
    // El trámite no cambia: la casilla ya estaba completa
    expect((await Contrato.findById(id)).estado).toBe('Pendiente de Firma del Contratista');

    // El detalle trae la firma adicional con su imagen para el certificado
    const detalle = await request(app).get(`/api/contratos/${id}`).set(auth(tokenRC));
    const casilla = detalle.body.trazabilidad.find((t) => String(t.area_id?._id || t.area_id) === String(biblioteca._id));
    expect(casilla.firmas_adicionales).toHaveLength(1);
    expect(casilla.firmas_adicionales[0]).toMatchObject({ nombre_firmante: 'Resp Gap C' });
    expect(casilla.firmas_adicionales[0].firma_imagen).toBeTruthy();

    // Su código se verifica públicamente
    const verif = await request(app).get(`/api/firmas/verificar/${ok.body.hash_verificacion}`);
    expect(verif.status).toBe(200);
    expect(verif.body).toMatchObject({ valido: true, firmado_por: 'Resp Gap C', area: 'Biblioteca Gap' });
  });

  test('el contratista cierra; su supervisor descarga el PDF y la firma del contratista se verifica públicamente', async () => {
    const firma = await request(app).put(`/api/contratos/${id}/firma-contratista`).set(auth(tokenC)).send({ firma_contratista: PNG_1X1 });
    expect(firma.status).toBe(200);
    expect(firma.body.contrato.estado).toBe('Finalizado');

    const pdf = await request(app).get(`/api/contratos/${id}/pdf`).set(auth(tokenS));
    expect(pdf.status).toBe(200);

    const hash = (await Contrato.findById(id)).hash_firma_contratista;
    const verif = await request(app).get(`/api/firmas/verificar/${hash}`);
    expect(verif.status).toBe(200);
    expect(verif.body.valido).toBe(true);
    expect(verif.body.area).toBe('Contratista');

    const otroSupervisor = await crearUsuario({ nombre_completo: 'Sup Ajeno Gap', correo_institucional: 'sup.ajeno.gap@institucion.edu.co', password_hash: await bcrypt.hash(PASS, 8), rol: 'Supervisor' });
    const tokenOtro = (await login(otroSupervisor.correo_institucional)).body.token;
    expect((await request(app).get(`/api/contratos/${id}/pdf`).set(auth(tokenOtro))).status).toBe(403);

    // Emitido el paz y salvo ya no se agregan firmas
    const tarde = await request(app).post('/api/firmas/adicional').set(auth(tokenRB))
      .send({ contratoId: id, dependencia_id: tesoreria._id.toString(), firma_base64: PNG_1X1 });
    expect(tarde.status).toBe(409);
    expect(tarde.body.mensaje).toMatch(/ya fue emitido/);
  });

  test('crear un usuario con una dependencia inexistente no deja el usuario creado (404)', async () => {
    const res = await request(app).post('/api/usuarios').set(auth(tokenS)).send({
      nombre_completo: 'Resp Huerfano', correo_institucional: 'huerfano.gap@institucion.edu.co', password: PASS,
      rol: 'ResponsableArea', documento: '1095888012', dependencia_id: '507f1f77bcf86cd799439099'
    });
    expect(res.status).toBe(404);
    expect(await Usuario.exists({ correo_institucional: 'huerfano.gap@institucion.edu.co' })).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Edición de usuarios: lo editado queda en el servidor (supervisores / contratistas)
// ---------------------------------------------------------------------------
describe('Edición y desactivación de usuarios persistidas en el servidor', () => {
  let tokenA, tokenS, depUno, depDos, supEditable;
  const auth = (t) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    tokenA = (await login(admin.correo_institucional)).body.token;
    tokenS = (await login(supervisor.correo_institucional)).body.token;
    depUno = await DependenciaArea.create({ nombre_dependencia: 'Edicion Uno PRUEBA', activo: true });
    depDos = await DependenciaArea.create({ nombre_dependencia: 'Edicion Dos PRUEBA', activo: true });
    const res = await request(app).post('/api/usuarios').set(auth(tokenA)).send({
      nombre_completo: 'Sup Editable', correo_institucional: 'sup.editable@institucion.edu.co',
      password: PASS, rol: 'Supervisor', documento: '1095999001', dependencia_id: depUno._id.toString()
    });
    expect(res.status).toBe(201);
    supEditable = await Usuario.findOne({ correo_institucional: 'sup.editable@institucion.edu.co' });
    expect(supEditable.documento).toBe('1095999001');
  });

  afterAll(async () => {
    await DependenciaArea.updateMany({ _id: { $in: [depUno._id, depDos._id] } }, { $set: { activo: false } });
  });

  test('editar documento, teléfono y dependencia persiste y cambia de dependencia', async () => {
    const res = await request(app).put(`/api/usuarios/${supEditable._id}`).set(auth(tokenA)).send({
      nombre_completo: 'Sup Editado', documento: '1095999002', telefono: '3001112233',
      dependencia_id: depDos._id.toString()
    });
    expect(res.status).toBe(200);

    const guardado = await Usuario.findById(supEditable._id);
    expect(guardado.nombre_completo).toBe('Sup Editado');
    expect(guardado.documento).toBe('1095999002');
    expect(guardado.telefono).toBe('3001112233');
    expect(String(guardado.dependencia_id)).toBe(String(depDos._id));

    // Deja de ser responsable de la dependencia anterior y queda en la nueva
    const uno = await DependenciaArea.findById(depUno._id);
    const dos = await DependenciaArea.findById(depDos._id);
    expect(uno.responsables_ids.map(String)).not.toContain(String(supEditable._id));
    expect(String(uno.responsable_id || '')).not.toBe(String(supEditable._id));
    expect(dos.responsables_ids.map(String)).toContain(String(supEditable._id));
  });

  test('una dependencia enviada como objeto {label, value} se rechaza (400) sin cambiar nada', async () => {
    const res = await request(app).put(`/api/usuarios/${supEditable._id}`).set(auth(tokenA)).send({
      dependencia_id: { label: 'OTRO', value: depUno._id.toString() }
    });
    expect(res.status).toBe(400);
    expect(String((await Usuario.findById(supEditable._id)).dependencia_id)).toBe(String(depDos._id));
  });

  test('el supervisor desactiva a su propio contratista, pero no a usuarios ajenos (403)', async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const propio = await crearUsuario({ nombre_completo: 'Cont Propio Ed', correo_institucional: 'cont.propio.ed@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    const ajeno = await crearUsuario({ nombre_completo: 'Cont Ajeno Ed', correo_institucional: 'cont.ajeno.ed@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supEditable._id });

    const ok = await request(app).patch(`/api/usuarios/estado/${propio._id}`).set(auth(tokenS)).send({ activo: false });
    expect(ok.status).toBe(200);
    expect((await Usuario.findById(propio._id)).activo).toBe(false);

    const ajenoRes = await request(app).patch(`/api/usuarios/estado/${ajeno._id}`).set(auth(tokenS)).send({ activo: false });
    expect(ajenoRes.status).toBe(403);
    const supRes = await request(app).patch(`/api/usuarios/estado/${supEditable._id}`).set(auth(tokenS)).send({ activo: false });
    expect(supRes.status).toBe(403);
    expect((await Usuario.findById(ajeno._id)).activo).not.toBe(false);
  });
  test('no se elimina una cuenta con historial (409): se desactiva y se reactiva sin perder vínculos', async () => {
    // supEditable es responsable de depDos (prueba anterior)
    const borrar = await request(app).delete(`/api/usuarios/${supEditable._id}`).set(auth(tokenA));
    expect(borrar.status).toBe(409);
    expect(await Usuario.findById(supEditable._id)).not.toBeNull();

    const off = await request(app).patch(`/api/usuarios/estado/${supEditable._id}`).set(auth(tokenA)).send({ activo: false });
    expect(off.status).toBe(200);
    const on = await request(app).patch(`/api/usuarios/estado/${supEditable._id}`).set(auth(tokenA)).send({ activo: true });
    expect(on.status).toBe(200);
    expect((await Usuario.findById(supEditable._id)).activo).toBe(true);
    expect((await DependenciaArea.findById(depDos._id)).responsables_ids.map(String)).toContain(String(supEditable._id));
  });

  test('una cuenta sin historial sí se puede eliminar', async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const suelto = await crearUsuario({ nombre_completo: 'Cuenta Errada PRUEBA', correo_institucional: 'cuenta.errada@empresa.edu', password_hash: hash, rol: 'Contratista' });
    const borrar = await request(app).delete(`/api/usuarios/${suelto._id}`).set(auth(tokenA));
    expect(borrar.status).toBe(200);
    expect(await Usuario.findById(suelto._id)).toBeNull();
  });

  test('eliminar la misma cuenta dos veces a la vez: una responde 200, la otra 404, y queda un solo registro', async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const doble = await crearUsuario({ nombre_completo: 'Cuenta Doble Clic PRUEBA', correo_institucional: 'cuenta.doble@empresa.edu', password_hash: hash, rol: 'Contratista' });
    const rs = await Promise.all([1, 2].map(() => request(app).delete(`/api/usuarios/${doble._id}`).set(auth(tokenA))));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 404]);
    expect(await Usuario.findById(doble._id)).toBeNull();
    expect(await HistorialAuditoria.countDocuments({ accion: 'ELIMINAR_USUARIO', 'detalles.usuario_eliminado': doble._id })).toBe(1);
  });

  test('el listado marca tiene_historial en los contratistas con solicitudes (la vista oculta Eliminar)', async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const conSolicitud = await crearUsuario({ nombre_completo: 'Cont Con Historial PRUEBA', correo_institucional: 'cont.conhist@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id, activo: false });
    const sinNada = await crearUsuario({ nombre_completo: 'Cont Sin Historial PRUEBA', correo_institucional: 'cont.sinhist@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id, activo: false });
    await Contrato.create({ numero_contrato: 'CNT-HIST-001', nombre_contratista: 'Cont Con Historial PRUEBA', correo_contratista: 'cont.conhist@empresa.edu', dependencia: area._id, usuario: conSolicitud._id, estado: 'Finalizado' });

    const lista = await request(app).get('/api/usuarios?rol=Contratista').set(auth(tokenA));
    expect(lista.status).toBe(200);
    const fila = (u) => (lista.body.usuarios || lista.body).find((x) => String(x._id) === String(u._id));
    expect(fila(conSolicitud).tiene_historial).toBe(true);
    expect(fila(sinNada).tiene_historial).toBe(false);

    // Coincide con la regla del borrado
    expect((await request(app).delete(`/api/usuarios/${conSolicitud._id}`).set(auth(tokenA))).status).toBe(409);
    expect((await request(app).delete(`/api/usuarios/${sinNada._id}`).set(auth(tokenA))).status).toBe(200);
  });

  test('el Administrador cambia el supervisor de un contratista (solo a un supervisor activo)', async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const cont = await crearUsuario({ nombre_completo: 'Cont Reasignado PRUEBA', correo_institucional: 'cont.reasignado@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });

    const cambiar = await request(app).put(`/api/usuarios/${cont._id}`).set(auth(tokenA)).send({ supervisor_id: supEditable._id.toString() });
    expect(cambiar.status).toBe(200);
    expect(String((await Usuario.findById(cont._id)).supervisor_id)).toBe(String(supEditable._id));

    // Un Responsable de Área no es un supervisor válido, y no se puede dejar sin supervisor
    const noSup = await request(app).put(`/api/usuarios/${cont._id}`).set(auth(tokenA)).send({ supervisor_id: responsable._id.toString() });
    expect(noSup.status).toBe(400);
    const vacio = await request(app).put(`/api/usuarios/${cont._id}`).set(auth(tokenA)).send({ supervisor_id: null });
    expect(vacio.status).toBe(400);
    expect(String((await Usuario.findById(cont._id)).supervisor_id)).toBe(String(supEditable._id));
  });

  test('el Supervisor no puede pasarse contratistas ni elegir otro supervisor al crear', async () => {
    const crear = await request(app).post('/api/usuarios').set(auth(tokenS)).send({
      nombre_completo: 'Cont Del Sup PRUEBA', correo_institucional: 'cont.delsup@empresa.edu',
      password: PASS, rol: 'Contratista', documento: '1095888003', supervisor_id: supEditable._id.toString()
    });
    expect(crear.status).toBe(201);
    const creado = await Usuario.findOne({ correo_institucional: 'cont.delsup@empresa.edu' });
    expect(String(creado.supervisor_id)).toBe(String(supervisor._id));

    await request(app).put(`/api/usuarios/${creado._id}`).set(auth(tokenS)).send({ supervisor_id: supEditable._id.toString() });
    expect(String((await Usuario.findById(creado._id)).supervisor_id)).toBe(String(supervisor._id));
  });

  test('desactivar un contratista no lo borra: sigue en la lista del supervisor y se puede reactivar', async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const cont = await crearUsuario({ nombre_completo: 'Cont Reactivable PRUEBA', correo_institucional: 'cont.reactivable@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });

    expect((await request(app).patch(`/api/usuarios/estado/${cont._id}`).set(auth(tokenS)).send({ activo: false })).status).toBe(200);
    const lista = await request(app).get('/api/usuarios?rol=Contratista').set(auth(tokenS));
    const enLista = (lista.body.usuarios || lista.body).find((u) => String(u._id) === String(cont._id));
    expect(enLista).toBeDefined();
    expect(enLista.activo).toBe(false);

    expect((await request(app).patch(`/api/usuarios/estado/${cont._id}`).set(auth(tokenS)).send({ activo: true })).status).toBe(200);
    expect((await Usuario.findById(cont._id)).activo).toBe(true);
  });

  test('nombre, teléfono y correo se validan al crear (400) y se guardan normalizados', async () => {
    const base = { correo_institucional: 'valida.datos@empresa.edu', password: PASS, rol: 'Contratista', documento: '1095888004' };
    const crear = (datos) => request(app).post('/api/usuarios').set(auth(tokenS)).send({ ...base, ...datos });

    const telCorto = await crear({ nombre_completo: 'Valida Datos', telefono: '3245' });
    expect(telCorto.status).toBe(400);
    expect(telCorto.body.mensaje).toMatch(/teléfono/i);
    expect((await crear({ nombre_completo: 'Valida', telefono: '3001234567' })).status).toBe(400);
    expect((await crear({ nombre_completo: 'Valida D4tos', telefono: '3001234567' })).status).toBe(400);
    expect(await Usuario.findOne({ correo_institucional: 'valida.datos@empresa.edu' })).toBeNull();

    const ok = await crear({ nombre_completo: '  Valida   Datos ', telefono: '300 123-4567', correo_institucional: ' Valida.Datos@Empresa.edu ' });
    expect(ok.status).toBe(201);
    const creado = await Usuario.findOne({ correo_institucional: 'valida.datos@empresa.edu' });
    expect(creado.nombre_completo).toBe('Valida Datos');
    expect(creado.telefono).toBe('3001234567');
  });

  test('al editar se valida lo que cambia: un teléfono corto se rechaza sin modificar nada', async () => {
    const hash = await bcrypt.hash(PASS, 8);
    // Dato antiguo inválido: no impide editar otros campos
    const cont = await crearUsuario({ nombre_completo: 'Cont Antiguo PRUEBA', correo_institucional: 'cont.antiguo@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id, telefono: '3245' });

    const otroCampo = await request(app).put(`/api/usuarios/${cont._id}`).set(auth(tokenA)).send({ telefono: '3245', cargo: 'Apoyo' });
    expect(otroCampo.status).toBe(200);

    const malo = await request(app).put(`/api/usuarios/${cont._id}`).set(auth(tokenA)).send({ telefono: '12345' });
    expect(malo.status).toBe(400);
    const malNombre = await request(app).put(`/api/usuarios/${cont._id}`).set(auth(tokenA)).send({ nombre_completo: 'Solo' });
    expect(malNombre.status).toBe(400);
    const guardado = await Usuario.findById(cont._id);
    expect(guardado.telefono).toBe('3245');
    expect(guardado.nombre_completo).toBe('Cont Antiguo PRUEBA');

    const bien = await request(app).put(`/api/usuarios/${cont._id}`).set(auth(tokenA)).send({ telefono: '3009876543' });
    expect(bien.status).toBe(200);
    expect((await Usuario.findById(cont._id)).telefono).toBe('3009876543');
  });
});

describe('Edición de correo y contraseña de un usuario', () => {
  let tokenA, usuarioEd;
  const auth = (t) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    tokenA = (await login(admin.correo_institucional)).body.token;
    usuarioEd = await crearUsuario({ nombre_completo: 'Cont Correo Ed', correo_institucional: 'cont.correo.ed@empresa.edu', password_hash: await bcrypt.hash(PASS, 8), rol: 'Contratista', supervisor_id: supervisor._id, password_changed_at: new Date(Date.now() - 60000) });
  });

  test('el correo editado se guarda; uno inválido o duplicado se rechaza (400)', async () => {
    const ok = await request(app).put(`/api/usuarios/${usuarioEd._id}`).set(auth(tokenA)).send({ correo_institucional: 'Nuevo.Correo.Ed@Empresa.edu' });
    expect(ok.status).toBe(200);
    expect((await Usuario.findById(usuarioEd._id)).correo_institucional).toBe('nuevo.correo.ed@empresa.edu');

    expect((await request(app).put(`/api/usuarios/${usuarioEd._id}`).set(auth(tokenA)).send({ correo_institucional: 'no-es-correo' })).status).toBe(400);
    expect((await request(app).put(`/api/usuarios/${usuarioEd._id}`).set(auth(tokenA)).send({ correo_institucional: admin.correo_institucional })).status).toBe(400);
  });

  test('la nueva contraseña se guarda, cumple la política y obliga a cambiarla al ingresar', async () => {
    const debil = await request(app).put(`/api/usuarios/${usuarioEd._id}`).set(auth(tokenA)).send({ password: 'corta' });
    expect(debil.status).toBe(400);

    const res = await request(app).put(`/api/usuarios/${usuarioEd._id}`).set(auth(tokenA)).send({ password: 'ClaveNueva456!' });
    expect(res.status).toBe(200);
    const ingreso = await login('nuevo.correo.ed@empresa.edu', 'ClaveNueva456!');
    expect(ingreso.status).toBe(200);
    expect(ingreso.body.debe_cambiar_password).toBe(true);
    expect((await login('nuevo.correo.ed@empresa.edu', PASS)).status).toBe(401);
  });

  test('la propia contraseña no se cambia por esta ruta (400)', async () => {
    const res = await request(app).put(`/api/usuarios/${admin._id}`).set(auth(tokenA)).send({ password: 'OtraClave789!' });
    expect(res.status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
// Documento (cédula) único e inicio de sesión con correo o documento
// ---------------------------------------------------------------------------
describe('Documento único e inicio de sesión por documento', () => {
  let tokenA;
  const auth = (t) => ({ Authorization: `Bearer ${t}` });
  const crear = (datos) => request(app).post('/api/usuarios').set(auth(tokenA)).send({ password: PASS, rol: 'Supervisor', ...datos });

  beforeAll(async () => {
    tokenA = (await login(admin.correo_institucional)).body.token;
    await Usuario.syncIndexes();
  });

  test('se guarda normalizado y permite iniciar sesión con el documento (con o sin puntos)', async () => {
    const res = await crear({ nombre_completo: 'Sup Doc', correo_institucional: 'sup.doc@institucion.edu.co', documento: '1.095.777.001' });
    expect(res.status).toBe(201);
    expect((await Usuario.findOne({ correo_institucional: 'sup.doc@institucion.edu.co' })).documento).toBe('1095777001');

    const porDocumento = await login('1095777001');
    expect(porDocumento.status).toBe(200);
    expect(porDocumento.body.usuario.correo).toBe('sup.doc@institucion.edu.co');
    expect(porDocumento.body.usuario.documento).toBe('1095777001');
    expect((await login('1.095.777.001')).status).toBe(200);
    expect((await login('1095777001', 'ClaveIncorrecta1!')).status).toBe(401);
    expect((await login('9999999999')).status).toBe(401);
  });

  test('no se puede repetir el documento al crear ni al editar (400)', async () => {
    const repetido = await crear({ nombre_completo: 'Otro Usuario', correo_institucional: 'otro.doc@institucion.edu.co', documento: '1095777001' });
    expect(repetido.status).toBe(400);
    expect(repetido.body.mensaje).toMatch(/documento/i);
    expect(await Usuario.exists({ correo_institucional: 'otro.doc@institucion.edu.co' })).toBeNull();

    const segundo = await crear({ nombre_completo: 'Sup Doc Dos', correo_institucional: 'sup.doc2@institucion.edu.co', documento: '1095777002' });
    expect(segundo.status).toBe(201);
    const u2 = await Usuario.findOne({ correo_institucional: 'sup.doc2@institucion.edu.co' });
    const edit = await request(app).put(`/api/usuarios/${u2._id}`).set(auth(tokenA)).send({ documento: '1095 777 001' });
    expect(edit.status).toBe(400);
    expect((await Usuario.findById(u2._id)).documento).toBe('1095777002');
  });

  test('el índice único de MongoDB también impide duplicados escritos directamente', async () => {
    await expect(crearUsuario({ nombre_completo: 'Directo', correo_institucional: 'directo.doc@institucion.edu.co', password_hash: 'x', rol: 'Contratista', documento: '1095777002' }))
      .rejects.toMatchObject({ code: 11000 });
  });

  test('documento con formato inválido u objeto se rechaza (400)', async () => {
    expect((await crear({ nombre_completo: 'Usuario Mal', correo_institucional: 'mal.doc@institucion.edu.co', documento: '12' })).status).toBe(400);
    expect((await crear({ nombre_completo: 'Usuario Maldos', correo_institucional: 'mal2.doc@institucion.edu.co', documento: { $ne: null } })).status).toBe(400);
    expect((await request(app).post('/api/auth/login').send({ correo_institucional: { $ne: null }, password: PASS })).status).toBe(400);
  });

  test('el documento solo admite números, de 5 a 10 dígitos', async () => {
    const conLetras = await crear({ nombre_completo: 'Usuario Letras', correo_institucional: 'letras.doc@institucion.edu.co', documento: 'A1095777' });
    expect(conLetras.status).toBe(400);
    expect(conLetras.body.mensaje).toMatch(/solo admite números/);
    expect((await crear({ nombre_completo: 'Usuario Largo', correo_institucional: 'largo.doc@institucion.edu.co', documento: '10957770011' })).status).toBe(400);
    expect((await crear({ nombre_completo: 'Usuario Corto', correo_institucional: 'corto.doc@institucion.edu.co', documento: '12345' })).status).toBe(201);
    expect(await Usuario.exists({ correo_institucional: { $in: ['letras.doc@institucion.edu.co', 'largo.doc@institucion.edu.co'] } })).toBeNull();

    // Una cuenta registrada con la regla anterior (con letras) se puede seguir editando sin cambiar el documento
    const antiguo = await crearUsuario({ nombre_completo: 'Cuenta Antigua', correo_institucional: 'antigua.doc@institucion.edu.co', password_hash: 'x', rol: 'Supervisor', documento: 'PA123456' });
    const edit = await request(app).put(`/api/usuarios/${antiguo._id}`).set(auth(tokenA)).send({ documento: 'PA123456', telefono: '3001234567' });
    expect(edit.status).toBe(200);
    expect((await request(app).put(`/api/usuarios/${antiguo._id}`).set(auth(tokenA)).send({ documento: 'PB123456' })).status).toBe(400);
  });

  test('el contratista debe tener documento: al crearlo y al editarlo (400)', async () => {
    // Los contratistas los crea el supervisor
    const tokenS = (await login(supervisor.correo_institucional)).body.token;
    const crearCont = (datos) => request(app).post('/api/usuarios').set(auth(tokenS)).send({ password: PASS, rol: 'Contratista', ...datos });
    const sinDoc = await crearCont({ nombre_completo: 'Contratista Sindoc', correo_institucional: 'cont.sindoc@institucion.edu.co' });
    expect(sinDoc.status).toBe(400);
    expect(sinDoc.body.mensaje).toMatch(/documento del contratista es obligatorio/);
    const conDoc = await crearCont({ nombre_completo: 'Contratista Condoc', correo_institucional: 'cont.condoc@institucion.edu.co', documento: '1095777667' });
    expect(conDoc.status).toBe(201);
    const c = await Usuario.findOne({ correo_institucional: 'cont.condoc@institucion.edu.co' });
    expect((await request(app).put(`/api/usuarios/${c._id}`).set(auth(tokenA)).send({ documento: '' })).status).toBe(400);
    expect((await Usuario.findById(c._id)).documento).toBe('1095777667');
  });

  test('varias cuentas antiguas sin documento no chocan entre sí (índice único parcial)', async () => {
    // Solo el administrador puede no tener documento; las cuentas antiguas se crearon sin él
    await crearUsuario({ nombre_completo: 'Sin Doc Uno', correo_institucional: 'sin.doc1@institucion.edu.co', password_hash: 'x', rol: 'Administrador' });
    await crearUsuario({ nombre_completo: 'Sin Doc Dos', correo_institucional: 'sin.doc2@institucion.edu.co', password_hash: 'x', rol: 'ResponsableArea' });
    expect(await Usuario.countDocuments({ correo_institucional: { $in: ['sin.doc1@institucion.edu.co', 'sin.doc2@institucion.edu.co'] } })).toBe(2);
  });

  test('supervisores y responsables deben tener documento: al crearlos y al editarlos (400)', async () => {
    const sup = await crear({ nombre_completo: 'Sup Sindoc', correo_institucional: 'sup.sindoc@institucion.edu.co' });
    expect(sup.status).toBe(400);
    expect(sup.body.mensaje).toMatch(/documento del supervisor es obligatorio/);
    const resp = await crear({ rol: 'ResponsableArea', nombre_completo: 'Resp Sindoc', correo_institucional: 'resp.sindoc@institucion.edu.co' });
    expect(resp.status).toBe(400);
    expect(resp.body.mensaje).toMatch(/documento del responsable de área es obligatorio/);
    expect(await Usuario.exists({ correo_institucional: { $in: ['sup.sindoc@institucion.edu.co', 'resp.sindoc@institucion.edu.co'] } })).toBeNull();

    // Quitarle el documento a un supervisor se rechaza y lo conserva
    const u2 = await Usuario.findOne({ correo_institucional: 'sup.doc2@institucion.edu.co' });
    expect((await request(app).put(`/api/usuarios/${u2._id}`).set(auth(tokenA)).send({ documento: '' })).status).toBe(400);
    expect((await Usuario.findById(u2._id)).documento).toBe('1095777002');

    // Una cuenta antigua sin documento se puede seguir editando (p. ej. el teléfono), pero no
    // pasarla a supervisor sin completar el documento
    const antigua = await Usuario.findOne({ correo_institucional: 'sin.doc2@institucion.edu.co' });
    expect((await request(app).put(`/api/usuarios/${antigua._id}`).set(auth(tokenA)).send({ telefono: '3001234567' })).status).toBe(200);
    const cambioRol = await request(app).put(`/api/usuarios/${antigua._id}`).set(auth(tokenA)).send({ rol: 'Supervisor' });
    expect(cambioRol.status).toBe(400);
    expect(cambioRol.body.mensaje).toMatch(/documento del supervisor es obligatorio/);
    expect((await Usuario.findById(antigua._id)).rol).toBe('ResponsableArea');
  });
});

// ---------------------------------------------------------------------------
// Trámite lineal: cada paso solo desde el anterior y por el rol que corresponde
// ---------------------------------------------------------------------------
describe('Trámite lineal del paz y salvo', () => {
  let tokenC, tokenS, tokenR, tokenSinSup, id;
  const auth = (t) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const contLineal = await crearUsuario({ nombre_completo: 'Cont Lineal', correo_institucional: 'cont.lineal@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    const sinSup = await crearUsuario({ nombre_completo: 'Cont Sin Sup', correo_institucional: 'cont.sinsup@empresa.edu', password_hash: hash, rol: 'Contratista' });
    tokenC = (await login(contLineal.correo_institucional)).body.token;
    tokenSinSup = (await login(sinSup.correo_institucional)).body.token;
    tokenS = (await login(supervisor.correo_institucional)).body.token;
    tokenR = (await login(responsable.correo_institucional)).body.token;
  });

  test('un contratista sin supervisor asignado no puede crear la solicitud (409)', async () => {
    const res = await request(app).post('/api/contratos/nuevo').set(auth(tokenSinSup)).send({
      numero: 'CT-LIN-SINSUP', telefono: '3000000000', dependencia: area._id.toString(),
      bienes: [{ descripcion: 'Mouse', codigo_inventario: 'INV-LIN-0' }]
    });
    expect(res.status).toBe(409);
    expect(res.body.mensaje).toMatch(/supervisor/i);
    expect(await Contrato.exists({ numero_contrato: 'CT-LIN-SINSUP' })).toBeNull();
  });

  test('otro usuario no puede enviar la solicitud ajena (403)', async () => {
    const res = await request(app).post('/api/contratos/nuevo').set(auth(tokenC)).send({
      numero: 'CT-LIN-1', telefono: '3000000000', dependencia: area._id.toString(),
      bienes: [{ descripcion: 'Teclado', codigo_inventario: 'INV-LIN-1' }]
    });
    expect(res.status).toBe(201);
    id = res.body.contrato._id;
    expect((await enviarConCertificado(id, tokenSinSup)).status).toBe(403);
    expect((await Contrato.findById(id)).estado).toBe('Borrador');
  });

  test('solo el contratista edita los datos del formato (supervisor: 403); en revisión y tras aprobar, nadie', async () => {
    const sup = await request(app).put(`/api/contratos/${id}/formato`).set(auth(tokenS)).send({ ciudad: 'Socorro' });
    expect(sup.status).toBe(403);
    expect(sup.body.mensaje).toMatch(/solo el contratista/i);
    expect((await request(app).put(`/api/contratos/${id}/formato`).set(auth(tokenC)).send({ ciudad: 'Bucaramanga' })).status).toBe(200);
    expect((await enviarConCertificado(id, tokenC)).status).toBe(200);
    expect((await request(app).put(`/api/contratos/${id}/formato`).set(auth(tokenS)).send({ ciudad: 'Socorro' })).status).toBe(403);
    const enRevision = await request(app).put(`/api/contratos/${id}/formato`).set(auth(tokenC)).send({ ciudad: 'Socorro' });
    expect(enRevision.status).toBe(409);

    expect((await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenS)).send({ aprobado: true, firma_supervisor: PNG_1X1 })).status).toBe(200);
    expect((await Contrato.findById(id)).estado).toBe('Pendiente de Firmas');

    const formato = await request(app).put(`/api/contratos/${id}/formato`).set(auth(tokenC)).send({ ciudad: 'Socorro' });
    expect(formato.status).toBe(409);
    const plantilla = await request(app).put(`/api/contratos/${id}/plantilla`).set(auth(tokenS)).send({ plantilla_tipo: 'COMPLETA' });
    expect(plantilla.status).toBe(409);
    expect((await request(app).put(`/api/contratos/${id}`).set(auth(tokenC)).send({ telefono: '3001111111' })).status).toBe(409);
    expect((await Contrato.findById(id)).ciudad).toBe('Bucaramanga');
  });

  test('un rechazo de área devuelve la solicitud al contratista: corrige, reenvía y vuelve a revisión', async () => {
    const rechazo = await request(app).post('/api/firmas/procesar').set(auth(tokenR))
      .send({ contratoId: id, accion: 'Rechazar', observacion_rechazo: 'Falta entregar el teclado' });
    expect(rechazo.status).toBe(200);
    expect((await Contrato.findById(id)).estado).toBe('Rechazado');

    // El supervisor no aprueba ni devuelve un rechazo, ni cambia sus datos: está en manos del contratista
    expect((await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenS)).send({ aprobado: true, firma_supervisor: PNG_1X1 })).status).toBe(409);
    expect((await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenS)).send({ aprobado: false, observaciones_supervisor: 'x' })).status).toBe(409);
    const formatoSup = await request(app).put(`/api/contratos/${id}/formato`).set(auth(tokenS)).send({ ciudad: 'Socorro' });
    expect(formatoSup.status).toBe(403);
    expect(formatoSup.body.mensaje).toMatch(/solo el contratista/i);

    expect((await request(app).put(`/api/contratos/${id}/formato`).set(auth(tokenC)).send({ ciudad: 'Piedecuesta' })).status).toBe(200);
    const reenvio = await enviarConCertificado(id, tokenC);
    expect(reenvio.status).toBe(200);
    expect(reenvio.body.contrato.estado).toBe('EnProceso');
    expect(await HistorialAuditoria.countDocuments({ accion: 'ENVIAR_A_REVISION', 'detalles.contrato_id': new mongoose.Types.ObjectId(id) })).toBe(2);
  });

  test('el supervisor puede devolver una solicitud en revisión; vuelve a Borrador con la observación', async () => {
    const res = await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenS)).send({ aprobado: false, observaciones_supervisor: 'Adjunte el acta' });
    expect(res.status).toBe(200);
    const c = await Contrato.findById(id);
    expect(c.estado).toBe('Borrador');
    expect(c.observaciones_supervisor).toBe('Adjunte el acta');
    // Cancelar una solicitud que tuvo casilleros los elimina también
    expect((await request(app).delete(`/api/contratos/${id}`).set(auth(tokenC))).status).toBe(200);
    expect(await TrazabilidadFirma.countDocuments({ contrato_id: id })).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Firma del supervisor (fila 14): se estampa al aprobar
// ---------------------------------------------------------------------------
describe('Firma del supervisor al aprobar', () => {
  let tokenC, tokenS, id;
  const auth = (t) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const cont = await crearUsuario({ nombre_completo: 'Cont Firma Sup', correo_institucional: 'cont.firmasup@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    tokenC = (await login(cont.correo_institucional)).body.token;
    tokenS = (await login(supervisor.correo_institucional)).body.token;
    const res = await request(app).post('/api/contratos/nuevo').set(auth(tokenC)).send({
      numero: 'CT-FSUP-1', telefono: '3000000000', dependencia: area._id.toString(),
      bienes: [{ descripcion: 'Silla', codigo_inventario: 'INV-FSUP-1' }]
    });
    id = res.body.contrato._id;
    expect((await enviarConCertificado(id, tokenC)).status).toBe(200);
  });

  test('aprobar sin firma o con una imagen inválida no se permite (400) y no cambia el estado', async () => {
    const sinFirma = await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenS)).send({ aprobado: true });
    expect(sinFirma.status).toBe(400);
    expect(sinFirma.body.mensaje).toMatch(/firmar/i);
    const invalida = await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenS))
      .send({ aprobado: true, firma_supervisor: Buffer.from('no es imagen').toString('base64') });
    expect(invalida.status).toBe(400);
    const c = await Contrato.findById(id);
    expect(c.estado).toBe('EnProceso');
    expect(c.firma_supervisor).toBeNull();
    expect(await TrazabilidadFirma.countDocuments({ contrato_id: id })).toBe(0);
  });

  test('al aprobar con firma se guarda con hash; el detalle la muestra y los listados no', async () => {
    const res = await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenS)).send({ aprobado: true, firma_supervisor: PNG_1X1 });
    expect(res.status).toBe(200);
    const c = await Contrato.findById(id);
    expect(c.firma_supervisor).toBeTruthy();
    expect(c.hash_firma_supervisor).toMatch(/^[a-f0-9]{64}$/);
    expect(c.fecha_firma_supervisor).toBeTruthy();

    const detalle = await request(app).get(`/api/contratos/${id}`).set(auth(tokenC));
    expect(detalle.body.contrato.firma_supervisor).toBeTruthy();
    const lista = await request(app).get('/api/contratos').set(auth(tokenS));
    const enLista = lista.body.find((x) => String(x._id) === String(id));
    expect(enLista.firma_supervisor).toBeUndefined();

    const verif = await request(app).get(`/api/firmas/verificar/${c.hash_firma_supervisor}`);
    expect(verif.status).toBe(200);
    expect(verif.body.valido).toBe(true);
    expect(verif.body.area).toMatch(/Supervisor/);
  });

  test('si el supervisor devuelve la solicitud, su firma se retira (al re-aprobar firma de nuevo)', async () => {
    const res = await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenS)).send({ aprobado: false, observaciones_supervisor: 'Corregir datos' });
    expect(res.status).toBe(200);
    const c = await Contrato.findById(id);
    expect(c.estado).toBe('Borrador');
    expect(c.firma_supervisor == null).toBe(true);
    expect(c.hash_firma_supervisor == null).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Certificado de Mi Inventario (fila ALMACÉN E INVENTARIOS del formato)
// ---------------------------------------------------------------------------
describe('Certificado de Mi Inventario', () => {
  let tokenC, tokenS, tokenR, tokenOtroResp, id;
  const auth = (t) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const cont = await crearUsuario({ nombre_completo: 'Cont Cert', correo_institucional: 'cont.cert@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    const areaAjena = await DependenciaArea.create({ nombre_dependencia: 'Area Ajena Cert', activo: false });
    const otroResp = await crearUsuario({ nombre_completo: 'Resp Ajeno Cert', correo_institucional: 'resp.ajeno.cert@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea', dependencia_id: areaAjena._id });
    tokenC = (await login(cont.correo_institucional)).body.token;
    tokenS = (await login(supervisor.correo_institucional)).body.token;
    tokenR = (await login(responsable.correo_institucional)).body.token;
    tokenOtroResp = (await login(otroResp.correo_institucional)).body.token;
    const res = await request(app).post('/api/contratos/nuevo').set(auth(tokenC)).send({
      numero: 'CT-CERT-1', telefono: '3000000000', dependencia: area._id.toString(),
      bienes: [{ descripcion: 'Proyector', codigo_inventario: 'INV-CERT-1' }]
    });
    id = res.body.contrato._id;
  });

  test('sin el certificado adjunto no se puede enviar a revisión (400)', async () => {
    const res = await request(app).put(`/api/contratos/${id}/enviar`).set(auth(tokenC));
    expect(res.status).toBe(400);
    expect(res.body.mensaje).toMatch(/Mi Inventario/i);
    expect((await Contrato.findById(id)).estado).toBe('Borrador');
    const lista = await request(app).get('/api/contratos').set(auth(tokenC));
    expect(lista.body.find((c) => String(c._id) === String(id)).tiene_adjunto).toBe(false);
  });

  test('con el certificado se envía; el listado indica que lo tiene', async () => {
    const res = await enviarConCertificado(id, tokenC);
    expect(res.status).toBe(200);
    const lista = await request(app).get('/api/contratos').set(auth(tokenS));
    expect(lista.body.find((c) => String(c._id) === String(id)).tiene_adjunto).toBe(true);
    expect((await request(app).get(`/api/contratos/${id}`).set(auth(tokenC))).body.contrato.tiene_adjunto).toBe(true);
  });

  test('el responsable con casillero descarga el certificado de Mi Inventario; uno ajeno no (403)', async () => {
    expect((await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenS)).send({ aprobado: true, firma_supervisor: PNG_1X1 })).status).toBe(200);
    const propio = await request(app).get(`/api/contratos/${id}/adjunto`).set(auth(tokenR));
    expect(propio.status).toBe(200);
    expect(propio.headers['content-type']).toMatch(/pdf/);
    expect((await request(app).get(`/api/contratos/${id}/adjunto`).set(auth(tokenOtroResp))).status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// Un Supervisor que además responde por una dependencia del formato (una sola cuenta)
// ---------------------------------------------------------------------------
describe('Supervisor que también es responsable de una dependencia', () => {
  let tokenC, tokenS, tokenDual, tokenSupSinDep, depDual, dual, id;
  const auth = (t) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    dual = await crearUsuario({ nombre_completo: 'Sup Dual', correo_institucional: 'sup.dual@institucion.edu.co', password_hash: hash, rol: 'Supervisor' });
    const supSinDep = await crearUsuario({ nombre_completo: 'Sup Sin Dep', correo_institucional: 'sup.sindep@institucion.edu.co', password_hash: hash, rol: 'Supervisor' });
    depDual = await DependenciaArea.create({ nombre_dependencia: 'Secretaria General Dual', activo: true, responsable_id: dual._id, responsables_ids: [dual._id] });
    const cont = await crearUsuario({ nombre_completo: 'Cont Dual', correo_institucional: 'cont.dual@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    tokenC = (await login(cont.correo_institucional)).body.token;
    tokenS = (await login(supervisor.correo_institucional)).body.token;
    tokenDual = (await login(dual.correo_institucional)).body.token;
    tokenSupSinDep = (await login(supSinDep.correo_institucional)).body.token;

    const res = await request(app).post('/api/contratos/nuevo').set(auth(tokenC)).send({
      numero: 'CT-DUAL-1', telefono: '3000000000', dependencia: area._id.toString(),
      bienes: [{ descripcion: 'Monitor', codigo_inventario: 'INV-DUAL-1' }]
    });
    id = res.body.contrato._id;
    expect((await enviarConCertificado(id, tokenC)).status).toBe(200);
    // Fila 3 (Secretaría General) a cargo del Supervisor "dual" (la plantilla se ajusta en la revisión, antes de aprobar)
    const plantilla = await request(app).put(`/api/contratos/${id}/plantilla`).set(auth(tokenS)).send({
      plantilla_tipo: 'PERSONALIZADA',
      filas: [{ id_fila: 3, dependencia_id: depDual._id.toString(), aplica: true, responsables: [dual._id.toString()] }]
    });
    expect(plantilla.status).toBe(200);
  });

  afterAll(async () => {
    await DependenciaArea.updateOne({ _id: depDual._id }, { $set: { activo: false } });
  });

  test('al aprobar se abre el casillero de su dependencia, con él como firmante', async () => {
    const res = await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenS)).send({ aprobado: true, firma_supervisor: PNG_1X1 });
    expect(res.status).toBe(200);
    const casillero = await TrazabilidadFirma.findOne({ contrato_id: id, area_id: depDual._id });
    expect(casillero).toBeTruthy();
    expect(casillero.firmantes_autorizados.map(String)).toEqual([String(dual._id)]);
  });

  test('ve el contrato (aunque lo supervise otro) y su casillero pendiente', async () => {
    const lista = await request(app).get('/api/contratos').set(auth(tokenDual));
    expect(lista.status).toBe(200);
    expect(lista.body.some((c) => String(c._id) === String(id))).toBe(true);
    expect((await request(app).get(`/api/contratos/${id}`).set(auth(tokenDual))).status).toBe(200);
    expect((await request(app).get(`/api/contratos/${id}/plantilla`).set(auth(tokenDual))).status).toBe(200);
    const pend = await request(app).get('/api/firmas/pendientes').set(auth(tokenDual));
    expect(pend.status).toBe(200);
    expect(pend.body.some((p) => String(p.contrato_id?._id) === String(id))).toBe(true);
  });

  test('un Supervisor sin dependencias no ve contratos ajenos ni tiene casilleros', async () => {
    const pend = await request(app).get('/api/firmas/pendientes').set(auth(tokenSupSinDep));
    expect(pend.status).toBe(200);
    expect(pend.body).toEqual([]);
    expect((await request(app).get(`/api/contratos/${id}`).set(auth(tokenSupSinDep))).status).toBe(403);
    const firma = await request(app).post('/api/firmas/procesar').set(auth(tokenSupSinDep))
      .send({ contratoId: id, accion: 'Aprobar', firma_base64: PNG_1X1, dependencia_id: depDual._id.toString() });
    expect(firma.status).toBe(403);
  });

  test('firma su casillero; no puede firmar el de otra área', async () => {
    const otra = await TrazabilidadFirma.findOne({ contrato_id: id, area_id: { $ne: depDual._id } });
    if (otra) {
      const ajena = await request(app).post('/api/firmas/procesar').set(auth(tokenDual))
        .send({ contratoId: id, accion: 'Aprobar', firma_base64: PNG_1X1, dependencia_id: String(otra.area_id) });
      expect(ajena.status).toBe(403);
    }
    const res = await request(app).post('/api/firmas/procesar').set(auth(tokenDual))
      .send({ contratoId: id, accion: 'Aprobar', firma_base64: PNG_1X1, dependencia_id: depDual._id.toString() });
    expect(res.status).toBe(200);
    const casillero = await TrazabilidadFirma.findOne({ contrato_id: id, area_id: depDual._id });
    expect(casillero.estado).toBe('Aprobado');
  });
});

describe('Reglas de la solicitud: número consecutivo, teléfono, fechas y horario', () => {
  const { dentroHorarioOficina } = require('../src/utils/reglasContrato');
  let tokenC;
  const auth = (t) => ({ Authorization: `Bearer ${t}` });
  // Próximo lunes (al menos 7 días adelante) en formato YYYY-MM-DD
  const lunesFuturo = () => lunesHabilFuturo([-28, 11, 18, 39]).toISOString().slice(0, 10);
  const crear = (extra = {}) => request(app).post('/api/contratos').set(auth(tokenC)).send({
    vigencia: 2031, telefono: '3001234567', dependencia: area._id.toString(),
    bienes: [{ descripcion: 'Portátil PRUEBA', codigo_inventario: 'INV-REG' }], ...extra
  });

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const cont = await crearUsuario({ nombre_completo: 'Cont Reglas', correo_institucional: 'cont.reglas@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    tokenC = (await login(cont.correo_institucional)).body.token;
  });

  test('el sistema asigna el número consecutivo de la vigencia y lo anticipa', async () => {
    const previa = await request(app).get('/api/contratos/siguiente-numero?vigencia=2031').set(auth(tokenC));
    expect(previa.status).toBe(200);
    expect(previa.body.numero).toBe('CNT-2031-001');
    const a = await crear();
    const b = await crear();
    expect(a.status).toBe(201);
    expect(a.body.contrato.numero_contrato).toBe('CNT-2031-001');
    expect(b.body.contrato.numero_contrato).toBe('CNT-2031-002');
    expect((await request(app).get('/api/contratos/siguiente-numero?vigencia=2031').set(auth(tokenC))).body.numero).toBe('CNT-2031-003');
  });

  test('dos solicitudes simultáneas reciben números distintos', async () => {
    const [a, b] = await Promise.all([crear({ vigencia: 2032 }), crear({ vigencia: 2032 })]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(new Set([a.body.contrato.numero_contrato, b.body.contrato.numero_contrato]).size).toBe(2);
  });

  test('el contratista no puede cambiar el número asignado al editar', async () => {
    const id = (await crear({ vigencia: 2033 })).body.contrato._id;
    const res = await request(app).put(`/api/contratos/${id}`).set(auth(tokenC)).send({ numero: 'OTRO-1' });
    expect(res.status).toBe(200);
    expect((await Contrato.findById(id)).numero_contrato).toBe('CNT-2033-001');
  });

  test('número del contrato en SECOP y fecha del contrato: se normalizan y se validan', async () => {
    const ok = await crear({ vigencia: 2036, numero_secop: ' co1.pccntr.9937174 ', fecha_contrato: '2026-09-11' });
    expect(ok.status).toBe(201);
    expect(ok.body.contrato.numero_secop).toBe('CO1.PCCNTR.9937174');
    expect(String(ok.body.contrato.fecha_contrato).slice(0, 10)).toBe('2026-09-11');

    const malo = await crear({ vigencia: 2036, numero_secop: 'CNT-2026-001' });
    expect(malo.status).toBe(400);
    expect(malo.body.mensaje).toMatch(/CO1\.PCCNTR/);
    const futura = await crear({ vigencia: 2036, fecha_contrato: '2099-01-01' });
    expect(futura.status).toBe(400);
    expect(futura.body.mensaje).toMatch(/posterior a hoy/i);

    // Se corrige al editar el borrador; un número mal escrito se rechaza
    const id = ok.body.contrato._id;
    const cambio = await request(app).put(`/api/contratos/${id}`).set(auth(tokenC)).send({ numero_secop: 'CO1.PCCNTR.1234567' });
    expect(cambio.status).toBe(200);
    expect((await Contrato.findById(id)).numero_secop).toBe('CO1.PCCNTR.1234567');
    expect((await request(app).put(`/api/contratos/${id}`).set(auth(tokenC)).send({ numero_secop: 'X' })).status).toBe(400);
  });

  test('un contrato de SECOP tiene una sola solicitud (también entre contratistas)', async () => {
    const primera = await crear({ vigencia: 2037, numero_secop: 'CO1.PCCNTR.5550001' });
    expect(primera.status).toBe(201);
    // El mismo contratista, aunque lo escriba en minúsculas: se le indica su solicitud
    const repetida = await crear({ vigencia: 2037, numero_secop: 'co1.pccntr.5550001' });
    expect(repetida.status).toBe(409);
    expect(repetida.body.mensaje).toMatch(new RegExp(primera.body.contrato.numero_contrato));

    // Otro contratista: se rechaza sin revelar de quién es la solicitud
    const otro = await crearUsuario({ nombre_completo: 'Cont Secop Dos', correo_institucional: 'cont.secop2@empresa.edu', password_hash: await bcrypt.hash(PASS, 8), rol: 'Contratista', supervisor_id: supervisor._id });
    const tokenOtro = (await login(otro.correo_institucional)).body.token;
    const ajena = await request(app).post('/api/contratos').set(auth(tokenOtro))
      .send({
        vigencia: 2037, telefono: '3001234567', dependencia: area._id.toString(),
        bienes: [{ descripcion: 'Portátil PRUEBA', codigo_inventario: 'INV-REG' }], numero_secop: 'CO1.PCCNTR.5550001'
      });
    expect(ajena.status).toBe(409);
    expect(ajena.body.mensaje).not.toMatch(new RegExp(primera.body.contrato.numero_contrato));

    // Al editar otro borrador tampoco se puede poner ese número; volver a enviar el propio sí
    const segunda = await crear({ vigencia: 2037, numero_secop: 'CO1.PCCNTR.5550002' });
    expect((await request(app).put(`/api/contratos/${segunda.body.contrato._id}`).set(auth(tokenC)).send({ numero_secop: 'CO1.PCCNTR.5550001' })).status).toBe(409);
    expect((await request(app).put(`/api/contratos/${primera.body.contrato._id}`).set(auth(tokenC)).send({ numero_secop: 'CO1.PCCNTR.5550001' })).status).toBe(200);
  });

  test('cuatro solicitudes simultáneas con el mismo contrato de SECOP: solo una se crea', async () => {
    await Contrato.init();
    const rs = await Promise.all([1, 2, 3, 4].map(() => crear({ vigencia: 2038, numero_secop: 'CO1.PCCNTR.5560001' })));
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
    expect(await Contrato.countDocuments({ numero_secop: 'CO1.PCCNTR.5560001' })).toBe(1);
    const creada = rs.find((r) => r.status === 201).body.contrato.numero_contrato;
    for (const r of rs.filter((x) => x.status === 409)) expect(r.body.mensaje).toMatch(new RegExp(creada));

    // Al pasar dos borradores al mismo número a la vez, solo uno lo toma
    const [a, b] = await Promise.all([crear({ vigencia: 2038, numero_secop: 'CO1.PCCNTR.5560002' }), crear({ vigencia: 2038, numero_secop: 'CO1.PCCNTR.5560003' })]);
    const cambios = await Promise.all([a, b].map((r) => request(app).put(`/api/contratos/${r.body.contrato._id}`).set(auth(tokenC)).send({ numero_secop: 'CO1.PCCNTR.5560004' })));
    expect(cambios.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await Contrato.countDocuments({ numero_secop: 'CO1.PCCNTR.5560004' })).toBe(1);
  });

  test('ciudad y regional quedan San Gil / Santander por defecto', async () => {
    const res = await crear({ vigencia: 2034 });
    expect(res.body.contrato.ciudad).toBe('San Gil');
    expect(res.body.contrato.regional).toBe('Santander');
  });

  test('el teléfono exige exactamente 10 dígitos numéricos', async () => {
    expect((await crear({ telefono: '300123' })).status).toBe(400);
    expect((await crear({ telefono: '300-ABC-4567' })).status).toBe(400);
    const largo = await crear({ telefono: '30012345678' });
    expect(largo.status).toBe(400);
    expect(largo.body.mensaje).toBe('El teléfono de contacto debe tener 10 dígitos (solo números, sin el indicativo +57).');
    expect((await crear({ telefono: '+57 300 123 4567' })).status).toBe(400);
    const ok = await crear({ telefono: '300 123 4567', vigencia: 2035 });
    expect(ok.status).toBe(201);
    expect(ok.body.contrato.telefono).toBe('3001234567');
  });

  test('inicio y terminación: no pasadas ni fin de semana', async () => {
    const pasada = await crear({ fecha_inicio: '2025-01-07', fecha_fin: '2025-02-04' });
    expect(pasada.status).toBe(400);
    expect(pasada.body.mensaje).toMatch(/pasado/i);
    const lunes = lunesFuturo();
    const sabado = new Date(new Date(`${lunes}T12:00:00Z`).getTime() + 5 * 86400000).toISOString().slice(0, 10);
    expect((await crear({ fecha_fin: sabado })).body.mensaje).toMatch(/sábado ni domingo/i);
    expect((await crear({ fecha_inicio: '2026-01-03', fecha_fin: lunes })).body.mensaje).toMatch(/inicio no puede caer/i);
    // Inicio en un día pasado (lunes de hace 3 semanas): ya no se acepta
    const lunesPasado = new Date(new Date(`${lunesFuturo()}T12:00:00Z`).getTime() - 28 * 86400000).toISOString().slice(0, 10);
    const inicioPasado = await crear({ fecha_inicio: lunesPasado, fecha_fin: lunes });
    expect(inicioPasado.status).toBe(400);
    expect(inicioPasado.body.mensaje).toMatch(/inicio no puede ser un día pasado/i);
    const dia = (base, dias) => new Date(new Date(`${base}T12:00:00Z`).getTime() + dias * 86400000).toISOString().slice(0, 10);
    expect((await crear({ vigencia: 2036, fecha_inicio: lunes, fecha_fin: dia(lunes, 18) })).status).toBe(201);
  });

  test('al editar: inicio pasado solo se rechaza si la fecha cambia; los bienes se reemplazan', async () => {
    const lunes = lunesFuturo();
    const dia = (base, dias) => new Date(new Date(`${base}T12:00:00Z`).getTime() + dias * 86400000).toISOString().slice(0, 10);
    const id = (await crear({ vigencia: 2039, fecha_inicio: lunes, fecha_fin: dia(lunes, 18) })).body.contrato._id;
    const put = (datos) => request(app).put(`/api/contratos/${id}`).set('Authorization', `Bearer ${tokenC}`).send(datos);

    const pasado = await put({ fecha_inicio: dia(lunes, -28) });
    expect(pasado.status).toBe(400);
    expect(pasado.body.mensaje).toMatch(/inicio no puede ser un día pasado/i);

    // Borrador antiguo con inicio pasado: se puede seguir editando sin tocar la fecha
    await Contrato.updateOne({ _id: id }, { $set: { fecha_inicio: new Date(`${dia(lunes, -28)}T00:00:00Z`) } });
    expect((await put({ objeto_contractual: 'Objeto PRUEBA' })).status).toBe(200);

    // Inventario: cantidad y estado se guardan; la lista se reemplaza completa
    const conBienes = await put({ bienes: [
      { descripcion: 'Portátil PRUEBA', codigo_inventario: 'INV-P-1', cantidad: 2, estado_bien: 'Regular' },
      { descripcion: 'Silla PRUEBA', codigo_inventario: 'INV-P-2' },
    ] });
    expect(conBienes.status).toBe(200);
    const guardados = await BienEntregado.find({ contrato_id: id }).sort({ codigo_inventario: 1 });
    expect(guardados.map((b) => [b.codigo_inventario, b.cantidad, b.estado_bien])).toEqual([
      ['INV-P-1', 2, 'Regular'],
      ['INV-P-2', 1, 'Bueno'],
    ]);

    expect((await put({ bienes: [] })).status).toBe(400);
    expect((await put({ bienes: [{ descripcion: 'X', codigo_inventario: 'Y', estado_bien: 'Roto' }] })).status).toBe(400);
    expect((await put({ bienes: [{ descripcion: 'X', codigo_inventario: 'Y', cantidad: 0 }] })).status).toBe(400);
    expect(await BienEntregado.countDocuments({ contrato_id: id })).toBe(2);
  });

  test('entre inicio y terminación: mínimo 15 días y máximo 1 mes (al crear y al editar)', async () => {
    const lunes = lunesFuturo();
    const dia = (base, dias) => new Date(new Date(`${base}T12:00:00Z`).getTime() + dias * 86400000).toISOString().slice(0, 10);
    // Inicio = lunes; terminación a 11 días (viernes) -> corta; a 39 días (viernes) -> larga
    const corta = await crear({ fecha_inicio: lunes, fecha_fin: dia(lunes, 11) });
    expect(corta.status).toBe(400);
    expect(corta.body.mensaje).toMatch(/mínimo 15 días/i);
    const larga = await crear({ fecha_inicio: lunes, fecha_fin: dia(lunes, 39) });
    expect(larga.status).toBe(400);
    expect(larga.body.mensaje).toMatch(/máximo 1 mes/i);
    // 18 días (viernes) -> válida
    const ok = await crear({ vigencia: 2038, fecha_inicio: lunes, fecha_fin: dia(lunes, 18) });
    expect(ok.status).toBe(201);
    const id = ok.body.contrato._id;

    // Al editar también se valida si cambian las fechas
    const edicionLarga = await request(app).put(`/api/contratos/${id}`).set('Authorization', `Bearer ${tokenC}`).send({ fecha_fin: dia(lunes, 39) });
    expect(edicionLarga.status).toBe(400);
    expect(edicionLarga.body.mensaje).toMatch(/máximo 1 mes/i);

    // Un borrador anterior a la regla (fechas fuera de rango) se puede seguir editando en otros campos
    await Contrato.updateOne({ _id: id }, { $set: { fecha_fin: new Date(`${dia(lunes, 60)}T00:00:00Z`) } });
    const otroCampo = await request(app).put(`/api/contratos/${id}`).set('Authorization', `Bearer ${tokenC}`).send({ objeto_contractual: 'Objeto corregido PRUEBA' });
    expect(otroCampo.status).toBe(200);
  });

  test('fuera del horario de oficina no se puede enviar la solicitud', async () => {
    const id = (await crear({ vigencia: 2037 })).body.contrato._id;
    process.env.HORARIO_OFICINA = 'on';
    try {
      const res = await enviarConCertificado(id, tokenC);
      if (dentroHorarioOficina()) {
        expect(res.status).toBe(200);
      } else {
        expect(res.status).toBe(409);
        expect(res.body.mensaje).toMatch(/horario de oficina/i);
      }
    } finally {
      delete process.env.HORARIO_OFICINA;
    }
  });
});

// ---------------------------------------------------------------------------
// Apoyo de supervisión: actúa en nombre del coordinador en sus solicitudes
// ---------------------------------------------------------------------------
describe('Apoyo de supervisión', () => {
  let tokenC, tokenS, tokenApoyo, tokenOtro, tokenAdmin, apoyo, id;
  const auth = (t) => ({ Authorization: `Bearer ${t}` });
  const evaluar = (token, body) => request(app).put(`/api/contratos/evaluar/${id}`).set(auth(token)).send(body);

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const areaApoyo = await DependenciaArea.create({ nombre_dependencia: 'Area del Apoyo PRUEBA', activo: true });
    apoyo = await crearUsuario({ nombre_completo: 'Apoyo Supervision PRUEBA', correo_institucional: 'apoyo.sup@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea', dependencia_id: areaApoyo._id });
    const cont = await crearUsuario({ nombre_completo: 'Cont Apoyo', correo_institucional: 'cont.apoyo@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    tokenC = (await login(cont.correo_institucional)).body.token;
    tokenS = (await login(supervisor.correo_institucional)).body.token;
    tokenApoyo = (await login(apoyo.correo_institucional)).body.token;
    tokenOtro = (await login(responsable.correo_institucional)).body.token;
    tokenAdmin = (await login(admin.correo_institucional)).body.token;
    const res = await request(app).post('/api/contratos/nuevo').set(auth(tokenC)).send({
      numero: 'CT-APOYO-1', telefono: '3000000000', dependencia: area._id.toString(),
      bienes: [{ descripcion: 'Escritorio', codigo_inventario: 'INV-APOYO-1' }]
    });
    id = res.body.contrato._id;
  });

  afterAll(async () => {
    await Usuario.updateOne({ _id: supervisor._id }, { $set: { apoyo_supervision_id: null } });
  });

  test('sin asignación, el responsable de área no ve ni evalúa las solicitudes del coordinador', async () => {
    expect((await enviarConCertificado(id, tokenC)).status).toBe(200);
    const lista = await request(app).get('/api/contratos').set(auth(tokenApoyo));
    expect(lista.status).toBe(200);
    expect(lista.body.some((c) => String(c._id) === String(id))).toBe(false);
    expect((await request(app).get(`/api/contratos/${id}`).set(auth(tokenApoyo))).status).toBe(403);
    expect((await evaluar(tokenApoyo, { aprobado: false, observaciones_supervisor: 'x' })).status).toBe(403);
  });

  test('asignado como apoyo, ve las solicitudes del coordinador y su plantilla', async () => {
    const asignar = await request(app).put(`/api/usuarios/${supervisor._id}`).set(auth(tokenAdmin))
      .send({ apoyo_supervision_id: apoyo._id.toString() });
    expect(asignar.status).toBe(200);

    const lista = await request(app).get('/api/contratos').set(auth(tokenApoyo));
    const enLista = lista.body.find((c) => String(c._id) === String(id));
    expect(enLista).toBeTruthy();
    expect(enLista.puede_supervisar).toBe(true);
    expect(enLista.como_apoyo_supervision).toBe(true);

    const detalle = await request(app).get(`/api/contratos/${id}`).set(auth(tokenApoyo));
    expect(detalle.status).toBe(200);
    expect(detalle.body.contrato.puede_supervisar).toBe(true);
    expect((await request(app).get(`/api/contratos/${id}/plantilla`).set(auth(tokenApoyo))).status).toBe(200);

    // El coordinador sigue viéndola como suya (no como apoyo)
    const delSup = (await request(app).get('/api/contratos').set(auth(tokenS))).body.find((c) => String(c._id) === String(id));
    expect(delSup.puede_supervisar).toBe(true);
    expect(delSup.como_apoyo_supervision).toBe(false);
  });

  test('el apoyo consulta los firmantes de la plantilla; otro responsable de área no', async () => {
    const inactivo = await crearUsuario({ nombre_completo: 'Responsable Inactivo PRUEBA', correo_institucional: 'resp.inactivo.firmantes@institucion.edu.co', password_hash: 'x', rol: 'ResponsableArea', activo: false });
    const res = await request(app).get('/api/usuarios/firmantes?rol=ResponsableArea').set(auth(tokenApoyo));
    expect(res.status).toBe(200);
    const ids = res.body.map((u) => String(u._id));
    expect(ids).toContain(String(responsable._id));
    expect(ids).not.toContain(String(inactivo._id));
    expect(res.body.every((u) => u.rol === 'ResponsableArea')).toBe(true);
    // Solo lo justo para elegir: nada de contraseñas, documentos ni teléfonos
    res.body.forEach((u) => expect(Object.keys(u).sort()).toEqual(['_id', 'correo_institucional', 'nombre_completo', 'rol']));

    const sup = await request(app).get('/api/usuarios/firmantes?rol=Supervisor').set(auth(tokenApoyo));
    expect(sup.status).toBe(200);
    expect(sup.body.map((u) => String(u._id))).toContain(String(supervisor._id));
    // Sin filtro: responsables y supervisores, nunca contratistas ni administradores
    const todos = await request(app).get('/api/usuarios/firmantes').set(auth(tokenApoyo));
    expect(todos.body.every((u) => ['ResponsableArea', 'Supervisor'].includes(u.rol))).toBe(true);
    expect((await request(app).get('/api/usuarios/firmantes?rol=Contratista').set(auth(tokenApoyo))).status).toBe(400);

    // La lista completa de usuarios sigue cerrada para el apoyo
    expect((await request(app).get('/api/usuarios?rol=ResponsableArea').set(auth(tokenApoyo))).status).toBe(403);
    // Otro responsable de área (no apoyo) y el contratista no la consultan
    expect((await request(app).get('/api/usuarios/firmantes').set(auth(tokenOtro))).status).toBe(403);
    expect((await request(app).get('/api/usuarios/firmantes').set(auth(tokenC))).status).toBe(403);
    // El supervisor y el administrador, sí
    expect((await request(app).get('/api/usuarios/firmantes').set(auth(tokenS))).status).toBe(200);
    expect((await request(app).get('/api/usuarios/firmantes').set(auth(tokenAdmin))).status).toBe(200);
    await Usuario.deleteOne({ _id: inactivo._id });
  });

  test('otro responsable de área (no apoyo) no puede evaluar', async () => {
    expect((await evaluar(tokenOtro, { aprobado: true, firma_supervisor: PNG_1X1 })).status).toBe(403);
  });

  test('el apoyo devuelve la solicitud y, al reenviarla, la aprueba con su firma', async () => {
    const devuelta = await evaluar(tokenApoyo, { aprobado: false, observaciones_supervisor: 'Corregir el inventario PRUEBA' });
    expect(devuelta.status).toBe(200);
    expect((await Contrato.findById(id)).estado).toBe('Borrador');
    // Devuelta: vuelve a Borrador y solo la ve el contratista hasta que la reenvíe
    expect((await request(app).get(`/api/contratos/${id}`).set(auth(tokenApoyo))).status).toBe(403);
    expect((await evaluar(tokenApoyo, { aprobado: true, firma_supervisor: PNG_1X1 })).status).toBe(409);

    expect((await enviarConCertificado(id, tokenC)).status).toBe(200);
    const aprobada = await evaluar(tokenApoyo, { aprobado: true, firma_supervisor: PNG_1X1 });
    expect(aprobada.status).toBe(200);
    const c = await Contrato.findById(id);
    expect(c.estado).toBe('Pendiente de Firmas');
    expect(String(c.firmante_supervisor)).toBe(String(apoyo._id));
    expect(String(c.supervisor)).toBe(String(supervisor._id));

    // La verificación pública reconoce la firma y dice quién firmó
    const verif = await request(app).get(`/api/firmas/verificar/${c.hash_firma_supervisor}`);
    expect(verif.body.valido).toBe(true);
    expect(verif.body.firmado_por).toBe('Apoyo Supervision PRUEBA');
    expect(verif.body.area).toMatch(/apoyo de supervisión de Supervisor Test/i);

    const detalle = await request(app).get(`/api/contratos/${id}`).set(auth(tokenC));
    expect(detalle.body.contrato.firmante_supervisor.nombre_completo).toBe('Apoyo Supervision PRUEBA');
  });

  test('si el coordinador firma, la verificación lo muestra a él', async () => {
    const cont2 = await request(app).post('/api/contratos/nuevo').set(auth(tokenC)).send({
      numero: 'CT-APOYO-2', telefono: '3000000000', dependencia: area._id.toString(),
      bienes: [{ descripcion: 'Silla', codigo_inventario: 'INV-APOYO-2' }]
    });
    const id2 = cont2.body.contrato._id;
    expect((await enviarConCertificado(id2, tokenC)).status).toBe(200);
    expect((await request(app).put(`/api/contratos/evaluar/${id2}`).set(auth(tokenS)).send({ aprobado: true, firma_supervisor: PNG_1X1 })).status).toBe(200);
    const c = await Contrato.findById(id2);
    expect(String(c.firmante_supervisor)).toBe(String(supervisor._id));
    const verif = await request(app).get(`/api/firmas/verificar/${c.hash_firma_supervisor}`);
    expect(verif.body.valido).toBe(true);
    expect(verif.body.firmado_por).toBe('Supervisor Test');
    expect(verif.body.area).toBe('Supervisor del contrato');
  });

  test('al quitar la asignación pierde el acceso', async () => {
    await request(app).put(`/api/usuarios/${supervisor._id}`).set(auth(tokenAdmin)).send({ apoyo_supervision_id: null });
    // Solicitud nueva en revisión (las ya aprobadas pueden tener casillero de su propia área)
    const nueva = await request(app).post('/api/contratos/nuevo').set(auth(tokenC)).send({
      numero: 'CT-APOYO-3', telefono: '3000000000', dependencia: area._id.toString(),
      bienes: [{ descripcion: 'Mesa', codigo_inventario: 'INV-APOYO-3' }]
    });
    const id3 = nueva.body.contrato._id;
    expect((await enviarConCertificado(id3, tokenC)).status).toBe(200);
    expect((await request(app).get(`/api/contratos/${id3}`).set(auth(tokenApoyo))).status).toBe(403);
    const intento = await request(app).put(`/api/contratos/evaluar/${id3}`).set(auth(tokenApoyo)).send({ aprobado: true, firma_supervisor: PNG_1X1 });
    expect(intento.status).toBe(403);
  });
});

describe('Pruebas de ruptura: fechas, dependencias y consecutivo', () => {
  let tokenC, tokenS;
  const auth = (t) => ({ Authorization: `Bearer ${t}` });
  const crear = (extra = {}) => request(app).post('/api/contratos').set(auth(tokenC)).send({
    vigencia: 2040, telefono: '3001234567', dependencia: area._id.toString(),
    bienes: [{ descripcion: 'Portátil PRUEBA', codigo_inventario: 'INV-ROMPER' }], ...extra
  });

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const cont = await crearUsuario({ nombre_completo: 'Cont Romper', correo_institucional: 'cont.romper@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    tokenC = (await login(cont.correo_institucional)).body.token;
    tokenS = (await login(supervisor.correo_institucional)).body.token;
  });

  test('una solicitud sin fechas no se puede enviar a revisión', async () => {
    const id = (await crear()).body.contrato._id;
    await request(app).post(`/api/contratos/${id}/adjunto`).set(auth(tokenC))
      .send({ nombre: 'cert.pdf', archivo_base64: PDF_CERTIFICADO });
    const res = await request(app).put(`/api/contratos/${id}/enviar`).set(auth(tokenC));
    expect(res.status).toBe(400);
    expect(res.body.mensaje).toMatch(/fecha/i);
    expect((await Contrato.findById(id)).estado).toBe('Borrador');
  });

  test('al editar no se pueden borrar las fechas', async () => {
    const id = (await crear()).body.contrato._id;
    const res = await request(app).put(`/api/contratos/${id}`).set(auth(tokenC)).send({ fecha_inicio: '' });
    expect(res.status).toBe(400);
  });

  test('no se crea una solicitud con una dependencia desactivada, pero se conserva al editar', async () => {
    const inactiva = await DependenciaArea.create({ nombre_dependencia: 'Inactiva Romper PRUEBA', activo: true });
    const id = (await crear({ dependencia: inactiva._id.toString() })).body.contrato._id;
    await DependenciaArea.updateOne({ _id: inactiva._id }, { activo: false });

    for (const dependencia of [inactiva._id.toString(), 'Inactiva Romper PRUEBA']) {
      const res = await crear({ dependencia });
      expect(res.status).toBe(400);
      expect(res.body.mensaje).toMatch(/desactivada/);
    }
    // La solicitud que ya la tenía se sigue editando (el modal reenvía la misma dependencia)
    const edicion = await request(app).put(`/api/contratos/${id}`).set(auth(tokenC))
      .send({ dependencia: inactiva._id.toString(), telefono: '3009998877' });
    expect(edicion.status).toBe(200);
    // Pero no se puede cambiar otra solicitud a esa dependencia
    const otra = (await crear()).body.contrato._id;
    expect((await request(app).put(`/api/contratos/${otra}`).set(auth(tokenC)).send({ dependencia: inactiva._id.toString() })).status).toBe(400);
  });

  test('no se repite una dependencia cambiando mayúsculas, tildes o espacios', async () => {
    const crearDep = (nombre_dependencia) => request(app).post('/api/dependencias').set(auth(tokenS)).send({ nombre_dependencia });
    expect((await crearDep('Logística Romper PRUEBA')).status).toBe(201);
    for (const nombre of ['logistica romper prueba', '  LOGÍSTICA   ROMPER  PRUEBA ', 'Logistica Romper PRUEBA']) {
      const res = await crearDep(nombre);
      expect(res.status).toBe(400);
      expect(res.body.mensaje).toMatch(/ya se encuentra creada/);
    }
    // Renombrar otra dependencia a un nombre existente tampoco se permite
    const otra = (await crearDep('Otra Romper PRUEBA')).body.dependencia;
    const renombre = await request(app).put(`/api/dependencias/${otra._id}`).set(auth(tokenS)).send({ nombre_dependencia: 'LOGISTICA ROMPER PRUEBA' });
    expect(renombre.status).toBe(400);
    // Almacén e Inventarios es una fila fija del formato: no se registra como dependencia
    for (const nombre of ['Almacén e Inventarios', 'ALMACEN PRUEBA']) {
      const fija = await crearDep(nombre);
      expect(fija.status).toBe(400);
      expect(fija.body.mensaje).toMatch(/fila fija/);
    }
    expect((await request(app).put(`/api/dependencias/${otra._id}`).set(auth(tokenS)).send({ nombre_dependencia: 'Almacén PRUEBA' })).status).toBe(400);
    // Renombrarse a sí misma con otras mayúsculas sí
    expect((await request(app).put(`/api/dependencias/${otra._id}`).set(auth(tokenS)).send({ nombre_dependencia: 'OTRA ROMPER PRUEBA' })).status).toBe(200);
  });

  test('el nombre de una dependencia tiene un largo máximo', async () => {
    const res = await request(app).post('/api/dependencias').set(auth(tokenS)).send({ nombre_dependencia: 'x'.repeat(151) });
    expect(res.status).toBe(400);
  });

  test('muchas solicitudes creadas a la vez reciben números distintos', async () => {
    const resultados = await Promise.all(Array.from({ length: 10 }, () => crear({ vigencia: 2041 })));
    expect(resultados.map((r) => r.status)).toEqual(Array(10).fill(201));
    const numeros = resultados.map((r) => r.body.contrato.numero_contrato);
    expect(new Set(numeros).size).toBe(10);
  });
});

describe('Carreras entre editar, enviar, cancelar y quitar bienes', () => {
  let tokenC;
  const auth = (t) => ({ Authorization: `Bearer ${t}` });
  const AdjuntoContrato = require('../src/models/AdjuntoContrato');
  const crearListo = async (bienes = [{ descripcion: 'Portátil PRUEBA', codigo_inventario: 'INV-CARRERA' }]) => {
    const res = await request(app).post('/api/contratos').set(auth(tokenC)).send({
      vigencia: 2042, telefono: '3001234567', dependencia: area._id.toString(), bienes
    });
    const id = res.body.contrato._id;
    await asegurarFechas(id);
    await request(app).post(`/api/contratos/${id}/adjunto`).set(auth(tokenC))
      .send({ nombre: 'cert.pdf', archivo_base64: PDF_CERTIFICADO });
    return id;
  };
  const editarBienes = (id, codigo) => request(app).put(`/api/contratos/${id}`).set(auth(tokenC))
    .send({ telefono: '3112223344', bienes: [{ descripcion: 'Nuevo PRUEBA', codigo_inventario: codigo }] });

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const cont = await crearUsuario({ nombre_completo: 'Cont Carreras', correo_institucional: 'cont.carreras@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    tokenC = (await login(cont.correo_institucional)).body.token;
  });

  test('editar y cancelar a la vez no deja bienes huérfanos', async () => {
    for (let i = 0; i < 8; i++) {
      const id = await crearListo();
      const [edicion, cancelacion] = await Promise.all([
        editarBienes(id, `INV-ED-${i}`),
        request(app).delete(`/api/contratos/${id}`).set(auth(tokenC))
      ]);
      expect(cancelacion.status).toBe(200);
      expect([200, 404, 409]).toContain(edicion.status);
      expect(await Contrato.exists({ _id: id })).toBeNull();
      expect(await BienEntregado.countDocuments({ contrato_id: id })).toBe(0);
    }
  });

  test('editar y enviar a la vez deja un inventario completo (nunca vacío ni mezclado)', async () => {
    for (let i = 0; i < 8; i++) {
      const id = await crearListo();
      await Promise.all([
        editarBienes(id, `INV-ENV-${i}`),
        request(app).put(`/api/contratos/${id}/enviar`).set(auth(tokenC))
      ]);
      const codigos = (await BienEntregado.find({ contrato_id: id })).map((b) => b.codigo_inventario);
      expect(codigos.length).toBe(1);
      expect(['INV-CARRERA', `INV-ENV-${i}`]).toContain(codigos[0]);
    }
  });

  test('cancelar y enviar a la vez: o se cancela todo o queda enviada con sus datos', async () => {
    for (let i = 0; i < 8; i++) {
      const id = await crearListo();
      const [cancelacion, envio] = await Promise.all([
        request(app).delete(`/api/contratos/${id}`).set(auth(tokenC)),
        request(app).put(`/api/contratos/${id}/enviar`).set(auth(tokenC))
      ]);
      const contrato = await Contrato.findById(id);
      if (contrato) {
        expect(envio.status).toBe(200);
        expect(cancelacion.status).not.toBe(200);
        expect(contrato.estado).toBe('EnProceso');
        expect(await BienEntregado.countDocuments({ contrato_id: id })).toBe(1);
        expect(await AdjuntoContrato.exists({ contrato_id: id })).not.toBeNull();
      } else {
        expect(cancelacion.status).toBe(200);
        expect(await BienEntregado.countDocuments({ contrato_id: id })).toBe(0);
        expect(await AdjuntoContrato.exists({ contrato_id: id })).toBeNull();
      }
    }
  });

  test('quitar dos bienes a la vez nunca deja el inventario vacío', async () => {
    for (let i = 0; i < 6; i++) {
      const id = await crearListo([
        { descripcion: 'Uno PRUEBA', codigo_inventario: 'INV-A' },
        { descripcion: 'Dos PRUEBA', codigo_inventario: 'INV-B' }
      ]);
      const bienes = await BienEntregado.find({ contrato_id: id });
      await Promise.all(bienes.map((b) => request(app).delete(`/api/contratos/${id}/bienes/${b._id}`).set(auth(tokenC))));
      expect(await BienEntregado.countDocuments({ contrato_id: id })).toBeGreaterThanOrEqual(1);
    }
  });

  test('una edición que llega después del envío no cambia la solicitud enviada', async () => {
    const id = await crearListo();
    expect((await request(app).put(`/api/contratos/${id}/enviar`).set(auth(tokenC))).status).toBe(200);
    const res = await editarBienes(id, 'INV-TARDE');
    expect(res.status).toBe(409);
    expect((await BienEntregado.find({ contrato_id: id })).map((b) => b.codigo_inventario)).toEqual(['INV-CARRERA']);
  });
});

describe('Plazo vencido, ampliación, apoyo de supervisión y reasignación', () => {
  const auth = (t) => ({ Authorization: `Bearer ${t}` });
  const dia = (base, n) => new Date(new Date(`${base}T12:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
  const { hoyColombia } = require('../src/utils/reglasContrato');
  const { siguienteDiaHabil } = require('../src/utils/festivos');
  let sup, sup2, apoyo, cont, tokenSup, tokenSup2, tokenCont, tokenAdmin;

  const crearBorrador = async (token = tokenCont) => {
    const res = await request(app).post('/api/contratos').set(auth(token)).send({
      vigencia: 2043, telefono: '3001234567', dependencia: area._id.toString(),
      bienes: [{ descripcion: 'Portátil PRUEBA', codigo_inventario: 'INV-PLAZO' }]
    });
    expect(res.status).toBe(201);
    return res.body.contrato._id;
  };
  const enviada = async () => {
    const id = await crearBorrador();
    expect((await enviarConCertificado(id, tokenCont)).status).toBe(200);
    return id;
  };
  const vencer = (id) => Contrato.updateOne({ _id: id }, {
    $set: {
      fecha_inicio: new Date(`${dia(hoyColombia(), -40)}T00:00:00Z`),
      fecha_fin: new Date(`${dia(hoyColombia(), -10)}T00:00:00Z`)
    }
  });
  const ampliar = (token, id, fecha_fin, motivo) =>
    request(app).put(`/api/contratos/${id}/plazo`).set(auth(token)).send({ fecha_fin, motivo });
  // Día hábil dentro del límite (de hoy a un mes)
  const fechaValida = () => siguienteDiaHabil(dia(hoyColombia(), 3));

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    sup = await crearUsuario({ nombre_completo: 'Sup Plazo', correo_institucional: 'sup.plazo@institucion.edu.co', password_hash: hash, rol: 'Supervisor' });
    sup2 = await crearUsuario({ nombre_completo: 'Sup Plazo Dos', correo_institucional: 'sup2.plazo@institucion.edu.co', password_hash: hash, rol: 'Supervisor' });
    apoyo = await crearUsuario({ nombre_completo: 'Apoyo Plazo', correo_institucional: 'apoyo.plazo@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    cont = await crearUsuario({ nombre_completo: 'Cont Plazo', correo_institucional: 'cont.plazo@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: sup._id });
    tokenSup = (await login(sup.correo_institucional)).body.token;
    tokenSup2 = (await login(sup2.correo_institucional)).body.token;
    tokenCont = (await login(cont.correo_institucional)).body.token;
    tokenAdmin = (await login(admin.correo_institucional)).body.token;
  });

  test('no se envía una solicitud con el plazo vencido: debe actualizar las fechas', async () => {
    const id = await crearBorrador();
    await request(app).post(`/api/contratos/${id}/adjunto`).set(auth(tokenCont))
      .send({ nombre: 'cert.pdf', archivo_base64: PDF_CERTIFICADO });
    await vencer(id);
    const res = await request(app).put(`/api/contratos/${id}/enviar`).set(auth(tokenCont));
    expect(res.status).toBe(400);
    expect(res.body.mensaje).toMatch(/plazo de la solicitud venció/i);
    expect((await Contrato.findById(id)).estado).toBe('Borrador');
  });

  test('ampliar plazo: solo supervisor, su apoyo o admin, en trámite y dentro de un mes', async () => {
    const id = await enviada();
    await vencer(id);
    expect((await ampliar(tokenCont, id, fechaValida())).status).toBe(403);
    expect((await ampliar(tokenSup2, id, fechaValida())).status).toBe(403);
    expect((await ampliar(tokenSup, id, dia(hoyColombia(), 45))).status).toBe(400);
    expect((await ampliar(tokenSup, id, dia(hoyColombia(), -1))).status).toBe(400);
    expect((await ampliar(tokenSup, id, 'mañana')).status).toBe(400);
    // El motivo tiene máximo 500 caracteres: antes uno más largo se cortaba sin avisar
    const largo = await ampliar(tokenSup, id, fechaValida(), 'm'.repeat(501));
    expect(largo.status).toBe(400);
    expect(largo.body.mensaje).toMatch(/500 caracteres/);
    let sabado = dia(hoyColombia(), 2);
    while (new Date(`${sabado}T12:00:00Z`).getUTCDay() !== 6) sabado = dia(sabado, 1);
    expect((await ampliar(tokenSup, id, sabado)).status).toBe(400);

    const nueva = fechaValida();
    const ok = await ampliar(tokenSup, id, nueva, 'Falta la firma de Almacén');
    expect(ok.status).toBe(200);
    expect(ok.body.mensaje).toMatch(/plazo ampliado/i);
    const c = await Contrato.findById(id);
    expect(c.fecha_fin.toISOString().slice(0, 10)).toBe(nueva);
    expect(c.estado).toBe('EnProceso');
    expect(await HistorialAuditoria.exists({ accion: 'AMPLIAR_PLAZO' })).not.toBeNull();
    // La nueva fecha debe ser posterior a la actual
    expect((await ampliar(tokenAdmin, id, nueva)).status).toBe(400);
  });

  test('en Borrador el plazo no se amplía: lo corrige el contratista', async () => {
    const id = await crearBorrador();
    const res = await ampliar(tokenSup, id, fechaValida());
    expect(res.status).toBe(409);
    expect(res.body.mensaje).toMatch(/contratista/i);
  });

  test('el apoyo debe ser responsable o coordinador activo, distinto del coordinador', async () => {
    const put = (body) => request(app).put(`/api/usuarios/${sup._id}`).set(auth(tokenAdmin)).send(body);
    expect((await put({ apoyo_supervision_id: String(cont._id) })).status).toBe(400);
    expect((await put({ apoyo_supervision_id: String(admin._id) })).status).toBe(400);
    expect((await put({ apoyo_supervision_id: String(sup._id) })).status).toBe(400);
    const inactivo = await crearUsuario({ nombre_completo: 'Resp Inactivo', correo_institucional: 'resp.inactivo.plazo@institucion.edu.co', password_hash: 'x', rol: 'ResponsableArea', activo: false });
    expect((await put({ apoyo_supervision_id: String(inactivo._id) })).status).toBe(400);
    expect((await put({ apoyo_supervision_id: String(apoyo._id) })).status).toBe(200);
  });

  test('si el coordinador se desactiva, su apoyo sigue revisando y ampliando plazos', async () => {
    await Usuario.updateOne({ _id: sup._id }, { $set: { apoyo_supervision_id: apoyo._id } });
    const id = await enviada();
    const desactivar = await request(app).patch(`/api/usuarios/estado/${sup._id}`).set(auth(tokenAdmin)).send({ activo: false });
    expect(desactivar.status).toBe(200);
    expect(desactivar.body.aviso).toMatch(/apoyo de supervisión podrá seguir/i);

    const tokenApoyo = (await login(apoyo.correo_institucional)).body.token;
    const detalle = await request(app).get(`/api/contratos/${id}`).set(auth(tokenApoyo));
    expect(detalle.status).toBe(200);
    await vencer(id);
    expect((await ampliar(tokenApoyo, id, fechaValida())).status).toBe(200);
    // El contratista aún puede crear y enviar: lo revisa el apoyo
    const otra = await crearBorrador();
    expect((await enviarConCertificado(otra, tokenCont)).status).toBe(200);
  });

  test('sin coordinador activo ni apoyo: no se envía y al reasignar pasa al nuevo supervisor', async () => {
    const id = await crearBorrador();
    await Usuario.updateOne({ _id: apoyo._id }, { $set: { activo: false } });
    const bloqueada = await enviarConCertificado(id, tokenCont);
    expect(bloqueada.status).toBe(409);
    expect(bloqueada.body.mensaje).toMatch(/asigne otro supervisor/i);

    // Una solicitud que el coordinador anterior ya aprobó conserva su supervisor
    const aprobada = await Contrato.findOne({ usuario: cont._id, estado: 'EnProceso' });
    await Contrato.updateOne({ _id: aprobada._id }, { $set: { estado: 'Pendiente de Firmas' } });

    const reasignar = await request(app).put(`/api/usuarios/${cont._id}`).set(auth(tokenAdmin)).send({ supervisor_id: String(sup2._id) });
    expect(reasignar.status).toBe(200);
    expect(reasignar.body.solicitudes_reasignadas).toBeGreaterThanOrEqual(1);
    expect(String((await Contrato.findById(id)).supervisor)).toBe(String(sup2._id));
    expect(String((await Contrato.findById(aprobada._id)).supervisor)).toBe(String(sup._id));

    const tokenContNuevo = (await login(cont.correo_institucional)).body.token;
    expect((await enviarConCertificado(id, tokenContNuevo)).status).toBe(200);
    const desactivar2 = await request(app).patch(`/api/usuarios/estado/${sup2._id}`).set(auth(tokenAdmin)).send({ activo: false });
    expect(desactivar2.body.aviso).toMatch(/no tiene un apoyo de supervisión activo/i);
    await Usuario.updateMany({ _id: { $in: [sup._id, sup2._id, apoyo._id] } }, { $set: { activo: true } });
  });

  test('un usuario inactivo no puede asignarse como responsable de una dependencia', async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const dep = await DependenciaArea.create({ nombre_dependencia: 'Dep Inactivo PRUEBA', activo: true });
    const inactivo = await crearUsuario({ nombre_completo: 'Resp Dep Inactivo', correo_institucional: 'resp.dep.inactivo@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea', activo: false });
    const res = await request(app).put(`/api/dependencias/${dep._id}/responsables`).set(auth(tokenAdmin)).send({ responsable_ids: [String(inactivo._id)] });
    expect(res.status).toBe(400);
    expect(res.body.mensaje).toMatch(/inactivo/i);
    await DependenciaArea.deleteOne({ _id: dep._id });
  });

  test('si los firmantes de una casilla ya no están activos, firma el responsable actual del área', async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const viejo = await crearUsuario({ nombre_completo: 'Resp Viejo PRUEBA', correo_institucional: 'resp.viejo@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    const nuevo = await crearUsuario({ nombre_completo: 'Resp Nuevo PRUEBA', correo_institucional: 'resp.nuevo@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    const dep = await DependenciaArea.create({ nombre_dependencia: 'Dep Relevo PRUEBA', activo: true, responsable_id: viejo._id, responsables_ids: [viejo._id, nuevo._id] });
    const id = await enviada();
    await Contrato.updateOne({ _id: id }, { $set: { estado: 'Pendiente de Firmas' } });
    const traz = await TrazabilidadFirma.create({ contrato_id: id, area_id: dep._id, estado: 'Pendiente', firmantes_autorizados: [viejo._id] });

    const tokenNuevo = (await login(nuevo.correo_institucional)).body.token;
    const firmar = () => request(app).post('/api/firmas/procesar').set(auth(tokenNuevo))
      .send({ contratoId: String(id), dependencia_id: String(dep._id), accion: 'Aprobar', firma_base64: PNG_1X1 });

    // Mientras el firmante original siga activo, solo él puede firmar
    const bloqueada = await firmar();
    expect(bloqueada.status).toBe(403);
    expect(bloqueada.body.mensaje).toMatch(/Resp Viejo PRUEBA/);

    // El responsable sale de la entidad: la casilla ya no queda atascada
    const desactivar = await request(app).patch(`/api/usuarios/estado/${viejo._id}`).set(auth(tokenAdmin)).send({ activo: false });
    expect(desactivar.body.aviso).toMatch(/sin otro firmante activo/i);
    const ok = await firmar();
    expect(ok.status).toBe(200);
    expect((await TrazabilidadFirma.findById(traz._id)).estado).toBe('Aprobado');
  });
});

describe('Relevos sin bloqueos: responsables que cambian de área y avisos al desactivar', () => {
  const auth = (t) => ({ Authorization: `Bearer ${t}` });
  let tokenAdmin, sup, cont, tokenCont;
  const crearEnviada = async () => {
    const res = await request(app).post('/api/contratos').set(auth(tokenCont)).send({
      vigencia: 2044, telefono: '3001234567', dependencia: area._id.toString(),
      bienes: [{ descripcion: 'Portátil PRUEBA', codigo_inventario: 'INV-RELEVO' }]
    });
    expect(res.status).toBe(201);
    const id = res.body.contrato._id;
    expect((await enviarConCertificado(id, tokenCont)).status).toBe(200);
    return id;
  };

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    sup = await crearUsuario({ nombre_completo: 'Sup Relevo', correo_institucional: 'sup.relevo@institucion.edu.co', password_hash: hash, rol: 'Supervisor' });
    cont = await crearUsuario({ nombre_completo: 'Cont Relevo', correo_institucional: 'cont.relevo@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: sup._id });
    tokenAdmin = (await login(admin.correo_institucional)).body.token;
    tokenCont = (await login(cont.correo_institucional)).body.token;
  });

  test('si el firmante pasa a otra área (sigue activo), firma el nuevo responsable', async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const viejo = await crearUsuario({ nombre_completo: 'Resp Traslado PRUEBA', correo_institucional: 'resp.traslado@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    const nuevo = await crearUsuario({ nombre_completo: 'Resp Llega PRUEBA', correo_institucional: 'resp.llega@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    const dep = await DependenciaArea.create({ nombre_dependencia: 'Dep Traslado PRUEBA', activo: true, responsable_id: viejo._id, responsables_ids: [viejo._id] });
    const id = await crearEnviada();
    await Contrato.updateOne({ _id: id }, { $set: { estado: 'Pendiente de Firmas' } });
    const traz = await TrazabilidadFirma.create({ contrato_id: id, area_id: dep._id, estado: 'Pendiente', firmantes_autorizados: [viejo._id] });

    // El administrador cambia los responsables: sale el anterior (sigue activo) y entra el nuevo
    const cambio = await request(app).put(`/api/dependencias/${dep._id}/responsables`).set(auth(tokenAdmin))
      .send({ responsable_ids: [String(nuevo._id)] });
    expect(cambio.status).toBe(200);

    const tokenNuevo = (await login(nuevo.correo_institucional)).body.token;
    const res = await request(app).post('/api/firmas/procesar').set(auth(tokenNuevo))
      .send({ contratoId: String(id), dependencia_id: String(dep._id), accion: 'Aprobar', firma_base64: PNG_1X1 });
    expect(res.status).toBe(200);
    expect((await TrazabilidadFirma.findById(traz._id)).estado).toBe('Aprobado');
  });

  test('una dependencia que queda sin responsables con firmas pendientes avisa', async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const resp = await crearUsuario({ nombre_completo: 'Resp Unico PRUEBA', correo_institucional: 'resp.unico@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    const dep = await DependenciaArea.create({ nombre_dependencia: 'Dep Sola PRUEBA', activo: true, responsable_id: resp._id, responsables_ids: [resp._id] });
    const id = await crearEnviada();
    await TrazabilidadFirma.create({ contrato_id: id, area_id: dep._id, estado: 'Pendiente', firmantes_autorizados: [resp._id] });
    const res = await request(app).put(`/api/dependencias/${dep._id}/responsables`).set(auth(tokenAdmin)).send({ responsable_ids: [] });
    expect(res.status).toBe(200);
    expect(res.body.aviso).toMatch(/sin responsables/i);
  });

  test('al desactivar un contratista con solicitudes en trámite se avisa', async () => {
    await crearEnviada();
    const res = await request(app).patch(`/api/usuarios/estado/${cont._id}`).set(auth(tokenAdmin)).send({ activo: false });
    expect(res.status).toBe(200);
    expect(res.body.aviso).toMatch(/no podrá corregirlas ni firmar/i);
    await Usuario.updateOne({ _id: cont._id }, { $set: { activo: true } });
  });

  test('al desactivar el apoyo de un coordinador inactivo se avisa de sus solicitudes', async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const apoyo = await crearUsuario({ nombre_completo: 'Apoyo Relevo PRUEBA', correo_institucional: 'apoyo.relevo@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    await Usuario.updateOne({ _id: sup._id }, { $set: { apoyo_supervision_id: apoyo._id } });
    await crearEnviada();
    await Usuario.updateOne({ _id: sup._id }, { $set: { activo: false } });
    const res = await request(app).patch(`/api/usuarios/estado/${apoyo._id}`).set(auth(tokenAdmin)).send({ activo: false });
    expect(res.status).toBe(200);
    expect(res.body.aviso).toMatch(/apoyo de supervisión de Sup Relevo/i);
    await Usuario.updateMany({ _id: { $in: [sup._id, apoyo._id] } }, { $set: { activo: true } });
  });
});

// ---------------------------------------------------------------------------
// Seguimiento de devueltas, aviso al supervisor y firmas conservadas tras un rechazo
// ---------------------------------------------------------------------------
describe('Seguimiento de devueltas y firmas que se conservan tras un rechazo', () => {
  const auth = (t) => ({ Authorization: `Bearer ${t}` });
  let sup, cont, respA, respB, depA, depB, tokenS, tokenC, tokenA, tokenB, id, otrasActivas = [];
  const casilla = (dep) => TrazabilidadFirma.findOne({ contrato_id: id, area_id: dep._id });
  const firmar = (token, dep, extra = {}) => request(app).post('/api/firmas/procesar').set(auth(token))
    .send({ contratoId: String(id), dependencia_id: String(dep._id), firma_base64: PNG_1X1, accion: 'Aprobar', ...extra });
  const aprobar = () => request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenS)).send({ aprobado: true, firma_supervisor: PNG_1X1 });

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    sup = await crearUsuario({ nombre_completo: 'Sup Conserva PRUEBA', correo_institucional: 'sup.conserva@institucion.edu.co', password_hash: hash, rol: 'Supervisor' });
    cont = await crearUsuario({ nombre_completo: 'Cont Conserva PRUEBA', correo_institucional: 'cont.conserva@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: sup._id });
    respA = await crearUsuario({ nombre_completo: 'Resp A Conserva', correo_institucional: 'resp.a.conserva@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    respB = await crearUsuario({ nombre_completo: 'Resp B Conserva', correo_institucional: 'resp.b.conserva@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    depA = await DependenciaArea.create({ nombre_dependencia: 'Dep A Conserva PRUEBA', activo: true, responsable_id: respA._id, responsables_ids: [respA._id] });
    depB = await DependenciaArea.create({ nombre_dependencia: 'Dep B Conserva PRUEBA', activo: true, responsable_id: respB._id, responsables_ids: [respB._id] });
    // Aislamiento: dependencias activas que dejaron otras pruebas (algunas sin responsable) no participan
    otrasActivas = (await DependenciaArea.find({ activo: true, _id: { $nin: [depA._id, depB._id] } })).map((d) => d._id);
    await DependenciaArea.updateMany({ _id: { $in: otrasActivas } }, { $set: { activo: false } });
    tokenS = (await login(sup.correo_institucional)).body.token;
    tokenC = (await login(cont.correo_institucional)).body.token;
    tokenA = (await login(respA.correo_institucional)).body.token;
    tokenB = (await login(respB.correo_institucional)).body.token;

    const res = await request(app).post('/api/contratos').set(auth(tokenC)).send({
      vigencia: 2045, telefono: '3001234567', dependencia: depA._id.toString(),
      bienes: [{ descripcion: 'Portátil PRUEBA', codigo_inventario: 'INV-CONSERVA-1' }]
    });
    expect(res.status).toBe(201);
    id = res.body.contrato._id;
    expect((await enviarConCertificado(id, tokenC)).status).toBe(200);
    const plantilla = await request(app).put(`/api/contratos/${id}/plantilla`).set(auth(tokenS)).send({
      plantilla_tipo: 'PERSONALIZADA',
      filas: [
        { id_fila: 1, dependencia_id: String(depA._id), aplica: true, responsables: [String(respA._id)] },
        { id_fila: 2, dependencia_id: String(depB._id), aplica: true, responsables: [String(respB._id)] }
      ]
    });
    expect(plantilla.status).toBe(200);
    const ap = await aprobar();
    expect(ap.body.mensaje).toMatch(/aprobada con su firma/i);
  });

  afterAll(async () => {
    await DependenciaArea.updateMany({ _id: { $in: [depA._id, depB._id] } }, { $set: { activo: false } });
    await DependenciaArea.updateMany({ _id: { $in: otrasActivas } }, { $set: { activo: true } });
  });

  test('tras un rechazo, el área que ya firmó conserva su firma si nada cambió', async () => {
    expect((await firmar(tokenA, depA)).status).toBe(200);
    const firmaA = await casilla(depA);
    expect(firmaA.estado).toBe('Aprobado');

    const rechazo = await firmar(tokenB, depB, { accion: 'Rechazar', observacion_rechazo: 'Falta el carné PRUEBA' });
    expect(rechazo.status).toBe(200);
    expect((await Contrato.findById(id)).estado).toBe('Rechazado');
    // El rechazo queda registrado con el aviso a la supervisión
    const auditoria = await HistorialAuditoria.findOne({ accion: 'RECHAZAR_FIRMA', 'detalles.contrato_id': new mongoose.Types.ObjectId(id) });
    expect(auditoria.detalles).toHaveProperty('correo_supervision');

    expect((await enviarConCertificado(id, tokenC)).status).toBe(200);
    const res = await aprobar();
    expect(res.status).toBe(200);
    expect(res.body.mensaje).toMatch(/se conservaron las de 1 dependencia/i);

    const a = await casilla(depA);
    const b = await casilla(depB);
    expect(String(a._id)).toBe(String(firmaA._id));
    expect(a.estado).toBe('Aprobado');
    expect(a.hash_verificacion).toBe(firmaA.hash_verificacion);
    expect(b.estado).toBe('Pendiente');
    // La firma conservada sigue siendo verificable
    const verif = await request(app).get(`/api/firmas/verificar/${a.hash_verificacion}`);
    expect(verif.body.valido).toBe(true);
  });

  test('si el contratista cambia el inventario, todas las áreas firman de nuevo', async () => {
    expect((await firmar(tokenB, depB, { accion: 'Rechazar', observacion_rechazo: 'Otra novedad PRUEBA' })).status).toBe(200);
    const cambio = await request(app).put(`/api/contratos/${id}`).set(auth(tokenC)).send({
      bienes: [{ descripcion: 'Portátil PRUEBA', codigo_inventario: 'INV-CONSERVA-1' }, { descripcion: 'Cargador PRUEBA', codigo_inventario: 'INV-CONSERVA-2' }]
    });
    expect(cambio.status).toBe(200);
    expect((await enviarConCertificado(id, tokenC)).status).toBe(200);
    const res = await aprobar();
    expect(res.status).toBe(200);
    expect(res.body.mensaje).not.toMatch(/conservaron/i);
    expect((await casilla(depA)).estado).toBe('Pendiente');
    expect((await casilla(depB)).estado).toBe('Pendiente');
    expect(await TrazabilidadFirma.countDocuments({ contrato_id: id })).toBe(2);
  });

  test('la solicitud devuelta solo la ve el contratista: ni su supervisor, ni el admin, ni las áreas', async () => {
    const devolver = await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenS))
      .send({ aprobado: false, observaciones_supervisor: 'Revise el inventario PRUEBA' });
    expect(devolver.status).toBe(200);
    expect((await Contrato.findById(id)).estado).toBe('Borrador');

    const lista = await request(app).get('/api/contratos').set(auth(tokenS));
    expect(lista.body.some((c) => String(c._id) === String(id))).toBe(false);
    const detalle = await request(app).get(`/api/contratos/${id}`).set(auth(tokenS));
    expect(detalle.status).toBe(403);
    expect(detalle.body.mensaje).toMatch(/solo el contratista/i);
    for (const ruta of ['plantilla', 'observaciones', 'adjunto']) {
      expect((await request(app).get(`/api/contratos/${id}/${ruta}`).set(auth(tokenS))).status).toBe(403);
    }
    // Tampoco se aprueba ni se cambia la plantilla hasta que el contratista la reenvíe
    expect((await aprobar()).status).toBe(409);
    expect((await request(app).put(`/api/contratos/${id}/plantilla`).set(auth(tokenS)).send({ plantilla_tipo: 'COMPLETA' })).status).toBe(409);

    const tokenAdmin = (await login(admin.correo_institucional)).body.token;
    const listaAdmin = await request(app).get('/api/contratos').set(auth(tokenAdmin));
    expect(listaAdmin.body.some((c) => String(c._id) === String(id))).toBe(false);
    expect((await request(app).get(`/api/contratos/${id}`).set(auth(tokenAdmin))).status).toBe(403);

    // El contratista sí la ve, con el motivo de la devolución
    const propia = await request(app).get(`/api/contratos/${id}`).set(auth(tokenC));
    expect(propia.status).toBe(200);
    expect(propia.body.contrato.observaciones_supervisor).toBe('Revise el inventario PRUEBA');
    expect((await request(app).get(`/api/contratos/${id}/observaciones`).set(auth(tokenC))).status).toBe(200);

    // Las áreas no ven un borrador aunque hayan tenido casilla en él
    const listaA = await request(app).get('/api/contratos').set(auth(tokenA));
    expect(listaA.body.some((c) => String(c._id) === String(id))).toBe(false);
    expect((await request(app).get(`/api/contratos/${id}`).set(auth(tokenA))).status).toBe(403);
  });

  test('la plantilla se ajusta en la revisión: devuelta y reenviada, al aprobar las casillas siguen la nueva', async () => {
    const soloB = {
      plantilla_tipo: 'PERSONALIZADA',
      filas: [{ id_fila: 2, dependencia_id: String(depB._id), aplica: true, responsables: [String(respB._id)] }]
    };
    const cambiar = (token) => request(app).put(`/api/contratos/${id}/plantilla`).set(auth(token)).send(soloB);
    const tokenAdmin = (await login(admin.correo_institucional)).body.token;

    // Devuelta (Borrador): está en manos del contratista, nadie más la cambia
    expect((await Contrato.findById(id)).estado).toBe('Borrador');
    const enBorrador = await cambiar(tokenS);
    expect(enBorrador.status).toBe(409);
    expect(enBorrador.body.mensaje).toMatch(/en manos del contratista/i);

    // Reenviada: en la revisión el supervisor (o el administrador) la ajusta antes de aprobar
    expect((await enviarConCertificado(id, tokenC)).status).toBe(200);
    expect((await cambiar(tokenAdmin)).status).toBe(200);
    expect((await cambiar(tokenS)).status).toBe(200);

    // Al aprobar, se quita la casilla del área que salió de la plantilla
    expect((await aprobar()).status).toBe(200);
    expect(await casilla(depA)).toBeNull();
    expect((await casilla(depB)).estado).toBe('Pendiente');
    expect((await cambiar(tokenS)).status).toBe(409);

    // Rechazada por un área: tampoco; el contratista corrige y reenvía
    expect((await firmar(tokenB, depB, { accion: 'Rechazar', observacion_rechazo: 'Novedad PRUEBA' })).status).toBe(200);
    const rechazada = await cambiar(tokenS);
    expect(rechazada.status).toBe(409);
    expect(rechazada.body.mensaje).toMatch(/en manos del contratista/i);
  });

  test('un borrador que nunca se envió sigue siendo privado del contratista', async () => {
    const res = await request(app).post('/api/contratos').set(auth(tokenC)).send({
      vigencia: 2045, telefono: '3001234567', dependencia: depA._id.toString(),
      bienes: [{ descripcion: 'Mouse PRUEBA', codigo_inventario: 'INV-CONSERVA-3' }]
    });
    expect(res.status).toBe(201);
    const nuevo = res.body.contrato._id;
    const lista = await request(app).get('/api/contratos').set(auth(tokenS));
    expect(lista.body.some((c) => String(c._id) === String(nuevo))).toBe(false);
    expect((await request(app).get(`/api/contratos/${nuevo}`).set(auth(tokenS))).status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// El coordinador le avisa a su apoyo que no puede atender: por solicitud o por fechas
// ---------------------------------------------------------------------------
describe('Coordinador que no puede atender: pedido al apoyo y periodo de no disponible', () => {
  const auth = (t) => ({ Authorization: `Bearer ${t}` });
  let sup, apoyo, cont, otroSup, solo, tokenS, tokenApoyo, tokenC, tokenOtro, tokenSolo;
  // Días contados desde hoy en Colombia (como lo compara el servidor)
  const diaTexto = (dias) => new Date(new Date(`${require('../src/utils/reglasContrato').hoyColombia()}T12:00:00Z`).getTime() + dias * 86400000).toISOString().slice(0, 10);

  const nuevaSolicitud = async (codigo) => {
    const res = await request(app).post('/api/contratos').set(auth(tokenC)).send({
      vigencia: 2046, telefono: '3001234567', dependencia: area._id.toString(),
      bienes: [{ descripcion: 'Portátil PRUEBA', codigo_inventario: codigo }]
    });
    expect(res.status).toBe(201);
    return res.body.contrato._id;
  };

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    apoyo = await crearUsuario({ nombre_completo: 'Apoyo Ausencia PRUEBA', correo_institucional: 'apoyo.ausencia@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    sup = await crearUsuario({ nombre_completo: 'Sup Ausencia PRUEBA', correo_institucional: 'sup.ausencia@institucion.edu.co', password_hash: hash, rol: 'Supervisor', apoyo_supervision_id: apoyo._id });
    otroSup = await crearUsuario({ nombre_completo: 'Otro Sup Ausencia PRUEBA', correo_institucional: 'otro.ausencia@institucion.edu.co', password_hash: hash, rol: 'Supervisor' });
    solo = await crearUsuario({ nombre_completo: 'Sup Sin Apoyo PRUEBA', correo_institucional: 'solo.ausencia@institucion.edu.co', password_hash: hash, rol: 'Supervisor' });
    cont = await crearUsuario({ nombre_completo: 'Cont Ausencia PRUEBA', correo_institucional: 'cont.ausencia@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: sup._id });
    tokenS = (await login(sup.correo_institucional)).body.token;
    tokenApoyo = (await login(apoyo.correo_institucional)).body.token;
    tokenC = (await login(cont.correo_institucional)).body.token;
    tokenOtro = (await login(otroSup.correo_institucional)).body.token;
    tokenSolo = (await login(solo.correo_institucional)).body.token;
  });

  test('el coordinador le pide a su apoyo una solicitud, la retoma y al devolverla se limpia', async () => {
    const id = await nuevaSolicitud('INV-AUSENCIA-1');
    // En borrador todavía no se puede pedir
    expect((await request(app).put(`/api/contratos/${id}/apoyo`).set(auth(tokenS)).send({})).status).toBe(409);
    expect((await enviarConCertificado(id, tokenC)).status).toBe(200);

    // Solo el coordinador asignado
    expect((await request(app).put(`/api/contratos/${id}/apoyo`).set(auth(tokenOtro)).send({})).status).toBe(403);
    expect((await request(app).put(`/api/contratos/${id}/apoyo`).set(auth(tokenApoyo)).send({})).status).toBe(403);
    expect((await request(app).put(`/api/contratos/${id}/apoyo`).set(auth(tokenS)).send({ nota: 'x'.repeat(301) })).status).toBe(400);

    const pedido = await request(app).put(`/api/contratos/${id}/apoyo`).set(auth(tokenS)).send({ nota: 'Estoy en comisión PRUEBA' });
    expect(pedido.status).toBe(200);
    expect(pedido.body.mensaje).toMatch(/Apoyo Ausencia PRUEBA/);
    expect(pedido.body.atencion_apoyo.nota).toBe('Estoy en comisión PRUEBA');

    // El apoyo la ve marcada a su nombre, en la lista y en el detalle
    const lista = await request(app).get('/api/contratos').set(auth(tokenApoyo));
    const enLista = lista.body.find((c) => String(c._id) === String(id));
    expect(enLista.atencion_apoyo.apoyo.nombre_completo).toBe('Apoyo Ausencia PRUEBA');
    const detalle = await request(app).get(`/api/contratos/${id}`).set(auth(tokenApoyo));
    expect(detalle.body.contrato.atencion_apoyo.nota).toBe('Estoy en comisión PRUEBA');
    expect(await HistorialAuditoria.exists({ accion: 'PEDIR_APOYO_SUPERVISION' })).toBeTruthy();
    // El contratista sabe quién la revisa, pero no recibe la nota
    const delContratista = await request(app).get(`/api/contratos/${id}`).set(auth(tokenC));
    expect(delContratista.body.contrato.atencion_apoyo.apoyo.nombre_completo).toBe('Apoyo Ausencia PRUEBA');
    expect(delContratista.body.contrato.atencion_apoyo).not.toHaveProperty('nota');

    // La retoma
    expect((await request(app).delete(`/api/contratos/${id}/apoyo`).set(auth(tokenS))).status).toBe(200);
    expect((await Contrato.findById(id)).atencion_apoyo).toBeNull();

    // Se la vuelve a pedir y el apoyo la devuelve: el pedido deja de aplicar
    expect((await request(app).put(`/api/contratos/${id}/apoyo`).set(auth(tokenS)).send({})).status).toBe(200);
    const devolver = await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenApoyo))
      .send({ aprobado: false, observaciones_supervisor: 'Falta el certificado firmado PRUEBA' });
    expect(devolver.status).toBe(200);
    expect((await Contrato.findById(id)).atencion_apoyo).toBeNull();
  });

  test('sin apoyo de supervisión activo no se puede pedir ni marcar no disponible', async () => {
    const contSolo = await crearUsuario({ nombre_completo: 'Cont Solo PRUEBA', correo_institucional: 'cont.solo@empresa.edu', password_hash: await bcrypt.hash(PASS, 8), rol: 'Contratista', supervisor_id: solo._id });
    const tk = (await login(contSolo.correo_institucional)).body.token;
    const res = await request(app).post('/api/contratos').set(auth(tk)).send({
      vigencia: 2046, telefono: '3001234567', dependencia: area._id.toString(),
      bienes: [{ descripcion: 'Mouse PRUEBA', codigo_inventario: 'INV-AUSENCIA-SOLO' }]
    });
    const id = res.body.contrato._id;
    expect((await enviarConCertificado(id, tk)).status).toBe(200);
    const pedido = await request(app).put(`/api/contratos/${id}/apoyo`).set(auth(tokenSolo)).send({});
    expect(pedido.status).toBe(409);
    expect(pedido.body.mensaje).toMatch(/apoyo de supervisión activo/i);

    const marcar = await request(app).put('/api/usuarios/me/disponibilidad').set(auth(tokenSolo)).send({ desde: diaTexto(0), hasta: diaTexto(3) });
    expect(marcar.status).toBe(409);
  });

  test('periodo de no disponible: valida fechas, avisa al enviar y se puede quitar', async () => {
    const marcar = (body, token = tokenS) => request(app).put('/api/usuarios/me/disponibilidad').set(auth(token)).send(body);
    expect((await marcar({ desde: 'mañana', hasta: diaTexto(2) })).status).toBe(400);
    expect((await marcar({ desde: diaTexto(5), hasta: diaTexto(2) })).status).toBe(400);
    expect((await marcar({ desde: diaTexto(-10), hasta: diaTexto(-2) })).status).toBe(400);
    expect((await marcar({ desde: diaTexto(0), hasta: diaTexto(200) })).status).toBe(400);
    // Solo el coordinador
    expect((await marcar({ desde: diaTexto(0), hasta: diaTexto(3) }, tokenApoyo)).status).toBe(403);

    const hasta = diaTexto(3);
    const ok = await marcar({ desde: diaTexto(0), hasta, nota: 'Vacaciones PRUEBA' });
    expect(ok.status).toBe(200);
    expect(ok.body.no_disponible).toEqual({ desde: diaTexto(0), hasta, nota: 'Vacaciones PRUEBA' });
    expect((await Usuario.findById(sup._id)).no_disponible.hasta).toBe(hasta);

    // Al enviar, el contratista sabe que lo atiende el apoyo
    const id = await nuevaSolicitud('INV-AUSENCIA-2');
    const envio = await enviarConCertificado(id, tokenC);
    expect(envio.status).toBe(200);
    expect(envio.body.mensaje).toMatch(/no está disponible/i);
    expect(envio.body.mensaje).toMatch(/Apoyo Ausencia PRUEBA/);

    // Las solicitudes muestran el periodo, pero no la nota (es solo para el apoyo)
    const lista = await request(app).get('/api/contratos').set(auth(tokenApoyo));
    const enLista = lista.body.find((c) => String(c._id) === String(id));
    expect(enLista.supervisor_no_disponible).toEqual({ desde: diaTexto(0), hasta });
    expect(JSON.stringify(enLista)).not.toMatch(/Vacaciones PRUEBA/);
    const propias = await request(app).get('/api/contratos/mis-solicitudes').set(auth(tokenC));
    expect(propias.body.find((c) => String(c._id) === String(id)).supervisor_no_disponible).toEqual({ desde: diaTexto(0), hasta });

    // Lo quita: todo vuelve a la normalidad
    const quitar = await request(app).delete('/api/usuarios/me/disponibilidad').set(auth(tokenS));
    expect(quitar.status).toBe(200);
    const despues = await request(app).get(`/api/contratos/${id}`).set(auth(tokenS));
    expect(despues.body.contrato.supervisor_no_disponible).toBeNull();
    expect(await HistorialAuditoria.exists({ accion: 'QUITAR_NO_DISPONIBLE' })).toBeTruthy();
  });

  test('el coordinador elige su propio apoyo y los pedidos al anterior dejan de aplicar', async () => {
    const candidatos = await request(app).get('/api/usuarios/me/apoyo/candidatos').set(auth(tokenSolo));
    expect(candidatos.status).toBe(200);
    const ids = candidatos.body.map((c) => String(c._id));
    expect(ids).toContain(String(apoyo._id));
    expect(ids).not.toContain(String(solo._id)); // no se elige a sí mismo
    expect(candidatos.body.every((c) => ['Supervisor', 'ResponsableArea'].includes(c.rol))).toBe(true);
    // Solo coordinadores
    expect((await request(app).get('/api/usuarios/me/apoyo/candidatos').set(auth(tokenApoyo))).status).toBe(403);

    // No puede elegir a un contratista
    expect((await request(app).put('/api/usuarios/me/apoyo').set(auth(tokenSolo)).send({ apoyo_id: String(cont._id) })).status).toBe(400);

    // Elige a otro coordinador como apoyo: ahora puede revisar sus solicitudes
    const elegir = await request(app).put('/api/usuarios/me/apoyo').set(auth(tokenSolo)).send({ apoyo_id: String(otroSup._id) });
    expect(elegir.status).toBe(200);
    expect(elegir.body.apoyo.nombre_completo).toBe('Otro Sup Ausencia PRUEBA');
    expect(String((await Usuario.findById(solo._id)).apoyo_supervision_id)).toBe(String(otroSup._id));
    const deSolo = await Contrato.findOne({ supervisor: solo._id, estado: 'EnProceso' });
    expect((await request(app).get(`/api/contratos/${deSolo._id}`).set(auth(tokenOtro))).body.contrato.puede_supervisar).toBe(true);

    // Le pide una solicitud y luego cambia de apoyo: el pedido al anterior se retira
    expect((await request(app).put(`/api/contratos/${deSolo._id}/apoyo`).set(auth(tokenSolo)).send({})).status).toBe(200);
    const cambio = await request(app).put('/api/usuarios/me/apoyo').set(auth(tokenSolo)).send({ apoyo_id: String(apoyo._id) });
    expect(cambio.status).toBe(200);
    expect((await Contrato.findById(deSolo._id)).atencion_apoyo).toBeNull();
    expect(await HistorialAuditoria.exists({ accion: 'ELEGIR_APOYO_SUPERVISION' })).toBeTruthy();

    // Con un periodo de no disponible no puede quedarse sin apoyo
    const diaHoy = diaTexto(0);
    expect((await request(app).put('/api/usuarios/me/disponibilidad').set(auth(tokenSolo)).send({ desde: diaHoy, hasta: diaTexto(2) })).status).toBe(200);
    expect((await request(app).put('/api/usuarios/me/apoyo').set(auth(tokenSolo)).send({ apoyo_id: null })).status).toBe(409);
    await request(app).delete('/api/usuarios/me/disponibilidad').set(auth(tokenSolo));
    const quitar = await request(app).put('/api/usuarios/me/apoyo').set(auth(tokenSolo)).send({ apoyo_id: null });
    expect(quitar.status).toBe(200);
    expect((await Usuario.findById(solo._id)).apoyo_supervision_id).toBeNull();
  });

  test('un periodo futuro todavía no cambia nada', async () => {
    expect((await request(app).put('/api/usuarios/me/disponibilidad').set(auth(tokenS)).send({ desde: diaTexto(10), hasta: diaTexto(12) })).status).toBe(200);
    const id = await nuevaSolicitud('INV-AUSENCIA-3');
    const envio = await enviarConCertificado(id, tokenC);
    expect(envio.status).toBe(200);
    expect(envio.body.mensaje).not.toMatch(/no está disponible/i);
    await request(app).delete('/api/usuarios/me/disponibilidad').set(auth(tokenS));
  });
});

// ---------------------------------------------------------------------------
// Casillas del coordinador que no puede firmar: las firma su apoyo en su nombre
// ---------------------------------------------------------------------------
describe('Casillas del coordinador firmadas por su apoyo de supervisión', () => {
  const auth = (t) => ({ Authorization: `Bearer ${t}` });
  let sup, apoyo, cont, respA, depA, depK, tokenS, tokenApoyo, tokenC, tokenA, otrasActivas = [];
  const diaTexto = (dias) => new Date(new Date(`${require('../src/utils/reglasContrato').hoyColombia()}T12:00:00Z`).getTime() + dias * 86400000).toISOString().slice(0, 10);
  const firmar = (token, id, dep, extra = {}) => request(app).post('/api/firmas/procesar').set(auth(token))
    .send({ contratoId: String(id), dependencia_id: String(dep._id), firma_base64: PNG_1X1, accion: 'Aprobar', ...extra });

  // Solicitud aprobada por el coordinador: casilla de depA (respA) y de depK (el propio coordinador)
  const solicitudEnFirmas = async (codigo) => {
    const res = await request(app).post('/api/contratos').set(auth(tokenC)).send({
      vigencia: 2047, telefono: '3001234567', dependencia: depA._id.toString(),
      bienes: [{ descripcion: 'Portátil PRUEBA', codigo_inventario: codigo }]
    });
    expect(res.status).toBe(201);
    const id = res.body.contrato._id;
    expect((await enviarConCertificado(id, tokenC)).status).toBe(200);
    const plantilla = await request(app).put(`/api/contratos/${id}/plantilla`).set(auth(tokenS)).send({
      plantilla_tipo: 'PERSONALIZADA',
      filas: [
        { id_fila: 1, dependencia_id: String(depA._id), aplica: true, responsables: [String(respA._id)] },
        { id_fila: 3, dependencia_id: String(depK._id), aplica: true, responsables: [String(sup._id)] }
      ]
    });
    expect(plantilla.status).toBe(200);
    const aprobar = await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenS)).send({ aprobado: true, firma_supervisor: PNG_1X1 });
    expect(aprobar.status).toBe(200);
    return id;
  };

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    apoyo = await crearUsuario({ nombre_completo: 'Apoyo Suple PRUEBA', correo_institucional: 'apoyo.suple@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    sup = await crearUsuario({ nombre_completo: 'Coord Suple PRUEBA', correo_institucional: 'coord.suple@institucion.edu.co', password_hash: hash, rol: 'Supervisor', apoyo_supervision_id: apoyo._id });
    cont = await crearUsuario({ nombre_completo: 'Cont Suple PRUEBA', correo_institucional: 'cont.suple@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: sup._id });
    respA = await crearUsuario({ nombre_completo: 'Resp A Suple PRUEBA', correo_institucional: 'resp.a.suple@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    depA = await DependenciaArea.create({ nombre_dependencia: 'Dep A Suple PRUEBA', activo: true, responsable_id: respA._id, responsables_ids: [respA._id] });
    depK = await DependenciaArea.create({ nombre_dependencia: 'Carné Suple PRUEBA', activo: true, responsable_id: sup._id, responsables_ids: [sup._id] });
    otrasActivas = (await DependenciaArea.find({ activo: true, _id: { $nin: [depA._id, depK._id] } })).map((d) => d._id);
    await DependenciaArea.updateMany({ _id: { $in: otrasActivas } }, { $set: { activo: false } });
    tokenS = (await login(sup.correo_institucional)).body.token;
    tokenApoyo = (await login(apoyo.correo_institucional)).body.token;
    tokenC = (await login(cont.correo_institucional)).body.token;
    tokenA = (await login(respA.correo_institucional)).body.token;
  });

  afterAll(async () => {
    await DependenciaArea.updateMany({ _id: { $in: [depA._id, depK._id] } }, { $set: { activo: false } });
    await DependenciaArea.updateMany({ _id: { $in: otrasActivas } }, { $set: { activo: true } });
  });

  test('sin ausencia ni pedido, el apoyo no puede firmar la casilla del coordinador', async () => {
    const id = await solicitudEnFirmas('INV-SUPLE-1');
    expect((await firmar(tokenApoyo, id, depK)).status).toBe(403);
    const bandeja = await request(app).get('/api/firmas/pendientes').set(auth(tokenApoyo));
    // Un responsable sin dependencias ni suplencias no tiene bandeja (403); en ningún caso aparece esta
    const ve = Array.isArray(bandeja.body) && bandeja.body.some((p) => String(p.contrato_id?._id) === String(id));
    expect(ve).toBe(false);
  });

  test('con el coordinador no disponible, su apoyo ve y firma su casilla en su nombre', async () => {
    const id = await solicitudEnFirmas('INV-SUPLE-2');
    expect((await request(app).put('/api/usuarios/me/disponibilidad').set(auth(tokenS)).send({ desde: diaTexto(0), hasta: diaTexto(2) })).status).toBe(200);

    const bandeja = await request(app).get('/api/firmas/pendientes').set(auth(tokenApoyo));
    const suya = bandeja.body.find((p) => String(p.contrato_id?._id) === String(id));
    expect(suya).toBeTruthy();
    expect(suya.en_nombre_de.nombre_completo).toBe('Coord Suple PRUEBA');

    // Pero no la de otra área
    expect((await firmar(tokenApoyo, id, depA)).status).toBe(403);

    const firma = await firmar(tokenApoyo, id, depK);
    expect(firma.status).toBe(200);
    const traz = await TrazabilidadFirma.findOne({ contrato_id: id, area_id: depK._id });
    expect(traz.estado).toBe('Aprobado');
    expect(String(traz.usuario_id)).toBe(String(apoyo._id));
    expect(String(traz.en_nombre_de)).toBe(String(sup._id));
    expect(traz.nombre_en_nombre_de).toBe('Coord Suple PRUEBA');
    // La firma sigue siendo verificable
    expect((await request(app).get(`/api/firmas/verificar/${traz.hash_verificacion}`)).body.valido).toBe(true);

    // Cuando firma el área que falta, el trámite pasa a la firma del contratista
    const ultima = await firmar(tokenA, id, depA);
    expect(ultima.status).toBe(200);
    expect((await Contrato.findById(id)).estado).toBe('Pendiente de Firma del Contratista');
    await request(app).delete('/api/usuarios/me/disponibilidad').set(auth(tokenS));
  });

  test('con el pedido del coordinador en una solicitud, el apoyo firma su casilla solo en esa', async () => {
    const id = await solicitudEnFirmas('INV-SUPLE-3');
    const otra = await solicitudEnFirmas('INV-SUPLE-4');
    const pedido = await request(app).put(`/api/contratos/${id}/apoyo`).set(auth(tokenS)).send({ nota: 'Firme el carné por mí PRUEBA' });
    expect(pedido.status).toBe(200);

    const bandeja = await request(app).get('/api/firmas/pendientes').set(auth(tokenApoyo));
    const ids = bandeja.body.map((p) => String(p.contrato_id?._id));
    expect(ids).toContain(String(id));
    expect(ids).not.toContain(String(otra));

    expect((await firmar(tokenApoyo, otra, depK)).status).toBe(403);
    const rechazo = await firmar(tokenApoyo, id, depK, { accion: 'Rechazar', observacion_rechazo: 'No entregó el carné PRUEBA' });
    expect(rechazo.status).toBe(200);
    const traz = await TrazabilidadFirma.findOne({ contrato_id: id, area_id: depK._id });
    expect(traz.estado).toBe('Rechazado');
    expect(String(traz.en_nombre_de)).toBe(String(sup._id));
  });

  test('en firmas de áreas solo se puede pedir al apoyo si el coordinador tiene una casilla pendiente', async () => {
    const id = await solicitudEnFirmas('INV-SUPLE-5');
    expect((await firmar(tokenS, id, depK)).status).toBe(200); // el coordinador ya firmó la suya
    const pedido = await request(app).put(`/api/contratos/${id}/apoyo`).set(auth(tokenS)).send({});
    expect(pedido.status).toBe(409);
    expect(pedido.body.mensaje).toMatch(/no tiene casillas pendientes/i);
  });

  test('la lista le indica al coordinador cuándo tiene una casilla pendiente que puede pedirle al apoyo', async () => {
    const id = await solicitudEnFirmas('INV-SUPLE-6');
    const lista = await request(app).get('/api/contratos').set(auth(tokenS));
    expect(lista.status).toBe(200);
    expect(lista.body.find((c) => String(c._id) === String(id)).coordinador_casilla_pendiente).toBe(true);
    expect(lista.body.find((c) => String(c._id) === String(id)).mi_casilla_pendiente).toBe(true);
    expect((await firmar(tokenS, id, depK)).status).toBe(200);
    const despues = await request(app).get('/api/contratos').set(auth(tokenS));
    expect(despues.body.find((c) => String(c._id) === String(id)).coordinador_casilla_pendiente).toBe(false);
    // Los avisos dejan de pedirle la firma
    expect(despues.body.find((c) => String(c._id) === String(id)).mi_casilla_pendiente).toBe(false);
  });

  test('el apoyo ve y abre la solicitud de otro supervisor donde firma en nombre del coordinador no disponible', async () => {
    // Solicitud supervisada por otro coordinador, con la casilla del carné (depK) del coordinador ausente
    const hash = await bcrypt.hash(PASS, 8);
    const otroSup = await crearUsuario({ nombre_completo: 'Otro Coord Suple PRUEBA', correo_institucional: 'otro.coord.suple@institucion.edu.co', password_hash: hash, rol: 'Supervisor' });
    const otroCont = await crearUsuario({ nombre_completo: 'Otro Cont Suple PRUEBA', correo_institucional: 'otro.cont.suple@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: otroSup._id });
    const tokenOtroSup = (await login(otroSup.correo_institucional)).body.token;
    const tokenOtroCont = (await login(otroCont.correo_institucional)).body.token;
    const res = await request(app).post('/api/contratos').set(auth(tokenOtroCont)).send({
      vigencia: 2047, telefono: '3001234567', dependencia: depA._id.toString(),
      bienes: [{ descripcion: 'Portátil PRUEBA', codigo_inventario: 'INV-SUPLE-7' }]
    });
    expect(res.status).toBe(201);
    const id = res.body.contrato._id;
    expect((await enviarConCertificado(id, tokenOtroCont)).status).toBe(200);
    expect((await request(app).put(`/api/contratos/${id}/plantilla`).set(auth(tokenOtroSup)).send({
      plantilla_tipo: 'PERSONALIZADA',
      filas: [
        { id_fila: 1, dependencia_id: String(depA._id), aplica: true, responsables: [String(respA._id)] },
        { id_fila: 3, dependencia_id: String(depK._id), aplica: true, responsables: [String(sup._id)] }
      ]
    })).status).toBe(200);
    expect((await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenOtroSup)).send({ aprobado: true, firma_supervisor: PNG_1X1 })).status).toBe(200);

    // Sin ausencia: no es suya
    expect((await request(app).get(`/api/contratos/${id}`).set(auth(tokenApoyo))).status).toBe(403);

    expect((await request(app).put('/api/usuarios/me/disponibilidad').set(auth(tokenS)).send({ desde: diaTexto(0), hasta: diaTexto(2) })).status).toBe(200);
    const detalle = await request(app).get(`/api/contratos/${id}`).set(auth(tokenApoyo));
    expect(detalle.status).toBe(200);
    expect(detalle.body.contrato.casillas_en_nombre_de).toEqual([
      expect.objectContaining({ area_id: String(depK._id), en_nombre_de: expect.objectContaining({ nombre_completo: 'Coord Suple PRUEBA' }) })
    ]);
    expect((await request(app).get(`/api/contratos/${id}/plantilla`).set(auth(tokenApoyo))).status).toBe(200);
    const lista = await request(app).get('/api/contratos').set(auth(tokenApoyo));
    expect(lista.body.map((c) => String(c._id))).toContain(String(id));
    expect((await firmar(tokenApoyo, id, depK)).status).toBe(200);
    await request(app).delete('/api/usuarios/me/disponibilidad').set(auth(tokenS));
  });
});

describe('Casos límite: cambios de supervisor, de rol y de apoyo', () => {
  const auth = (t) => ({ Authorization: `Bearer ${t}` });
  let tokenAdmin, supA, supB, apoyoA, cont, tokenCont, tokenSupA;
  const diaTexto = (dias) => new Date(new Date(`${require('../src/utils/reglasContrato').hoyColombia()}T12:00:00Z`).getTime() + dias * 86400000).toISOString().slice(0, 10);

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    tokenAdmin = (await login('admin.test@institucion.edu.co')).body.token;
    apoyoA = await crearUsuario({ nombre_completo: 'Apoyo Limite PRUEBA', correo_institucional: 'apoyo.limite@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    supA = await crearUsuario({ nombre_completo: 'Sup A Limite PRUEBA', correo_institucional: 'sup.a.limite@institucion.edu.co', password_hash: hash, rol: 'Supervisor', apoyo_supervision_id: apoyoA._id });
    supB = await crearUsuario({ nombre_completo: 'Sup B Limite PRUEBA', correo_institucional: 'sup.b.limite@institucion.edu.co', password_hash: hash, rol: 'Supervisor' });
    cont = await crearUsuario({ nombre_completo: 'Cont Limite PRUEBA', correo_institucional: 'cont.limite@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supA._id });
    tokenCont = (await login(cont.correo_institucional)).body.token;
    tokenSupA = (await login(supA.correo_institucional)).body.token;
  });

  test('no se le cambia el supervisor al contratista con una solicitud en revisión', async () => {
    const dep = await DependenciaArea.findOne({ activo: true });
    const res = await request(app).post('/api/contratos').set(auth(tokenCont)).send({
      vigencia: 2048, telefono: '3001234567', dependencia: String(dep._id),
      bienes: [{ descripcion: 'Portátil PRUEBA', codigo_inventario: 'INV-LIMITE-1' }]
    });
    expect(res.status).toBe(201);
    const id = res.body.contrato._id;
    expect((await enviarConCertificado(id, tokenCont)).status).toBe(200);

    // La lista de usuarios lo indica (el formulario bloquea el campo)
    const lista = await request(app).get('/api/usuarios?rol=Contratista').set(auth(tokenAdmin));
    expect(lista.body.find((u) => String(u._id) === String(cont._id)).solicitudes_en_revision).toBe(1);

    const cambio = await request(app).put(`/api/usuarios/${cont._id}`).set(auth(tokenAdmin)).send({ supervisor_id: String(supB._id) });
    expect(cambio.status).toBe(409);
    expect(cambio.body.mensaje).toMatch(/en revisión/i);
    expect(String((await Usuario.findById(cont._id)).supervisor_id)).toBe(String(supA._id));

    // Tampoco se le cambia el rol mientras tenga solicitudes sin finalizar
    const rol = await request(app).put(`/api/usuarios/${cont._id}`).set(auth(tokenAdmin)).send({ rol: 'ResponsableArea' });
    expect(rol.status).toBe(409);

    // Cuando el supervisor la devuelve, ya se puede cambiar y el borrador pasa al nuevo
    const devolver = await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenSupA)).send({ aprobado: false, observaciones_supervisor: 'Corregir PRUEBA' });
    expect(devolver.status).toBe(200);
    const ahora = await request(app).put(`/api/usuarios/${cont._id}`).set(auth(tokenAdmin)).send({ supervisor_id: String(supB._id) });
    expect(ahora.status).toBe(200);
    expect(String((await Contrato.findById(id)).supervisor)).toBe(String(supB._id));
  });

  test('no se cambia el rol del supervisor que tiene contratistas a cargo', async () => {
    const sup = await request(app).put(`/api/usuarios/${supB._id}`).set(auth(tokenAdmin)).send({ rol: 'ResponsableArea' });
    expect(sup.status).toBe(409);
    expect(sup.body.mensaje).toMatch(/contratista/i);
  });

  test('no se marca no disponible si el apoyo tampoco lo está en esas fechas', async () => {
    await Usuario.updateOne({ _id: apoyoA._id }, { $set: { no_disponible: { desde: diaTexto(1), hasta: diaTexto(3) } } });
    const marcar = await request(app).put('/api/usuarios/me/disponibilidad').set(auth(tokenSupA)).send({ desde: diaTexto(0), hasta: diaTexto(2) });
    expect(marcar.status).toBe(409);
    expect(marcar.body.mensaje).toMatch(/tampoco está disponible/i);
    // Fechas que no se cruzan: sí
    expect((await request(app).put('/api/usuarios/me/disponibilidad').set(auth(tokenSupA)).send({ desde: diaTexto(5), hasta: diaTexto(6) })).status).toBe(200);
    await Usuario.updateOne({ _id: apoyoA._id }, { $set: { no_disponible: null } });
  });

  test('el administrador no deja sin apoyo a un coordinador no disponible y al cambiarlo se retiran los pedidos', async () => {
    await Usuario.updateOne({ _id: supA._id }, { $set: { no_disponible: { desde: diaTexto(0), hasta: diaTexto(2) } } });
    const quitar = await request(app).put(`/api/usuarios/${supA._id}`).set(auth(tokenAdmin)).send({ apoyo_supervision_id: null });
    expect(quitar.status).toBe(409);

    const hash = await bcrypt.hash(PASS, 8);
    const otroApoyo = await crearUsuario({ nombre_completo: 'Otro Apoyo Limite PRUEBA', correo_institucional: 'otro.apoyo.limite@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    const pedida = await Contrato.findOne({ usuario: cont._id });
    await Contrato.updateOne({ _id: pedida._id }, { $set: { supervisor: supA._id, atencion_apoyo: { apoyo: apoyoA._id, nota: 'PRUEBA', fecha: new Date() } } });
    const cambiar = await request(app).put(`/api/usuarios/${supA._id}`).set(auth(tokenAdmin)).send({ apoyo_supervision_id: String(otroApoyo._id) });
    expect(cambiar.status).toBe(200);
    expect((await Contrato.findById(pedida._id)).atencion_apoyo).toBeNull();
    await Usuario.updateOne({ _id: supA._id }, { $set: { no_disponible: null } });
  });

  test('no se desactiva al apoyo de un coordinador con un periodo de no disponible (vigente o programado)', async () => {
    const tokenSupB = (await login(supB.correo_institucional)).body.token;
    // Programado para dentro de unos días: también lo protege
    await Usuario.updateOne({ _id: supA._id }, { $set: { apoyo_supervision_id: apoyoA._id, no_disponible: { desde: diaTexto(3), hasta: diaTexto(5) } } });
    for (const token of [tokenSupB, tokenAdmin]) {
      const res = await request(app).patch(`/api/usuarios/estado/${apoyoA._id}`).set(auth(token)).send({ activo: false });
      expect(res.status).toBe(409);
      expect(res.body.mensaje).toMatch(/apoyo de supervisión de Sup A Limite PRUEBA/i);
    }
    expect((await Usuario.findById(apoyoA._id)).activo).not.toBe(false);

    // Sin el periodo, otro coordinador sí lo desactiva (y lo vuelve a activar)
    await Usuario.updateOne({ _id: supA._id }, { $set: { no_disponible: null } });
    expect((await request(app).patch(`/api/usuarios/estado/${apoyoA._id}`).set(auth(tokenSupB)).send({ activo: false })).status).toBe(200);
    expect((await request(app).patch(`/api/usuarios/estado/${apoyoA._id}`).set(auth(tokenSupB)).send({ activo: true })).status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// Varias dependencias por supervisor y por responsable de área (la primera es la principal)
// ---------------------------------------------------------------------------
describe('Varias dependencias por supervisor y responsable de área', () => {
  let tokenAdmin, tokenSup, depA, depB, depC, depInactiva;
  const auth = (t) => ({ Authorization: `Bearer ${t}` });
  const vinculados = async (dep) => ((await DependenciaArea.findById(dep._id)).responsables_ids || []).map(String);

  beforeAll(async () => {
    tokenAdmin = (await login(admin.correo_institucional)).body.token;
    tokenSup = (await login(supervisor.correo_institucional)).body.token;
    depA = await DependenciaArea.create({ nombre_dependencia: 'Varias A PRUEBA', activo: true });
    depB = await DependenciaArea.create({ nombre_dependencia: 'Varias B PRUEBA', activo: true });
    depC = await DependenciaArea.create({ nombre_dependencia: 'Varias C PRUEBA', activo: true });
    depInactiva = await DependenciaArea.create({ nombre_dependencia: 'Varias Inactiva PRUEBA', activo: false });
  });

  afterAll(async () => {
    // Las dependencias activas entran en la cadena de firmas: se retiran para no afectar otras pruebas
    await DependenciaArea.deleteMany({ _id: { $in: [depA._id, depB._id, depC._id, depInactiva._id] } });
    await Usuario.deleteMany({ correo_institucional: { $in: ['sup.varias@institucion.edu.co', 'resp.varias@institucion.edu.co'] } });
  });

  test('el administrador crea un supervisor con varias dependencias y las cambia', async () => {
    const res = await request(app).post('/api/usuarios').set(auth(tokenAdmin)).send({
      nombre_completo: 'Sup Varias PRUEBA', correo_institucional: 'sup.varias@institucion.edu.co', password: PASS,
      rol: 'Supervisor', documento: '1095888020', dependencias_ids: [String(depA._id), String(depB._id)]
    });
    expect(res.status).toBe(201);
    const sup = await Usuario.findOne({ correo_institucional: 'sup.varias@institucion.edu.co' });
    expect(String(sup.dependencia_id)).toBe(String(depA._id));
    expect(await vinculados(depA)).toContain(String(sup._id));
    expect(await vinculados(depB)).toContain(String(sup._id));

    // El listado trae todas, la principal primero
    const lista = await request(app).get('/api/usuarios?rol=Supervisor').set(auth(tokenAdmin));
    const fila = lista.body.find((u) => u.correo_institucional === 'sup.varias@institucion.edu.co');
    expect(fila.dependencias.map((d) => d.nombre_dependencia)).toEqual(['Varias A PRUEBA', 'Varias B PRUEBA']);
    expect(fila.password_hash).toBeUndefined();

    // Cambia a B (principal) y C: deja de responder por A
    const edit = await request(app).put(`/api/usuarios/${sup._id}`).set(auth(tokenAdmin))
      .send({ dependencias_ids: [String(depB._id), String(depC._id)] });
    expect(edit.status).toBe(200);
    expect(String((await Usuario.findById(sup._id)).dependencia_id)).toBe(String(depB._id));
    expect(await vinculados(depA)).not.toContain(String(sup._id));
    expect(await vinculados(depB)).toContain(String(sup._id));
    expect(await vinculados(depC)).toContain(String(sup._id));
    expect(String((await DependenciaArea.findById(depA._id)).responsable_id || '')).not.toBe(String(sup._id));

    // Su perfil también las muestra
    const perfil = await request(app).get(`/api/usuarios/${sup._id}`).set(auth(tokenAdmin));
    expect(perfil.body.dependencias.map((d) => d.nombre_dependencia)).toEqual(['Varias B PRUEBA', 'Varias C PRUEBA']);
  });

  test('la lista de dependencias se valida: vacía, inválida, inexistente, inactiva o para un contratista', async () => {
    const sup = await Usuario.findOne({ correo_institucional: 'sup.varias@institucion.edu.co' });
    const put = (body) => request(app).put(`/api/usuarios/${sup._id}`).set(auth(tokenAdmin)).send(body);

    const vacia = await put({ dependencias_ids: [] });
    expect(vacia.status).toBe(400);
    expect(vacia.body.mensaje).toMatch(/al menos una dependencia/);
    expect((await put({ dependencias_ids: ['no-es-un-id'] })).status).toBe(400);
    expect((await put({ dependencias_ids: '507f1f77bcf86cd799439011' })).status).toBe(400);
    expect((await put({ dependencias_ids: ['507f1f77bcf86cd799439099'] })).status).toBe(404);
    const inactiva = await put({ dependencias_ids: [String(depB._id), String(depInactiva._id)] });
    expect(inactiva.status).toBe(400);
    expect(inactiva.body.mensaje).toMatch(/está inactiva/);
    // Nada cambió
    expect(String((await Usuario.findById(sup._id)).dependencia_id)).toBe(String(depB._id));
    expect(await vinculados(depInactiva)).not.toContain(String(sup._id));

    const cont = await request(app).put(`/api/usuarios/${contratista._id}`).set(auth(tokenAdmin)).send({ dependencias_ids: [String(depA._id)] });
    expect(cont.status).toBe(400);
    expect(cont.body.mensaje).toMatch(/Solo los supervisores y los responsables/);
  });

  test('el supervisor crea un responsable de área con varias dependencias y le quita una', async () => {
    const res = await request(app).post('/api/usuarios').set(auth(tokenSup)).send({
      nombre_completo: 'Resp Varias PRUEBA', correo_institucional: 'resp.varias@institucion.edu.co', password: PASS,
      rol: 'ResponsableArea', documento: '1095888021', dependencias_ids: [String(depA._id), String(depC._id)]
    });
    expect(res.status).toBe(201);
    const resp = await Usuario.findOne({ correo_institucional: 'resp.varias@institucion.edu.co' });
    expect(String(resp.dependencia_id)).toBe(String(depA._id));
    expect(await vinculados(depA)).toContain(String(resp._id));
    expect(await vinculados(depC)).toContain(String(resp._id));

    // Al quitarle A, A queda sin responsables: si tuviera firmas pendientes se avisaría
    const edit = await request(app).patch(`/api/usuarios/${resp._id}`).set(auth(tokenSup)).send({ dependencias_ids: [String(depC._id)] });
    expect(edit.status).toBe(200);
    expect(await vinculados(depA)).not.toContain(String(resp._id));
    expect(String((await Usuario.findById(resp._id)).dependencia_id)).toBe(String(depC._id));
  });
});

describe('Formato vigente GCCON-F-088 (RF-004)', () => {
  test('sin configuración guardada responde la versión 1, que es la que se aplica', async () => {
    const FormatoConfig = require('../src/models/FormatoConfig');
    const { invalidarCache } = require('../src/services/formatoCache');
    await FormatoConfig.deleteMany({});
    invalidarCache();
    const res = await request(app).get('/api/formatos/vigente');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ codigo_formato: 'GCCON-F-088', numero_version: 1, predeterminado: true });
  });
});

describe('Solo responsables y coordinadores quedan a cargo de una dependencia', () => {
  let tokenS, tokenA, dep;
  const crear = (datos) => request(app).post('/api/usuarios').set('Authorization', `Bearer ${tokenS}`).send({ password: PASS, ...datos });
  const aCargo = async () => {
    const d = await DependenciaArea.findById(dep._id).lean();
    return { principal: d.responsable_id ? String(d.responsable_id) : null, todos: (d.responsables_ids || []).map(String) };
  };

  beforeAll(async () => {
    tokenS = (await login(supervisor.correo_institucional)).body.token;
    tokenA = (await login(admin.correo_institucional)).body.token;
    // Inactiva para no sumar casillas a los flujos de firma de otras pruebas
    dep = await DependenciaArea.create({ nombre_dependencia: 'Dependencia Roles PRUEBA', activo: false });
  });

  test('un contratista creado o editado con dependencia NO queda como responsable de ella', async () => {
    const res = await crear({ nombre_completo: 'Contratista Con Dependencia', correo_institucional: 'cont.condep@empresa.edu', rol: 'Contratista', documento: '1095999101', dependencia_id: String(dep._id) });
    expect(res.status).toBe(201);
    const id = String((await Usuario.findOne({ correo_institucional: 'cont.condep@empresa.edu' }))._id);
    expect((await aCargo()).todos).not.toContain(id);

    const edicion = await request(app).patch(`/api/usuarios/${id}`).set('Authorization', `Bearer ${tokenA}`).send({ dependencia_id: String(dep._id) });
    expect(edicion.status).toBe(200);
    expect(await aCargo()).toEqual({ principal: null, todos: [] });
    // Sin vínculos, la cuenta recién creada se puede eliminar
    expect((await request(app).delete(`/api/usuarios/${id}`).set('Authorization', `Bearer ${tokenA}`)).status).toBe(200);
  });

  test('un responsable que pasa a contratista deja de estar a cargo y el siguiente queda como principal', async () => {
    const r1 = await crear({ nombre_completo: 'Responsable Uno', correo_institucional: 'resp.uno.roles@institucion.edu.co', rol: 'ResponsableArea', documento: '1095999102', dependencia_id: String(dep._id) });
    const r2 = await crear({ nombre_completo: 'Responsable Dos', correo_institucional: 'resp.dos.roles@institucion.edu.co', rol: 'ResponsableArea', documento: '1095999103', dependencia_id: String(dep._id) });
    expect([r1.status, r2.status]).toEqual([201, 201]);
    const id1 = String((await Usuario.findOne({ correo_institucional: 'resp.uno.roles@institucion.edu.co' }))._id);
    const id2 = String((await Usuario.findOne({ correo_institucional: 'resp.dos.roles@institucion.edu.co' }))._id);
    expect(await aCargo()).toEqual({ principal: id1, todos: [id1, id2] });

    const cambio = await request(app).patch(`/api/usuarios/${id1}`).set('Authorization', `Bearer ${tokenS}`).send({ rol: 'Contratista' });
    expect(cambio.status).toBe(200);
    expect(await aCargo()).toEqual({ principal: id2, todos: [id2] });
  });

  test('un coordinador recién creado se puede eliminar junto con su dependencia de supervisión', async () => {
    const res = await request(app).post('/api/usuarios').set('Authorization', `Bearer ${tokenA}`).send({
      nombre_completo: 'Coordinador Borrable', correo_institucional: 'coord.borrable@institucion.edu.co', password: PASS, rol: 'Supervisor', documento: '1095999104'
    });
    expect(res.status).toBe(201);
    const coord = await Usuario.findOne({ correo_institucional: 'coord.borrable@institucion.edu.co' });
    const propia = await DependenciaArea.findOne({ nombre_dependencia: 'Coordinador Borrable - Supervisión' });
    expect(String(coord.dependencia_id)).toBe(String(propia._id));

    // Si otro usuario usa esa dependencia, ya es historial: no se elimina
    const otro = await Usuario.create({ nombre_completo: 'Usa Dependencia', correo_institucional: 'usa.dep@empresa.edu', password_hash: 'x', rol: 'Contratista', dependencia_id: propia._id });
    expect((await request(app).delete(`/api/usuarios/${coord._id}`).set('Authorization', `Bearer ${tokenA}`)).status).toBe(409);
    await Usuario.deleteOne({ _id: otro._id });

    const borrado = await request(app).delete(`/api/usuarios/${coord._id}`).set('Authorization', `Bearer ${tokenA}`);
    expect(borrado.status).toBe(200);
    expect(await Usuario.findById(coord._id)).toBeNull();
    expect(await DependenciaArea.findById(propia._id)).toBeNull();
  });
});

describe('Edición de usuarios y dependencias: valores que antes se aceptaban', () => {
  let tokenA, tokenS, dep;
  const auth = (t) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    tokenA = (await login(admin.correo_institucional)).body.token;
    tokenS = (await login(supervisor.correo_institucional)).body.token;
    // Inactiva para no sumar casillas a los flujos de firma de otras pruebas
    dep = await DependenciaArea.create({ nombre_dependencia: 'Edicion Validada PRUEBA', activo: false, responsable_id: responsable._id, responsables_ids: [responsable._id] });
  });

  test('al editar, el correo sigue la misma regla que al crear', async () => {
    const res = await request(app).put(`/api/usuarios/${responsable._id}`).set(auth(tokenA))
      .send({ correo_institucional: `${'a'.repeat(240)}@institucion.edu.co` });
    expect(res.status).toBe(400);
    expect(res.body.mensaje).toMatch(/Correo institucional inválido/);
    expect((await Usuario.findById(responsable._id)).correo_institucional).toBe(responsable.correo_institucional);
  });

  test('la plantilla predeterminada debe existir', async () => {
    const mala = await request(app).put(`/api/usuarios/${supervisor._id}`).set(auth(tokenA)).send({ plantilla_predeterminada: 'XYZ' });
    expect(mala.status).toBe(400);
    expect(mala.body.mensaje).toMatch(/plantilla indicada no existe/);
    const buena = await request(app).put(`/api/usuarios/${supervisor._id}`).set(auth(tokenA)).send({ plantilla_predeterminada: 'completa' });
    expect(buena.status).toBe(200);
    expect((await Usuario.findById(supervisor._id)).plantilla_predeterminada).toBe('COMPLETA');
  });

  test('el coordinador no cambia su propio nombre, correo ni documento (sí su plantilla)', async () => {
    for (const cambio of [{ correo_institucional: 'otro.correo@institucion.edu.co' }, { nombre_completo: 'Otro Nombre' }, { documento: '1095999105' }]) {
      const res = await request(app).put(`/api/usuarios/${supervisor._id}`).set(auth(tokenS)).send(cambio);
      expect(res.status).toBe(403);
      expect(res.body.mensaje).toMatch(/pídaselo al administrador/);
    }
    const mismos = await request(app).put(`/api/usuarios/${supervisor._id}`).set(auth(tokenS))
      .send({ nombre_completo: supervisor.nombre_completo, correo_institucional: supervisor.correo_institucional, plantilla_predeterminada: 'COMPLETA' });
    expect(mismos.status).toBe(200);
  });

  test('la lista de responsables con un id no válido se rechaza y no vacía la dependencia', async () => {
    for (const lista of [['no-es-id'], [{ label: 'x', value: String(responsable._id) }]]) {
      const res = await request(app).put(`/api/dependencias/${dep._id}/responsables`).set(auth(tokenA)).send({ responsable_ids: lista });
      expect(res.status).toBe(400);
    }
    const d = await DependenciaArea.findById(dep._id);
    expect(d.responsables_ids.map(String)).toEqual([String(responsable._id)]);
  });

  test('"activo" de una dependencia debe ser booleano', async () => {
    const res = await request(app).put(`/api/dependencias/${dep._id}`).set(auth(tokenA)).send({ activo: 'true' });
    expect(res.status).toBe(400);
    expect((await DependenciaArea.findById(dep._id)).activo).toBe(false);
  });
});
