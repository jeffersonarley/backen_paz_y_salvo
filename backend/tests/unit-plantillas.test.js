// Pruebas unitarias de las constantes del formato GCCON-F-088 y del servicio de plantillas.
process.env.JWT_SECRET = 'secreto_de_pruebas_unitarias_con_mas_de_32_caracteres';

jest.mock('../src/models/DependenciaArea');
jest.mock('../src/models/Usuario');
jest.mock('../src/models/TrazabilidadFirma');

const DependenciaArea = require('../src/models/DependenciaArea');
const Usuario = require('../src/models/Usuario');
const TrazabilidadFirma = require('../src/models/TrazabilidadFirma');
const { FILAS_GCCON, FILAS_VIGENTES, TEMPLATAS, normalizar } = require('../src/constants/plantillas');
const {
  obtenerDependenciasConResponsables,
  responsablesDeDependencia,
  construirFilas,
  esNombreDeFilaFija,
  obtenerPlantillaContrato,
} = require('../src/services/plantillaService');
const { cadenaConsulta } = require('./helpers/mocks');

describe('constants/plantillas', () => {
  // Orden del formato; 10 y 11 (Líder SIGA, Administración Educativa) ya no son dependencias del
  // Centro y la 15 (Apoyo a Novedades) ocupa el espacio "OTRO"
  const ORDEN_VIGENTE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 15, 12, 13, 14];

  test('FILAS_GCCON conserva las filas retiradas y FILAS_VIGENTES trae las del formato actual', () => {
    expect(FILAS_GCCON.map((f) => f.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 15, 12, 13, 14]);
    expect(new Set(FILAS_GCCON.map((f) => f.id)).size).toBe(FILAS_GCCON.length);
    expect(FILAS_GCCON.filter((f) => f.retirada).map((f) => f.id)).toEqual([10, 11]);
    expect(FILAS_VIGENTES.map((f) => f.id)).toEqual(ORDEN_VIGENTE);
  });

  test('las 11 dependencias del Centro tienen su fila (sin Almacén, que no firma, ni el supervisor)', () => {
    const firmantes = FILAS_VIGENTES.filter((f) => !f.sinFirma && f.id !== 14);
    expect(firmantes).toHaveLength(11);
    const dependenciasDelCentro = [
      'Administración de Documentos',
      'Apoyo Etapa Productiva',
      'Apoyo a Novedades',
      'Apoyo al Seguimiento de los Procesos Administrativos y Novedades',
      'Biblioteca',
      'Contabilidad',
      'Coordinación del Área/Grupo/Academica',
      'Entrega Carné / Secretaría General',
      'Gestión de TIC',
      'Servicios Generales, Adquisiciones',
      'Tesorería',
    ];
    const filasUsadas = dependenciasDelCentro.map((nombre) => {
      const coinciden = firmantes.filter((f) => f.alias.some((a) => normalizar(nombre).includes(normalizar(a))));
      // Cada dependencia cae en una sola fila
      expect([nombre, coinciden.length]).toEqual([nombre, 1]);
      return coinciden[0].id;
    });
    expect(new Set(filasUsadas).size).toBe(11);
  });

  test('cada fila tiene el texto oficial, el nombre corto y la lista de alias', () => {
    for (const fila of FILAS_GCCON) {
      expect(typeof fila.dependencia).toBe('string');
      expect(fila.dependencia.length).toBeGreaterThan(0);
      expect(typeof fila.dependenciaSimple).toBe('string');
      expect(Array.isArray(fila.alias)).toBe(true);
    }
  });

  test('la fila 8 corresponde a Coordinación Académica y la 14 al Supervisor', () => {
    const fila8 = FILAS_GCCON.find((f) => f.id === 8);
    expect(fila8.dependenciaSimple).toBe('Coordinación Académica');
    expect(fila8.alias).toContain('academica');

    const fila14 = FILAS_GCCON.find((f) => f.id === 14);
    expect(fila14.dependenciaSimple).toBe('Supervisor de Contrato');
    expect(fila14.alias).toHaveLength(0);
  });

  test('TEMPLATAS define las cuatro plantillas con sus filas aplicables', () => {
    expect(Object.keys(TEMPLATAS)).toEqual([
      'COMPLETA',
      'SERVICIOS_PROFESIONALES',
      'INSTRUCTORES',
      'PERSONALIZADA',
    ]);
    expect(TEMPLATAS.COMPLETA.filasAplica).toEqual(ORDEN_VIGENTE);
    expect(TEMPLATAS.INSTRUCTORES.filasAplica).toEqual([1, 3, 4, 8, 9, 13, 14]);
    expect(TEMPLATAS.SERVICIOS_PROFESIONALES.filasAplica).toEqual([1, 2, 3, 4, 6, 7, 14]);
    expect(TEMPLATAS.PERSONALIZADA.filasAplica).toBeNull();
    // El nombre cuenta las dependencias que firman (sin Almacén ni el supervisor)
    expect(TEMPLATAS.COMPLETA.nombre).toBe('Plantilla Completa Institucional (11 Dependencias)');
    expect(TEMPLATAS.SERVICIOS_PROFESIONALES.nombre).toMatch(/\(5 Dependencias\)$/);
    expect(TEMPLATAS.INSTRUCTORES.nombre).toMatch(/\(5 Dependencias\)$/);
    // Solo la Personalizada se edita
    expect(Object.values(TEMPLATAS).filter((t) => t.editable).map((t) => t.id)).toEqual(['PERSONALIZADA']);
    for (const plantilla of Object.values(TEMPLATAS).filter((t) => t.filasAplica)) {
      expect(plantilla.filasAplica.some((id) => [10, 11].includes(id))).toBe(false);
    }
    for (const plantilla of Object.values(TEMPLATAS)) {
      expect(plantilla.nombre.length).toBeGreaterThan(0);
      expect(plantilla.descripcion.length).toBeGreaterThan(0);
    }
  });

  test('normalizar quita tildes, pasa a minúsculas y elimina signos', () => {
    expect(normalizar('Coordinación Académica')).toBe('coordinacion academica');
    expect(normalizar('  ALMACÉN & INVENTARIOS  ')).toBe('almacen inventarios');
    expect(normalizar('TIC-2026')).toBe('tic 2026');
    expect(normalizar(null)).toBe('');
    expect(normalizar(undefined)).toBe('');
  });
});

