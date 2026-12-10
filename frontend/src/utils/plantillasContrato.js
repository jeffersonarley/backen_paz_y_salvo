// Plantillas de dependencias del formato GCCON-F-088 (qué filas firman en cada tipo de contrato).
// Igual que el servidor (backend/src/constants/plantillas.js). Las predefinidas no se editan:
// firman sus dependencias con sus responsables; para cualquier ajuste se usa la Personalizada.
export const definicionesPlantilla = [
  {
    label: 'Plantilla Completa Institucional (11 Dependencias)',
    value: 'COMPLETA',
    filasAplica: [1, 2, 3, 4, 5, 6, 7, 8, 9, 15, 12, 13, 14],
    editable: false,
  },
  {
    label: 'Servicios Profesionales / Apoyo a la Gestión (5 Dependencias)',
    value: 'SERVICIOS_PROFESIONALES',
    filasAplica: [1, 2, 3, 4, 6, 7, 14],
    editable: false,
  },
  {
    label: 'Instructores y Formación Profesional (5 Dependencias)',
    value: 'INSTRUCTORES',
    filasAplica: [1, 3, 4, 8, 9, 13, 14],
    editable: false,
  },
  {
    label: 'Plantilla Personalizada (Configuración a Medida)',
    value: 'PERSONALIZADA',
    filasAplica: null,
    editable: true,
  },
]

export const opcionesPlantilla = definicionesPlantilla.map((p) => ({ label: p.label, value: p.value }))

export function nombrePlantilla(tipo) {
  return definicionesPlantilla.find((p) => p.value === tipo)?.label || 'Plantilla Completa Institucional'
}

export function plantillaEditable(tipo) {
  return definicionesPlantilla.find((p) => p.value === tipo)?.editable === true
}
