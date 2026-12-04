require('dotenv').config();
const mongoose = require('mongoose');
const conectarDB = require('../src/config/db');
const Usuario = require('../src/models/Usuario');
const { normalizarDocumento } = require('../src/utils/documento');

// Revisa los números de documento (cédula) antes de exigir que sean únicos.
//   node scripts/verificarDocumentos.js              -> SOLO LECTURA: informa duplicados y formatos
//   node scripts/verificarDocumentos.js --corregir   -> normaliza los documentos que no chocan
//                                                       (quita puntos/espacios) y crea el índice único
// Para otra BD sin tocar .env:  DB_URI=mongodb+srv://... node scripts/verificarDocumentos.js
if (process.env.DB_URI) {
  process.env.MONGODB_URI = process.env.DB_URI;
}

const CORREGIR = process.argv.includes('--corregir');

async function main() {
  await conectarDB();

  const usuarios = await Usuario.find({ documento: { $exists: true } })
    .select('nombre_completo correo_institucional documento')
    .lean();

  const porDocumento = new Map();
  const vacios = [];
  const sinNormalizar = [];

  for (const u of usuarios) {
    const original = u.documento;
    const normalizado = normalizarDocumento(original);
    if (!normalizado) {
      vacios.push(u);
      continue;
    }
    if (normalizado !== original) sinNormalizar.push({ ...u, normalizado });
    const lista = porDocumento.get(normalizado) || [];
    lista.push(u);
    porDocumento.set(normalizado, lista);
  }

  const duplicados = [...porDocumento.entries()].filter(([, lista]) => lista.length > 1);

  console.log(`Usuarios con campo documento: ${usuarios.length}`);
  console.log(`Documentos vacíos (se dejarán sin documento): ${vacios.length}`);
  console.log(`Documentos con puntos/espacios por normalizar: ${sinNormalizar.length}`);
  console.log(`Documentos REPETIDOS: ${duplicados.length}`);
  for (const [doc, lista] of duplicados) {
    console.log(`  - ${doc}: ${lista.map((u) => `${u.nombre_completo} <${u.correo_institucional}>`).join(' | ')}`);
  }

  if (!CORREGIR) {
    console.log('\nModo solo lectura. Corrija los repetidos desde la app y luego ejecute con --corregir.');
    return;
  }

  if (duplicados.length) {
    console.log('\nHay documentos repetidos: corríjalos primero desde la app. No se modificó nada.');
    return;
  }

  for (const u of vacios) {
    await Usuario.updateOne({ _id: u._id }, { $unset: { documento: '' } });
  }
  for (const u of sinNormalizar) {
    await Usuario.updateOne({ _id: u._id }, { $set: { documento: u.normalizado } });
  }
  await Usuario.syncIndexes();
  console.log(`\nCorregidos: ${vacios.length + sinNormalizar.length}. Índice único de documento creado.`);
}

main()
  .catch((err) => {
    console.error('Error:', err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
