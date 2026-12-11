const express = require('express');
const { body } = require('express-validator');
const router = express.Router();
const contratoController = require('../controllers/contratoController');
const reporteController = require('../controllers/reporteController');
const plantillaController = require('../controllers/plantillaController');

const { verificarToken, verificarRol } = require('../middlewares/authMiddleware');
const validarCampos = require('../middlewares/validarCampos');
const { ciudadValida } = require('../utils/datosFormato');

// Fechas opcionales en formato ISO y coherentes entre sí
const validarFechas = [
  body('fecha_inicio').optional({ values: 'falsy' }).isISO8601().withMessage('La fecha de inicio no es válida.'),
  body('fecha_fin').optional({ values: 'falsy' }).isISO8601().withMessage('La fecha de fin no es válida.')
    .bail()
    .custom((fin, { req }) => {
      const inicio = req.body.fecha_inicio;
      return !inicio || new Date(fin) >= new Date(inicio);
    }).withMessage('La fecha de fin no puede ser anterior a la fecha de inicio.')
];

// Número del contrato en SECOP y fecha del contrato (opcionales; el controlador valida la forma)
const validarDatosContrato = [
  body('numero_secop').optional({ nullable: true }).isString().withMessage('El número del contrato en SECOP debe ser texto.').bail().isLength({ max: 40 }).withMessage('El número del contrato en SECOP es demasiado largo.'),
  body('fecha_contrato').optional({ nullable: true, values: 'falsy' }).isISO8601().withMessage('La fecha del contrato no es válida.')
];

// Un mismo código de inventario no puede aparecer dos veces en la solicitud (se escribió dos
// veces el mismo bien). Se pueden repetir los textos que se usan para los bienes sin placa.
const SIN_PLACA = /^(n\/?a|s\/?n|sin\s*(placa|c[oó]digo)|no\s*aplica|-+|0+)$/i;
const sinCodigosRepetidos = body('bienes').optional().custom((bienes) => {
  if (!Array.isArray(bienes)) return true;
  const vistos = new Set();
  for (const b of bienes) {
    const codigo = typeof b?.codigo_inventario === 'string' ? b.codigo_inventario.trim().toUpperCase() : '';
    if (!codigo || SIN_PLACA.test(codigo)) continue;
    if (vistos.has(codigo)) {
      throw new Error(`El código de inventario "${b.codigo_inventario.trim()}" está repetido: cada bien debe tener su propio código.`);
    }
    vistos.add(codigo);
  }
  return true;
});

// Validación de entrada del registro contractual (Flujo 2)
// isString() evita que lleguen objetos donde se esperan textos.
const validarContrato = [
  // El número lo asigna el sistema (consecutivo de la vigencia); solo integraciones antiguas lo envían
  body('numero').optional({ values: 'falsy' }).isString().withMessage('El número de contrato debe ser texto.').bail().trim().isLength({ max: 100 }).withMessage('El número de contrato es demasiado largo.'),
  body('vigencia').optional({ values: 'falsy' }).isInt({ min: 2000, max: 2100 }).withMessage('La vigencia no es válida.'),
  body('telefono').isString().withMessage('El teléfono debe ser texto.').bail().trim().notEmpty().withMessage('El teléfono es obligatorio.').isLength({ max: 30 }).withMessage('El teléfono es demasiado largo.'),
  body('dependencia').isString().withMessage('La dependencia debe ser texto.').bail().trim().notEmpty().withMessage('La dependencia es obligatoria.'),
  body('objeto_contractual').optional({ nullable: true }).isString().withMessage('El objeto contractual debe ser texto.').isLength({ max: 2000 }).withMessage('El objeto contractual es demasiado largo (máximo 2000 caracteres).'),
  ...validarDatosContrato,
  ...validarFechas,
  body('bienes').isArray({ min: 1, max: 200 }).withMessage('Debe incluir entre 1 y 200 bienes.'),
  body('bienes.*.descripcion').isString().withMessage('La descripción de cada bien debe ser texto.').bail().trim().notEmpty().withMessage('Cada bien debe tener descripción.').isLength({ max: 500 }).withMessage('La descripción de un bien es demasiado larga.'),
  body('bienes.*.codigo_inventario').isString().withMessage('El código de cada bien debe ser texto.').bail().trim().notEmpty().withMessage('Cada bien debe tener código de inventario.').isLength({ max: 100 }).withMessage('El código de inventario es demasiado largo.'),
  body('bienes.*.cantidad').optional().isInt({ min: 1, max: 100000 }).withMessage('La cantidad de cada bien debe ser un entero entre 1 y 100.000.'),
  body('bienes.*.estado_bien').optional().isIn(['Bueno', 'Regular', 'Malo']).withMessage('El estado de cada bien debe ser Bueno, Regular o Malo.'),
  sinCodigosRepetidos,
  validarCampos
];

