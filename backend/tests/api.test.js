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

const TEST_DB = process.env.MONGODB_URI_TEST || 'mongodb://127.0.0.1:27017/pazysalvo_sena_test';
const PASS = 'ClaveSegura123!';

// Certificado de Mi Inventario (PDF mínimo) que el contratista adjunta antes de enviar
const PDF_CERTIFICADO = Buffer.from('%PDF-1.4 certificado Mi Inventario PRUEBA').toString('base64');
async function enviarConCertificado(id, token) {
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

  const hash = await bcrypt.hash(PASS, 8);

  area = await DependenciaArea.create({ nombre_dependencia: 'Area Prueba', activo: true });

  admin = await Usuario.create({ nombre_completo: 'Admin Test', correo_institucional: 'admin.test@institucion.edu.co', password_hash: hash, rol: 'Administrador' });
  supervisor = await Usuario.create({ nombre_completo: 'Supervisor Test', correo_institucional: 'sup.test@institucion.edu.co', password_hash: hash, rol: 'Supervisor' });
  contratista = await Usuario.create({ nombre_completo: 'Contratista Test', correo_institucional: 'cont.test@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
  responsable = await Usuario.create({ nombre_completo: 'Responsable Test', correo_institucional: 'resp.test@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea', dependencia_id: area._id });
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
    await Usuario.create({ nombre_completo: 'Inactivo', correo_institucional: 'inactivo@institucion.edu.co', password_hash: await bcrypt.hash(PASS, 8), rol: 'Contratista', activo: false });
    const res = await login('inactivo@institucion.edu.co');
    expect(res.status).toBe(401);
  });

  test('bloqueo tras 10 intentos fallidos (403)', async () => {
    await Usuario.create({ nombre_completo: 'Bloqueo', correo_institucional: 'bloqueo@institucion.edu.co', password_hash: await bcrypt.hash(PASS, 8), rol: 'Contratista' });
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
    const res = await request(app).post('/api/usuarios').set('Authorization', `Bearer ${token}`).send({ nombre_completo: 'Sup Nuevo', correo_institucional: 'sup.nuevo@institucion.edu.co', password: PASS, rol: 'Supervisor' });
    expect(res.status).toBe(201);
    // Crear un Supervisor auto-genera una dependencia activa "X - Supervisión". Se desactiva para
    // que no contamine los flujos de firma posteriores, que asumen un número conocido de áreas.
    await DependenciaArea.updateOne({ nombre_dependencia: 'Sup Nuevo - Supervisión' }, { activo: false });
  });

  test('supervisor crea contratista (201)', async () => {
    const token = (await login(supervisor.correo_institucional)).body.token;
    const res = await request(app).post('/api/usuarios').set('Authorization', `Bearer ${token}`).send({ nombre_completo: 'Cont Nuevo', correo_institucional: 'cont.nuevo@empresa.edu', password: PASS, rol: 'Contratista' });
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
    const formato = await request(app).put(`/api/contratos/${contratoId}/formato`).set('Authorization', `Bearer ${tokenC}`).send({ ciudad: 'Otra' });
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
    const res = await request(app).post('/api/firmas/procesar').set('Authorization', `Bearer ${tokenR}`).send({ contratoId, accion: 'Aprobar' });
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
    const formato = await request(app).put(`/api/contratos/${contratoId}/formato`).set(auth).send({ ciudad: 'Otra' });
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
    const victima = await Usuario.create({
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
      rol: 'ResponsableArea', dependencia_id: depPropia._id.toString()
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

  test('el Supervisor crea Responsables de Área y solo gestiona los que él creó', async () => {
    const token = (await login(supervisor.correo_institucional)).body.token;
    const auth = { Authorization: `Bearer ${token}` };
    const resp = await request(app).post('/api/usuarios').set(auth).send({
      nombre_completo: 'Responsable Del Supervisor PRUEBA', correo_institucional: 'resp.sup@empresa.edu', password: PASS,
      rol: 'ResponsableArea'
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

      // No toca los responsables que no creó
      expect((await request(app).patch(`/api/usuarios/${responsable._id}`).set(auth).send({ telefono: '3001234567' })).status).toBe(403);
      expect((await request(app).patch(`/api/usuarios/estado/${responsable._id}`).set(auth).send({ activo: false })).status).toBe(403);
      expect((await Usuario.findById(responsable._id)).activo).not.toBe(false);
    } finally {
      await Usuario.deleteOne({ _id: creado._id });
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
    const supPropio = await Usuario.create({ nombre_completo: 'Supervisor Perfil PRUEBA', correo_institucional: 'sup.perfil@institucion.edu.co', password_hash: hash, rol: 'Supervisor', dependencia_id: area._id });
    const supAjeno = await Usuario.create({ nombre_completo: 'Supervisor Ajeno PRUEBA', correo_institucional: 'sup.ajeno@institucion.edu.co', password_hash: hash, rol: 'Supervisor' });
    const cont = await Usuario.create({ nombre_completo: 'Contratista Perfil PRUEBA', correo_institucional: 'cont.perfil@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supPropio._id });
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
    const temp = await Usuario.create({ nombre_completo: 'Temp Admin', correo_institucional: 'temp.admin@institucion.edu.co', password_hash: await bcrypt.hash(PASS, 8), rol: 'Administrador' });
    const token = (await login(temp.correo_institucional)).body.token;
    expect((await request(app).get('/api/auditoria').set('Authorization', `Bearer ${token}`)).status).toBe(200);
    await Usuario.updateOne({ _id: temp._id }, { rol: 'Contratista' });
    expect((await request(app).get('/api/auditoria').set('Authorization', `Bearer ${token}`)).status).toBe(403);
  });

  test('cambiar la contraseña invalida los tokens anteriores y entrega uno nuevo', async () => {
    await Usuario.create({ nombre_completo: 'Cambio Pass', correo_institucional: 'cambio.pass@empresa.edu', password_hash: await bcrypt.hash(PASS, 8), rol: 'Contratista' });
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
    responsable2 = await Usuario.create({ nombre_completo: 'Resp Dos', correo_institucional: 'resp2.test@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea', dependencia_id: area2._id });
    responsable3 = await Usuario.create({ nombre_completo: 'Resp Tres', correo_institucional: 'resp3.test@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea', dependencia_id: area3._id });
    cont2 = await Usuario.create({ nombre_completo: 'Contratista Dos', correo_institucional: 'cont2.test@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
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

  test('cantidad inválida y fechas incoherentes son rechazadas (400)', async () => {
    const base = { telefono: '3000000000', dependencia: area._id.toString() };
    const cantidad = await request(app).post('/api/contratos/nuevo').set('Authorization', `Bearer ${tokenC}`).send({ ...base, numero: 'CT-VAL-1', bienes: [{ descripcion: 'A', codigo_inventario: 'B', cantidad: -3 }] });
    expect(cantidad.status).toBe(400);
    const fechas = await request(app).post('/api/contratos/nuevo').set('Authorization', `Bearer ${tokenC}`).send({ ...base, numero: 'CT-VAL-2', fecha_inicio: '2026-06-01', fecha_fin: '2026-01-01', bienes: [{ descripcion: 'A', codigo_inventario: 'B' }] });
    expect(fechas.status).toBe(400);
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
    contPropio = await Usuario.create({ nombre_completo: 'Cont Rol Propio', correo_institucional: 'cont.rol@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    contAjeno = await Usuario.create({ nombre_completo: 'Cont Rol Ajeno', correo_institucional: 'cont.rol.ajeno@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    responsable2 = await Usuario.findOne({ correo_institucional: 'resp2.test@institucion.edu.co' })
      || await Usuario.create({ nombre_completo: 'Resp Dos Rol', correo_institucional: 'resp2.test@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea', dependencia_id: (await DependenciaArea.findOne({ nombre_dependencia: 'Area Dos' }))._id });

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
    const cont = await Usuario.create({ nombre_completo: 'Cont Formato', correo_institucional: 'cont.formato@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    tokenC = (await login(cont.correo_institucional)).body.token;
    tokenS = (await login(supervisor.correo_institucional)).body.token;
    const res = await request(app).post('/api/contratos/nuevo').set('Authorization', `Bearer ${tokenC}`).send({
      numero: 'CT-FORMATO-1', telefono: '3000000000', dependencia: area._id.toString(),
      bienes: [{ descripcion: 'Laptop', codigo_inventario: 'INV-F1' }]
    });
    id = res.body.contrato._id;
  });

  test('guarda los datos del formato y se devuelven al consultar (sobrevive a recargar)', async () => {
    const res = await request(app).put(`/api/contratos/${id}/formato`).set('Authorization', `Bearer ${tokenC}`).send({
      causal_terminacion: 'CESION', ciudad: 'San Gil', regional: 'Santander',
      identificacion_contratista: '123456789', direccion_oficina: 'Calle 1', valor_obligaciones_pendientes: '0'
    });
    expect(res.status).toBe(200);
    expect(res.body.contrato.causal_terminacion).toBe('CESION');

    const det = await request(app).get(`/api/contratos/${id}`).set('Authorization', `Bearer ${tokenC}`);
    expect(det.body.contrato.ciudad).toBe('San Gil');
    expect(det.body.contrato.identificacion_contratista).toBe('123456789');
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

  test('el supervisor puede editar datos del formato pero NO firmar (403)', async () => {
    const edit = await request(app).put(`/api/contratos/${id}/formato`).set('Authorization', `Bearer ${tokenS}`).send({ ciudad: 'Bucaramanga' });
    expect(edit.status).toBe(200);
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
    const cont = await Usuario.create({ nombre_completo: 'Cont Adjunto', correo_institucional: 'cont.adjunto@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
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
    const u = await Usuario.create({ nombre_completo: 'Sin Cambio', correo_institucional: 'sin.cambio@institucion.edu.co', password_hash: await bcrypt.hash(PASS, 8), rol: 'Contratista' });
    const res = await login(u.correo_institucional);
    expect(res.status).toBe(200);
    expect(res.body.debe_cambiar_password).toBe(true);
  });

  test('login NO exige cambio si la contraseña ya se cambió', async () => {
    const u = await Usuario.create({ nombre_completo: 'Ya Cambiado', correo_institucional: 'ya.cambiado@institucion.edu.co', password_hash: await bcrypt.hash(PASS, 8), rol: 'Contratista', password_changed_at: new Date(Date.now() - 60000) });
    const res = await login(u.correo_institucional);
    expect(res.status).toBe(200);
    expect(res.body.debe_cambiar_password).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Brechas del flujo multi-rol (escenarios E2E con todos los responsables)
// ---------------------------------------------------------------------------
describe('Flujo multi-área: brechas cerradas', () => {
  let tokenC, tokenS, tokenRA, tokenRB, tesoreria, biblioteca, almacen, depSupervision, respA, respB, id;
  const auth = (t) => ({ Authorization: `Bearer ${t}` });
  const firmar = (token, extra = {}) => request(app).post('/api/firmas/procesar').set(auth(token))
    .send({ contratoId: id, accion: 'Aprobar', firma_base64: PNG_1X1, ...extra });

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    respA = await Usuario.create({ nombre_completo: 'Resp Gap A', correo_institucional: 'resp.gap.a@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    respB = await Usuario.create({ nombre_completo: 'Resp Gap B', correo_institucional: 'resp.gap.b@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea' });
    // respA responde por DOS dependencias; respB por una
    tesoreria = await DependenciaArea.create({ nombre_dependencia: 'Tesoreria Gap', activo: true, responsable_id: respA._id, responsables_ids: [respA._id] });
    biblioteca = await DependenciaArea.create({ nombre_dependencia: 'Biblioteca Gap', activo: true, responsable_id: respA._id, responsables_ids: [respA._id] });
    almacen = await DependenciaArea.create({ nombre_dependencia: 'Almacen Gap', activo: true, responsable_id: respB._id, responsables_ids: [respB._id] });
    await Usuario.updateOne({ _id: respA._id }, { $set: { dependencia_id: tesoreria._id } });
    await Usuario.updateOne({ _id: respB._id }, { $set: { dependencia_id: almacen._id } });
    // Dependencia propia del supervisor (fila 14): solo la "firma" un Supervisor
    depSupervision = await DependenciaArea.create({ nombre_dependencia: 'Supervisor Test - Supervision', activo: true, responsable_id: supervisor._id, responsables_ids: [supervisor._id] });

    // Contratista propio: otro bloque cambia la contraseña del contratista compartido
    const contGap = await Usuario.create({ nombre_completo: 'Cont Gap', correo_institucional: 'cont.gap@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    tokenC = (await login(contGap.correo_institucional)).body.token;
    tokenS = (await login(supervisor.correo_institucional)).body.token;
    tokenRA = (await login(respA.correo_institucional)).body.token;
    tokenRB = (await login(respB.correo_institucional)).body.token;

    const res = await request(app).post('/api/contratos/nuevo').set(auth(tokenC)).send({
      numero: 'CT-GAP-1', telefono: '3000000000', dependencia: almacen._id.toString(),
      bienes: [{ descripcion: 'Portatil', codigo_inventario: 'INV-GAP-1' }]
    });
    expect(res.status).toBe(201);
    id = res.body.contrato._id;
    expect((await enviarConCertificado(id, tokenC)).status).toBe(200);
  });

  afterAll(async () => {
    // No alterar otros bloques: estas dependencias coinciden con filas del formato
    await DependenciaArea.updateMany(
      { _id: { $in: [tesoreria._id, biblioteca._id, almacen._id, depSupervision._id] } },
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

  test('la plantilla guarda como texto plano los nombres escritos a mano (sin HTML) y descarta filas fuera de 1-14', async () => {
    const antes = (await Contrato.findById(id).lean()).plantilla_firmantes;
    try {
      const res = await request(app).put(`/api/contratos/${id}/plantilla`).set(auth(tokenS)).send({
        plantilla_tipo: 'PERSONALIZADA',
        filas: [
          { id_fila: 2, aplica: true, nombres: ['<img src=x onerror=alert(1)>Ana Pérez', 'x'.repeat(500)], dependencia_nombre: '<script>alert(1)</script>Archivo' },
          { id_fila: 99, aplica: true, nombres: ['Fila inexistente'] }
        ]
      });
      expect(res.status).toBe(200);
      const guardado = (await Contrato.findById(id).lean()).plantilla_firmantes;
      expect(guardado.map((f) => f.id_fila)).toEqual([2]);
      expect(JSON.stringify(guardado)).not.toMatch(/[<>]/);
      expect(guardado[0].nombres[0]).toBe('img src=x onerror=alert(1)Ana Pérez');
      expect(guardado[0].nombres[1]).toHaveLength(120);
    } finally {
      await Contrato.updateOne({ _id: id }, { $set: { plantilla_firmantes: antes } });
    }
  });

  test('la dependencia propia del supervisor (fila 14) no abre un casillero imposible de firmar', async () => {
    const plantilla = await request(app).put(`/api/contratos/${id}/plantilla`).set(auth(tokenS)).send({
      plantilla_tipo: 'PERSONALIZADA',
      filas: [{ id_fila: 14, dependencia_id: depSupervision._id.toString(), aplica: true, responsables: [supervisor._id.toString()] }]
    });
    expect(plantilla.status).toBe(200);
    const res = await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenS)).send({ aprobado: true, firma_supervisor: PNG_1X1 });
    expect(res.status).toBe(200);
    const areas = (await TrazabilidadFirma.find({ contrato_id: id })).map((t) => String(t.area_id));
    expect(areas).not.toContain(String(depSupervision._id));
    expect(areas.sort()).toEqual([tesoreria._id, biblioteca._id, almacen._id].map(String).sort());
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
    const fila = plantilla.body.filas.find((f) => String(f.dependencia_id) === String(almacen._id));
    expect(fila && fila.aplica).toBe(true);
  });

  test('un responsable con dos dependencias firma ambas sin indicar cuál; con la última pasa al contratista', async () => {
    expect((await firmar(tokenRA)).status).toBe(200);
    expect((await firmar(tokenRA)).status).toBe(200);
    expect((await Contrato.findById(id)).estado).toBe('Pendiente de Firmas');
    expect((await firmar(tokenRB)).status).toBe(200);
    expect((await Contrato.findById(id)).estado).toBe('Pendiente de Firma del Contratista');
    expect((await firmar(tokenRA)).status).toBe(409);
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

    const otroSupervisor = await Usuario.create({ nombre_completo: 'Sup Ajeno Gap', correo_institucional: 'sup.ajeno.gap@institucion.edu.co', password_hash: await bcrypt.hash(PASS, 8), rol: 'Supervisor' });
    const tokenOtro = (await login(otroSupervisor.correo_institucional)).body.token;
    expect((await request(app).get(`/api/contratos/${id}/pdf`).set(auth(tokenOtro))).status).toBe(403);
  });

  test('crear un usuario con una dependencia inexistente no deja el usuario creado (404)', async () => {
    const res = await request(app).post('/api/usuarios').set(auth(tokenS)).send({
      nombre_completo: 'Resp Huerfano', correo_institucional: 'huerfano.gap@institucion.edu.co', password: PASS,
      rol: 'ResponsableArea', dependencia_id: '507f1f77bcf86cd799439099'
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
    const propio = await Usuario.create({ nombre_completo: 'Cont Propio Ed', correo_institucional: 'cont.propio.ed@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    const ajeno = await Usuario.create({ nombre_completo: 'Cont Ajeno Ed', correo_institucional: 'cont.ajeno.ed@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supEditable._id });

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
    const suelto = await Usuario.create({ nombre_completo: 'Cuenta Errada PRUEBA', correo_institucional: 'cuenta.errada@empresa.edu', password_hash: hash, rol: 'Contratista' });
    const borrar = await request(app).delete(`/api/usuarios/${suelto._id}`).set(auth(tokenA));
    expect(borrar.status).toBe(200);
    expect(await Usuario.findById(suelto._id)).toBeNull();
  });

  test('el Administrador cambia el supervisor de un contratista (solo a un supervisor activo)', async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const cont = await Usuario.create({ nombre_completo: 'Cont Reasignado PRUEBA', correo_institucional: 'cont.reasignado@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });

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
      password: PASS, rol: 'Contratista', supervisor_id: supEditable._id.toString()
    });
    expect(crear.status).toBe(201);
    const creado = await Usuario.findOne({ correo_institucional: 'cont.delsup@empresa.edu' });
    expect(String(creado.supervisor_id)).toBe(String(supervisor._id));

    await request(app).put(`/api/usuarios/${creado._id}`).set(auth(tokenS)).send({ supervisor_id: supEditable._id.toString() });
    expect(String((await Usuario.findById(creado._id)).supervisor_id)).toBe(String(supervisor._id));
  });

  test('desactivar un contratista no lo borra: sigue en la lista del supervisor y se puede reactivar', async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const cont = await Usuario.create({ nombre_completo: 'Cont Reactivable PRUEBA', correo_institucional: 'cont.reactivable@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });

    expect((await request(app).patch(`/api/usuarios/estado/${cont._id}`).set(auth(tokenS)).send({ activo: false })).status).toBe(200);
    const lista = await request(app).get('/api/usuarios?rol=Contratista').set(auth(tokenS));
    const enLista = (lista.body.usuarios || lista.body).find((u) => String(u._id) === String(cont._id));
    expect(enLista).toBeDefined();
    expect(enLista.activo).toBe(false);

    expect((await request(app).patch(`/api/usuarios/estado/${cont._id}`).set(auth(tokenS)).send({ activo: true })).status).toBe(200);
    expect((await Usuario.findById(cont._id)).activo).toBe(true);
  });

  test('nombre, teléfono y correo se validan al crear (400) y se guardan normalizados', async () => {
    const base = { correo_institucional: 'valida.datos@empresa.edu', password: PASS, rol: 'Contratista' };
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
    const cont = await Usuario.create({ nombre_completo: 'Cont Antiguo PRUEBA', correo_institucional: 'cont.antiguo@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id, telefono: '3245' });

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
    usuarioEd = await Usuario.create({ nombre_completo: 'Cont Correo Ed', correo_institucional: 'cont.correo.ed@empresa.edu', password_hash: await bcrypt.hash(PASS, 8), rol: 'Contratista', supervisor_id: supervisor._id, password_changed_at: new Date(Date.now() - 60000) });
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
    await expect(Usuario.create({ nombre_completo: 'Directo', correo_institucional: 'directo.doc@institucion.edu.co', password_hash: 'x', rol: 'Contratista', documento: '1095777002' }))
      .rejects.toMatchObject({ code: 11000 });
  });

  test('documento con formato inválido u objeto se rechaza (400)', async () => {
    expect((await crear({ nombre_completo: 'Usuario Mal', correo_institucional: 'mal.doc@institucion.edu.co', documento: '12' })).status).toBe(400);
    expect((await crear({ nombre_completo: 'Usuario Maldos', correo_institucional: 'mal2.doc@institucion.edu.co', documento: { $ne: null } })).status).toBe(400);
    expect((await request(app).post('/api/auth/login').send({ correo_institucional: { $ne: null }, password: PASS })).status).toBe(400);
  });

  test('varios usuarios sin documento no chocan entre sí, y quitarlo lo deja ausente', async () => {
    expect((await crear({ nombre_completo: 'Sin Doc Uno', correo_institucional: 'sin.doc1@institucion.edu.co' })).status).toBe(201);
    expect((await crear({ nombre_completo: 'Sin Doc Dos', correo_institucional: 'sin.doc2@institucion.edu.co' })).status).toBe(201);
    const u2 = await Usuario.findOne({ correo_institucional: 'sup.doc2@institucion.edu.co' });
    expect((await request(app).put(`/api/usuarios/${u2._id}`).set(auth(tokenA)).send({ documento: '' })).status).toBe(200);
    expect((await Usuario.findById(u2._id)).documento).toBeUndefined();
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
    const contLineal = await Usuario.create({ nombre_completo: 'Cont Lineal', correo_institucional: 'cont.lineal@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    const sinSup = await Usuario.create({ nombre_completo: 'Cont Sin Sup', correo_institucional: 'cont.sinsup@empresa.edu', password_hash: hash, rol: 'Contratista' });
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

  test('en revisión el supervisor ajusta datos del formato; tras aprobar ya no se pueden cambiar (409)', async () => {
    expect((await enviarConCertificado(id, tokenC)).status).toBe(200);
    expect((await request(app).put(`/api/contratos/${id}/formato`).set(auth(tokenS)).send({ ciudad: 'Bucaramanga' })).status).toBe(200);

    expect((await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenS)).send({ aprobado: true, firma_supervisor: PNG_1X1 })).status).toBe(200);
    expect((await Contrato.findById(id)).estado).toBe('Pendiente de Firmas');

    const formato = await request(app).put(`/api/contratos/${id}/formato`).set(auth(tokenS)).send({ ciudad: 'Otra' });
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

    // El supervisor no aprueba ni devuelve un rechazo: está en manos del contratista
    expect((await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenS)).send({ aprobado: true, firma_supervisor: PNG_1X1 })).status).toBe(409);
    expect((await request(app).put(`/api/contratos/evaluar/${id}`).set(auth(tokenS)).send({ aprobado: false, observaciones_supervisor: 'x' })).status).toBe(409);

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
    const cont = await Usuario.create({ nombre_completo: 'Cont Firma Sup', correo_institucional: 'cont.firmasup@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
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
    const cont = await Usuario.create({ nombre_completo: 'Cont Cert', correo_institucional: 'cont.cert@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
    const areaAjena = await DependenciaArea.create({ nombre_dependencia: 'Area Ajena Cert', activo: false });
    const otroResp = await Usuario.create({ nombre_completo: 'Resp Ajeno Cert', correo_institucional: 'resp.ajeno.cert@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea', dependencia_id: areaAjena._id });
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

  test('el responsable con casillero (Almacén) descarga el certificado; uno ajeno no (403)', async () => {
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
    dual = await Usuario.create({ nombre_completo: 'Sup Dual', correo_institucional: 'sup.dual@institucion.edu.co', password_hash: hash, rol: 'Supervisor' });
    const supSinDep = await Usuario.create({ nombre_completo: 'Sup Sin Dep', correo_institucional: 'sup.sindep@institucion.edu.co', password_hash: hash, rol: 'Supervisor' });
    depDual = await DependenciaArea.create({ nombre_dependencia: 'Secretaria General Dual', activo: true, responsable_id: dual._id, responsables_ids: [dual._id] });
    const cont = await Usuario.create({ nombre_completo: 'Cont Dual', correo_institucional: 'cont.dual@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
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
    // Fila 3 (Secretaría General) a cargo del Supervisor "dual"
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
  const lunesFuturo = () => {
    const d = new Date(Date.now() + 7 * 86400000);
    while (d.getUTCDay() !== 1) d.setTime(d.getTime() + 86400000);
    return d.toISOString().slice(0, 10);
  };
  const crear = (extra = {}) => request(app).post('/api/contratos').set(auth(tokenC)).send({
    vigencia: 2031, telefono: '3001234567', dependencia: area._id.toString(),
    bienes: [{ descripcion: 'Portátil PRUEBA', codigo_inventario: 'INV-REG' }], ...extra
  });

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const cont = await Usuario.create({ nombre_completo: 'Cont Reglas', correo_institucional: 'cont.reglas@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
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

  test('ciudad y regional quedan San Gil / Santander por defecto', async () => {
    const res = await crear({ vigencia: 2034 });
    expect(res.body.contrato.ciudad).toBe('San Gil');
    expect(res.body.contrato.regional).toBe('Santander');
  });

  test('el teléfono exige mínimo 10 dígitos numéricos', async () => {
    expect((await crear({ telefono: '300123' })).status).toBe(400);
    expect((await crear({ telefono: '300-ABC-4567' })).status).toBe(400);
    const ok = await crear({ telefono: '300 123 4567', vigencia: 2035 });
    expect(ok.status).toBe(201);
    expect(ok.body.contrato.telefono).toBe('3001234567');
  });

  test('fecha de terminación: no pasada ni fin de semana; inicio: no fin de semana', async () => {
    const pasada = await crear({ fecha_inicio: '2025-01-06', fecha_fin: '2025-02-03' });
    expect(pasada.status).toBe(400);
    expect(pasada.body.mensaje).toMatch(/pasado/i);
    const lunes = lunesFuturo();
    const sabado = new Date(new Date(`${lunes}T12:00:00Z`).getTime() + 5 * 86400000).toISOString().slice(0, 10);
    expect((await crear({ fecha_fin: sabado })).body.mensaje).toMatch(/sábado ni domingo/i);
    expect((await crear({ fecha_inicio: '2026-01-03', fecha_fin: lunes })).body.mensaje).toMatch(/inicio no puede caer/i);
    const lunesMenos21 = new Date(new Date(`${lunes}T12:00:00Z`).getTime() - 21 * 86400000).toISOString().slice(0, 10);
    expect((await crear({ vigencia: 2036, fecha_inicio: lunesMenos21, fecha_fin: lunes })).status).toBe(201);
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
    apoyo = await Usuario.create({ nombre_completo: 'Apoyo Supervision PRUEBA', correo_institucional: 'apoyo.sup@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea', dependencia_id: areaApoyo._id });
    const cont = await Usuario.create({ nombre_completo: 'Cont Apoyo', correo_institucional: 'cont.apoyo@empresa.edu', password_hash: hash, rol: 'Contratista', supervisor_id: supervisor._id });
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

  test('otro responsable de área (no apoyo) no puede evaluar', async () => {
    expect((await evaluar(tokenOtro, { aprobado: true, firma_supervisor: PNG_1X1 })).status).toBe(403);
  });

  test('el apoyo devuelve la solicitud y, al reenviarla, la aprueba con su firma', async () => {
    const devuelta = await evaluar(tokenApoyo, { aprobado: false, observaciones_supervisor: 'Corregir el inventario PRUEBA' });
    expect(devuelta.status).toBe(200);
    expect((await Contrato.findById(id)).estado).toBe('Borrador');
    // En borrador vuelve a ser solo del contratista
    expect((await request(app).get(`/api/contratos/${id}`).set(auth(tokenApoyo))).status).toBe(403);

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