describe('plantillaService.obtenerDependenciasConResponsables', () => {
  test('consulta las dependencias con sus responsables cargados y ordenadas', async () => {
    const dependencias = [{ _id: 'd1', nombre_dependencia: 'TIC' }];
    const sort = jest.fn(() => Promise.resolve(dependencias));
    const cadena = {};
    cadena.populate = jest.fn(() => cadena);
    cadena.sort = sort;
    DependenciaArea.find.mockReturnValue(cadena);

    const resultado = await obtenerDependenciasConResponsables();

    expect(DependenciaArea.find).toHaveBeenCalledTimes(1);
    expect(cadena.populate).toHaveBeenCalledWith('responsable_id', 'nombre_completo correo_institucional rol activo');
    expect(cadena.populate).toHaveBeenCalledWith('responsables_ids', 'nombre_completo correo_institucional rol activo');
    expect(sort).toHaveBeenCalledWith({ nombre_dependencia: 1 });
    expect(resultado).toBe(dependencias);
  });
});

describe('plantillaService.responsablesDeDependencia', () => {
  test('devuelve la lista de responsables sin duplicados, incluyendo el principal', () => {
    const dep = {
      responsables_ids: [
        { _id: 'u1', nombre_completo: 'Uno', correo_institucional: 'u1@x.co', rol: 'ResponsableArea' },
        { _id: 'u2', nombre_completo: 'Dos', correo_institucional: 'u2@x.co', rol: 'Supervisor' },
      ],
      responsable_id: { _id: 'u1', nombre_completo: 'Uno', correo_institucional: 'u1@x.co', rol: 'ResponsableArea' },
    };

    const resultado = responsablesDeDependencia(dep);

    expect(resultado).toHaveLength(2);
    expect(resultado[0]).toEqual({
      id: 'u1',
      nombre: 'Uno',
      correo: 'u1@x.co',
      rol: 'ResponsableArea',
    });
    expect(resultado.map((r) => r.id)).toEqual(['u1', 'u2']);
  });

  test('sin responsables devuelve una lista vacía', () => {
    expect(responsablesDeDependencia({})).toEqual([]);
    expect(responsablesDeDependencia({ responsables_ids: [], responsable_id: null })).toEqual([]);
  });
});