// Validación de la actualización de un contrato en Borrador (RF-002)
const validarActualizacion = [
  body('numero').optional().isString().withMessage('El número de contrato debe ser texto.').bail().trim().notEmpty().withMessage('El número de contrato no puede estar vacío.').isLength({ max: 100 }).withMessage('El número de contrato es demasiado largo.'),
  body('telefono').optional().isString().withMessage('El teléfono debe ser texto.').isLength({ max: 30 }).withMessage('El teléfono es demasiado largo.'),
  body('dependencia').optional().isString().withMessage('La dependencia debe ser texto.'),
  body('objeto_contractual').optional({ nullable: true }).isString().withMessage('El objeto contractual debe ser texto.').isLength({ max: 2000 }).withMessage('El objeto contractual es demasiado largo (máximo 2000 caracteres).'),
  ...validarDatosContrato,
  ...validarFechas,
  // Inventario opcional: si se envía, reemplaza la lista completa
  body('bienes').optional().isArray({ min: 1, max: 200 }).withMessage('Debe incluir entre 1 y 200 bienes.'),
  body('bienes.*.descripcion').optional().isString().withMessage('La descripción de cada bien debe ser texto.').bail().trim().notEmpty().withMessage('Cada bien debe tener descripción.').isLength({ max: 500 }).withMessage('La descripción de un bien es demasiado larga.'),
  body('bienes.*.codigo_inventario').optional().isString().withMessage('El código de cada bien debe ser texto.').bail().trim().notEmpty().withMessage('Cada bien debe tener código de inventario.').isLength({ max: 100 }).withMessage('El código de inventario es demasiado largo.'),
  body('bienes.*.cantidad').optional().isInt({ min: 1, max: 100000 }).withMessage('La cantidad de cada bien debe ser un entero entre 1 y 100.000.'),
  body('bienes.*.estado_bien').optional().isIn(['Bueno', 'Regular', 'Malo']).withMessage('El estado de cada bien debe ser Bueno, Regular o Malo.'),
  sinCodigosRepetidos,
  validarCampos
];

// Causal de terminación del formato GCCON-F-088 (RF-15)
const CAUSALES_TERMINACION = ['LIQUIDACION_MUTUO_ACUERDO', 'CESION', 'LIQUIDACION_ANTICIPADA', 'TERMINACION_UNILATERAL'];

// Validación de los datos del formato GCCON-F-088 (RF-15/RF-16)
const validarDatosFormato = [
  body('causal_terminacion').optional({ nullable: true }).isIn(CAUSALES_TERMINACION).withMessage('Causal de terminación inválida.'),
  body('clasificacion').optional({ nullable: true }).isIn(['Publica', 'Publica Clasificada', 'Publica Reservada']).withMessage('Clasificación de la información inválida.'),
  // Ciudad: uno de los municipios de Santander del formulario
  body('ciudad').optional({ nullable: true }).custom((v) => {
    if (v === null || !ciudadValida(v)) throw new Error('Elija la ciudad de la lista de municipios de Santander.');
    return true;
  }),
  // Dirección u oficina donde se ejecutó el contrato: texto de una línea (el controlador la valida)
  body('direccion_oficina').optional({ nullable: true }).isString().withMessage('La dirección u oficina debe ser texto.'),
  // El resto de campos (nombre, identificación, regional) no se envían: el controlador responde 400
  validarCampos
];

// Validación de la firma del contratista (PNG base64, máx. 512 KB)
const validarFirmaContratista = [
  body('firma_contratista').optional({ nullable: true }).isString().withMessage('La firma debe enviarse como cadena base64.'),
  validarCampos
];

// Diagrama 2: crear contrato e inventario (Contratista) - alias para compatibilidad con frontend Paula
router.post('/', verificarToken, verificarRol('Contratista'), validarContrato, contratoController.crearContrato);

