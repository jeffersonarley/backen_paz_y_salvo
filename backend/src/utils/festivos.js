// Festivos de Colombia (Ley 51 de 1983, "Ley Emiliani"). Se calculan para cualquier año:
//  - fijos: 1 ene, 1 may, 20 jul, 7 ago, 8 dic, 25 dic
//  - trasladables al lunes siguiente: 6 ene, 19 mar, 29 jun, 15 ago, 12 oct, 1 nov, 11 nov
//  - según la Pascua: Jueves y Viernes Santo; Ascensión (+43), Corpus Christi (+64) y
//    Sagrado Corazón (+71), estos tres en lunes
// Las fechas se manejan como texto 'YYYY-MM-DD'.

const aTexto = (d) => d.toISOString().slice(0, 10);
const fecha = (anio, mes, dia) => new Date(Date.UTC(anio, mes - 1, dia, 12));
const sumar = (d, dias) => new Date(d.getTime() + dias * 86400000);
const alLunes = (d) => {
    const dia = d.getUTCDay();
    return dia === 1 ? d : sumar(d, (8 - dia) % 7);
};

// Domingo de Pascua (algoritmo de Meeus/Jones/Butcher)
function domingoDePascua(anio) {
    const a = anio % 19;
    const b = Math.floor(anio / 100);
    const c = anio % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mes = Math.floor((h + l - 7 * m + 114) / 31);
    const dia = ((h + l - 7 * m + 114) % 31) + 1;
    return fecha(anio, mes, dia);
}

const cache = new Map();

function festivosColombia(anio) {
    if (cache.has(anio)) return cache.get(anio);
    const pascua = domingoDePascua(anio);
    const lista = [
        fecha(anio, 1, 1), fecha(anio, 5, 1), fecha(anio, 7, 20), fecha(anio, 8, 7),
        fecha(anio, 12, 8), fecha(anio, 12, 25),
        ...[[1, 6], [3, 19], [6, 29], [8, 15], [10, 12], [11, 1], [11, 11]]
            .map(([mes, dia]) => alLunes(fecha(anio, mes, dia))),
        sumar(pascua, -3), sumar(pascua, -2),
        alLunes(sumar(pascua, 43)), alLunes(sumar(pascua, 64)), alLunes(sumar(pascua, 71))
    ];
    const conjunto = new Set(lista.map(aTexto));
    cache.set(anio, conjunto);
    return conjunto;
}

// dia: 'YYYY-MM-DD'
const esFestivo = (dia) => {
    const anio = Number(String(dia).slice(0, 4));
    return Number.isInteger(anio) && festivosColombia(anio).has(String(dia).slice(0, 10));
};

const esFinDeSemana = (dia) => {
    const d = new Date(`${String(dia).slice(0, 10)}T12:00:00Z`).getUTCDay();
    return d === 0 || d === 6;
};

// Día hábil: lunes a viernes que no sea festivo
const esDiaHabil = (dia) => !esFinDeSemana(dia) && !esFestivo(dia);

// Primer día hábil igual o posterior a 'dia'
const siguienteDiaHabil = (dia) => {
    let d = new Date(`${String(dia).slice(0, 10)}T12:00:00Z`);
    while (!esDiaHabil(aTexto(d))) d = sumar(d, 1);
    return aTexto(d);
};

module.exports = { festivosColombia, esFestivo, esFinDeSemana, esDiaHabil, siguienteDiaHabil, domingoDePascua };
