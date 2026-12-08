const { festivosColombia, esFestivo, esDiaHabil, siguienteDiaHabil } = require('../src/utils/festivos');

describe('Festivos de Colombia', () => {
  test('2026 coincide con el calendario oficial (18 festivos)', () => {
    expect([...festivosColombia(2026)].sort()).toEqual([
      '2026-01-01', '2026-01-12', '2026-03-23', '2026-04-02', '2026-04-03', '2026-05-01',
      '2026-05-18', '2026-06-08', '2026-06-15', '2026-06-29', '2026-07-20', '2026-08-07',
      '2026-08-17', '2026-10-12', '2026-11-02', '2026-11-16', '2026-12-08', '2026-12-25'
    ]);
  });

  test('2027: Semana Santa y festivos trasladados al lunes', () => {
    expect(esFestivo('2027-03-25')).toBe(true); // Jueves Santo
    expect(esFestivo('2027-03-26')).toBe(true); // Viernes Santo
    expect(esFestivo('2027-01-11')).toBe(true); // Reyes, trasladado al lunes
    expect(esFestivo('2027-01-06')).toBe(false);
  });

  test('día hábil: lunes a viernes no festivo', () => {
    expect(esDiaHabil('2026-12-07')).toBe(true); // lunes
    expect(esDiaHabil('2026-12-08')).toBe(false); // Inmaculada Concepción
    expect(esDiaHabil('2026-12-12')).toBe(false); // sábado
    expect(siguienteDiaHabil('2026-12-24')).toBe('2026-12-24');
    expect(siguienteDiaHabil('2026-12-25')).toBe('2026-12-28');
  });
});
