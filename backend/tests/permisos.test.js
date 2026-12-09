// Matriz de permisos por rol: cada ruta protegida se prueba con los cuatro roles y sin sesión.
// Un rol no permitido recibe 403 (nunca 2xx ni 5xx) y sin sesión, 401. Los cuerpos son inválidos
// a propósito: un rol permitido recibe 400/404/409 y no se cambian datos.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_secret';
process.env.EMAIL_USER = '';
process.env.EMAIL_PASS = '';
process.env.RATE_LIMIT_MAX = '1000';
process.env.API_RATE_LIMIT_MAX = '100000';
process.env.CORS_ORIGIN = '';

const mongoose = require('mongoose');
const request = require('supertest');
const bcrypt = require('bcrypt');
const app = require('../src/app');
const Usuario = require('../src/models/Usuario');
const DependenciaArea = require('../src/models/DependenciaArea');
const Contrato = require('../src/models/Contrato');
const TrazabilidadFirma = require('../src/models/TrazabilidadFirma');
const { generarHashFirma } = require('../src/utils/firmaHash');

const TEST_DB = (process.env.MONGODB_URI_TEST || 'mongodb://127.0.0.1:27017/pazysalvo_sena_test') + '_permisos';
const PASS = 'ClaveSegura123!';
const NO_EXISTE = '0123456789abcdef01234567';
const ROLES = ['Administrador', 'Supervisor', 'ResponsableArea', 'Contratista'];
const tokens = {};

const R = (m, r, roles, b) => ({ m, r, roles, b });
const RUTAS = [
  R('GET', '/api/auditoria', ['Administrador']),
  R('POST', '/api/contratos', ['Contratista'], {}),
  R('POST', '/api/contratos/nuevo', ['Contratista'], {}),
  R('GET', '/api/contratos/siguiente-numero', ['Contratista']),
  R('GET', '/api/contratos/mis-solicitudes', ['Contratista']),
  R('GET', `/api/contratos/${NO_EXISTE}/pdf`, ['Contratista', 'Supervisor', 'Administrador', 'ResponsableArea']),
  R('PUT', `/api/contratos/${NO_EXISTE}/formato`, ['Contratista', 'Supervisor', 'Administrador', 'ResponsableArea'], {}),
  R('PUT', `/api/contratos/${NO_EXISTE}/enviar`, ['Contratista']),
  R('PUT', `/api/contratos/${NO_EXISTE}/apoyo`, ['Supervisor'], {}),
  R('DELETE', `/api/contratos/${NO_EXISTE}/apoyo`, ['Supervisor']),
  R('PUT', `/api/contratos/${NO_EXISTE}/plazo`, ['Supervisor', 'ResponsableArea', 'Administrador'], {}),
  R('PUT', `/api/contratos/${NO_EXISTE}/firma-contratista`, ['Contratista'], {}),
  R('POST', `/api/contratos/${NO_EXISTE}/adjunto`, ['Contratista'], {}),
  R('DELETE', `/api/contratos/${NO_EXISTE}/adjunto`, ['Contratista']),
  R('PUT', `/api/contratos/${NO_EXISTE}/plantilla`, ['Supervisor', 'Administrador', 'ResponsableArea'], {}),
  R('DELETE', `/api/contratos/${NO_EXISTE}/bienes/${NO_EXISTE}`, ['Contratista']),
  R('GET', '/api/contratos', ['Contratista', 'Supervisor', 'Administrador', 'ResponsableArea']),
  R('DELETE', `/api/contratos/${NO_EXISTE}`, ['Contratista']),
  R('PUT', `/api/contratos/${NO_EXISTE}`, ['Contratista'], {}),
  R('PUT', `/api/contratos/evaluar/${NO_EXISTE}`, ['Supervisor', 'ResponsableArea'], {}),
  R('POST', '/api/dependencias', ['Supervisor', 'Administrador'], {}),
  R('PUT', `/api/dependencias/${NO_EXISTE}`, ['Supervisor', 'Administrador'], {}),
  R('POST', `/api/dependencias/${NO_EXISTE}/responsable`, ['Supervisor', 'Administrador'], {}),
  R('PUT', `/api/dependencias/${NO_EXISTE}/responsables`, ['Supervisor', 'Administrador'], {}),
  R('DELETE', `/api/dependencias/${NO_EXISTE}`, ['Supervisor', 'Administrador']),
  R('POST', '/api/firmas/procesar', ['ResponsableArea', 'Supervisor'], {}),
  R('POST', '/api/firmas/adicional', ['ResponsableArea', 'Supervisor'], {}),
  R('GET', '/api/firmas/pendientes', ['ResponsableArea', 'Supervisor', 'Administrador']),
  R('GET', '/api/firmas/historial', ['ResponsableArea', 'Supervisor', 'Administrador']),
  R('PUT', '/api/formatos/actualizar', ['Administrador'], {}),
  R('POST', '/api/usuarios', ['Administrador', 'Supervisor'], {}),
  R('GET', '/api/usuarios', ['Administrador', 'Supervisor']),
  R('PATCH', `/api/usuarios/estado/${NO_EXISTE}`, ['Administrador', 'Supervisor'], {}),
  R('PUT', '/api/usuarios/me/disponibilidad', ['Supervisor'], {}),
  R('GET', '/api/usuarios/me/apoyo/candidatos', ['Supervisor']),
  R('PUT', '/api/usuarios/me/apoyo', ['Supervisor'], { apoyo_id: 'x' }),
  R('PATCH', `/api/usuarios/${NO_EXISTE}`, ['Administrador', 'Supervisor'], {}),
  R('PUT', `/api/usuarios/${NO_EXISTE}`, ['Administrador', 'Supervisor'], {}),
  R('DELETE', `/api/usuarios/${NO_EXISTE}`, ['Administrador']),
];

