// Reglas de negocio de la solicitud de paz y salvo: teléfono, fechas, horario de oficina
// y número de contrato consecutivo. Las horas se calculan en Colombia (UTC-5, sin horario de verano).
const AppError = require('./AppError');

const ZONA_COLOMBIA_MS = -5 * 60 * 60 * 1000;

const CIUDAD_PREDETERMINADA = 'San Gil';
const REGIONAL_PREDETERMINADA = 'Santander';

// Fecha y hora actuales en Colombia, expresadas en los campos UTC de un Date
const ahoraColombia = (ahora = new Date()) => new Date(ahora.getTime() + ZONA_COLOMBIA_MS);

// 'YYYY-MM-DD' de hoy en Colombia
const hoyColombia = (ahora = new Date()) => ahoraColombia(ahora).toISOString().slice(0, 10);

// Normaliza una fecha (Date o texto) a 'YYYY-MM-DD'; null si no es válida
const aDia = (valor) => {
    if (!valor) return null;
    if (typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}/.test(valor)) return valor.slice(0, 10);
    const fecha = new Date(valor);
    return Number.isNaN(fecha.getTime()) ? null : fecha.toISOString().slice(0, 10);
};

const { esFinDeSemana, esFestivo, esDiaHabil } = require('./festivos');

// 'YYYY-MM-DD' que existe en el calendario: «2026-02-30» no se corre al 2 de marzo
const esDiaReal = (dia) => {
    if (typeof dia !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dia)) return false;
    const fecha = new Date(`${dia}T12:00:00Z`);
    return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === dia;
};

// Teléfono: exactamente 10 dígitos (celular o fijo de Colombia, sin el indicativo +57). Al
// escribirlo se permiten espacios y guiones, que se quitan.
const normalizarTelefono = (telefono) => {
    const texto = String(telefono ?? '').trim();
    const limpio = texto.replace(/[\s-]/g, '');
    if (!/^\d{10}$/.test(limpio)) {
        throw new AppError('El teléfono de contacto debe tener 10 dígitos (solo números, sin el indicativo +57).', 400);
    }
    return limpio;
};

// Duración permitida entre inicio y terminación: mínimo 15 días, máximo 1 mes calendario
const DURACION_MINIMA_DIAS = 15;

