<template>
  <div v-if="bienes.length" class="bienes-faltantes">
    <div class="text-weight-bold text-negative q-mb-xs">
      <q-icon name="inventory_2" size="18px" class="q-mr-xs" />
      {{
        bienes.length === 1
          ? 'Bien pendiente de devolver'
          : `Bienes pendientes de devolver (${bienes.length})`
      }}
    </div>
    <ul class="bienes-faltantes__lista">
      <li v-for="(b, i) in bienes" :key="b.bien_id || i">
        <span class="text-weight-medium">{{ b.descripcion || 'Bien sin descripción' }}</span>
        <span v-if="b.codigo_inventario" class="text-grey-8"> · {{ b.codigo_inventario }}</span>
      </li>
    </ul>
  </div>
</template>

<script setup>
// Bienes que el área marcó como faltantes al rechazar (copia guardada en el servidor: se muestran
// aunque el texto de la observación los resuma o el contratista luego edite su inventario)
defineProps({
  bienes: { type: Array, default: () => [] },
})
</script>

<style scoped>
.bienes-faltantes__lista {
  margin: 0;
  padding-left: 20px;
  color: #1f2937;
}
.bienes-faltantes__lista li + li {
  margin-top: 2px;
}
</style>
