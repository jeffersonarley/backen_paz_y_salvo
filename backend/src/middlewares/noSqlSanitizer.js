// RNF-01 / M-15 — Sanitización NoSQL.
// Rechaza claves que empiecen con '$' o que contengan '.' en body, query y params.
// Evita operadores de MongoDB inyectados ({"$gt":""}) y acceso a subdocumentos ("a.b").
const AppError = require('../utils/AppError');

const clavePeligrosa = (clave) =>
    typeof clave === 'string' && (clave.startsWith('$') || clave.includes('.'));

// Recorre recursivamente objetos y arrays. Lanza AppError(400) en cuanto encuentra una clave prohibida.
const revisar = (valor, ruta = 'body') => {
    if (valor === null || valor === undefined) return;

    if (Array.isArray(valor)) {
        valor.forEach((elemento, i) => revisar(elemento, `${ruta}[${i}]`));
        return;
    }

    if (typeof valor === 'object') {
        for (const [clave, subvalor] of Object.entries(valor)) {
            if (clavePeligrosa(clave)) {
                throw new AppError(`Se detectó una clave no permitida (${ruta}). Operación rechazada.`, 400);
            }
            revisar(subvalor, `${ruta}.${clave}`);
        }
    }
};

const noSqlSanitizer = (req, res, next) => {
    try {
        revisar(req.body, 'body');
        revisar(req.query, 'query');
        revisar(req.params, 'params');
        return next();
    } catch (error) {
        return next(error);
    }
};

module.exports = noSqlSanitizer;
