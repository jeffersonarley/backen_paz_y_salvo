// Pruebas unitarias de controllers/plantillaController.js
process.env.JWT_SECRET = 'secreto_de_pruebas_unitarias_con_mas_de_32_caracteres';

jest.mock('../src/models/Contrato');
jest.mock('../src/models/DependenciaArea');
jest.mock('../src/models/Usuario');
jest.mock('../src/models/TrazabilidadFirma');
jest.mock('../src/services/auditoriaService', () => ({ registrar: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/services/plantillaService', () => {
  const { TEMPLATAS } = require('../src/constants/plantillas');
  return {
    TEMPLATAS,
    construirFilas: jest.fn(),
    obtenerDependenciasConResponsables: jest.fn(),
    obtenerPlantillaContrato: jest.fn(),
  };
});

const Contrato = require('../src/models/Contrato');
const DependenciaArea = require('../src/models/DependenciaArea');
const Usuario = require('../src/models/Usuario');
const TrazabilidadFirma = require('../src/models/TrazabilidadFirma');
const { registrar } = require('../src/services/auditoriaService');
const servicio = require('../src/services/plantillaService');
const controlador = require('../src/controllers/plantillaController');
const { ejecutar, ejecutarEsperandoError, usuarioSimulado, cadenaConsulta } = require('./helpers/mocks');

const ID_USUARIO = '507f1f77bcf86cd799439011';
const ID_RESPONSABLE = '507f1f77bcf86cd799439022';
const ID_CONTRATO = '507f1f77bcf86cd799439033';

const reqDe = (usuario = { id: ID_USUARIO, rol: 'Supervisor' }, body = {}, params = {}) => ({
  usuario,
  body,
  params,
  query: {},
});

beforeEach(() => {
  jest.clearAllMocks();
  servicio.construirFilas.mockReturnValue([{ id_fila: 1, aplica: true }]);
  servicio.obtenerDependenciasConResponsables.mockResolvedValue([]);
  servicio.obtenerPlantillaContrato.mockResolvedValue({ tipo: 'COMPLETA', filas: [] });
});

describe('plantillaController.obtenerFilasDisponibles', () => {
  test('devuelve las plantillas, las filas y las dependencias', async () => {
    servicio.obtenerDependenciasConResponsables.mockResolvedValue([
      {
        _id: 'dep-1',
        nombre_dependencia: 'Gestión Tecnológica (TIC)',
        activo: true,
        responsables_ids: [{ _id: ID_RESPONSABLE, nombre_completo: 'Franklin', correo_institucional: 'tic@x.co', rol: 'ResponsableArea' }],
      },
    ]);

    const { res } = await ejecutar(controlador.obtenerFilasDisponibles, reqDe());

    expect(res.statusCode).toBe(200);
    expect(res.cuerpo.plantillas).toHaveLength(4);
    expect(res.cuerpo.plantillas.filter((p) => p.editable).map((p) => p.id)).toEqual(['PERSONALIZADA']);
    expect(res.cuerpo.filas).toEqual([{ id_fila: 1, aplica: true }]);
    expect(res.cuerpo.dependencias[0]).toEqual(
      expect.objectContaining({
        id: 'dep-1',
        nombre: 'Gestión Tecnológica (TIC)',
        activo: true,
        responsables: [
          expect.objectContaining({ id: ID_RESPONSABLE, nombre: 'Franklin' }),
        ],
      })
    );
  });

  test('para el Supervisor carga su apoyo de supervisión', async () => {
    Usuario.findById
      .mockResolvedValueOnce(usuarioSimulado({ _id: ID_USUARIO, rol: 'Supervisor', apoyo_supervision_id: 'apo-1' }))
      .mockResolvedValueOnce(usuarioSimulado({ _id: 'apo-1', nombre_completo: 'Nelson' }));

    await ejecutar(controlador.obtenerFilasDisponibles, reqDe());

    expect(Usuario.findById).toHaveBeenCalledWith('apo-1');
    expect(servicio.construirFilas).toHaveBeenCalledWith(
      expect.objectContaining({ supervisor: expect.objectContaining({ _id: ID_USUARIO }), apoyoSupervision: expect.objectContaining({ _id: 'apo-1' }) })
    );
  });

  test('para el Administrador no busca supervisor ni apoyo', async () => {
    await ejecutar(controlador.obtenerFilasDisponibles, reqDe({ id: 'admin-1', rol: 'Administrador' }));

    expect(Usuario.findById).not.toHaveBeenCalled();
  });
});

describe('plantillaController.obtenerPlantilla', () => {
  test('devuelve 404 si el contrato no existe', async () => {
    Contrato.findById.mockResolvedValue(null);

    const error = await ejecutarEsperandoError(
      controlador.obtenerPlantilla,
      reqDe(undefined, {}, { id: ID_CONTRATO })
    );

    expect(error.statusCode).toBe(404);
    expect(error.message).toMatch(/no encontrado/i);
  });

  test('el contratista no puede ver la plantilla de otro contrato', async () => {
    Contrato.findById.mockResolvedValue({ _id: ID_CONTRATO, usuario: 'otro-1' });

    const error = await ejecutarEsperandoError(
      controlador.obtenerPlantilla,
      reqDe({ id: 'contratista-1', rol: 'Contratista' }, {}, { id: ID_CONTRATO })
    );

    expect(error.statusCode).toBe(403);
    expect(error.message).toMatch(/no le pertenece/i);
  });

  test('el Supervisor no puede ver la plantilla de un contrato que no supervisa (sin casillero en él)', async () => {
    Contrato.findById.mockResolvedValue({ _id: ID_CONTRATO, supervisor: 'otro-sup' });
    DependenciaArea.find.mockReturnValue({ select: jest.fn().mockResolvedValue([]) });
    TrazabilidadFirma.exists.mockResolvedValue(null);

    const error = await ejecutarEsperandoError(
      controlador.obtenerPlantilla,
      reqDe(undefined, {}, { id: ID_CONTRATO })
    );

    expect(error.statusCode).toBe(403);
  });

  test('un responsable sin casillero en el contrato no puede consultar la plantilla (403)', async () => {
    Contrato.findById.mockResolvedValue({ _id: ID_CONTRATO });
    DependenciaArea.find.mockReturnValue({ select: jest.fn().mockResolvedValue([]) });
    TrazabilidadFirma.exists.mockResolvedValue(null);

    const error = await ejecutarEsperandoError(
      controlador.obtenerPlantilla,
      reqDe({ id: 'resp-1', rol: 'ResponsableArea' }, {}, { id: ID_CONTRATO })
    );

    expect(error.statusCode).toBe(403);
  });

  test('un rol desconocido no puede consultar la plantilla (403)', async () => {
    Contrato.findById.mockResolvedValue({ _id: ID_CONTRATO });

    const error = await ejecutarEsperandoError(
      controlador.obtenerPlantilla,
      reqDe({ id: 'x-1', rol: 'Invitado' }, {}, { id: ID_CONTRATO })
    );

    expect(error.statusCode).toBe(403);
  });

  test('el contratista propietario recibe la plantilla del contrato', async () => {
    Contrato.findById.mockResolvedValue({ _id: ID_CONTRATO, usuario: 'contratista-1' });
    servicio.obtenerPlantillaContrato.mockResolvedValue({ tipo: 'INSTRUCTORES', filas: [{ id_fila: 1 }] });

    const { res } = await ejecutar(
      controlador.obtenerPlantilla,
      reqDe({ id: 'contratista-1', rol: 'Contratista' }, {}, { id: ID_CONTRATO })
    );

    expect(res.statusCode).toBe(200);
    expect(res.cuerpo.tipo).toBe('INSTRUCTORES');
  });

  test('?tipo= arma la vista previa de otra plantilla y rechaza una desconocida', async () => {
    Contrato.findById.mockResolvedValue({ _id: ID_CONTRATO, usuario: 'contratista-1' });
    const contratista = { id: 'contratista-1', rol: 'Contratista' };

    await ejecutar(controlador.obtenerPlantilla, { ...reqDe(contratista, {}, { id: ID_CONTRATO }), query: { tipo: 'instructores' } });
    expect(servicio.obtenerPlantillaContrato).toHaveBeenCalledWith(expect.anything(), { tipo: 'INSTRUCTORES' });

    const error = await ejecutarEsperandoError(
      controlador.obtenerPlantilla,
      { ...reqDe(contratista, {}, { id: ID_CONTRATO }), query: { tipo: 'OTRA' } }
    );
    expect(error.statusCode).toBe(400);
  });
});

describe('plantillaController.actualizarPlantilla', () => {
  test('rechaza a un contratista', async () => {
    Contrato.findById.mockResolvedValue({ _id: ID_CONTRATO, usuario: 'contratista-1' });

    const error = await ejecutarEsperandoError(
      controlador.actualizarPlantilla,
      reqDe({ id: 'contratista-1', rol: 'Contratista' }, {}, { id: ID_CONTRATO })
    );

    expect(error.statusCode).toBe(403);
  });

  test.each([
    ['Borrador', /en manos del contratista/i],
    ['Rechazado', /en manos del contratista/i],
    ['Pendiente de Firmas', /devuelva la solicitud/i],
    ['Finalizado', /trámite ya avanzó/i],
  ])('no permite cambiar la plantilla en %s (409)', async (estado, motivo) => {
    const contrato = { _id: ID_CONTRATO, estado, supervisor: ID_USUARIO, save: jest.fn() };
    Contrato.findById.mockResolvedValue(contrato);

    const error = await ejecutarEsperandoError(
      controlador.actualizarPlantilla,
      reqDe(undefined, { plantilla_tipo: 'COMPLETA' }, { id: ID_CONTRATO })
    );

    expect(error.statusCode).toBe(409);
    expect(error.message).toMatch(/solo se puede cambiar mientras la solicitud está en revisión del supervisor/);
    expect(error.message).toMatch(motivo);
    expect(contrato.save).not.toHaveBeenCalled();
  });

  test('rechaza una plantilla inexistente', async () => {
    Contrato.findById.mockResolvedValue({ _id: ID_CONTRATO, estado: 'EnProceso', supervisor: ID_USUARIO });

    const error = await ejecutarEsperandoError(
      controlador.actualizarPlantilla,
      reqDe(undefined, { plantilla_tipo: 'INVENTADA' }, { id: ID_CONTRATO })
    );

    expect(error.statusCode).toBe(400);
    expect(error.message).toMatch(/plantilla indicada no existe/i);
  });

  test.each([
    [{ rol: 'Contratista', nombre_completo: 'Laura PRUEBA' }, /Laura PRUEBA no puede firmar en la plantilla: su rol es Contratista/],
    [{ rol: 'Administrador', nombre_completo: 'Admin PRUEBA' }, /su rol es Administrador/],
    [{ rol: 'ResponsableArea', activo: false, nombre_completo: 'Inactivo PRUEBA' }, /su cuenta está desactivada/],
  ])('no acepta como firmante a quien no puede firmar (%o)', async (datos, mensaje) => {
    const contrato = { _id: ID_CONTRATO, estado: 'EnProceso', supervisor: ID_USUARIO, plantilla_tipo: 'PERSONALIZADA', save: jest.fn() };
    Contrato.findById.mockResolvedValue(contrato);
    Usuario.find.mockResolvedValue([usuarioSimulado({ _id: ID_RESPONSABLE, ...datos })]);

    const error = await ejecutarEsperandoError(
      controlador.actualizarPlantilla,
      reqDe(undefined, { plantilla_tipo: 'PERSONALIZADA', filas: [{ id_fila: 1, responsables: [ID_RESPONSABLE] }] }, { id: ID_CONTRATO })
    );

    expect(error.statusCode).toBe(400);
    expect(error.message).toMatch(mensaje);
    expect(contrato.save).not.toHaveBeenCalled();
  });

  test('normaliza y guarda la plantilla con sus firmantes', async () => {
    const contrato = { _id: ID_CONTRATO, estado: 'EnProceso', supervisor: ID_USUARIO, plantilla_tipo: 'COMPLETA', save: jest.fn().mockResolvedValue(undefined) };
    Contrato.findById.mockResolvedValue(contrato);
    Usuario.find.mockResolvedValue([usuarioSimulado({ _id: ID_RESPONSABLE, nombre_completo: 'Franklin' })]);

    const { res } = await ejecutar(
      controlador.actualizarPlantilla,
      reqDe(
        undefined,
        {
          plantilla_tipo: '  personalizada ',
          filas: [
            { id_fila: 1, dependencia_id: '507f1f77bcf86cd799439093', responsables: [ID_RESPONSABLE], aplica: true },
            // Fila retirada del formato (Líder SIGA): puede venir de una plantilla guardada antes; no se guarda
            { id_fila: 10, responsables: [] },
          ],
        },
        { id: ID_CONTRATO }
      )
    );

    expect(res.statusCode).toBe(200);
    expect(contrato.plantilla_tipo).toBe('PERSONALIZADA');
    expect(contrato.plantilla_firmantes).toHaveLength(1);
    expect(contrato.plantilla_firmantes[0]).toEqual(
      expect.objectContaining({
        id_fila: 1,
        responsables: [ID_RESPONSABLE],
        nombres: ['Franklin'],
        aplica: true,
        marca: 'X',
      })
    );
    expect(contrato.save).toHaveBeenCalled();
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'ACTUALIZAR_PLANTILLA_CONTRATO' })
    );
  });

  test('rechaza los identificadores de firmante que no son válidos (antes se descartaban)', async () => {
    const contrato = { _id: ID_CONTRATO, estado: 'EnProceso', supervisor: ID_USUARIO, plantilla_tipo: 'PERSONALIZADA', save: jest.fn().mockResolvedValue(undefined) };
    Contrato.findById.mockResolvedValue(contrato);
    Usuario.find.mockResolvedValue([]);

    const error = await ejecutarEsperandoError(
      controlador.actualizarPlantilla,
      reqDe(undefined, { filas: [{ id_fila: 1, responsables: ['no-valido'] }] }, { id: ID_CONTRATO })
    );

    expect(error.statusCode).toBe(400);
    expect(Usuario.find).not.toHaveBeenCalled();
    expect(contrato.save).not.toHaveBeenCalled();
  });

  test.each([
    ['COMPLETA', 'COMPLETA'],
    ['INSTRUCTORES', 'PERSONALIZADA'],
    [undefined, 'SERVICIOS_PROFESIONALES'],
  ])('una plantilla predefinida no acepta filas (400): %s sobre %s', async (tipo, guardado) => {
    const contrato = { _id: ID_CONTRATO, estado: 'EnProceso', supervisor: ID_USUARIO, plantilla_tipo: guardado, save: jest.fn() };
    Contrato.findById.mockResolvedValue(contrato);

    const error = await ejecutarEsperandoError(
      controlador.actualizarPlantilla,
      reqDe(undefined, { plantilla_tipo: tipo, filas: [{ id_fila: 1, aplica: false, responsables: [] }] }, { id: ID_CONTRATO })
    );

    expect(error.statusCode).toBe(400);
    expect(error.message).toMatch(/no se edita/);
    expect(error.message).toMatch(/Plantilla Personalizada/);
    expect(contrato.save).not.toHaveBeenCalled();
  });

  test('al pasar a una predefinida se descartan los ajustes de la Personalizada', async () => {
    const contrato = {
      _id: ID_CONTRATO, estado: 'EnProceso', supervisor: ID_USUARIO, plantilla_tipo: 'PERSONALIZADA',
      plantilla_firmantes: [{ id_fila: 1, aplica: false }], save: jest.fn().mockResolvedValue(undefined),
    };
    Contrato.findById.mockResolvedValue(contrato);

    const { res } = await ejecutar(
      controlador.actualizarPlantilla,
      reqDe(undefined, { plantilla_tipo: 'COMPLETA' }, { id: ID_CONTRATO })
    );

    expect(res.statusCode).toBe(200);
    expect(contrato.plantilla_tipo).toBe('COMPLETA');
    expect(contrato.plantilla_firmantes).toEqual([]);
    expect(contrato.save).toHaveBeenCalled();
  });
});

