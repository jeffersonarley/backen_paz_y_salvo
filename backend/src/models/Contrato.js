const mongoose = require('mongoose');

const contratoSchema = new mongoose.Schema({
    numero_contrato: {
        type: String,
        required: [true, 'El número de contrato es obligatorio'],
        unique: true,
        trim: true
    },
    nombre_contratista: {
        type: String,
        required: [true, 'El nombre del contratista es obligatorio'],
        trim: true
    },
    correo_contratista: {
        type: String,
        required: [true, 'El correo del contratista es obligatorio'],
        lowercase: true,
        trim: true
    },
    telefono: {
        type: String,
        trim: true
    },
    dependencia: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'DependenciaArea',
        required: [true, 'La dependencia es obligatoria']
    },
    objeto_contractual: {
        type: String,
        trim: true,
        default: null
    },
    fecha_inicio: {
        type: Date,
        default: null
    },
    fecha_fin: {
        type: Date,
        default: null
    },
    adjunto_nombre: {
        type: String,
        trim: true,
        default: null
    },
    // --- Datos del formato GCCON-F-088 (RF-15, RF-16 / T9) ---
    causal_terminacion: {
        type: String,
        enum: ['LIQUIDACION_MUTUO_ACUERDO', 'CESION', 'LIQUIDACION_ANTICIPADA', 'TERMINACION_UNILATERAL'],
        default: 'LIQUIDACION_MUTUO_ACUERDO'
    },
    clasificacion: {
        type: String,
        enum: ['Publica', 'Publica Clasificada', 'Publica Reservada'],
        default: 'Publica'
    },
    ciudad: {
        type: String,
        trim: true,
        default: 'San Gil'
    },
    regional: {
        type: String,
        trim: true,
        default: 'Santander'
    },
    identificacion_contratista: {
        type: String,
        trim: true,
        default: null
    },
    // Número del contrato en SECOP II (p. ej. CO1.PCCNTR.9937174) y fecha en que se firmó.
    // El formato los muestra como «CO1.PCCNTR.9937174 del 11/09/2026».
    numero_secop: {
        type: String,
        trim: true,
        default: null
    },
    // Copia de numero_secop con índice único: impide que dos solicitudes creadas a la vez tomen el
    // mismo contrato. Solo la tienen las solicitudes creadas o editadas desde esta regla, así el
    // índice se crea aunque existan duplicadas antiguas (esas siguen la regla de exigirSecopLibre).
    secop_unico: {
        type: String,
        default: undefined,
        select: false
    },
    fecha_contrato: {
        type: Date,
        default: null
    },
    direccion_oficina: {
        type: String,
        trim: true,
        default: null
    },
    valor_obligaciones_pendientes: {
        type: String,
        trim: true,
        default: null
    },
    // Firma del contratista (PNG en base64, máx. 512 KB) y su hash de verificación (RF-11 / T9)
    firma_contratista: {
        type: String,
        default: null
    },
    hash_firma_contratista: {
        type: String,
        default: null
    },
    // Firma del Supervisor del contrato (fila 14 del formato): la estampa al aprobar la solicitud
    firma_supervisor: {
        type: String,
        default: null
    },
    hash_firma_supervisor: {
        type: String,
        default: null
    },
    fecha_firma_supervisor: {
        type: Date,
        default: null
    },
    // Último envío a revisión del supervisor: distingue cada vuelta del trámite (p. ej. los avisos
    // de una solicitud reenviada vuelven a salir como nuevos)
    fecha_envio: {
        type: Date,
        default: null
    },
    // Quién firmó la fila 14: el Coordinador o su apoyo de supervisión (null en solicitudes antiguas:
    // en ese caso firmó el supervisor asignado)
    firmante_supervisor: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Usuario',
        default: null
    },
    usuario: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Usuario',
        default: null
    },
    supervisor: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Usuario',
        default: null
    },
    estado: {
        type: String,
        enum: ['Borrador', 'EnProceso', 'Pendiente de Firmas', 'Pendiente de Firma del Contratista', 'Aprobado', 'Rechazado', 'Finalizado'],
        default: 'Borrador'
    },
    // El Coordinador le pidió a su apoyo de supervisión que atienda esta revisión (no puede firmar
    // en ese momento). Se borra al devolverla, al reenviarla, al retomarla o al cambiar de apoyo. Al
    // aprobarla se conserva: en firmas de las áreas el apoyo firma en su nombre la casilla del coordinador.
    atencion_apoyo: {
        type: new mongoose.Schema({
            solicitada_por: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario' },
            apoyo: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario' },
            nota: { type: String, default: '', trim: true, maxlength: 300 },
            fecha: { type: Date, default: Date.now }
        }, { _id: false }),
        default: null
    },
    observaciones_supervisor: {
        type: String,
        default: null
    },
    version_formato: {
        type: Number,
        default: 1
    },
    // Plantilla de dependencias y firmantes seleccionada por el Supervisor (Coordinador)
    plantilla_tipo: {
        type: String,
        default: 'COMPLETA',
        trim: true
    },
    plantilla_firmantes: [{
        id_fila: { type: Number, default: null },
        dependencia_id: { type: mongoose.Schema.Types.ObjectId, ref: 'DependenciaArea', default: null },
        dependencia_nombre: { type: String, default: '', trim: true },
        responsables: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Usuario' }], default: [] },
        nombres: { type: [String], default: [] },
        aplica: { type: Boolean, default: true },
        marca: { type: String, default: 'X' }
    }]
}, {
    timestamps: true,
    collection: 'contratos_gccon_f088'
});

contratoSchema.index({ usuario: 1, createdAt: -1 });
contratoSchema.index({ supervisor: 1, estado: 1 });
contratoSchema.index(
    { secop_unico: 1 },
    { unique: true, partialFilterExpression: { secop_unico: { $type: 'string' } } }
);

module.exports = mongoose.model('Contrato', contratoSchema);