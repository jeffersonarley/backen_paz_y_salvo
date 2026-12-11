const { dentroHorarioOficina, exigirHorarioOficina, validarFechasContrato, rangoTerminacion, normalizarTelefono, esFinDeSemana, hoyColombia } = require('../src/utils/reglasContrato');

// Horas en UTC: Colombia = UTC-5
const enColombia = (fecha, hora, minuto = 0) => new Date(Date.UTC(...fecha, hora + 5, minuto));

describe('Horario de oficina (lunes a viernes, 8:00 a 18:00 hora Colombia)', () => {
  test('dentro y fuera del horario', () => {
    expect(dentroHorarioOficina(enColombia([2026, 11, 7], 8))).toBe(true);      // lunes 8:00
    expect(dentroHorarioOficina(enColombia([2026, 11, 7], 17, 59))).toBe(true); // lunes 17:59
    expect(dentroHorarioOficina(enColombia([2026, 11, 7], 7, 59))).toBe(false); // lunes 7:59
    expect(dentroHorarioOficina(enColombia([2026, 11, 7], 18))).toBe(false);    // lunes 18:00
    expect(dentroHorarioOficina(enColombia([2026, 11, 5], 10))).toBe(false);    // sábado
    expect(dentroHorarioOficina(enColombia([2026, 11, 6], 10))).toBe(false);    // domingo
    expect(dentroHorarioOficina(enColombia([2026, 11, 4], 20))).toBe(false);    // viernes 8 p. m. (sábado en UTC)
  });

  test('exigirHorarioOficina respeta HORARIO_OFICINA', () => {
    const noche = enColombia([2026, 11, 7], 22);
    process.env.HORARIO_OFICINA = 'on';
    expect(() => exigirHorarioOficina(noche)).toThrow(/horario de oficina/);
    process.env.HORARIO_OFICINA = 'off';
    expect(() => exigirHorarioOficina(noche)).not.toThrow();
    delete process.env.HORARIO_OFICINA;
  });
});

describe('Fechas del contrato', () => {
  const ahora = enColombia([2026, 11, 4], 10); // viernes 4 de diciembre de 2026

  test('hoy en Colombia y fines de semana', () => {
    expect(hoyColombia(enColombia([2026, 11, 4], 23))).toBe('2026-12-04'); // ya es el 5 en UTC
    expect(esFinDeSemana('2026-12-05')).toBe(true);
    expect(esFinDeSemana('2026-12-07')).toBe(false);
  });

  test('un día que no existe se rechaza en vez de correrse al mes siguiente', () => {
    expect(() => validarFechasContrato({ inicio: '2027-02-31', validarDuracion: false }, ahora)).toThrow('La fecha de inicio no es válida.');
    expect(() => validarFechasContrato({ fin: '2026-12-32' }, ahora)).toThrow('La fecha de terminación no es válida.');
    expect(() => validarFechasContrato({ fin: 'mañana' }, ahora)).toThrow('La fecha de terminación no es válida.');
    // Fechas guardadas (Date) y con hora siguen sirviendo
    expect(() => validarFechasContrato({ fin: new Date('2026-12-07T00:00:00Z') }, ahora)).not.toThrow();
    expect(() => validarFechasContrato({ fin: '2026-12-07T00:00:00.000Z' }, ahora)).not.toThrow();
    const { normalizarFechaContrato } = require('../src/utils/datosFormato');
    expect(() => normalizarFechaContrato('2026-02-30', '2026-12-04')).toThrow('La fecha del contrato no es válida.');
    expect(normalizarFechaContrato('2024-02-29', '2026-12-04')).toBe('2024-02-29');
  });

  test('reglas de inicio y terminación', () => {
    expect(() => validarFechasContrato({ fin: '2026-12-04' }, ahora)).not.toThrow();
    expect(() => validarFechasContrato({ fin: '2026-12-03' }, ahora)).toThrow(/pasado/);
    expect(() => validarFechasContrato({ fin: '2026-12-03', validarFinFutura: false }, ahora)).not.toThrow();
    expect(() => validarFechasContrato({ fin: '2026-12-05' }, ahora)).toThrow(/terminación no puede caer/);
    expect(() => validarFechasContrato({ inicio: '2026-01-04', fin: '2026-12-07' }, ahora)).toThrow(/inicio no puede caer/);
    expect(() => validarFechasContrato({ inicio: '2026-12-10', fin: '2026-12-09' }, ahora)).toThrow(/anterior/);
    expect(() => validarFechasContrato({ inicio: '2026-12-03', validarDuracion: false }, ahora)).toThrow(/inicio no puede ser un día pasado/);
    expect(() => validarFechasContrato({ inicio: '2026-12-03', validarInicioFutura: false, validarDuracion: false }, ahora)).not.toThrow();
    expect(() => validarFechasContrato({ inicio: '2026-12-04', validarDuracion: false }, ahora)).not.toThrow();
  });
});

