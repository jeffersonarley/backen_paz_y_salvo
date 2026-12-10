const mongoose = require('mongoose');

// Firma opcional de otro responsable de la misma dependencia, después de la que completó la casilla.
// No cambia el avance del trámite; queda en el certificado y en el PDF con su propio código.
const firmaAdicionalSchema = new mongoose.Schema({
    usuario_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario', required: true },
    nombre_firmante: { type: String, default: null },
    // Igual que la firma principal: no se trae en los listados ('+firmas_adicionales.firma_imagen')
    firma_imagen: { type: String, default: null, select: false },
    hash_verificacion: { type: String, required: true },
    fecha_firma: { type: Date, required: true }
}, { _id: false });

const trazabilidadFirmaSchema = new mongoose.Schema({
    contrato_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Contrato'
    },
    area_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'DependenciaArea'
    },
    usuario_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Usuario'
    },
    // Copia de los usuarios autorizados a firmar en esta dependencia al abrir el casillero
    firmantes_autorizados: {
        type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Usuario' }],
        default: []
    },
    estado: {
        type: String,
        enum: ['Pendiente', 'Aprobado', 'Rechazado', 'Cancelado'],
        default: 'Pendiente'
    },
    observacion_rechazo: {
        type: String,
        default: null
    },
    // Bienes que el área marcó como pendientes de devolver al rechazar. Se copian la descripción y
    // el código del momento: siguen visibles aunque el contratista luego edite o elimine el bien.
    bienes_faltantes: {
        type: [new mongoose.Schema({
            bien_id: { type: mongoose.Schema.Types.ObjectId, ref: 'BienEntregado' },
            descripcion: { type: String, default: '' },
            codigo_inventario: { type: String, default: '' }
        }, { _id: false })],
        default: []
    },
    // Imagen de la firma manuscrita del responsable (PNG/JPEG base64, máx. 512 KB).
    // select:false para no inflar los listados; se pide explícitamente con '+firma_imagen'.
    firma_imagen: {
        type: String,
        default: null,
        select: false
    },
    hash_verificacion: {
        type: String,
        default: ''
    },
    fecha_firma: {
        type: Date
    },
    // Nombre de quien firmó o rechazó, guardado al momento: se sigue mostrando aunque su cuenta
    // se elimine o cambie de nombre. No forma parte del hash de verificación.
    nombre_firmante: {
        type: String,
        default: null
    },
    // Firmó (o rechazó) el apoyo de supervisión en nombre de un coordinador que no podía hacerlo:
    // estaba no disponible o le pidió atender esa solicitud. Null si firmó el propio responsable.
    en_nombre_de: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Usuario',
        default: null
    },
    nombre_en_nombre_de: {
        type: String,
        default: null
    },
    // Nombre del área guardado cuando su dependencia se elimina (Almacén pasó a ser una fila fija
    // del formato): la casilla ya firmada sigue mostrando de qué área era
    nombre_area: {
        type: String,
        default: null
    },
    firmas_adicionales: {
        type: [firmaAdicionalSchema],
        default: []
    }
}, {
    timestamps: true,
    collection: 'trazabilidad_firmas'
});

// Un área solo puede tener UN casillero de firma por contrato (evita duplicados al reabrir el flujo)
trazabilidadFirmaSchema.index({ contrato_id: 1, area_id: 1 }, { unique: true });
// Consultas frecuentes: pendientes/historial por área y verificación por hash
trazabilidadFirmaSchema.index({ area_id: 1, estado: 1 });
trazabilidadFirmaSchema.index({ hash_verificacion: 1 });
trazabilidadFirmaSchema.index({ 'firmas_adicionales.hash_verificacion': 1 }, { sparse: true });

module.exports = mongoose.model('TrazabilidadFirma', trazabilidadFirmaSchema);