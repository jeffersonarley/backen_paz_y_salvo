const mongoose = require('mongoose');
const normalizarRol = require('../utils/normalizarRol');

const usuarioSchema = new mongoose.Schema({
    nombre_completo: {
        type: String,
        required: [true, 'El nombre completo es obligatorio'],
        trim: true
    },
    correo_institucional: {
        type: String,
        required: [true, 'El correo institucional es obligatorio'],
        unique: true,
        lowercase: true,
        trim: true
    },
    password_hash: {
        type: String,
        required: [true, 'La contraseña es obligatoria']
    },
    rol: {
        type: String,
        enum: ['Administrador', 'Supervisor', 'ResponsableArea', 'Contratista'],
        default: 'Contratista',
        set: normalizarRol
    },
    telefono: {
        type: String,
        trim: true
    },
    dependencia_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'DependenciaArea',
        default: null
    },
    supervisor_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Usuario',
        default: null
    },
    // Apoyo a la supervisión: persona que apoya al coordinador (Supervisor) en la gestión
    apoyo_supervision_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Usuario',
        default: null
    },
    // Coordinador no disponible (vacaciones, comisión...): entre estas fechas (AAAA-MM-DD, ambas
    // incluidas) su apoyo de supervisión atiende sus solicitudes. La nota solo la ve el apoyo.
    no_disponible: {
        desde: { type: String, default: null },
        hasta: { type: String, default: null },
        nota: { type: String, default: '', trim: true, maxlength: 300 }
    },
    // Plantilla de dependencias y firmantes predeterminada del coordinador
    plantilla_predeterminada: {
        type: String,
        default: 'COMPLETA',
        trim: true
    },
    cargo: {
        type: String,
        trim: true
    },
    // Número de cédula: único por persona (índice único parcial más abajo). Sin documento = campo ausente.
    documento: {
        type: String,
        trim: true
    },
    casilla: {
        type: String,
        trim: true
    },
    activo: {
        type: Boolean,
        default: true
    },
    intentos_fallidos: {
        type: Number,
        default: 0
    },
    bloqueado_hasta: {
        type: Date,
        default: null
    },
    token_recuperacion: {
        type: String,
        default: null
    },
    token_expiracion: {
        type: Date,
        default: null
    },
    // Se actualiza al cambiar/restablecer la contraseña: invalida los tokens JWT anteriores
    password_changed_at: {
        type: Date,
        default: null
    }
}, {
    timestamps: true,
    // Esto asegura que Mongoose consulte la colección exacta 'usuarios' que creaste en Compass
    collection: 'usuarios' 
});

// Documento único e irrepetible. Parcial: los usuarios antiguos sin documento no chocan entre sí.
usuarioSchema.index(
    { documento: 1 },
    { unique: true, partialFilterExpression: { documento: { $type: 'string', $gt: '' } } }
);

// Campos que nunca deben salir en una respuesta de la API: al serializar un usuario (res.json,
// también cuando viene poblado dentro de otro documento) se quitan siempre. Antes, editar un
// usuario devolvía el hash de su contraseña y el de su token de recuperación.
const CAMPOS_PRIVADOS = ['password_hash', 'token_recuperacion', 'token_expiracion'];
usuarioSchema.set('toJSON', {
    transform: (_doc, ret) => {
        CAMPOS_PRIVADOS.forEach((campo) => delete ret[campo]);
        return ret;
    }
});

// En cada petición se buscan los coordinadores a los que apoya el usuario
usuarioSchema.index({ apoyo_supervision_id: 1 });

module.exports = mongoose.model('Usuario', usuarioSchema);