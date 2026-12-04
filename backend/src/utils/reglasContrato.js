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

const esFinDeSemana = (dia) => {
    const d = new Date(`${dia}T12:00:00Z`).getUTCDay();
    return d === 0 || d === 6;
};

// Teléfono: solo números (se permiten espacios, guiones y un "+" inicial al escribirlo), 10 a 15 dígitos
const normalizarTelefono = (telefono) => {
    const texto = String(telefono ?? '').trim();
    const limpio = texto.replace(/[\s-]/g, '');
    if (!/^\+?\d{10,15}$/.test(limpio)) {
        throw new AppError('El teléfono de contacto debe tener mínimo 10 dígitos (solo números).', 400);
    }
    return limpio;
};

// Fechas del contrato:
//  - inicio y terminación: días hábiles (lunes a viernes)
//  - terminación: hoy o posterior (solo se valida cuando se establece o se cambia)
//  - terminación no anterior al inicio
const validarFechasContrato = ({ inicio, fin, validarFinFutura = true }, ahora = new Date()) => {
    const diaInicio = aDia(inicio);
    const diaFin = aDia(fin);
    if (diaInicio && esFinDeSemana(diaInicio)) {
        throw new AppError('La fecha de inicio no puede caer en sábado ni domingo.', 400);
    }
    if (diaFin && esFinDeSemana(diaFin)) {
        throw new AppError('La fecha de terminación no puede caer en sábado ni domingo.', 400);
    }
    if (diaFin && validarFinFutura && diaFin < hoyColombia(ahora)) {
        throw new AppError('La fecha de terminación no puede ser un día pasado.', 400);
    }
    if (diaInicio && diaFin && diaFin < diaInicio) {
        throw new AppError('La fecha de fin no puede ser anterior a la fecha de inicio.', 400);
    }
};

// Horario de oficina: lunes a viernes de 8:00 a. m. a 6:00 p. m. (hora de Colombia)
const HORA_APERTURA = 8;
const HORA_CIERRE = 18;
const dentroHorarioOficina = (ahora = new Date()) => {
    const col = ahoraColombia(ahora);
    const dia = col.getUTCDay();
    const hora = col.getUTCHours();
    return dia >= 1 && dia <= 5 && hora >= HORA_APERTURA && hora < HORA_CIERRE;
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
        throw new AppError('Las solicitudes solo se pueden enviar en horario de oficina: lunes a viernes, de 8:00 a. m. a 6:00 p. m.', 409);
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
    normalizarTelefono,
    validarFechasContrato,
    dentroHorarioOficina,
    exigirHorarioOficina,
    normalizarVigencia,
    siguienteNumeroContrato
};
