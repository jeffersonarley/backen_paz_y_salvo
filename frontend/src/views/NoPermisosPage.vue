<template>
  <!-- Ruta sin layout: un q-page fuera de q-layout no se dibuja (la vista quedaba en blanco) -->
  <div class="fullscreen bg-grey-2 q-pa-lg flex flex-center">
    <EstadoPantalla
      titulo="No tiene permisos para acceder a esta sección"
      mensaje="Si considera que es un error, contacte al administrador"
      icono="gpp_bad"
      boton="Volver al inicio"
      :boton-accion="volver"
    />
  </div>
</template>

<script setup>
import { useRouter } from 'vue-router'
import EstadoPantalla from '../components/EstadoPantalla.vue'

const router = useRouter()

function volver() {
  router.push('/app')
}
</script>
