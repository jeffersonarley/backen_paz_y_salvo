<template>
  <q-page class="q-pa-lg">
    <div class="row items-center justify-between q-mb-lg">
      <div>
        <div class="row items-center q-gutter-x-sm">
          <div class="text-h4 text-weight-bold text-grey-9">Notificaciones</div>
          <q-badge
            v-if="notifStore.totalNoLeidas > 0"
            color="red-7"
            class="text-body2 text-weight-bold q-px-sm q-py-xs"
            rounded
          >
            {{ notifStore.totalNoLeidas }} {{ notifStore.totalNoLeidas === 1 ? 'nueva' : 'nuevas' }}
          </q-badge>
        </div>
        <div class="text-subtitle1 text-grey-7 q-mt-xs">
          Avisos de solicitudes, firmas y novedades que le corresponden
        </div>
        <div class="text-caption text-grey-6">
          Las notificaciones se eliminan solas a los {{ DIAS_VIGENCIA_NOTIFICACIONES }} días.
        </div>
      </div>
      <div class="row items-center q-gutter-x-sm">
        <q-btn
          v-if="notifStore.totalNoLeidas > 0"
          flat
          dense
          color="primary"
          icon="done_all"
          label="Marcar todas como leídas"
          @click="notifStore.marcarTodasLeidas"
          class="q-px-sm"
        >
          <q-tooltip>Marcar todas como leídas</q-tooltip>
        </q-btn>
        <q-btn
          v-if="notifStore.totalLeidas > 0"
          flat
          dense
          size="sm"
          color="negative"
          icon="delete_sweep"
          label="Eliminar leídas"
          @click="confirmarEliminarLeidas"
          class="q-px-sm"
        >
          <q-tooltip>Eliminar las notificaciones que ya leyó</q-tooltip>
        </q-btn>
        <q-btn
          flat
          round
          icon="refresh"
          color="primary"
          @click="notifStore.cargarNotificaciones"
          :loading="notifStore.cargando"
        >
          <q-tooltip>Actualizar notificaciones</q-tooltip>
        </q-btn>
      </div>
    </div>

    <q-card flat bordered class="bg-white q-pa-md shadow-1 rounded-borders tarjeta-notif">
      <div v-if="notifStore.cargando" class="text-center q-pa-xl">
        <q-spinner-dots color="primary" size="40px" />
        <div class="text-caption text-grey-6 q-mt-sm">Cargando eventos...</div>
      </div>

      <q-list v-else-if="notifStore.notificaciones.length" separator>
        <q-item
          v-for="n in notifStore.notificaciones"
          :key="n.id"
          :clickable="Boolean(destinoDe(n)) || !n.leida"
          v-ripple="Boolean(destinoDe(n))"
          @click="abrirNotificacion(n)"
          class="q-py-md notif-item transition-all"
          :class="{ 'notif-no-leida': !n.leida }"
        >
          <!-- Indicador lateral estilo WhatsApp para no leídas -->
          <div v-if="!n.leida" class="punto-no-leido" />

          <q-item-section avatar>
            <div class="notif-icono" :style="{ background: n.bg, color: n.color }">
              <q-icon :name="n.icono" size="24px" />
            </div>
          </q-item-section>

          <q-item-section>
            <div class="row items-center q-gutter-x-sm">
              <span class="text-weight-bold text-body1 text-grey-9">{{ n.titulo }}</span>
              <q-badge v-if="n.badge" :color="n.badgeColor || 'primary'" :label="n.badge" />
              <q-badge
                v-if="!n.leida"
                color="red-1"
                text-color="negative"
                label="Nueva"
                class="text-weight-bolder"
              />
            </div>
            <q-item-label caption class="text-grey-8 q-mt-xs text-body2">
              {{ n.descripcion }}
            </q-item-label>
          </q-item-section>

          <q-item-section side top class="items-end">
            <span class="text-caption text-grey-6">{{ n.cuando }}</span>
            <q-icon
              :name="n.leida ? 'done_all' : 'mark_email_unread'"
              size="18px"
              :color="n.leida ? 'grey-5' : 'primary'"
              class="q-mt-xs"
            >
              <q-tooltip>{{ n.leida ? 'Leída' : 'No leída (clic para marcar)' }}</q-tooltip>
            </q-icon>
            <span v-if="destinoDe(n)" class="text-caption text-primary text-weight-bold q-mt-xs row items-center no-wrap">
              {{ destinoDe(n).etiqueta }}
              <q-icon name="chevron_right" size="16px" />
            </span>
          </q-item-section>
        </q-item>
      </q-list>

      <div v-else class="text-grey-6 q-pa-xl text-center">
        <q-icon name="notifications_off" size="48px" color="grey-4" class="q-mb-sm" />
        <div class="text-body1 text-weight-medium">No hay notificaciones en este momento</div>
        <div class="text-caption text-grey-5">
          Los eventos generados por sus trámites aparecerán aquí automáticamente.
        </div>
      </div>
    </q-card>
  </q-page>