const enviar = (metodo, ruta, token, cuerpo) => {
  let r = request(app)[metodo.toLowerCase()](ruta);
  if (token) r = r.set('Authorization', `Bearer ${token}`);
  return cuerpo ? r.send(cuerpo) : r;
};

beforeAll(async () => {
  await mongoose.connect(TEST_DB);
  await mongoose.connection.dropDatabase();
  const hash = await bcrypt.hash(PASS, 8);
  const sup = await Usuario.create({ nombre_completo: 'Sup Permisos', correo_institucional: 'sup.permisos@institucion.edu.co', password_hash: hash, rol: 'Supervisor', password_changed_at: new Date(Date.now() - 60000) });
  // El Responsable de Área tiene una dependencia a cargo (sin ella, sus listados responden 403)
  const area = await DependenciaArea.create({ nombre_dependencia: 'Tesorería Permisos', activo: true });
  for (const rol of ROLES) {
    const correo = `${rol.toLowerCase()}.permisos@institucion.edu.co`;
    const usuario = rol === 'Supervisor' ? sup : await Usuario.create({
      nombre_completo: `${rol} Permisos`, correo_institucional: correo, password_hash: hash, rol,
      supervisor_id: rol === 'Contratista' ? sup._id : null, password_changed_at: new Date(Date.now() - 60000),
      dependencia_id: rol === 'ResponsableArea' ? area._id : null,
    });
    if (rol === 'ResponsableArea') {
      await DependenciaArea.updateOne({ _id: area._id }, { responsable_id: usuario._id, responsables_ids: [usuario._id] });
    }
    const res = await request(app).post('/api/auth/login').send({ correo_institucional: usuario.correo_institucional, password: PASS });
    tokens[rol] = res.body.token;
  }
});

afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

describe('Matriz de permisos por rol', () => {
  test.each(RUTAS.map((t) => [`${t.m} ${t.r}`, t]))('%s', async (_nombre, t) => {
    const anon = await enviar(t.m, t.r, null, t.b);
    expect(anon.status).toBe(401);
    for (const rol of ROLES) {
      const res = await enviar(t.m, t.r, tokens[rol], t.b);
      const resumen = `${rol} -> ${res.status}`;
      expect(res.status < 500 ? resumen : `${resumen} (error de servidor)`).toBe(resumen);
      if (t.roles.includes(rol)) {
        expect(res.status === 403 ? `${resumen} (rol permitido rechazado)` : resumen).toBe(resumen);
      } else {
        expect(resumen).toBe(`${rol} -> 403`);
      }
    }
  });
});

describe('Verificación pública con la dependencia eliminada', () => {
  test('la firma sigue siendo válida y muestra el nombre guardado del área', async () => {
    const dep = await DependenciaArea.create({ nombre_dependencia: 'Líder SIGA Permisos', activo: true });
    const usuario = await Usuario.findOne({ rol: 'ResponsableArea' });
    const contrato = await Contrato.create({ numero_contrato: 'CNT-PERM-001', nombre_contratista: 'Contratista Permisos', correo_contratista: 'c@x.co', dependencia: dep._id, estado: 'Finalizado' });
    const fecha = new Date();
    const hash = generarHashFirma({ contrato, bienes: [], area_id: dep._id, usuario_id: usuario._id, fecha_firma: fecha });
    await TrazabilidadFirma.create({ contrato_id: contrato._id, area_id: dep._id, usuario_id: usuario._id, estado: 'Aprobado', hash_verificacion: hash, fecha_firma: fecha, nombre_area: 'Líder SIGA Permisos' });

    await DependenciaArea.deleteOne({ _id: dep._id });

    const res = await request(app).get(`/api/firmas/verificar/${hash}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ valido: true, area: 'Líder SIGA Permisos' });
  });
});

describe('Responsable de Área sin dependencia', () => {
  test('sus listados explican que no tiene dependencia asignada', async () => {
    const hash = await bcrypt.hash(PASS, 8);
    const sinDep = await Usuario.create({ nombre_completo: 'Sin Dependencia', correo_institucional: 'sin.dep.permisos@institucion.edu.co', password_hash: hash, rol: 'ResponsableArea', password_changed_at: new Date(Date.now() - 60000) });
    const token = (await request(app).post('/api/auth/login').send({ correo_institucional: sinDep.correo_institucional, password: PASS })).body.token;
    for (const ruta of ['/api/contratos', '/api/firmas/pendientes', '/api/firmas/historial']) {
      const res = await request(app).get(ruta).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);
      expect(res.body.mensaje).toMatch(/no tiene ninguna dependencia asignada/i);
    }
  });
});
