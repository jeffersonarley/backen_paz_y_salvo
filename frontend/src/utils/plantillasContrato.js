// Plantillas de dependencias del formato GCCON-F-088 (qué filas firman en cada tipo de contrato)
export const definicionesPlantilla = [
  {
    label: 'Plantilla Completa Institucional (14 Dependencias)',
    value: 'COMPLETA',
    filasAplica: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
  },
  {
    label: 'Servicios Profesionales / Apoyo a la Gestión (7 Dependencias)',
    value: 'SERVICIOS_PROFESIONALES',
    filasAplica: [1, 2, 3, 4, 6, 7, 14],
  },
  {
    label: 'Instructores y Formación Profesional (7 Dependencias)',
    value: 'INSTRUCTORES',
    filasAplica: [1, 3, 4, 8, 9, 13, 14],
  },
  {
    label: 'Plantilla Personalizada (Configuración a Medida)',
    value: 'PERSONALIZADA',
    filasAplica: null,
  },
]

export const opcionesPlantilla = definicionesPlantilla.map((p) => ({ label: p.label, value: p.value }))

export function nombrePlantilla(tipo) {
  return definicionesPlantilla.find((p) => p.value === tipo)?.label || 'Plantilla Completa Institucional'
}
