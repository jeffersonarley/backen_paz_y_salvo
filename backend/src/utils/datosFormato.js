// Datos del formato GCCON-F-088: el contratista elige la ciudad (de esta lista), la clasificación
// y la causal. El nombre y la identificación salen de su cuenta; la regional es fija.

// Regional SENA del centro (única opción del formato)
const REGIONAL = 'Santander';

// Municipios que ofrece el formulario (frontend/src/views/CertificadoPdfPage.vue: deben coincidir)
const CIUDADES_SANTANDER = [
    'San Gil', 'Socorro', 'Bucaramanga', 'Floridablanca', 'Girón', 'Piedecuesta', 'Barrancabermeja',
    'Barbosa', 'Vélez', 'Charalá', 'Málaga', 'Zapatoca', 'Oiba', 'Pinchote', 'Curití', 'Barichara',
    'Aratoca', 'Valle de San José', 'Mogotes', 'San Joaquín', 'Onzaga', 'Simacota', 'Suaita',
    'Palmas del Socorro', 'Villanueva', 'Cabrera', 'Guavatá', 'Puente Nacional', 'Cimitarra', 'Lebrija',
    'Rionegro', 'Sabana de Torres', 'San Vicente de Chucurí', 'El Playón', 'Matanza', 'Suratá',
    'California', 'Vetas'
];

const sinTildes = (texto) => String(texto || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

// Devuelve el nombre oficial de la ciudad (con tildes) o null si no está en la lista
const ciudadValida = (ciudad) => CIUDADES_SANTANDER.find((c) => sinTildes(c) === sinTildes(ciudad)) || null;

// Oficina donde se ejecuta el contrato, por defecto: el centro de formación y su jurisdicción (el contratista puede escribir otra)
const OFICINA_EJECUCION = 'Centro Agroturístico y jurisdicción';

// Número del contrato en SECOP II, p. ej. CO1.PCCNTR.9937174
const NUMERO_SECOP = /^CO1\.PCCNTR\.\d{4,12}$/;
const MENSAJE_SECOP = 'El número del contrato en SECOP debe tener la forma CO1.PCCNTR.1234567.';

// Devuelve el número en mayúsculas y sin espacios; null si viene vacío. Lanza el mensaje si no es válido.
const normalizarNumeroSecop = (valor) => {
    if (valor === null || valor === undefined || String(valor).trim() === '') return null;
    const numero = String(valor).replace(/\s+/g, '').toUpperCase();
    if (!NUMERO_SECOP.test(numero)) throw new Error(MENSAJE_SECOP);
    return numero;
};

// Fecha en que se firmó el contrato: ya pasó (no puede ser futura) y es posterior al año 2000.
// Devuelve 'AAAA-MM-DD' o null si viene vacía. Lanza el mensaje si no es válida.
const normalizarFechaContrato = (valor, hoy) => {
    if (valor === null || valor === undefined || String(valor).trim() === '') return null;
    const dia = String(valor).slice(0, 10);
    const fecha = new Date(`${dia}T12:00:00Z`);
    // Un día que no existe (30 de febrero) no se corre al mes siguiente
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== dia) {
        throw new Error('La fecha del contrato no es válida.');
    }
    if (dia < '2000-01-01') throw new Error('La fecha del contrato no es válida.');
    if (hoy && dia > hoy) throw new Error('La fecha del contrato no puede ser posterior a hoy: es la fecha en que se firmó.');
    return dia;
};

// --- Cómo escribe los datos el formato oficial ---
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

// Documento con puntos de miles: 1005229628 -> 1.005.229.628
const documentoConPuntos = (valor) => {
    const digitos = String(valor ?? '').replace(/\D/g, '');
    return digitos ? digitos.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : String(valor ?? '');
};

// Instante -> «Diciembre 16 de 2026» en hora de Colombia
const fechaLarga = (valor) => {
    const fecha = valor ? new Date(valor) : null;
    if (!fecha || Number.isNaN(fecha.getTime())) return '';
    const [anio, mes, dia] = fecha.toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }).split('-');
    return `${MESES[Number(mes) - 1]} ${Number(dia)} de ${anio}`;
};

// Fecha de calendario (guardada en UTC) -> «11/09/2026»
const fechaDMY = (valor) => {
    const fecha = valor ? new Date(valor) : null;
    if (!fecha || Number.isNaN(fecha.getTime())) return '';
    const [anio, mes, dia] = fecha.toISOString().slice(0, 10).split('-');
    return `${dia}/${mes}/${anio}`;
};

// «CO1.PCCNTR.9937174 del 11/09/2026»; las solicitudes antiguas muestran el consecutivo interno
const numeroYFechaContrato = (contrato) => {
    const numero = contrato.numero_secop || contrato.numero_contrato || '';
    const fecha = contrato.fecha_contrato ? fechaDMY(contrato.fecha_contrato) : '';
    return fecha ? `${numero} del ${fecha}` : numero;
};

module.exports = {
    REGIONAL, CIUDADES_SANTANDER, ciudadValida, OFICINA_EJECUCION,
    NUMERO_SECOP, MENSAJE_SECOP, normalizarNumeroSecop, normalizarFechaContrato,
    documentoConPuntos, fechaLarga, fechaDMY, numeroYFechaContrato
};
