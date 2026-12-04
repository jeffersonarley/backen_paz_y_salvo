<template>
  <q-card
    class="dashboard-card bg-white"
    :class="{ 'dashboard-card--link': !!to }"
    flat
    bordered
    v-bind="to ? { to } : {}"
    :tabindex="to ? 0 : undefined"
  >
    <q-card-section class="row items-center justify-between no-wrap q-pa-md">
      <div class="col">
        <div class="text-grey-7 text-subtitle2 text-weight-medium ellipsis">
          {{ titulo }}
        </div>
        <div class="text-h4 text-weight-bold text-grey-9 q-mt-xs">
          <q-skeleton v-if="cargando" type="text" width="48px" />
          <template v-else>{{ cantidad }}</template>
        </div>
        <div v-if="descripcion" class="text-caption text-grey-6 ellipsis">{{ descripcion }}</div>
      </div>

      <div class="icon-container flex flex-center" :class="`bg-${color}-soft`">
        <q-icon :name="icono" size="30px" :color="color" />
      </div>
    </q-card-section>
  </q-card>
</template>

<script setup>
defineProps({
  titulo: { type: String, default: 'Métrica' },
  cantidad: { type: Number, default: 0 },
  icono: { type: String, default: 'analytics' },
  color: { type: String, default: 'primary' },
  descripcion: { type: String, default: '' },
  to: { type: [String, Object], default: null },
  cargando: { type: Boolean, default: false },
})
</script>

<style scoped>
.dashboard-card {
  border-radius: 14px;
  height: 100%;
  transition: transform 0.2s ease, box-shadow 0.2s ease;
}

.dashboard-card--link {
  cursor: pointer;
}

.dashboard-card--link:hover,
.dashboard-card--link:focus-visible {
  transform: translateY(-3px);
  box-shadow: 0 10px 20px rgba(0, 0, 0, 0.1);
}

.icon-container {
  width: 56px;
  height: 56px;
  flex: 0 0 56px;
  border-radius: 12px;
  background-color: rgba(57, 169, 0, 0.1);
}

.bg-warning-soft {
  background-color: rgba(242, 192, 55, 0.18);
}
.bg-purple-soft {
  background-color: rgba(156, 39, 176, 0.1);
}
.bg-positive-soft {
  background-color: rgba(37, 132, 59, 0.12);
}
.bg-negative-soft {
  background-color: rgba(193, 0, 21, 0.1);
}
.bg-blue-grey-soft,
.bg-grey-7-soft {
  background-color: rgba(96, 125, 139, 0.12);
}
.bg-teal-soft {
  background-color: rgba(0, 150, 136, 0.12);
}
</style>