describe('Teléfono de contacto', () => {
  test('exactamente 10 dígitos, solo números', () => {
    expect(normalizarTelefono('3001234567')).toBe('3001234567');
    expect(normalizarTelefono(' 300 123-4567 ')).toBe('3001234567');
    expect(normalizarTelefono('6077245000')).toBe('6077245000');
    expect(() => normalizarTelefono('300123456')).toThrow(/10 dígitos/);
    expect(() => normalizarTelefono('30012345678')).toThrow(/10 dígitos/);
    expect(() => normalizarTelefono('+573001234567')).toThrow(/indicativo/);
    expect(() => normalizarTelefono('300abc4567')).toThrow();
    expect(() => normalizarTelefono('')).toThrow();
  });
});

describe('Duración entre inicio y terminación (mínimo 15 días, máximo 1 mes)', () => {
  const ahora = new Date(Date.UTC(2026, 0, 1, 15));

  test('rango permitido para un inicio', () => {
    expect(rangoTerminacion('2026-12-01')).toEqual({ minimo: '2026-12-16', maximo: '2027-01-01' });
    // 31 de enero + 1 mes -> último día de febrero
    expect(rangoTerminacion('2026-01-30')).toEqual({ minimo: '2026-02-14', maximo: '2026-02-28' });
    expect(rangoTerminacion('2028-01-31').maximo).toBe('2028-02-29');
    expect(rangoTerminacion(null)).toBeNull();
  });

  test('límites exactos', () => {
    // Inicio martes 1 dic 2026: mínimo miércoles 16 dic, máximo viernes 1 ene 2027
    expect(() => validarFechasContrato({ inicio: '2026-12-01', fin: '2026-12-15' }, ahora)).toThrow(/mínimo 15 días/);
    expect(() => validarFechasContrato({ inicio: '2026-12-01', fin: '2026-12-16' }, ahora)).not.toThrow();
    // 1 ene es festivo: el máximo exacto se prueba con inicio viernes 4 dic -> lunes 4 ene
    expect(() => validarFechasContrato({ inicio: '2026-12-01', fin: '2027-01-01' }, ahora)).toThrow(/festivo/);
    expect(() => validarFechasContrato({ inicio: '2026-12-04', fin: '2027-01-04' }, ahora)).not.toThrow();
    expect(() => validarFechasContrato({ inicio: '2026-12-01', fin: '2027-01-04' }, ahora)).toThrow(/máximo 1 mes/);
  });

  test('los mensajes sugieren un día hábil en formato DD/MM/AAAA', () => {
    // Inicio 1 dic: el máximo exacto (1 ene) es festivo -> se sugiere el último hábil, 31/12/2026
    expect(() => validarFechasContrato({ inicio: '2026-12-01', fin: '2027-01-04' }, ahora)).toThrow('terminación hasta el 31/12/2026');
    // Inicio 5 ene 2026: el mínimo (20 ene) es hábil y se muestra tal cual
    expect(() => validarFechasContrato({ inicio: '2026-01-05', fin: '2026-01-09' }, ahora)).toThrow('terminación desde el 20/01/2026');
    // Ampliar el 10 dic 2026: el máximo (10 ene 2027) es domingo -> viernes 08/01/2027
    const { validarAmpliacionPlazo } = require('../src/utils/reglasContrato');
    expect(() => validarAmpliacionPlazo('2027-01-26', new Date(Date.UTC(2026, 11, 10, 15)))).toThrow('hasta el 08/01/2027');
  });

  test('se puede omitir al editar un borrador antiguo', () => {
    expect(() => validarFechasContrato({ inicio: '2026-12-01', fin: '2027-03-01', validarDuracion: false }, ahora)).not.toThrow();
  });
});