const ORDEN_VIGENTE_SERVICIO = [1, 2, 3, 4, 5, 6, 7, 8, 9, 15, 12, 13, 14];

describe('plantillaService.construirFilas', () => {
  const dependenciaTic = {
    _id: 'dep-tic',
    nombre_dependencia: 'Gestión Tecnológica (TIC)',
    responsables_ids: [
      { _id: 'u-tic', nombre_completo: 'Franklin', correo_institucional: 'tic@x.co', rol: 'ResponsableArea' },
    ],
    responsable_id: { _id: 'u-tic', nombre_completo: 'Franklin', correo_institucional: 'tic@x.co', rol: 'ResponsableArea' },
  };

  test('genera las filas vigentes del formato y marca N/A las que no tienen dependencia en la base', () => {
    const filas = construirFilas({ dependencias: [dependenciaTic] });

    expect(filas.map((f) => f.id_fila)).toEqual(ORDEN_VIGENTE_SERVICIO);
    const filaTic = filas.find((f) => f.id_fila === 1);
    expect(filaTic.aplica).toBe(true);
    expect(filaTic.marca).toBe('X');
    expect(filaTic.dependencia_id).toBe('dep-tic');
    expect(filaTic.dependencia_nombre).toBe('Gestión Tecnológica (TIC)');
    expect(filaTic.nombres).toEqual(['Franklin']);

    const filaSinDependencia = filas.find((f) => f.id_fila === 6);
    expect(filaSinDependencia.aplica).toBe(false);
    expect(filaSinDependencia.marca).toBe('N/A');
    expect(filaSinDependencia.dependencia_id).toBeNull();
  });

  // Dependencias del Centro tal como están registradas
  const dependenciasDelCentro = [
    ['dep-doc', 'Administración de Documentos', 2],
    ['dep-ep', 'Apoyo Etapa Productiva', 13],
    ['dep-nov', 'Apoyo a Novedades', 15],
    ['dep-seg', 'Apoyo al Seguimiento de los Procesos Administrativos y Novedades', 12],
    ['dep-bib', 'Biblioteca', 9],
    ['dep-cont', 'Contabilidad', 6],
    ['dep-coord', 'Coordinación del Área/Grupo/Academica', 8],
    ['dep-carne', 'Entrega Carné / Secretaría General', 3],
    ['dep-tic', 'Gestión de TIC', 1],
    ['dep-sg', 'Servicios Generales, Adquisiciones', 5],
    ['dep-tes', 'Tesorería', 7],
  ];
  const dependenciasReales = dependenciasDelCentro.map(([_id, nombre_dependencia]) => ({
    _id, nombre_dependencia, activo: true,
    responsables_ids: [{ _id: `u-${_id}`, nombre_completo: `Resp ${nombre_dependencia}`, rol: 'ResponsableArea' }],
  }));

  test('cada una de las 11 dependencias del Centro ocupa su fila y la Completa las pide todas', () => {
    const filas = construirFilas({ dependencias: dependenciasReales, tipoPlantilla: 'COMPLETA' });

    for (const [id, nombre, idFila] of dependenciasDelCentro) {
      expect(filas.find((f) => f.id_fila === idFila)).toMatchObject({ dependencia_id: id, dependencia_nombre: nombre, aplica: true });
    }
    // "Apoyo a Novedades" ya no le quita la fila 12 a "Apoyo al Seguimiento…"
    expect(filas.find((f) => f.id_fila === 15).dependenciaSimple).toBe('Apoyo a Novedades');
    expect(filas.filter((f) => f.aplica && !f.sin_firma && f.id_fila !== 14)).toHaveLength(11);
  });

  test('Servicios Profesionales e Instructores piden 5 dependencias cada una', () => {
    for (const [tipo, esperadas] of [
      ['SERVICIOS_PROFESIONALES', [1, 2, 3, 6, 7]],
      ['INSTRUCTORES', [1, 3, 8, 9, 13]],
    ]) {
      const filas = construirFilas({ dependencias: dependenciasReales, tipoPlantilla: tipo });
      const firman = filas.filter((f) => f.aplica && !f.sin_firma && f.id_fila !== 14).map((f) => f.id_fila);
      expect([tipo, firman]).toEqual([tipo, esperadas]);
    }
  });

  test('una fila guardada con una dependencia que ya no le corresponde se recalcula', () => {
    // Antes "Apoyo a Novedades" ocupaba la fila 12
    const filas = construirFilas({
      dependencias: dependenciasReales,
      tipoPlantilla: 'PERSONALIZADA',
      filasGuardadas: [{ id_fila: 12, dependencia_id: 'dep-nov', aplica: true, responsables: [], nombres: [] }],
    });
    expect(filas.find((f) => f.id_fila === 12).dependencia_id).toBe('dep-seg');
    expect(filas.find((f) => f.id_fila === 15).dependencia_id).toBe('dep-nov');

    // Una dependencia que no es de ninguna fila del formato sí se respeta (asignación manual)
    const manual = construirFilas({
      dependencias: [...dependenciasReales, { _id: 'dep-x', nombre_dependencia: 'Dependencia X PRUEBA', activo: true, responsables_ids: [] }],
      tipoPlantilla: 'PERSONALIZADA',
      filasGuardadas: [{ id_fila: 2, dependencia_id: 'dep-x', aplica: true, responsables: [], nombres: [] }],
    });
    expect(manual.find((f) => f.id_fila === 2).dependencia_id).toBe('dep-x');
  });

  test('con las firmas abiertas, una dependencia sin casillero queda en N/A', () => {
    const filas = construirFilas({
      dependencias: dependenciasReales,
      idsConCasillero: new Set(['dep-tic']),
      conFirmas: true,
    });
    expect(filas.find((f) => f.id_fila === 1).aplica).toBe(true);
    expect(filas.find((f) => f.id_fila === 15)).toMatchObject({ aplica: false, marca: 'N/A' });
    expect(filas.find((f) => f.id_fila === 4).aplica).toBe(true);
  });

  test('Almacén es una fila fija: aplica sin dependencia y nunca toma una ni sus responsables', () => {
    const almacen = {
      _id: 'dep-almacen',
      nombre_dependencia: 'Almacén e Inventarios',
      responsables_ids: [{ _id: 'u-alm', nombre_completo: 'Resp Almacén', rol: 'ResponsableArea' }],
    };
    for (const dependencias of [[], [almacen]]) {
      const fila = construirFilas({
        dependencias,
        filasGuardadas: [{ id_fila: 4, dependencia_id: 'dep-almacen', responsables: [almacen.responsables_ids[0]], nombres: ['Resp Almacén'], aplica: true }],
      }).find((f) => f.id_fila === 4);
      expect(fila).toMatchObject({ aplica: true, marca: 'X', dependencia_id: null, responsables: [], nombres: [], sin_firma: true });
    }
    expect(esNombreDeFilaFija('ALMACEN e inventarios')).toBe(true);
    expect(esNombreDeFilaFija('Tesorería')).toBe(false);
  });

  test('una dependencia desactivada no genera casillero ni aparece como firmante', () => {
    const filas = construirFilas({
      dependencias: [{ ...dependenciaTic, activo: false }],
    });

    const filaTic = filas.find((f) => f.id_fila === 1);
    expect(filaTic.aplica).toBe(false);
    expect(filaTic.marca).toBe('N/A');
    expect(filaTic.responsables).toEqual([]);
  });

  test('una dependencia desactivada que ya tiene casillero en la solicitud sigue en el formato', () => {
    const filas = construirFilas({
      dependencias: [{ ...dependenciaTic, activo: false }],
      idsConCasillero: new Set(['dep-tic']),
    });

    const filaTic = filas.find((f) => f.id_fila === 1);
    expect(filaTic).toMatchObject({ aplica: true, marca: 'X', dependencia_id: 'dep-tic' });
    expect(filaTic.nombres).toEqual(['Franklin']);
  });

  test('en solicitudes nuevas (soloActivos) no figuran responsables, supervisor ni apoyo inactivos', () => {
    const dependencia = {
      ...dependenciaTic,
      responsables_ids: [
        { _id: 'u-tic', nombre_completo: 'Franklin', rol: 'ResponsableArea', activo: false },
        { _id: 'u-tic2', nombre_completo: 'Diana', rol: 'ResponsableArea', activo: true },
      ],
      responsable_id: null,
    };
    const supervisor = { _id: 'sup', nombre_completo: 'Carlos', rol: 'Supervisor', activo: false };
    const apoyo = { _id: 'apo', nombre_completo: 'Nelson', rol: 'ResponsableArea', activo: true };

    const nuevas = construirFilas({ dependencias: [dependencia], supervisor, apoyoSupervision: apoyo, soloActivos: true });
    expect(nuevas.find((f) => f.id_fila === 1).nombres).toEqual(['Diana']);
    expect(nuevas.find((f) => f.id_fila === 14).nombres).toEqual(['Nelson']);

    // Con las firmas abiertas se conservan todos (el formato queda fijo)
    const abiertas = construirFilas({ dependencias: [dependencia], supervisor, apoyoSupervision: apoyo });
    expect(abiertas.find((f) => f.id_fila === 1).nombres).toEqual(['Franklin', 'Diana']);
    expect(abiertas.find((f) => f.id_fila === 14).nombres).toEqual(['Carlos', 'Nelson']);
  });

  test('la fila 14 la firma el supervisor y su apoyo de supervisión', () => {
    const filas = construirFilas({
      dependencias: [],
      supervisor: { _id: 'sup', nombre_completo: 'Carlos', correo_institucional: 'c@x.co', rol: 'Supervisor' },
      apoyoSupervision: { _id: 'apo', nombre_completo: 'Nelson', correo_institucional: 'n@x.co', rol: 'ResponsableArea' },
    });

    const fila14 = filas.find((f) => f.id_fila === 14);
    expect(fila14.aplica).toBe(true);
    expect(fila14.nombres).toEqual(['Carlos', 'Nelson']);
    expect(fila14.responsables.map((r) => r.id)).toEqual(['sup', 'apo']);
  });

  test('respeta la plantilla seleccionada (INSTRUCTORES deja la fila 6 en N/A)', () => {
    const filas = construirFilas({
      dependencias: [
        dependenciaTic,
        { _id: 'dep-acad', nombre_dependencia: 'Coordinación Académica y Formación', responsables_ids: [], responsable_id: null },
      ],
      tipoPlantilla: 'INSTRUCTORES',
    });

    expect(filas.find((f) => f.id_fila === 1).aplica).toBe(true);
    expect(filas.find((f) => f.id_fila === 8).aplica).toBe(true);
    expect(filas.find((f) => f.id_fila === 6).aplica).toBe(false);
  });

  test('una plantilla desconocida cae en COMPLETA', () => {
    const filas = construirFilas({ dependencias: [dependenciaTic], tipoPlantilla: 'NO_EXISTE' });
    expect(filas.find((f) => f.id_fila === 1).aplica).toBe(true);
  });

  test('las filas guardadas por el coordinator prevailecen sobre la plantilla', () => {
    const filas = construirFilas({
      dependencias: [dependenciaTic],
      tipoPlantilla: 'INSTRUCTORES',
      filasGuardadas: [
        { id_fila: 1, aplica: false, responsables: [], nombres: [] },
        {
          id_fila: 4,
          dependecia_id: null,
          dependencia_id: null,
          aplica: true,
          responsables: [{ _id: 'u-alm', nombre_completo: 'Martha', correo_institucional: 'a@x.co', rol: 'ResponsableArea' }],
        },
      ],
    });

    expect(filas.find((f) => f.id_fila === 1).aplica).toBe(false);
    // Almacén es una fila fija del formato: aplica aunque no haya dependencia en la base
    expect(filas.find((f) => f.id_fila === 4).aplica).toBe(true);
  });

  test('los firmantes guardados reemplazan a los responsables de la dependencia', () => {
    const filas = construirFilas({
      dependencias: [dependenciaTic],
      filasGuardadas: [
        {
          id_fila: 1,
          dependencia_id: 'dep-tic',
          aplica: true,
          responsables: [{ _id: 'u-otro', nombre_completo: 'Otro', correo_institucional: 'o@x.co', rol: 'Supervisor' }],
          nombres: ['Otro'],
        },
      ],
    });

    const filaTic = filas.find((f) => f.id_fila === 1);
    expect(filaTic.nombres).toEqual(['Otro']);
    expect(filaTic.responsables[0].id).toBe('u-otro');
  });
});