// Diagrama 2: crear contrato e inventario (Contratista) - alias legado
router.post('/nuevo', verificarToken, verificarRol('Contratista'), validarContrato, contratoController.crearContrato);

// RF-005: consultar mis solicitudes (Contratista)
// Vista previa del número de contrato que se asignará (consecutivo de la vigencia)
router.get('/siguiente-numero', verificarToken, verificarRol('Contratista'), contratoController.siguienteNumero);

router.get('/mis-solicitudes', verificarToken, verificarRol('Contratista'), contratoController.misSolicitudes);

// RF-010: descargar PDF (Contratista dueño / Admin)
router.get('/:id/pdf', verificarToken, verificarRol('Contratista', 'Supervisor', 'Administrador', 'ResponsableArea'), reporteController.descargarPdf);

// RF-15/RF-16: guardar los datos del formato GCCON-F-088. Solo el contratista dueño: a los demás
// roles el controlador les explica que deben devolver la solicitud (403)
router.put('/:id/formato', verificarToken, verificarRol('Contratista', 'Supervisor', 'Administrador', 'ResponsableArea'), validarDatosFormato, contratoController.actualizarDatosFormato);

// Trámite lineal: el contratista envía su solicitud al supervisor (Borrador/Rechazado -> EnProceso)
router.put('/:id/enviar', verificarToken, verificarRol('Contratista'), contratoController.enviarARevision);

// El coordinador le pide a su apoyo de supervisión que atienda la revisión (o la retoma)
router.put('/:id/apoyo', verificarToken, verificarRol('Supervisor'), contratoController.pedirApoyo);
router.delete('/:id/apoyo', verificarToken, verificarRol('Supervisor'), contratoController.retirarPedidoApoyo);

// Ampliar el plazo (fecha de terminación) de un trámite en curso: supervisor, su apoyo o administrador
router.put('/:id/plazo', verificarToken, verificarRol('Supervisor', 'ResponsableArea', 'Administrador'), contratoController.ampliarPlazo);

// RF-11: guardar la firma del contratista
router.put('/:id/firma-contratista', verificarToken, verificarRol('Contratista'), validarFirmaContratista, contratoController.guardarFirmaContratista);

// RF-06: adjunto PDF (subir/descargar/eliminar)
const validarAdjunto = [
  body('nombre').optional({ nullable: true }).isString().withMessage('El nombre debe ser texto.').isLength({ max: 255 }).withMessage('El nombre es demasiado largo.'),
  body('archivo_base64').isString().withMessage('El archivo debe enviarse en base64.'),
  validarCampos
];
router.post('/:id/adjunto', verificarToken, verificarRol('Contratista'), validarAdjunto, contratoController.subirAdjunto);
router.get('/:id/adjunto', verificarToken, contratoController.descargarAdjunto);
router.delete('/:id/adjunto', verificarToken, verificarRol('Contratista'), contratoController.eliminarAdjunto);

// RF-014: consultar observaciones del trámite
router.get('/:id/observaciones', verificarToken, contratoController.obtenerObservaciones);

// Plantilla de dependencias y firmantes del contrato (la elige el Supervisor/Coordinador)
router.get('/:id/plantilla', verificarToken, plantillaController.obtenerPlantilla);
router.put('/:id/plantilla', verificarToken, verificarRol('Supervisor', 'Administrador', 'ResponsableArea'), plantillaController.actualizarPlantilla);

// RF-003: eliminar un bien del inventario (Contratista, en Borrador)
router.delete('/:id/bienes/:bienId', verificarToken, verificarRol('Contratista'), contratoController.eliminarBien);

// Listar contratos por rol (Contratista: los suyos / Supervisor / Admin / ResponsableArea)
router.get('/', verificarToken, verificarRol('Contratista', 'Supervisor', 'Administrador', 'ResponsableArea'), contratoController.listarContratos);

// RF-002: cancelar contrato en Borrador
router.delete('/:id', verificarToken, verificarRol('Contratista'), contratoController.cancelarContrato);

// Obtener detalle y actualizar (RF-002)
router.get('/:id', verificarToken, contratoController.obtenerContrato);
router.put('/:id', verificarToken, verificarRol('Contratista'), validarActualizacion, contratoController.actualizarContrato);

module.exports = router;
