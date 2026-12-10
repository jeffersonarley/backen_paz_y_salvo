const mongoose = require('mongoose');

// Adjunto PDF del contrato (RF-06 / T13). Se guarda en una colección separada
// (no dentro del documento de contrato) para no inflar los listados con binarios.
const adjuntoContratoSchema = new mongoose.Schema({
    contrato_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Contrato',
        required: [true, 'El contrato es obligatorio'],
        unique: true
    },
    nombre: {
        type: String,
        trim: true,
        default: null
    },
    content_type: {
        type: String,
        default: 'application/pdf'
    },
    size: {
        type: Number,
        default: 0
    },
    // Contenido binario del PDF (máx. 3 MB)
    datos: {
        type: Buffer
    }
}, {
    timestamps: true,
    collection: 'adjuntos_contrato'
});

module.exports = mongoose.model('AdjuntoContrato', adjuntoContratoSchema);
