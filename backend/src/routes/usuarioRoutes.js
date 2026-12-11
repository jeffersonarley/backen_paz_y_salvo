const express = require('express');
const { body } = require('express-validator');
const router = express.Router();
const usuarioController = require('../controllers/usuarioController');
const disponibilidadController = require('../controllers/disponibilidadController');

const { verificarToken, verificarRol, verificarJerarquia } = require('../middlewares/authMiddleware');
const validarCampos = require('../middlewares/validarCampos');

// Validación de entrada para la creación de usuarios
const validarUsuario = [
  body('nombre_completo').isString().withMessage('El nombre completo debe ser texto.').bail().trim().notEmpty().withMessage('El nombre completo es obligatorio.'),
  body('correo_institucional').isString().withMessage('Correo institucional inválido.').bail().trim().isEmail().withMessage('Correo institucional inválido.'),
  body('password').isString().withMessage('La contraseña debe ser texto.').bail().isLength({ min: 1, max: 128 }).withMessage('La contraseña es obligatoria (máx. 128 caracteres).').bail().notEmpty().withMessage('La contraseña es obligatoria.'),
  body('rol').isIn(['Administrador', 'Supervisor', 'ResponsableArea', 'Contratista']).withMessage('Rol inválido.'),
  validarCampos
];

// Al editar, el correo (si llega) sigue la misma regla que al crear: antes se aceptaba uno de 250 caracteres
const validarEdicionUsuario = [
  body('correo_institucional').optional().isString().withMessage('Correo institucional inválido.').bail().trim().isEmail().withMessage('Correo institucional inválido.'),
  validarCampos
];

// Crear usuario respetando la cadena jerárquica (Admin crea Supervisores y Responsables; Supervisor crea Contratistas/Responsables)
router.post('/', verificarToken, verificarRol('Administrador', 'Supervisor'), verificarJerarquia, validarUsuario, usuarioController.crearUsuario);

// Listar usuarios (Admin: todos; Supervisor: solo los suyos)
router.get('/', verificarToken, verificarRol('Administrador', 'Supervisor'), usuarioController.obtenerUsuarios);

// Flujo 7: habilitar/deshabilitar cuenta (Admin; Supervisor solo sobre sus usuarios)
router.patch('/estado/:id', verificarToken, verificarRol('Administrador', 'Supervisor'), usuarioController.cambiarEstadoUsuario);

// El coordinador marca (o quita) las fechas en que no está disponible: su apoyo atiende sus solicitudes
router.put('/me/disponibilidad', verificarToken, verificarRol('Supervisor'), disponibilidadController.marcarNoDisponible);
router.delete('/me/disponibilidad', verificarToken, verificarRol('Supervisor'), disponibilidadController.quitarNoDisponible);

// El coordinador elige su propio apoyo de supervisión (Responsable de Área u otro coordinador)
router.get('/me/apoyo/candidatos', verificarToken, verificarRol('Supervisor'), usuarioController.candidatosApoyo);
router.put('/me/apoyo', verificarToken, verificarRol('Supervisor'), usuarioController.elegirApoyo);

// Firmantes que se pueden asignar en una plantilla (también para el apoyo de supervisión)
router.get('/firmantes', verificarToken, verificarRol('Administrador', 'Supervisor', 'ResponsableArea'), usuarioController.firmantesPlantilla);

// Consultar y actualizar un usuario específico
router.get('/:id', verificarToken, usuarioController.obtenerUsuario);
router.patch('/:id', verificarToken, verificarRol('Administrador', 'Supervisor'), validarEdicionUsuario, usuarioController.actualizarUsuario);
// Alias PUT: el frontend actualiza usuarios con PUT
router.put('/:id', verificarToken, verificarRol('Administrador', 'Supervisor'), validarEdicionUsuario, usuarioController.actualizarUsuario);
router.delete('/:id', verificarToken, verificarRol('Administrador'), usuarioController.eliminarUsuario);

module.exports = router;