describe('plantillaController.actualizarPlantillaPredeterminada', () => {
  test('devuelve 404 si el usuario no existe', async () => {
    Usuario.findById.mockResolvedValue(null);

    const error = await ejecutarEsperandoError(
      controlador.actualizarPlantillaPredeterminada,
      reqDe(undefined, { plantilla_tipo: 'INSTRUCTORES' })
    );

    expect(error.statusCode).toBe(404);
  });

  test('rechaza una plantilla inexistente', async () => {
    Usuario.findById.mockResolvedValue(usuarioSimulado());

    const error = await ejecutarEsperandoError(
      controlador.actualizarPlantillaPredeterminada,
      reqDe(undefined, { plantilla_tipo: 'OTRA' })
    );

    expect(error.statusCode).toBe(400);
  });

  test('guarda la plantilla predeterminada del coordinador', async () => {
    const usuario = usuarioSimulado({ _id: ID_USUARIO, rol: 'Supervisor' });
    Usuario.findById.mockResolvedValue(usuario);

    const { res } = await ejecutar(
      controlador.actualizarPlantillaPredeterminada,
      reqDe(undefined, { plantilla_tipo: 'instructores' })
    );

    expect(res.statusCode).toBe(200);
    expect(usuario.plantilla_predeterminada).toBe('INSTRUCTORES');
    expect(usuario.save).toHaveBeenCalled();
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'ACTUALIZAR_PLANTILLA_PREDETERMINADA' })
    );
  });
});

describe('plantillaController.listarDependenciasConResponsables', () => {
  test('mapea las dependencias con su responsable principal y la lista de responsables', async () => {
    const dependencias = [
      {
        _id: 'dep-1',
        nombre_dependencia: 'TIC',
        activo: true,
        responsable_id: { _id: ID_RESPONSABLE, nombre_completo: 'Franklin', correo_institucional: 'tic@x.co', rol: 'ResponsableArea' },
        responsables_ids: [
          { _id: ID_RESPONSABLE, nombre_completo: 'Franklin', correo_institucional: 'tic@x.co', rol: 'ResponsableArea' },
          { _id: 'otro', nombre_completo: 'Martha', correo_institucional: 'alm@x.co', rol: 'ResponsableArea' },
        ],
      },
    ];
    const cadena = { populate: jest.fn(() => cadena), sort: jest.fn(() => Promise.resolve(dependencias)) };
    DependenciaArea.find.mockReturnValue(cadena);

    const { res } = await ejecutar(controlador.listarDependenciasConResponsables, reqDe());

    expect(res.statusCode).toBe(200);
    expect(res.cuerpo[0].responsable.nombre).toBe('Franklin');
    expect(res.cuerpo[0].responsables).toHaveLength(2);
  });
});
