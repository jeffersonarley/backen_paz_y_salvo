<template>
  <div class="fullscreen bg-grey-2 text-center q-pa-md flex flex-center">
    <div>
      <div class="text-primary" style="font-size: 26vh; line-height: 1">404</div>

      <div class="text-h4 text-weight-bold text-grey-9 q-mt-md">
        No se encontró la dirección
      </div>
      <p class="text-subtitle1 text-grey-7 q-mt-sm" style="max-width: 420px; margin-left: auto; margin-right: auto">
        La página que intentó abrir no existe o fue movida. Verifique la URL o regrese al
        inicio del sistema.
      </p>

      <div class="q-mt-lg">
        <q-btn
          class="q-mr-sm"
          color="primary"
          unelevated
          no-caps
          to="/app"
          label="Ir al inicio"
          icon="home"
        />
        <q-btn
          flat
          color="grey-8"
          no-caps
          @click="$router.back()"
          label="Volver atrás"
          icon="arrow_back"
        />
      </div>
    </div>
  </div>
</template>
