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

module.exports = { REGIONAL, CIUDADES_SANTANDER, ciudadValida };