describe('plantillaService.obtenerPlantillaContrato', () => {
  test('devuelve el tipo de plantilla y las filas construidas', async () => {
    DependenciaArea.find.mockReturnValue(cadenaConsulta([]));
    Usuario.findById.mockResolvedValue(null);

    const contrato = {
      _id: 'c1',
      plantilla_tipo: 'INSTRUCTORES',
      supervisor: null,
      plantilla_firmantes: [],
    };

    const resultado = await obtenerPlantillaContrato(contrato);

    expect(resultado.tipo).toBe('INSTRUCTORES');
    expect(resultado.filas.map((f) => f.id_fila)).toEqual(ORDEN_VIGENTE_SERVICIO);
  });

  test('con las firmas abiertas, una dependencia desactivada después sigue en el formato', async () => {
    DependenciaArea.find.mockReturnValue(cadenaConsulta([
      {
        _id: 'dep-bib',
        nombre_dependencia: 'Biblioteca',
        activo: false,
        responsables_ids: [{ _id: 'u-bib', nombre_completo: 'Andrea', rol: 'ResponsableArea', activo: true }],
      },
    ]));
    Usuario.findById.mockResolvedValue(null);
    TrazabilidadFirma.find.mockReturnValue({ select: jest.fn().mockResolvedValue([{ area_id: 'dep-bib' }]) });

    const enFirmas = await obtenerPlantillaContrato({ _id: 'c1', estado: 'Finalizado', plantilla_firmantes: [] });
    expect(TrazabilidadFirma.find).toHaveBeenCalledWith({ contrato_id: 'c1', estado: { $ne: 'Cancelado' } });
    expect(enFirmas.filas.find((f) => f.id_fila === 9)).toMatchObject({ aplica: true, nombres: ['Andrea'] });

    // En Borrador no se consultan casillas: la dependencia inactiva no aplica
    TrazabilidadFirma.find.mockClear();
    const borrador = await obtenerPlantillaContrato({ _id: 'c2', estado: 'Borrador', plantilla_firmantes: [] });
    expect(TrazabilidadFirma.find).not.toHaveBeenCalled();
    expect(borrador.filas.find((f) => f.id_fila === 9).aplica).toBe(false);
  });

  test('una dependencia eliminada sigue en su fila si la solicitud ya tiene su casilla', async () => {
    DependenciaArea.find.mockReturnValue(cadenaConsulta([]));
    Usuario.findById.mockResolvedValue(null);
    TrazabilidadFirma.find.mockReturnValue({ select: jest.fn().mockResolvedValue([
      { area_id: 'dep-siga', nombre_area: 'Líder SIGA', usuario_id: 'u-siga', nombre_firmante: 'Zaida PRUEBA' },
    ]) });

    const enFirmas = await obtenerPlantillaContrato({ _id: 'c1', estado: 'Finalizado', plantilla_firmantes: [] });
    expect(enFirmas.filas.find((f) => f.id_fila === 10)).toMatchObject({
      aplica: true, dependencia_id: 'dep-siga', dependencia_nombre: 'Líder SIGA', nombres: ['Zaida PRUEBA'],
    });

    // Una solicitud nueva ya no la tiene: la fila retirada no aparece
    const borrador = await obtenerPlantillaContrato({ _id: 'c2', estado: 'Borrador', plantilla_firmantes: [] });
    expect(borrador.filas.find((f) => f.id_fila === 10)).toBeUndefined();
  });

  test('las predefinidas no usan las filas guardadas; la Personalizada sí', async () => {
    DependenciaArea.find.mockReturnValue(cadenaConsulta([
      { _id: 'dep-tic', nombre_dependencia: 'Gestión de TIC', activo: true, responsables_ids: [{ _id: 'u-tic', nombre_completo: 'Franklin', rol: 'ResponsableArea' }] },
    ]));
    Usuario.findById.mockResolvedValue(null);
    const guardadas = [{ id_fila: 1, dependencia_id: 'dep-tic', aplica: false, responsables: [], nombres: [] }];
    const contrato = (tipo) => ({ _id: 'c1', estado: 'EnProceso', plantilla_tipo: tipo, plantilla_firmantes: guardadas, populate: jest.fn() });

    const completa = await obtenerPlantillaContrato(contrato('COMPLETA'));
    expect(completa.filas.find((f) => f.id_fila === 1)).toMatchObject({ aplica: true, nombres: ['Franklin'] });

    const personalizada = await obtenerPlantillaContrato(contrato('PERSONALIZADA'));
    expect(personalizada.filas.find((f) => f.id_fila === 1).aplica).toBe(false);
  });

  test('tipo en las opciones arma la vista previa de otra plantilla sin cambiar el contrato', async () => {
    DependenciaArea.find.mockReturnValue(cadenaConsulta([
      { _id: 'dep-cont', nombre_dependencia: 'Contabilidad', activo: true, responsables_ids: [] },
    ]));
    Usuario.findById.mockResolvedValue(null);
    const contrato = { _id: 'c1', estado: 'EnProceso', plantilla_tipo: 'COMPLETA', plantilla_firmantes: [] };

    const vista = await obtenerPlantillaContrato(contrato, { tipo: 'INSTRUCTORES' });
    expect(vista.tipo).toBe('INSTRUCTORES');
    expect(vista.filas.find((f) => f.id_fila === 6).aplica).toBe(false);
    expect(contrato.plantilla_tipo).toBe('COMPLETA');

    // Un tipo desconocido se ignora
    expect((await obtenerPlantillaContrato(contrato, { tipo: 'NO_EXISTE' })).tipo).toBe('COMPLETA');
  });

  test('carga el supervisor y su apoyo para la fila 14', async () => {
    DependenciaArea.find.mockReturnValue(cadenaConsulta([]));
    Usuario.findById
      .mockResolvedValueOnce({ _id: 'sup', nombre_completo: 'Carlos', rol: 'Supervisor', apoyo_supervision_id: 'apo' })
      .mockResolvedValueOnce({ _id: 'apo', nombre_completo: 'Nelson', rol: 'ResponsableArea' });

    const contrato = { _id: 'c1', supervisor: 'sup', plantilla_firmantes: [] };
    const resultado = await obtenerPlantillaContrato(contrato);

    expect(Usuario.findById).toHaveBeenCalledWith('sup');
    expect(Usuario.findById).toHaveBeenCalledWith('apo');
    expect(resultado.filas.find((f) => f.id_fila === 14).nombres).toEqual(['Carlos', 'Nelson']);
  });

  test('usa el tipo predeterminado cuando el contrato no tiene plantilla', async () => {
    DependenciaArea.find.mockReturnValue(cadenaConsulta([]));
    Usuario.findById.mockResolvedValue(null);

    const resultado = await obtenerPlantillaContrato(
      { _id: 'c1', plantilla_firmantes: [] },
      { tipoPredeterminado: 'INSTRUCTORES' }
    );

    expect(resultado.tipo).toBe('INSTRUCTORES');
  });
});
