<template>
  <!-- Requisitos de la contraseña (misma política del servidor), marcados en vivo -->
  <div class="requisitos" aria-live="polite">
    <div class="fuerza">
      <div class="fuerza-barra">
        <span
          v-for="i in 4"
          :key="i"
          :class="['fuerza-tramo', i <= nivel ? `fuerza-tramo--${colorNivel}` : '']"
        />
      </div>
      <span class="fuerza-texto" :class="`text-${colorNivel}`">{{ textoNivel }}</span>
    </div>
    <ul>
      <li v-for="r in reglas" :key="r.texto" :class="{ cumple: r.ok }">
        <q-icon :name="r.ok ? 'check_circle' : 'radio_button_unchecked'" size="16px" />
        <span>{{ r.texto }}</span>
      </li>
    </ul>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { CARACTER_ESPECIAL } from '../utils/validaciones.js'

const props = defineProps({
  password: { type: String, default: '' },
  confirmar: { type: String, default: '' },
  // Contraseña actual (solo en el cambio obligatorio): la nueva debe ser distinta
  actual: { type: String, default: null },
})

const reglas = computed(() => {
  const p = props.password || ''
  const lista = [
    { texto: 'Mínimo 8 caracteres', ok: p.length >= 8 && p.length <= 128 },
    { texto: 'Una letra mayúscula', ok: /[A-Z]/.test(p) },
    { texto: 'Una letra minúscula', ok: /[a-z]/.test(p) },
    { texto: 'Un número', ok: /[0-9]/.test(p) },
    { texto: 'Un carácter especial (! @ # . - _)', ok: CARACTER_ESPECIAL.test(p) },
  ]
  if (props.actual !== null) {
    lista.push({ texto: 'Distinta de la contraseña actual', ok: !!p && p !== props.actual })
  }
  lista.push({ texto: 'Las dos contraseñas coinciden', ok: !!p && p === props.confirmar })
  return lista
})

// Fuerza orientativa: requisitos básicos + longitud y símbolos
const nivel = computed(() => {
  const p = props.password || ''
  if (!p) return 0
  const basicos = [
    p.length >= 8,
    /[A-Z]/.test(p),
    /[a-z]/.test(p),
    /[0-9]/.test(p),
    CARACTER_ESPECIAL.test(p),
  ].filter(Boolean).length
  if (basicos < 5) return basicos >= 3 ? 1 : 0
  let puntos = 2
  if (p.length >= 12) puntos++
  if (p.length >= 16) puntos++
  return Math.min(puntos, 4)
})
const colorNivel = computed(
  () => ['grey-6', 'negative', 'warning', 'primary', 'positive'][nivel.value],
)
const textoNivel = computed(
  () => ['Escriba una contraseña', 'Débil', 'Aceptable', 'Buena', 'Muy segura'][nivel.value],
)

const valida = computed(() => reglas.value.every((r) => r.ok))
defineExpose({ valida })
</script>

<style scoped>
.requisitos {
  background: #f7f9f6;
  border: 1px solid #e6ece3;
  border-radius: 12px;
  padding: 12px 14px;
}
.fuerza {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}
.fuerza-barra {
  flex: 1;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px;
}
.fuerza-tramo {
  height: 5px;
  border-radius: 3px;
  background: #e0e0e0;
  transition: background-color 0.2s;
}
.fuerza-tramo--negative {
  background: var(--q-negative);
}
.fuerza-tramo--warning {
  background: var(--q-warning);
}
.fuerza-tramo--primary {
  background: var(--q-primary);
}
.fuerza-tramo--positive {
  background: var(--q-positive);
}
.fuerza-texto {
  font-size: 0.78rem;
  font-weight: 600;
  min-width: 82px;
  text-align: right;
}
ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px 12px;
}
li {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.8rem;
  color: #757575;
  transition: color 0.2s;
}
li.cumple {
  color: #2b8a00;
}
@media (max-width: 420px) {
  ul {
    grid-template-columns: 1fr;
  }
}
</style>
