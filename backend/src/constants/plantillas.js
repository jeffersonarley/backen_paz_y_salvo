// Filas oficiales del formato GCCON-F-088 y plantillas disponibles.
// Las filas se relacionan con las dependencias reales de la base de datos para que
// los nombres de los responsables y las dependencias cambien sin tocar el código.

// Texto de la fila de Almacén en el formato oficial
const INSTRUCCION_MIINVENTARIO =
    'Generar reporte de https://miinventario.sena.edu.co/Inicio.aspx y anexar al formato, garantizando que no tiene elementos a su cargo.';

const FILAS_GCCON = [
    {
        id: 1,
        dependencia: 'GESTIÓN DE TIC',
        dependenciaSimple: 'Gestión de TIC',
        alias: ['tic', 'informatica', 'sistemas', 'tecnolog'],
    },
    {
        id: 2,
        dependencia: 'ADMINISTRACIÓN DE DOCUMENTOS',
        dependenciaSimple: 'Administración de Documentos',
        alias: ['documentos', 'documentacion'],
    },
    {
        id: 3,
        dependencia:
            'ENTREGA CARNÉ (Al Supervisor del Contrato en las Regionales y Centros de Formación)<br>SECRETARÍA GENERAL',
        dependenciaSimple: 'Entrega Carné (Al Supervisor del Contrato) / Secretaría General',
        alias: ['carne', 'secretaria general'],
    },
    {
        id: 4,
        dependencia: 'ALMACÉN E INVENTARIOS',
        dependenciaSimple: 'Almacén e Inventarios',
        alias: ['almacen', 'inventarios'],
        // No tiene casilla de firma: el contratista anexa el reporte de Miinventario y el
        // supervisor lo verifica al aprobar (así lo trae el formato oficial)
        sinFirma: true,
        instruccion: INSTRUCCION_MIINVENTARIO,
    },
    {
        id: 5,
        dependencia:
            'SERVICIOS GENERALES, ADQUISICIONES<br>(Administración de edificio; Contratación)',
        dependenciaSimple: 'Servicios Generales, Adquisiciones',
        alias: ['servicios generales', 'adquisiciones', 'infraestructura'],
    },
    {
        id: 6,
        dependencia: 'CONTABILIDAD',
        dependenciaSimple: 'Contabilidad',
        alias: ['contabilidad'],
    },
    {
        id: 7,
        dependencia: 'TESORERIA',
        dependenciaSimple: 'Tesorería',
        alias: ['tesoreria'],
    },
    {
        id: 8,
        dependencia: 'COORDINACIÓN DE:<br>ÁREA/GRUPO/ ACADEMICA',
        dependenciaSimple: 'Coordinación Académica',
        alias: ['coordinacion', 'academica', 'academico'],
    },
    {
        id: 9,
        dependencia: 'BIBLIOTECA',
        dependenciaSimple: 'Biblioteca',
        alias: ['biblioteca'],
    },
    {
        id: 10,
        dependencia: 'OTRO (LIDER SIGA)',
        dependenciaSimple: 'Líder SIGA',
        alias: ['siga'],
        // Ya no es una dependencia del Centro: la fila solo aparece en las solicitudes que
        // alcanzaron a tener su casilla, para que el paz y salvo emitido se siga viendo igual
        retirada: true,
    },
    {
        id: 11,
        dependencia: 'OTRO (ADMINISTRACION EDUCATIVA)',
        dependenciaSimple: 'Administración Educativa',
        alias: ['administracion educativa', 'educativa'],
        retirada: true,
    },
    {
        // Dependencia del Centro en el espacio "OTRO" del formato (el id es nuevo para no
        // confundirla con las filas 10 y 11 de las solicitudes que ya las tienen)
        id: 15,
        dependencia: 'OTRO (APOYO A NOVEDADES)',
        dependenciaSimple: 'Apoyo a Novedades',
        alias: ['apoyo a novedades'],
    },
    {
        id: 12,
        dependencia:
            'APOYO AL SEGUIMIENTO DE LOS PROCESOS ADMINISTRATIVOS Y NOVEDADES',
        dependenciaSimple: 'Apoyo a Procesos Administrativos y Novedades',
        // Sin 'novedades': ese alias también tomaba la dependencia "Apoyo a Novedades" (fila 15)
        alias: ['seguimiento', 'procesos administrativos'],
    },
    {
        id: 13,
        dependencia: 'APOYO ETAPA PRODUCTIVA',
        dependenciaSimple: 'Apoyo Etapa Productiva',
        alias: ['etapa productiva', 'productiva'],
    },
    {
        id: 14,
        dependencia: 'SUPERVISOR DE CONTRATO',
        dependenciaSimple: 'Supervisor de Contrato',
        alias: [],
    },
];

// Filas de las solicitudes nuevas (sin las retiradas)
const FILAS_VIGENTES = FILAS_GCCON.filter((f) => !f.retirada);

// Dependencias que firman en una plantilla: sin Almacén (no se firma) ni la fila 14 (supervisor)
const contarDependencias = (ids) =>
    FILAS_VIGENTES.filter((f) => ids.includes(f.id) && !f.sinFirma && f.id !== 14).length;

const plantillaFija = (id, titulo, descripcion, filasAplica) => ({
    id,
    nombre: `${titulo} (${contarDependencias(filasAplica)} Dependencias)`,
    descripcion,
    filasAplica,
    editable: false,
});

// Las plantillas predefinidas no se editan: fijan qué dependencias firman y firman los
// responsables de cada una. Para cualquier ajuste se elige la Personalizada.
const TEMPLATAS = {
    COMPLETA: plantillaFija(
        'COMPLETA',
        'Plantilla Completa Institucional',
        'Aplica para contratos que requieren validación de todas las dependencias del Centro.',
        FILAS_VIGENTES.map((f) => f.id)
    ),
    SERVICIOS_PROFESIONALES: plantillaFija(
        'SERVICIOS_PROFESIONALES',
        'Servicios Profesionales / Apoyo a la Gestión',
        'Aplica para contratos administrativos y de apoyo (TIC, Administración de Documentos, Carné, Contabilidad y Tesorería). Las áreas académicas quedan en N/A.',
        [1, 2, 3, 4, 6, 7, 14]
    ),
    INSTRUCTORES: plantillaFija(
        'INSTRUCTORES',
        'Instructores y Formación Profesional',
        'Aplica para instructores y formación (TIC, Carné, Coordinación Académica, Biblioteca y Apoyo Etapa Productiva). Trámites administrativos en N/A.',
        [1, 3, 4, 8, 9, 13, 14]
    ),
    PERSONALIZADA: {
        id: 'PERSONALIZADA',
        nombre: 'Plantilla Personalizada (Configuración a Medida)',
        descripcion:
            'El coordinador activa o desactiva libremente las dependencias que aplican y asigna los firmantes para este contrato.',
        filasAplica: null,
        editable: true,
    },
};

const normalizar = (valor) =>
    String(valor || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();

module.exports = { FILAS_GCCON, FILAS_VIGENTES, TEMPLATAS, normalizar, INSTRUCCION_MIINVENTARIO };