</template>

<script setup>
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useQuasar } from 'quasar'
import {
  useNotificacionesStore,
  DIAS_VIGENCIA_NOTIFICACIONES,
} from '../stores/useNotificacionesStore'

const notifStore = useNotificacionesStore()
const router = useRouter()
const $q = useQuasar()

function confirmarEliminarLeidas() {
  const total = notifStore.totalLeidas
  if (!total) return
  $q.dialog({
    title: 'Eliminar notificaciones leídas',
    message:
      total === 1
        ? '¿Eliminar la notificación que ya leyó? No se puede deshacer.'
        : `¿Eliminar las ${total} notificaciones que ya leyó? No se puede deshacer.`,
    cancel: { label: 'Cancelar', flat: true, color: 'grey-8' },
    ok: { label: 'Eliminar', color: 'negative', unelevated: true },
    persistent: true,
  }).onOk(() => {
    const eliminadas = notifStore.eliminarLeidas()
    $q.notify({
      type: 'positive',
      message: eliminadas === 1 ? 'Se eliminó 1 notificación.' : `Se eliminaron ${eliminadas} notificaciones.`,
    })
  })
}

onMounted(() => {
  notifStore.cargarNotificaciones()
})

// Adónde lleva cada aviso que pide una acción; los informativos no tienen destino
const DESTINOS = {
  certificado: { etiqueta: 'Abrir', ruta: (codigo) => ({ name: 'certificado-pdf', query: { codigo } }) },
  'firmar-contratista': {
    etiqueta: 'Firmar',
    ruta: (codigo) => ({ name: 'certificado-pdf', query: { codigo, firmar: '1' } }),
  },
  firmas: { etiqueta: 'Firmar', ruta: (codigo) => ({ name: 'firmas', query: { codigo } }) },
}

function codigoDe(n) {
  const s = n.solicitud
  return s?._id || s?.numeroContrato || s?.numeroSolicitud || s?.id || ''
}

function destinoDe(n) {
  return n.destino && DESTINOS[n.destino] && codigoDe(n) ? DESTINOS[n.destino] : null
}

// Un aviso con destino lleva a donde está la acción; uno informativo solo se marca como leído
function abrirNotificacion(n) {
  notifStore.marcarLeida(n.id)
  const destino = destinoDe(n)
  if (destino) router.push(destino.ruta(codigoDe(n)))
}
</script>

<style scoped>
.notif-icono {
  width: 44px;
  height: 44px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.notif-item {
  position: relative;
  border-radius: 8px;
  margin-bottom: 2px;
}

.notif-no-leida {
  background: #f8fafc;
  border-left: 4px solid #2e7d32;
}

.punto-no-leido {
  position: absolute;
  left: 6px;
  top: 50%;
  transform: translateY(-50%);
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background-color: #2e7d32;
}
/* Celulares angostos (hasta 300px): la hora, el estado y "Abrir" pasan a una fila bajo el texto
   para que la descripción use todo el ancho */
@media (max-width: 420px) {
  .tarjeta-notif {
    padding: 6px;
  }
  .notif-item {
    flex-wrap: wrap;
    padding-left: 10px;
    padding-right: 8px;
  }
  .notif-item > .q-item__section--avatar {
    min-width: 0;
    padding-right: 10px;
  }
  .notif-icono {
    width: 36px;
    height: 36px;
  }
  .notif-item > .q-item__section--main {
    flex: 1 1 0;
    min-width: 0;
  }
  .notif-item > .q-item__section--side:not(.q-item__section--avatar) {
    flex: 1 0 100%;
    flex-direction: row;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    padding: 6px 0 0 46px;
  }
  .notif-item > .q-item__section--side:not(.q-item__section--avatar) > * {
    margin-top: 0 !important;
  }
}
</style>
