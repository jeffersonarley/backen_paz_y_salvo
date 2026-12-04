const { dentroHorarioOficina, exigirHorarioOficina, validarFechasContrato, normalizarTelefono, esFinDeSemana, hoyColombia } = require('../src/utils/reglasContrato');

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

  test('reglas de inicio y terminación', () => {
    expect(() => validarFechasContrato({ fin: '2026-12-04' }, ahora)).not.toThrow();
    expect(() => validarFechasContrato({ fin: '2026-12-03' }, ahora)).toThrow(/pasado/);
    expect(() => validarFechasContrato({ fin: '2026-12-03', validarFinFutura: false }, ahora)).not.toThrow();
    expect(() => validarFechasContrato({ fin: '2026-12-05' }, ahora)).toThrow(/terminación no puede caer/);
    expect(() => validarFechasContrato({ inicio: '2026-01-04', fin: '2026-12-07' }, ahora)).toThrow(/inicio no puede caer/);
    expect(() => validarFechasContrato({ inicio: '2026-12-08', fin: '2026-12-07' }, ahora)).toThrow(/anterior/);
  });
});

describe('Teléfono de contacto', () => {
  test('mínimo 10 dígitos, solo números', () => {
    expect(normalizarTelefono('3001234567')).toBe('3001234567');
    expect(normalizarTelefono(' 300 123-4567 ')).toBe('3001234567');
    expect(normalizarTelefono('+573001234567')).toBe('+573001234567');
    expect(() => normalizarTelefono('300123456')).toThrow(/10 dígitos/);
    expect(() => normalizarTelefono('300abc4567')).toThrow();
    expect(() => normalizarTelefono('')).toThrow();
  });
});
