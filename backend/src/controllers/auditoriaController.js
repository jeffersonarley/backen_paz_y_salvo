const HistorialAuditoria = require('../models/HistorialAuditoria');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
// Inicio de un día de Colombia (UTC-5) como instante UTC
const inicioDiaColombia = (fecha) => new Date(`${fecha}T05:00:00.000Z`);

// Consultar la trazabilidad de acciones (solo Administrador).
// Filtros opcionales: ?desde=AAAA-MM-DD&hasta=AAAA-MM-DD (días de Colombia), ?accion=NOMBRE_ACCION
// y ?limite= (por defecto 500, máximo 2000). Devuelve los más recientes primero.
exports.obtenerAuditoria = asyncHandler(async (req, res) => {
    const { desde, hasta, accion } = req.query;
    const filtro = {};

    if (desde !== undefined || hasta !== undefined) {
        filtro.createdAt = {};
        if (desde !== undefined) {
            if (typeof desde !== 'string' || !FECHA.test(desde)) throw new AppError('La fecha "desde" no es válida (AAAA-MM-DD).', 400);
            filtro.createdAt.$gte = inicioDiaColombia(desde);
        }
        if (hasta !== undefined) {
            if (typeof hasta !== 'string' || !FECHA.test(hasta)) throw new AppError('La fecha "hasta" no es válida (AAAA-MM-DD).', 400);
            const fin = inicioDiaColombia(hasta);
            fin.setUTCDate(fin.getUTCDate() + 1); // incluye todo el día "hasta"
            filtro.createdAt.$lt = fin;
        }
        if (filtro.createdAt.$gte && filtro.createdAt.$lt && filtro.createdAt.$gte >= filtro.createdAt.$lt) {
            throw new AppError('La fecha "desde" debe ser anterior o igual a "hasta".', 400);
        }
    }

    if (accion !== undefined && accion !== '') {
        // Solo nombres de acción (MAYÚSCULAS y guion bajo): evita operadores de consulta
        if (typeof accion !== 'string' || !/^[A-Z_]{3,60}$/.test(accion)) throw new AppError('La acción indicada no es válida.', 400);
        filtro.accion = accion;
    }

    const pedido = Number.parseInt(req.query.limite, 10);
    const limite = Number.isFinite(pedido) && pedido > 0 ? Math.min(pedido, 2000) : 500;

    const auditoria = await HistorialAuditoria.find(filtro)
        .populate('usuario_id', 'nombre_completo correo_institucional rol')
        .sort({ createdAt: -1 })
        .limit(limite);

    res.status(200).json(auditoria);
});