const sumarDias = (dia, dias) => {
    const d = new Date(`${dia}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + dias);
    return d.toISOString().slice(0, 10);
};

// Mismo día del mes siguiente; si no existe (31 de enero) se usa el último día de ese mes
const sumarUnMes = (dia) => {
    const [anio, mes, d] = dia.split('-').map(Number);
    const ultimoDiaMesSiguiente = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
    return new Date(Date.UTC(anio, mes, Math.min(d, ultimoDiaMesSiguiente), 12)).toISOString().slice(0, 10);
};

// Primer día hábil desde "dia" hacia adelante (paso 1) o hacia atrás (paso -1): para que los
// mensajes no sugieran un sábado, un domingo o un festivo
const habilDesde = (dia, paso) => {
    let d = dia;
    for (let i = 0; i < 15 && !esDiaHabil(d); i++) d = sumarDias(d, paso);
    return d;
};

// Rango de terminación permitido para un inicio dado: { minimo, maximo } en 'YYYY-MM-DD'
const rangoTerminacion = (inicio) => {
    const dia = aDia(inicio);
    if (!dia) return null;
    return { minimo: sumarDias(dia, DURACION_MINIMA_DIAS), maximo: sumarUnMes(dia) };
};

// Fechas del contrato:
//  - inicio y terminación: días hábiles (lunes a viernes)
//  - inicio y terminación: hoy o posterior, nunca días pasados (solo se valida cuando se
//    establece o se cambia la fecha)
//  - terminación no anterior al inicio
//  - entre inicio y terminación: mínimo 15 días y máximo 1 mes
const validarFechasContrato = ({ inicio, fin, validarInicioFutura = true, validarFinFutura = true, validarDuracion = true }, ahora = new Date()) => {
    const diaInicio = aDia(inicio);
    const diaFin = aDia(fin);
    if (inicio && !esDiaReal(diaInicio)) {
        throw new AppError('La fecha de inicio no es válida.', 400);
    }
    if (fin && !esDiaReal(diaFin)) {
        throw new AppError('La fecha de terminación no es válida.', 400);
    }
    if (diaInicio && !esDiaHabil(diaInicio)) {
        throw new AppError(esFestivo(diaInicio)
            ? 'La fecha de inicio cae en un día festivo. Elija un día hábil.'
            : 'La fecha de inicio no puede caer en sábado ni domingo.', 400);
    }
    if (diaFin && !esDiaHabil(diaFin)) {
        throw new AppError(esFestivo(diaFin)
            ? 'La fecha de terminación cae en un día festivo. Elija un día hábil.'
            : 'La fecha de terminación no puede caer en sábado ni domingo.', 400);
    }
    if (diaInicio && validarInicioFutura && diaInicio < hoyColombia(ahora)) {
        throw new AppError('La fecha de inicio no puede ser un día pasado.', 400);
    }
    if (diaFin && validarFinFutura && diaFin < hoyColombia(ahora)) {
        throw new AppError('La fecha de terminación no puede ser un día pasado.', 400);
    }
    if (diaInicio && diaFin && diaFin < diaInicio) {
        throw new AppError('La fecha de fin no puede ser anterior a la fecha de inicio.', 400);
    }
    if (diaInicio && diaFin && validarDuracion) {
        const { minimo, maximo } = rangoTerminacion(diaInicio);
        if (diaFin < minimo) {
            throw new AppError(`Entre la fecha de inicio y la de terminación debe haber mínimo ${DURACION_MINIMA_DIAS} días (terminación desde el ${aDMY(habilDesde(minimo, 1))}).`, 400);
        }
        if (diaFin > maximo) {
            throw new AppError(`Entre la fecha de inicio y la de terminación puede haber máximo 1 mes (terminación hasta el ${aDMY(habilDesde(maximo, -1))}).`, 400);
        }
    }
};

// 'YYYY-MM-DD' -> 'DD/MM/YYYY' (para mensajes)
const aDMY = (dia) => String(dia).slice(0, 10).split('-').reverse().join('/');

// El plazo del trámite es la fecha de terminación: vencido si ya pasó y no se ha finalizado
const plazoVencido = (contrato, ahora = new Date()) => {
    const fin = aDia(contrato?.fecha_fin);
    return !!fin && contrato?.estado !== 'Finalizado' && fin < hoyColombia(ahora);
};

// Nueva fecha de terminación al ampliar el plazo: día hábil, desde hoy y hasta un mes después de hoy
const validarAmpliacionPlazo = (valor, ahora = new Date()) => {
    const dia = typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor.slice(0, 10)) ? aDia(valor) : null;
    if (!dia || Number.isNaN(new Date(`${dia}T12:00:00Z`).getTime()) || new Date(`${dia}T12:00:00Z`).toISOString().slice(0, 10) !== dia) {
        throw new AppError('Indique la nueva fecha de terminación (AAAA-MM-DD).', 400);
    }
    const hoy = hoyColombia(ahora);
    if (dia < hoy) {
        throw new AppError('La nueva fecha de terminación no puede ser un día pasado.', 400);
    }
    if (!esDiaHabil(dia)) {
        throw new AppError('La nueva fecha de terminación debe ser un día hábil (lunes a viernes no festivo).', 400);
    }
    const maximo = sumarUnMes(hoy);
    if (dia > maximo) {
        // Se informa el último día hábil del límite (antes podía decir un domingo o un festivo)
        throw new AppError(`El plazo se puede ampliar como máximo un mes: hasta el ${aDMY(habilDesde(maximo, -1))}.`, 400);
    }
    return dia;
};

// Horario de oficina: lunes a viernes de 8:00 a. m. a 6:00 p. m. (hora de Colombia)
const HORA_APERTURA = 8;
const HORA_CIERRE = 18;
const dentroHorarioOficina = (ahora = new Date()) => {
    const col = ahoraColombia(ahora);
    const hora = col.getUTCHours();
    // Lunes a viernes no festivos
    return esDiaHabil(col.toISOString().slice(0, 10)) && hora >= HORA_APERTURA && hora < HORA_CIERRE;
};

// Se puede desactivar con HORARIO_OFICINA=off; en pruebas automáticas está desactivado salvo HORARIO_OFICINA=on
const horarioOficinaActivo = () => {
    const valor = String(process.env.HORARIO_OFICINA || '').toLowerCase();
    if (valor === 'off') return false;
    if (valor === 'on') return true;
    return process.env.NODE_ENV !== 'test';
};

const exigirHorarioOficina = (ahora = new Date()) => {
    if (horarioOficinaActivo() && !dentroHorarioOficina(ahora)) {
        throw new AppError('Las solicitudes solo se pueden enviar en horario de oficina: lunes a viernes no festivos, de 8:00 a. m. a 6:00 p. m.', 409);
    }
};

// Número de contrato consecutivo por vigencia: CNT-2026-001, CNT-2026-002, ...
const normalizarVigencia = (vigencia, ahora = new Date()) => {
    const anio = Number.parseInt(vigencia, 10);
    if (Number.isInteger(anio) && anio >= 2000 && anio <= 2100) return anio;
    return ahoraColombia(ahora).getUTCFullYear();
};

const siguienteNumeroContrato = async (Contrato, vigencia) => {
    const anio = normalizarVigencia(vigencia);
    const prefijo = `CNT-${anio}-`;
    const existentes = await Contrato.find({ numero_contrato: { $regex: `^${prefijo}\\d+$`, $options: 'i' } })
        .select('numero_contrato')
        .lean();
    const mayor = existentes.reduce((max, c) => {
        const n = Number.parseInt(String(c.numero_contrato).slice(prefijo.length), 10);
        return Number.isInteger(n) && n > max ? n : max;
    }, 0);
    return `${prefijo}${String(mayor + 1).padStart(3, '0')}`;
};

module.exports = {
    CIUDAD_PREDETERMINADA,
    REGIONAL_PREDETERMINADA,
    hoyColombia,
    esFinDeSemana,
    esDiaHabil,
    esFestivo,
    aDMY,
    plazoVencido,
    validarAmpliacionPlazo,
    normalizarTelefono,
    validarFechasContrato,
    rangoTerminacion,
    DURACION_MINIMA_DIAS,
    dentroHorarioOficina,
    exigirHorarioOficina,
    normalizarVigencia,
    siguienteNumeroContrato
};
