const express = require('express');
const { body } = require('express-validator');
const router = express.Router();
const authController = require('../controllers/authController');
const { verificarToken } = require('../middlewares/authMiddleware');
const { authLimiter } = require('../middlewares/rateLimiter');
const validarCampos = require('../middlewares/validarCampos');

// Los campos deben ser TEXTO (isString): evita inyección NoSQL con objetos como { "$ne": null }
const validarLogin = [
  // Correo institucional o número de documento (cédula)
  body('correo_institucional').isString().withMessage('Ingrese su correo o número de documento.').bail()
    .trim().isLength({ min: 1, max: 254 }).withMessage('Ingrese su correo o número de documento.'),
  body('password').isString().withMessage('La contraseña es obligatoria.').bail().notEmpty().withMessage('La contraseña es obligatoria.'),
  validarCampos
];

// Correo institucional o número de documento (igual que en el login)
const validarRecuperar = [
  body('correo_institucional').isString().withMessage('Ingrese su correo o número de documento.').bail()
    .trim().isLength({ min: 1, max: 254 }).withMessage('Ingrese su correo o número de documento.'),
  validarCampos
];

const validarRestablecer = [
  body('token').isString().withMessage('Token inválido.').bail().isLength({ min: 1, max: 256 }).withMessage('Token inválido.'),
  body('nueva_password').isString().withMessage('La nueva contraseña es obligatoria.').bail().isLength({ min: 1, max: 128 }).withMessage('La contraseña no puede superar 128 caracteres.'),
  validarCampos
];

const validarCambioPassword = [
  body('password_actual').isString().withMessage('Debe indicar la contraseña actual.').bail().isLength({ min: 1, max: 128 }).withMessage('Contraseña actual inválida.'),
  body('nueva_password').isString().withMessage('Debe indicar la nueva contraseña.').bail().isLength({ min: 1, max: 128 }).withMessage('La contraseña no puede superar 128 caracteres.'),
  validarCampos
];

// Ruta pública de Login (protegida contra fuerza bruta)
router.post('/login', authLimiter, validarLogin, authController.login);

// Flujo 5: Recuperación y restablecimiento de contraseña
router.post('/recuperar', authLimiter, validarRecuperar, authController.recuperar);
const validarToken = [
  body('token').isString().withMessage('Token inválido.').bail().isLength({ min: 1, max: 256 }).withMessage('Token inválido.'),
  validarCampos
];
// Comprueba el enlace o código al abrir la página (avisa de inmediato si venció o ya se usó)
router.post('/restablecer/validar', authLimiter, validarToken, authController.validarRecuperacion);
router.post('/restablecer', authLimiter, validarRestablecer, authController.restablecer);

// RF-015: Cambio de contraseña (autenticado)
router.put('/cambiar-password', verificarToken, authLimiter, validarCambioPassword, authController.cambiarPassword);

module.exports = router;
