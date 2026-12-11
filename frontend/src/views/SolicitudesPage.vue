<template>
  <q-page class="q-pa-lg">
    <!-- Encabezado -->
    <div class="row items-center justify-between q-mb-lg">
      <div>
        <div class="text-h4 text-primary text-weight-bold">Solicitudes</div>
        <div class="text-subtitle2 text-grey-7">Solicitudes de paz y salvo (formato GCCON-F-088)</div>
      </div>

      <q-btn
        v-if="esContratista"
        color="positive"
        icon="add"
        label="Nueva solicitud"
        unelevated
        @click="router.push({ name: 'nueva-solicitud' })"
      />
    </div>

    <!-- Búsqueda y filtros (se combinan entre sí) -->
    <div class="row q-col-gutter-sm items-start q-mb-md filtros-solicitudes">
      <div class="col-12 col-sm-6 col-md-3">
        <q-input
          v-model="filtro"
          outlined
          dense
          clearable
          placeholder="Buscar solicitud, contrato, contratista..."
          aria-label="Buscar solicitudes"
        >
          <template #prepend>
            <q-icon name="search" />
          </template>
        </q-input>
      </div>
      <div class="col-12 col-sm-6 col-md-2">
        <q-select
          v-model="filtroEstados"
          :options="opcionesEstadoFiltro"
          multiple
          emit-value
          map-options
          clearable
          outlined
          dense
          options-dense
          label="Estado"
          :display-value="textoEstadosElegidos"
        >
          <template #prepend>
            <q-icon name="flag" />
          </template>
          <template #option="{ itemProps, opt, selected, toggleOption }">
            <q-item v-bind="itemProps">
              <q-item-section side>
                <q-checkbox :model-value="selected" dense @update:model-value="toggleOption(opt)" />
              </q-item-section>
              <q-item-section>
                <q-item-label>{{ opt.label }}</q-item-label>
              </q-item-section>
              <q-item-section side>
                <q-badge :color="colorEstado(opt.value)" :label="opt.total" rounded />
              </q-item-section>
            </q-item>
          </template>
        </q-select>
      </div>
      <div class="col-12 col-sm-6 col-md-3">
        <q-select
          v-model="filtroDependencia"
          :options="opcionesDependenciaFiltro"
          emit-value
          map-options
          clearable
          outlined
          dense
          options-dense
          label="Dependencia"
        >
          <template #prepend>
            <q-icon name="apartment" />
          </template>
        </q-select>
      </div>
      <div v-if="opcionesSupervisorFiltro.length > 1" class="col-12 col-sm-6 col-md-3">
        <q-select
          v-model="filtroSupervisor"
          :options="opcionesSupervisorFiltro"
          emit-value
          map-options
          clearable
          outlined
          dense
          options-dense
          label="Supervisor"
        >
          <template #prepend>
            <q-icon name="supervisor_account" />
          </template>
        </q-select>
      </div>
      <div class="col-6 col-sm-3 col-md-2 col-fecha">
        <q-input
          v-model="filtroFinDesde"
          type="date"
          outlined
          dense
          stack-label
          clearable
          label="Terminación desde"
          :max="filtroFinHasta || undefined"
        />
      </div>
      <div class="col-6 col-sm-3 col-md-2 col-fecha">
        <q-input
          v-model="filtroFinHasta"
          type="date"
          outlined
          dense
          stack-label
          clearable
          label="Terminación hasta"
          :min="filtroFinDesde || undefined"
        />
      </div>
      <div class="col-12 row items-center q-gutter-x-sm filtros-solicitudes__resumen">
        <span class="text-caption text-grey-7" aria-live="polite">{{ resumenFiltros }}</span>
        <q-btn
          v-if="hayFiltros"
          flat
          dense
          no-caps
          color="primary"
          icon="filter_alt_off"
          label="Limpiar filtros"
          @click="limpiarFiltros"
        />
      </div>
    </div>

    <!-- Tabla de Solicitudes -->
    <q-table
      class="tabla-movil"
      :title="
        esContratista
          ? 'Mis solicitudes de paz y salvo'
          : esSupervisor
            ? 'Solicitudes de mis contratistas'
            : esResponsableArea
              ? 'Solicitudes con casillas de su área'
              : esAdmin
                ? 'Todas las solicitudes'
                : 'Solicitudes de paz y salvo'
      "
      :rows="rows"
      :columns="columns"
      :filter="filtro"
      :filter-method="metodoFiltro"
      row-key="id"
      flat
      bordered
      :loading="store.cargando"
      :rows-per-page-options="[10, 25, 50, 0]"
      v-model:pagination="paginationTable"
      :no-data-label="
        store.errorCarga ||
        (hayFiltros ? 'Ninguna solicitud coincide con los filtros' : 'No hay solicitudes registradas')
      "
      no-results-label="No se encontraron coincidencias"
    >
      <!-- Celda Número de Solicitud con badge si es recién creada -->
      <template #body-cell-numeroSolicitud="props">
        <q-td :props="props">
          <div class="row items-center no-wrap">
            <span class="text-weight-bold">{{ props.value }}</span>
            <q-badge
              v-if="esRecienCreada(props.row)"
              color="teal-7"
              text-color="white"
              label="Nueva"
              class="q-ml-xs text-caption text-weight-bold"
            />
          </div>
        </q-td>
      </template>

      <!-- Badge de Estado -->
      <template #body-cell-estado="props">
        <q-td :props="props" class="text-center">
          <div class="column items-center q-gutter-xs">
            <q-badge :color="colorEstado(props.row.estado)" class="q-pa-xs text-weight-bold">
              {{ etiquetaEstado(props.row.estado) }}
            </q-badge>

            <!-- Plazo: la fecha de terminación ya pasó o está por llegar -->
            <q-chip
              v-if="plazoVencido(props.row)"
              dense
              size="xs"
              color="red-1"
              text-color="negative"
              icon="event_busy"
              class="q-ma-none text-weight-bold"
            >
              Plazo vencido
              <q-tooltip class="bg-grey-9 text-caption" max-width="320px">
                {{ textoPlazoVencido(props.row) }}
              </q-tooltip>
            </q-chip>
            <q-chip
              v-else-if="vencePronto(props.row)"
              dense
              size="xs"
              color="orange-1"
              text-color="orange-10"
              icon="schedule"
              class="q-ma-none text-weight-medium"
            >
              {{ textoVencePronto(props.row) }}
            </q-chip>

            <!-- Devuelta por el supervisor: vuelve a Borrador con su observación -->
            <q-chip
              v-if="props.row.estado === 'Borrador' && props.row.observaciones_supervisor"
              dense
              size="xs"
              color="orange-1"
              text-color="orange-10"
              icon="undo"
              class="q-ma-none text-weight-medium"
            >
              Devuelta por el supervisor
              <q-tooltip class="bg-grey-9 text-caption" max-width="320px">
                {{ props.row.observaciones_supervisor }}
              </q-tooltip>
            </q-chip>

            <!-- El coordinador le pidió a su apoyo que la atienda, o no está disponible -->
            <q-chip
              v-if="ESTADOS_CON_APOYO.includes(props.row.estado) && props.row.atencionApoyo"
              dense
              size="xs"
              color="deep-orange-1"
              text-color="deep-orange-10"
              icon="support_agent"
              class="q-ma-none text-weight-medium"
            >
              {{ textoChipPedidoApoyo(props.row) }}
              <q-tooltip class="bg-grey-9 text-caption" max-width="320px">
                {{ textoPedidoApoyo(props.row) }}
              </q-tooltip>
            </q-chip>
            <q-chip
              v-else-if="
                ESTADOS_CON_APOYO.includes(props.row.estado) && props.row.supervisorNoDisponible
              "
              dense
              size="xs"
              color="deep-orange-1"
              text-color="deep-orange-10"
              icon="event_busy"
              class="q-ma-none text-weight-medium"
            >
              Coordinador no disponible hasta el {{ aDMY(props.row.supervisorNoDisponible.hasta) }}
              <q-tooltip class="bg-grey-9 text-caption" max-width="320px">
                {{
                  props.row.estado === 'Pendiente de Firmas'
                    ? 'Mientras tanto su apoyo de supervisión firma en su nombre las casillas que él tenga pendientes.'
                    : props.row.comoApoyoSupervision
                      ? 'Mientras tanto le corresponde a usted, como su apoyo de supervisión, revisarla.'
                      : 'Mientras tanto la revisa su apoyo de supervisión.'
                }}
              </q-tooltip>
            </q-chip>

            <!-- Si está Rechazado / Con Novedad -->
            <template v-if="props.row.estado === 'Rechazado'">
              <!-- Si hay 1 sola área con novedad: píldora pequeña y elegante -->
              <q-chip
                v-if="obtenerNovedadesFila(props.row).length <= 1"
                dense
                size="xs"
                color="red-1"
                text-color="negative"
                icon="warning"
                class="cursor-pointer q-ma-none text-weight-medium"
                clickable
                @click.stop="abrirModalNovedades(props.row)"
              >
                {{
                  obtenerNovedadesFila(props.row)[0]?.dependencia ||
                  props.row.dependencia ||
                  '1 Novedad'
                }}
                <q-tooltip class="bg-grey-9 text-caption">
                  {{
                    obtenerNovedadesFila(props.row)[0]?.motivo ||
                    props.row.observacionRechazo ||
                    'Clic para ver detalle de la novedad'
                  }}
                </q-tooltip>
              </q-chip>

              <!-- Si hay 2 o más áreas: se resume limpiamente sin amontonar la tabla -->
              <q-chip
                v-else
                dense
                size="xs"
                color="red-2"
                text-color="negative"
                icon="report_problem"
                class="cursor-pointer q-ma-none text-weight-bold"
                clickable
                @click.stop="abrirModalNovedades(props.row)"
              >
                {{ obtenerNovedadesFila(props.row).length }} áreas pendientes
                <q-tooltip class="bg-grey-9 text-caption">
                  <div class="text-weight-bold text-negative q-mb-xs">
                    Áreas con novedades pendientes:
                  </div>
                  <div v-for="(nov, i) in obtenerNovedadesFila(props.row)" :key="i">
                    • <strong>{{ nov.dependencia }}:</strong> {{ nov.motivo }}
                  </div>
                  <div class="text-caption text-italic q-mt-xs text-amber-3">
                    Clic para abrir detalle
                  </div>
                </q-tooltip>
              </q-chip>
            </template>
          </div>
        </q-td>
      </template>

      <!-- Columna de Acciones -->
      <template #body-cell-acciones="props">
        <q-td :props="props">
          <div class="acciones-fila">
            <!-- Firmar solo si aún le falta firmar una casilla suya (o en nombre del coordinador que
                 suple): quien ya firmó la suya no ve el botón -->
            <q-btn
              v-if="puedeFirmar && props.row.estado === 'Pendiente de Firmas' && props.row.miCasillaPendiente"
              unelevated
              dense
              no-caps
              color="positive"
              icon="draw"
              label="Firmar"
              class="q-px-sm btn-accion-principal"
              @click="irAFirmar(props.row)"
            >
              <q-tooltip>Firmar la casilla de su dependencia</q-tooltip>
            </q-btn>

            <!-- Último paso del trámite: el contratista firma y cierra su paz y salvo -->
            <q-btn
              v-if="esContratista && props.row.estado === 'Pendiente de Firma del Contratista'"
              unelevated
              dense
              no-caps
              color="positive"
              icon="draw"
              label="Firmar"
              class="q-px-sm btn-accion-principal"
              @click="firmarComoContratista(props.row)"
            >
              <q-tooltip>Todas las dependencias firmaron: firme para cerrar su paz y salvo</q-tooltip>
            </q-btn>

            <q-btn
              flat
              dense
              color="red-7"
              icon="picture_as_pdf"
              class="btn-accion btn-accion--ver"
              aria-label="Ver el formato GCCON-F-088"
              @click="verCertificado(props.row)"
            >
              <q-tooltip>Ver el formato GCCON-F-088</q-tooltip>
            </q-btn>

            <q-btn
              v-if="esContratista && ESTADOS_EDITABLES.includes(props.row.estado)"
              flat
              dense
              color="primary"
              icon="edit"
              class="btn-accion btn-accion--editar"
              aria-label="Editar la solicitud"
              @click="editarSolicitud(props.row)"
            >
              <q-tooltip>Editar los datos y el inventario</q-tooltip>
            </q-btn>
            <q-btn
              v-if="esContratista && ESTADOS_EDITABLES.includes(props.row.estado) && !props.row.tieneCertificado"
              unelevated
              dense
              no-caps
              color="orange-8"
              icon="inventory_2"
              label="Adjuntar certificado"
              class="q-px-sm btn-accion-principal"
              @click="abrirCertificado(props.row)"
            >
              <q-tooltip>Falta el certificado de Mi Inventario: adjúntelo para poder enviar</q-tooltip>
            </q-btn>
            <q-btn
              v-else-if="esContratista && ESTADOS_EDITABLES.includes(props.row.estado)"
              flat
              dense
              color="teal"
                          icon="inventory_2"
              class="btn-accion btn-accion--ver"
              aria-label="Certificado de Mi Inventario"
  @click="abrirCertificado(props.row)"
            >
              <q-tooltip>Certificado de Mi Inventario adjunto (clic para reemplazarlo)</q-tooltip>
            </q-btn>
            <q-btn
              v-else-if="props.row.tieneCertificado"
              flat
              dense
              color="teal"
                          icon="inventory_2"
              class="btn-accion btn-accion--ver"
              aria-label="Certificado de Mi Inventario"
  @click="verCertificadoInventario(props.row)"
            >
              <q-tooltip>Ver certificado de Mi Inventario</q-tooltip>
            </q-btn>
            <q-btn
              v-if="esContratista && ESTADOS_EDITABLES.includes(props.row.estado) && props.row.tieneCertificado"
              unelevated
              dense
              no-caps
              color="positive"
              icon="send"
              label="Enviar"
              class="q-px-sm btn-accion-principal"
              :loading="enviandoId === props.row._id"
              @click="enviarSolicitud(props.row)"
            >
              <q-tooltip>Enviar a revisión de su supervisor</q-tooltip>
            </q-btn>

            <!-- Evaluación del Supervisor (manual 5.1) -->
            <q-btn
              v-if="esMiContrato(props.row) && ESTADOS_EVALUABLES.includes(props.row.estado)"
              unelevated
              dense
              no-caps
              color="positive"
              icon="task_alt"
              label="Aprobar"
              class="q-px-sm btn-accion-principal"
              :loading="evaluandoId === props.row._id"
              @click="aprobarSolicitud(props.row)"
            >
              <q-tooltip>Aprobar y firmar como supervisor: pasa a las firmas de las dependencias</q-tooltip>
            </q-btn>
            <q-btn
              v-if="esMiContrato(props.row) && ESTADOS_DEVOLVIBLES.includes(props.row.estado)"
              flat
              dense
              color="negative"
              icon="undo"
              class="btn-accion btn-accion--devolver"
              aria-label="Devolver al contratista"
              :loading="evaluandoId === props.row._id"
              @click="devolverSolicitud(props.row)"
            >
              <q-tooltip>Devolver al contratista con una observación para que corrija</q-tooltip>
            </q-btn>

            <!-- El coordinador no puede atenderla: se la pide a su apoyo de supervisión, o la retoma -->
            <q-btn
              v-if="puedePedirApoyo(props.row)"
              flat
              dense
              :color="props.row.atencionApoyo ? 'grey-7' : 'deep-orange'"
              :icon="props.row.atencionApoyo ? 'assignment_return' : 'support_agent'"
              class="btn-accion btn-accion--apoyo"
              :aria-label="props.row.atencionApoyo ? 'Retomar la solicitud' : 'Pedir apoyo de supervisión'"
              :loading="pidiendoApoyoId === props.row._id"
              @click="props.row.atencionApoyo ? retomarSolicitud(props.row) : pedirApoyo(props.row)"
            >
              <q-tooltip>{{
                props.row.atencionApoyo
                  ? 'Retomarla: ya no se la pide a su apoyo de supervisión'
                  : 'No puedo atenderla: pedirle a mi apoyo de supervisión que la revise'
              }}</q-tooltip>
            </q-btn>

            <!-- Ampliar la fecha de terminación (supervisor, su apoyo o administrador) -->
            <!-- El tooltip va en el contenedor: un botón deshabilitado no recibe el mouse -->
            <span v-if="puedeAmpliarPlazo(props.row)" class="inline-block">
              <q-btn
                flat
                dense
                :color="plazoVencido(props.row) ? 'negative' : 'deep-orange'"
                icon="event_repeat"
                class="btn-accion btn-accion--plazo"
                :aria-label="
                  hayFechaParaAmpliar(props.row)
                    ? 'Ampliar el plazo'
                    : 'No se puede ampliar el plazo por ahora'
                "
                :disable="!hayFechaParaAmpliar(props.row)"
                @click="abrirAmpliarPlazo(props.row)"
              />
              <q-tooltip>{{
                hayFechaParaAmpliar(props.row)
                  ? 'Ampliar el plazo (fecha de terminación)'
                  : 'Su terminación ya llega al máximo permitido (un mes desde hoy): no se puede ampliar más por ahora'
              }}</q-tooltip>
            </span>
          </div>
        </q-td>
      </template>
    </q-table>

    <!-- Diálogo Ampliar plazo -->
    <q-dialog v-model="dialogoPlazo" persistent>
      <q-card style="width: 420px; max-width: 95vw">
        <q-card-section class="row items-center no-wrap q-pb-none">
          <q-icon name="event_repeat" color="deep-orange" size="sm" class="q-mr-sm" />
          <div class="text-h6">Ampliar plazo</div>
          <q-space />
          <q-btn icon="close" flat round dense :disable="ampliandoPlazo" v-close-popup />
        </q-card-section>
        <q-card-section class="q-gutter-sm">
          <div class="text-body2">
            Solicitud
            <strong>{{ filaPlazo?.numeroSolicitud || filaPlazo?.numeroContrato }}</strong>
            <span v-if="filaPlazo?.fecha_fin">
              · terminación actual: <strong>{{ aDMY(filaPlazo.fecha_fin) }}</strong>
            </span>
          </div>
          <div class="text-caption text-grey-8">
            Elija un día hábil desde hoy hasta un mes después. Se avisará al contratista por correo.
          </div>
          <div class="row justify-center">
            <q-date
              v-model="nuevaFechaPlazo"
              no-unset
              :options="opcionesNuevaFecha"
              minimal
              flat
              bordered
              color="deep-orange"
            />
          </div>
          <q-input
            v-model="motivoPlazo"
            type="textarea"
            autogrow
            outlined
            dense
            label="Motivo (opcional)"
            counter
            maxlength="500"
          />
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancelar" :disable="ampliandoPlazo" v-close-popup />
          <q-btn
            unelevated
            color="deep-orange"
            icon="event_available"
            label="Ampliar"
            :disable="!nuevaFechaPlazo"
            :loading="ampliandoPlazo"
            @click="confirmarAmpliarPlazo"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <!-- Diálogo Editar Solicitud (contratista, en Borrador o tras un rechazo) -->
    <q-dialog v-model="dialogo" persistent :maximized="$q.screen.lt.sm">
      <q-card class="dialogo-editar column no-wrap">
        <q-card-section class="row items-center no-wrap q-py-md">
          <q-avatar
            color="green-1"
            text-color="primary"
            icon="edit_note"
            size="42px"
            class="q-mr-md"
          />
          <div class="col">
            <div class="text-h6 text-weight-bold">Editar solicitud</div>
            <div class="text-caption text-grey-7">
              {{ solicitud.numeroSolicitud }} · Contrato {{ solicitud.numeroContrato }}
            </div>
          </div>
          <q-btn icon="close" flat round dense aria-label="Cerrar" @click="cancelar" />
        </q-card-section>

        <q-separator />

        <q-form
          ref="formRef"
          greedy
          class="col column no-wrap"
          novalidate
          @submit.prevent="guardarSolicitud"
        >
          <q-card-section class="col dialogo-editar__cuerpo">
            <q-banner
              v-if="solicitud.observacionRechazo"
              rounded
              class="bg-red-1 text-negative q-mb-md"
            >
              <template #avatar><q-icon name="report_problem" color="negative" /></template>
              <div class="text-weight-bold">Observación a corregir</div>
              <div class="text-body2">{{ solicitud.observacionRechazo }}</div>
              <BienesFaltantes :bienes="solicitud.bienesFaltantes" class="q-mt-sm" />
            </q-banner>

            <!-- Datos asignados por el sistema: solo lectura -->
            <div class="dialogo-editar__fijos">
              <div>
                <div class="text-caption text-grey-7">Contratista</div>
                <div class="text-weight-medium">{{ solicitud.contratista || '—' }}</div>
              </div>
              <div>
                <div class="text-caption text-grey-7">Consecutivo interno</div>
                <div class="text-weight-medium">{{ solicitud.numeroContrato || '—' }}</div>
              </div>
              <div>
                <div class="text-caption text-grey-7">Supervisor</div>
                <div class="text-weight-medium">{{ solicitud.supervisor || 'Sin asignar' }}</div>
              </div>
            </div>
            <div class="text-caption text-grey-6 q-mt-xs">
              El consecutivo interno y el supervisor los asigna el sistema.
            </div>

            <!-- 1. Datos del contratista -->
            <div class="seccion-editar">
              <q-icon name="person_outline" size="18px" /> Datos del contratista
            </div>
            <div class="row q-col-gutter-sm">
              <div class="col-12 col-sm-6">
                <q-input
                  outlined
                  dense
                  v-model="solicitud.identificacion"
                  readonly
                  label="Cédula *"
                  hint="Tomada de su cuenta"
                >
                  <template #prepend><q-icon name="badge" color="primary" /></template>
                </q-input>
              </div>
              <div class="col-12 col-sm-6">
                <q-input
                  outlined
                  dense
                  :model-value="solicitud.telefono"
                  type="tel"
                  inputmode="numeric"
                  maxlength="20"
                  label="Teléfono *"
                  hint="10 dígitos, solo números"
                  @update:model-value="(v) => ponerTelefono(solicitud, v)"
                  :rules="reglasTelefono"
                >
                  <template #prepend><q-icon name="phone" color="primary" /></template>
                </q-input>
              </div>
            </div>

            <!-- 2. Contrato -->
            <div class="seccion-editar"><q-icon name="description" size="18px" /> Contrato</div>
            <q-select
              outlined
              dense
              v-model="solicitud.dependenciaId"
              label="Dependencia *"
              :options="opcionesDependencias"
              option-label="nombre"
              option-value="id"
              emit-value
              map-options
              :rules="[(val) => !!val || 'La dependencia es obligatoria']"
            >
              <template #prepend><q-icon name="business" color="primary" /></template>
            </q-select>

            <q-input
              outlined
              dense
              v-model="solicitud.objeto"
              type="textarea"
              autogrow
              maxlength="2000"
              label="Objeto contractual *"
              :rules="[
                (val) => !!String(val || '').trim() || 'El objeto contractual es obligatorio',
              ]"
            />

            <!-- Número del contrato en SECOP y fecha en que se firmó (van en el formato GCCON-F-088) -->
            <div class="row q-col-gutter-sm">
              <div class="col-12 col-sm-6">
                <q-input
                  v-model="solicitud.numeroSecop"
                  outlined
                  dense
                  label="Número del contrato en SECOP *"
                  placeholder="CO1.PCCNTR.1234567"
                  hint="Tal como aparece en SECOP II"
                  :rules="reglasSecop"
                  @blur="solicitud.numeroSecop = normalizarSecop(solicitud.numeroSecop)"
                >
                  <template #prepend>
                    <q-icon name="tag" color="primary" />
                  </template>
                </q-input>
              </div>
              <div class="col-12 col-sm-6">
                <q-input
                  v-model="solicitud.fechaContrato"
                  outlined
                  dense
                  readonly
                  label="Fecha del contrato *"
                  stack-label
                  hint="Fecha en que se firmó el contrato"
                  :rules="reglasFechaContrato"
                  @click="popupContrato && popupContrato.show()"
                >
                  <template #append>
                    <q-icon name="event" class="cursor-pointer" color="primary">
                      <q-popup-proxy
                        ref="popupContrato"
                        cover
                        transition-show="scale"
                        transition-hide="scale"
                      >
                        <q-date
                          v-model="solicitud.fechaContrato"
                          no-unset
                          mask="YYYY-MM-DD"
                          :options="opcionesFechaContrato"
                        >
                          <div class="row items-center justify-end">
                            <q-btn v-close-popup label="Listo" color="primary" flat />
                          </div>
                        </q-date>
                      </q-popup-proxy>
                    </q-icon>
                  </template>
                </q-input>
              </div>
            </div>

            <div class="row q-col-gutter-sm">
              <div class="col-12 col-sm-6">
                <q-input
                  outlined
                  dense
                  readonly
                  v-model="solicitud.fechaInicio"
                  label="Fecha de inicio *"
                  stack-label
                  hint="Desde hoy, en días hábiles (lunes a viernes no festivos)"
                  :rules="reglasFechaInicio"
                  @click="abrirCalendario($event, popupInicio)"
                >
                  <template #append>
                    <q-icon name="event" class="cursor-pointer" color="primary">
                      <q-popup-proxy
                        ref="popupInicio"
                        transition-show="scale"
                        transition-hide="scale"
                      >
                        <q-date
                          v-model="solicitud.fechaInicio"
                          no-unset
                          mask="YYYY-MM-DD"
                          :options="opcionesFechaInicio"
                        >
                          <div class="row items-center justify-end">
                            <q-btn v-close-popup label="Listo" color="primary" flat />
                          </div>
                        </q-date>
                      </q-popup-proxy>
                    </q-icon>
                  </template>
                </q-input>
              </div>
              <div class="col-12 col-sm-6">
                <q-input
                  outlined
                  dense
                  readonly
                  v-model="solicitud.fechaFin"
                  label="Fecha de terminación *"
                  stack-label
                  :hint="hintFechaFin"
                  :rules="reglasFechaFin"
                  @click="abrirCalendario($event, popupFin)"
                >
                  <template #append>
                    <q-icon name="event" class="cursor-pointer" color="primary">
                      <q-popup-proxy ref="popupFin" transition-show="scale" transition-hide="scale">
                        <q-date
                          v-model="solicitud.fechaFin"
                          no-unset
                          mask="YYYY-MM-DD"
                          :options="opcionesFechaFin"
                        >
                          <div class="row items-center justify-end">
                            <q-btn v-close-popup label="Listo" color="primary" flat />
                          </div>
                        </q-date>
                      </q-popup-proxy>
                    </q-icon>
                  </template>
                </q-input>
              </div>
            </div>

            <!-- 3. Inventario -->
            <div class="seccion-editar">
              <q-icon name="inventory_2" size="18px" /> Inventario de bienes
              <q-badge
                v-if="!cargandoBienes && !errorBienes"
                rounded
                color="grey-3"
                text-color="grey-9"
                :label="solicitud.bienes.length"
                class="q-ml-xs"
              />
            </div>
            <div v-if="cargandoBienes" class="row items-center q-gutter-sm text-grey-7 q-py-md">
              <q-spinner color="primary" size="20px" /> <span>Cargando inventario…</span>
            </div>
            <q-banner v-else-if="errorBienes" dense rounded class="bg-orange-1 text-warning">
              <template #avatar><q-icon name="warning_amber" color="warning" /></template>
              No se pudo cargar el inventario; los demás datos sí se pueden guardar.
            </q-banner>
            <InventarioBienes
              v-else
              ref="inventarioRef"
              v-model="solicitud.bienes"
              :mostrar-error="intentoGuardar"
              :disable="guardando"
            />
          </q-card-section>

          <q-separator />

          <q-card-actions class="q-pa-md">
            <div
              v-if="hayCambios"
              class="gt-xs text-caption text-grey-7 row items-center q-gutter-x-xs"
            >
              <q-icon name="edit" size="14px" /> <span>Cambios sin guardar</span>
            </div>
            <q-space />
            <q-btn flat no-caps label="Cancelar" color="grey-8" @click="cancelar" />
            <q-btn
              unelevated
              no-caps
              type="submit"
              color="positive"
              icon="save"
              label="Guardar cambios"
              :loading="guardando"
              :disable="cargandoBienes || !hayCambios"
            />
          </q-card-actions>
        </q-form>
      </q-card>
    </q-dialog>

    <!-- Diálogo Detalle de Novedades por Dependencia (Multi-Área) -->
    <q-dialog v-model="dialogoNovedades">
      <q-card style="width: 480px; max-width: 95vw" class="rounded-borders">
        <q-card-section class="row items-center no-wrap bg-red-1 text-negative q-py-sm">
          <q-avatar
            icon="report_problem"
            color="negative"
            text-color="white"
            size="md"
            class="q-mr-sm"
          />
          <div>
            <div class="text-subtitle1 text-weight-bold">
              Novedades Reportadas por Dependencia ({{ novedadesSeleccionadas.length }})
            </div>
            <div class="text-caption text-grey-8">
              {{
                solicitudSeleccionadaNovedad?.numeroSolicitud ||
                solicitudSeleccionadaNovedad?.numeroContrato
              }}
              — {{ solicitudSeleccionadaNovedad?.contratista }}
            </div>
          </div>
          <q-space />
          <q-btn icon="close" flat round dense v-close-popup />
        </q-card-section>

        <q-card-section class="q-pa-md">
          <q-banner rounded dense class="bg-amber-1 text-brown-9 q-mb-md border-amber">
            <template #avatar>
              <q-icon name="info" color="warning" />
            </template>
            <div class="text-caption">
              <strong>Procedimiento de Subsanación:</strong> El contratista solo debe acudir a las
              dependencias relacionadas a continuación para subsanar los requerimientos. Las
              aprobaciones y firmas de las demás áreas permanecen intactas y válidas.
            </div>
          </q-banner>

          <q-list bordered separator class="rounded-borders">
            <q-item v-for="(nov, idx) in novedadesSeleccionadas" :key="idx" class="q-py-md">
              <q-item-section avatar top>
                <q-avatar color="red-1" text-color="negative" icon="apartment" />
              </q-item-section>
              <q-item-section>
                <div class="row items-center justify-between">
                  <span class="text-subtitle2 text-weight-bold text-dark">{{
                    nov.dependencia
                  }}</span>
                  <q-badge color="negative" class="text-weight-bold q-px-xs"
                    >Pendiente de Subsanar</q-badge
                  >
                </div>
                <div class="text-body2 text-grey-9 q-mt-xs">
                  <strong>Novedad / Observación:</strong> {{ nov.motivo }}
                </div>
                <div v-if="nov.responsable" class="text-caption text-grey-7 q-mt-xs">
                  Responsable a cargo: {{ nov.responsable }}
                </div>
              </q-item-section>
            </q-item>
          </q-list>
        </q-card-section>

        <q-card-actions align="right" class="q-pa-md bg-grey-1">
          <q-btn flat label="Cerrar" color="grey-8" v-close-popup />
          <q-btn
            unelevated
            color="primary"
            icon="picture_as_pdf"
            label="Ver certificado GCCON-F-088"
            @click="verCertificado(solicitudSeleccionadaNovedad)"
            v-close-popup
          />
        </q-card-actions>
      </q-card>
    </q-dialog>
    <!-- Aprobación del supervisor: firma la fila 14 del formato -->
    <q-dialog v-model="dialogoAprobar" persistent>
      <q-card style="width: 640px; max-width: 95vw">
        <q-card-section>
          <div class="text-h6 text-weight-bold text-primary">Aprobar y firmar</div>
          <div class="text-body2 text-grey-8">
            Contrato {{ filaAprobar?.numeroContrato }} · {{ filaAprobar?.contratista }}. Su firma
            queda en la fila 14 del formato (Supervisor del contrato) y se abren las firmas de las
            dependencias.
          </div>
        </q-card-section>
        <q-card-section class="q-pt-none">
          <FirmaCanvas ref="canvasAprobarRef" />
        </q-card-section>
        <q-card-actions align="right" class="q-pa-md">
          <q-btn flat label="Cancelar" color="grey-8" v-close-popup />
          <q-btn
            unelevated
            color="positive"
            icon="task_alt"
            label="Aprobar y firmar"
            :loading="evaluandoId === filaAprobar?._id"
            @click="confirmarAprobacion"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <!-- Certificado de Mi Inventario (fila ALMACÉN E INVENTARIOS) -->
    <q-dialog v-model="dialogoCertificado">
      <q-card style="width: 560px; max-width: 95vw">
        <q-card-section>
          <div class="text-h6 text-weight-bold text-primary">Certificado de Mi Inventario</div>
          <div class="text-caption text-grey-7">Contrato {{ filaCertificado?.numeroContrato }}</div>
        </q-card-section>
        <q-card-section class="q-pt-none">
          <ol class="q-pl-md q-my-none text-body2">
            <li>Ingrese a Mi Inventario del SENA con el botón de abajo.</li>
            <li>Escriba su número de documento y genere el certificado de inventario.</li>
            <li>
              Descárguelo en PDF y adjúntelo aquí. Debe mostrar que no tiene elementos a su cargo.
            </li>
          </ol>
          <q-btn
            outline
            no-caps
            color="primary"
            icon="open_in_new"
            label="Abrir Mi Inventario (miinventario.sena.edu.co)"
            class="q-mt-md full-width"
            href="https://miinventario.sena.edu.co/Inicio.aspx"
            target="_blank"
            rel="noopener noreferrer"
          />
          <q-file
            v-model="archivoCertificado"
            outlined
            dense
            accept=".pdf,application/pdf"
            max-file-size="3145728"
            label="Certificado en PDF (máx. 3 MB)"
            class="q-mt-md"
            @rejected="
              $q.notify({ type: 'warning', message: 'Solo se acepta un PDF de máximo 3 MB.' })
            "
          >
            <template #prepend><q-icon name="picture_as_pdf" /></template>
          </q-file>
          <div v-if="filaCertificado?.tieneCertificado" class="text-caption text-teal q-mt-sm">
            Ya hay un certificado adjunto. Si sube otro, lo reemplaza.
            <a href="#" @click.prevent="verCertificadoInventario(filaCertificado)">Ver el actual</a>
          </div>
        </q-card-section>
        <q-card-actions align="right" class="q-pa-md">
          <q-btn flat label="Cerrar" color="grey-8" v-close-popup />
          <q-btn
            unelevated
            color="primary"
            icon="upload"
            label="Adjuntar"
            :disable="!archivoCertificado"
            :loading="subiendoCertificado"
            @click="guardarCertificado"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useRouter } from 'vue-router'
import { useSolicitudesStore } from '../stores/useSolicitudesStore.js'
import { useDependenciasStore } from '../stores/useDependenciasStore.js'
import { useAuthStore } from '../stores/authStore.js'
import { etiquetaEstado, colorEstado, compararEstados, ordenColumnaEstado } from '../utils/estados'
import {
  aISO,
  aDMY,
  reglasRangoFechas,
  plazoVencido,
  diasParaVencer,
  opcionesAmpliarPlazo,
  hayFechaParaAmpliar,
} from '../utils/rangoFechas.js'
import FirmaCanvas from '../components/FirmaCanvas.vue'
import {
  reglasSecop,
  normalizarSecop,
  reglasFechaContratoHasta,
  reglasTelefono as reglasTelefonoBase,
  limpiarTelefono,
  ponerTelefono,
} from '../utils/validaciones.js'
import { fechaISOColombia } from '../utils/fechas.js'

// Fecha del contrato: hasta hoy (hora de Colombia)
const hoyContrato = fechaISOColombia()
const reglasFechaContrato = reglasFechaContratoHasta(hoyContrato)
// En el calendario solo se pueden elegir días hasta hoy (q-date usa AAAA/MM/DD)
const opcionesFechaContrato = (dia) => dia <= hoyContrato.replace(/-/g, '/')
const popupContrato = ref(null)
import InventarioBienes from '../components/InventarioBienes.vue'
import BienesFaltantes from '../components/BienesFaltantes.vue'
import api from '../services/api'

const $q = useQuasar()
const router = useRouter()
const store = useSolicitudesStore()
const dependenciasStore = useDependenciasStore()
const auth = useAuthStore()

onMounted(async () => {
  // Desde el panel («Corregir», «Adjuntar certificado») llega el id de la solicitud por el estado del historial
  const idEditar = window.history.state?.editar
  const idAdjuntar = window.history.state?.adjuntar
  const carga = store.cargarSolicitudes ? store.cargarSolicitudes() : null
  if (dependenciasStore.cargarDependencias) {
    await dependenciasStore.cargarDependencias()
  }
  if (idEditar || idAdjuntar) {
    window.history.replaceState({ ...window.history.state, editar: null, adjuntar: null }, '')
    await carga
    const fila = (store.solicitudes || []).find((s) => String(s._id) === String(idEditar || idAdjuntar))
    if (fila && ['Borrador', 'Rechazado'].includes(fila.estado)) {
      if (idAdjuntar) abrirCertificado(fila)
      else editarSolicitud(fila)
    }
  }
})

// Solo dependencias activas; si la de la solicitud se desactivó después, se sigue mostrando
// (marcada como inactiva) para que el campo no quede con el código interno
const opcionesDependencias = computed(() =>
  (dependenciasStore.dependencias || [])
    .map((d) => ({
      id: String(d._idReal || d._id || d.id),
      nombre: d.nombre || d.nombre_dependencia,
      inactiva: d.estado === 'Inactiva',
    }))
    .filter((d) => !d.inactiva || d.id === String(solicitud.value?.dependenciaId || ''))
    .map((d) => ({ id: d.id, nombre: d.inactiva ? `${d.nombre} (inactiva)` : d.nombre })),
)

// Mismas reglas que al crear la solicitud (el servidor también las valida)
const reglasTelefono = reglasTelefonoBase()
// Como en el servidor: "no pasada" solo se exige a la fecha (inicio o terminación) que cambió
const {
  opcionesFechaInicio,
  opcionesFechaFin,
  hintFechaFin: textoHintFechaFin,
  reglasFechaInicio,
  reglasFechaFin,
} = reglasRangoFechas(
  () => solicitud.value.fechaInicio,
  () => solicitud.value.fechaFin,
  () => aISO(solicitud.value.fechaFin) !== aISO(solicitud.value.fechaFinOriginal),
  () => aISO(solicitud.value.fechaInicio) !== aISO(solicitud.value.fechaInicioOriginal),
)
const hintFechaFin = computed(textoHintFechaFin)

// El calendario se abre al tocar cualquier parte del campo (no solo el ícono), lo natural en celular
const popupInicio = ref(null)
const popupFin = ref(null)
function abrirCalendario(evento, popup) {
  if (evento.target?.closest?.('.q-field__append')) return
  popup?.show()
}

const puedeFirmar = computed(() => auth.tienePermiso(['RESPONSABLE_AREA']))

const esContratista = computed(() => auth.tienePermiso(['CONTRATISTA']))
const esSupervisor = computed(() => auth.tienePermiso(['SUPERVISOR']))
// El Supervisor también ve solicitudes de otros supervisores donde firma por una dependencia:
// aprobar o devolver solo aplica a las que él supervisa, o a las del coordinador al que apoya
// en la supervisión (puedeSupervisar lo calcula el servidor)
const esMiContrato = (fila) =>
  fila?.puedeSupervisar === true ||
  (esSupervisor.value &&
    String(fila?.supervisor_id?._id || fila?.supervisor_id || '') ===
      String(auth.usuario?.id || auth.usuario?._id || ''))
const esResponsableArea = computed(() => auth.tienePermiso(['RESPONSABLE_AREA']))
const esAdmin = computed(() => auth.tienePermiso(['ADMINISTRADOR']))

function normalizarTexto(txt) {
  return (txt || '')
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

const formRef = ref(null)
const filtro = ref('')
const dialogo = ref(false)
const paginationTable = ref({
  page: 1,
  rowsPerPage: 25,
  sortBy: null,
  descending: false,
})

function esRecienCreada(row) {
  if (!row) return false
  if (row.recienCreada) return true
  try {
    const con = normalizarTexto(row.numeroContrato || row.contrato)
    const sol = normalizarTexto(row.numeroSolicitud || row.solicitud)
    const id = normalizarTexto(row._id || row.id)
    const creadas = JSON.parse(sessionStorage.getItem('solicitudes_creadas_sesion') || '[]')
    return creadas.some((c) => {
      const nc = normalizarTexto(c)
      return nc && (nc === con || nc === sol || nc === id)
    })
  } catch {
    return false
  }
}

// Orden de la lista: primero por estado (las que esperan revisión arriba, ver PRIORIDAD_ESTADOS)
// y dentro de cada estado, las recién creadas en la sesión y luego las más recientes.
function ordenarSolicitudes(lista) {
  let creadasOrden = []
  try {
    creadasOrden = JSON.parse(sessionStorage.getItem('solicitudes_creadas_orden') || '[]')
  } catch {
    creadasOrden = []
  }

  const mapaTs = new Map()
  creadasOrden.forEach((item, index) => {
    const c = typeof item === 'string' ? item : item?.clave
    const t = typeof item === 'object' && item?.ts ? item.ts : Date.now() - index * 1000
    if (c) mapaTs.set(normalizarTexto(c), t)
  })

  return [...lista].sort((a, b) => {
    const porEstado = compararEstados(a.estado, b.estado)
    if (porEstado) return porEstado

    const aCon = normalizarTexto(a.numeroContrato || a.contrato)
    const aSol = normalizarTexto(a.numeroSolicitud || a.solicitud)
    const aId = normalizarTexto(a._id || a.id)

    const bCon = normalizarTexto(b.numeroContrato || b.contrato)
    const bSol = normalizarTexto(b.numeroSolicitud || b.solicitud)
    const bId = normalizarTexto(b._id || b.id)

    const aRecienteTs =
      (a.recienCreada && a.timestampCreacion) ||
      mapaTs.get(aCon) ||
      mapaTs.get(aSol) ||
      mapaTs.get(aId) ||
      (esRecienCreada(a) ? 1 : 0)

    const bRecienteTs =
      (b.recienCreada && b.timestampCreacion) ||
      mapaTs.get(bCon) ||
      mapaTs.get(bSol) ||
      mapaTs.get(bId) ||
      (esRecienCreada(b) ? 1 : 0)

    // Si uno fue recién creado en sesión y el otro no:
    if (aRecienteTs && !bRecienteTs) return -1
    if (!aRecienteTs && bRecienteTs) return 1
    if (aRecienteTs && bRecienteTs && aRecienteTs !== bRecienteTs) {
      return bRecienteTs - aRecienteTs
    }

    // Ordenar por fecha o createdAt más reciente
    const fA = new Date(a.createdAt || a.fechaSolicitud || a.fecha || 0).getTime()
    const fB = new Date(b.createdAt || b.fechaSolicitud || b.fecha || 0).getTime()
    if (fB !== fA) return fB - fA

    return 0
  })
}

const dialogoNovedades = ref(false)
const solicitudSeleccionadaNovedad = ref(null)
const novedadesSeleccionadas = ref([])

function obtenerNovedadesFila(fila) {
  if (!fila) return []
  if (Array.isArray(fila.novedades) && fila.novedades.length > 0) {
    return fila.novedades
  }
  if (Array.isArray(fila.firmas)) {
    const rechazadas = fila.firmas.filter((f) => f.estado === 'Rechazado' || f.rechazada)
    if (rechazadas.length > 0) {
      return rechazadas.map((f) => ({
        dependencia: f.dependenciaNombre || f.dependencia || 'Área',
        motivo:
          f.observacion ||
          f.motivo ||
          fila.observacionRechazo ||
          'Requerimiento pendiente de entrega',
        responsable: f.responsable || '',
      }))
    }
  }
  if (Array.isArray(fila.dependenciasRechazo) && fila.dependenciasRechazo.length > 0) {
    return fila.dependenciasRechazo.map((d) =>
      typeof d === 'string'
        ? {
            dependencia: d,
            motivo: fila.observacionRechazo || 'Requerimiento pendiente de entrega',
            responsable: '',
          }
        : d,
    )
  }
  if (fila.dependenciaRechazo || (fila.estado === 'Rechazado' && fila.observacionRechazo)) {
    return [
      {
        dependencia: fila.dependenciaRechazo || fila.dependencia || 'Área Evaluadora',
        motivo:
          fila.observacionRechazo ||
          fila.observaciones_supervisor ||
          'Requerimiento o bienes pendientes de entrega',
        responsable: fila.responsable || '',
      },
    ]
  }
  return []
}

function abrirModalNovedades(fila) {
  solicitudSeleccionadaNovedad.value = fila
  novedadesSeleccionadas.value = obtenerNovedadesFila(fila)
  dialogoNovedades.value = true
}

// El servidor ya entrega a cada rol solo lo que le corresponde (el contratista, las suyas; el
// supervisor, las que supervisa, las del coordinador al que apoya y las que firma por una
// dependencia a su cargo; el responsable, las de su área). Aquí solo se ordenan.
const todas = computed(() => ordenarSolicitudes(store.solicitudes || []))

// ---------------------------------------------------------------------------
// Filtros de la lista: estado, dependencia, supervisor y fecha de terminación. Se suman a la
// búsqueda de texto y se conservan (por usuario, en la pestaña) al ir al certificado y volver.
// ---------------------------------------------------------------------------
const CLAVE_FILTROS = `filtrosSolicitudes:${auth.usuario?.id || auth.usuario?._id || ''}`
const filtrosGuardados = (() => {
  try {
    return JSON.parse(sessionStorage.getItem(CLAVE_FILTROS) || '{}') || {}
  } catch {
    return {}
  }
})()
const filtroEstados = ref(Array.isArray(filtrosGuardados.estados) ? filtrosGuardados.estados : [])
const filtroDependencia = ref(filtrosGuardados.dependencia || null)
const filtroSupervisor = ref(filtrosGuardados.supervisor || null)
const filtroFinDesde = ref(filtrosGuardados.finDesde || '')
const filtroFinHasta = ref(filtrosGuardados.finHasta || '')

const nombreDependencia = (r) =>
  r.dependencia?.nombre_dependencia || (typeof r.dependencia === 'string' ? r.dependencia : '') || ''
const diaTerminacion = (r) => String(r.fecha_fin || '').slice(0, 10)
const contar = (filas, clave) => {
  const conteo = new Map()
  filas.forEach((r) => {
    const k = clave(r)
    if (k) conteo.set(k, (conteo.get(k) || 0) + 1)
  })
  return conteo
}

// Las opciones salen de las solicitudes que el usuario ve, con cuántas hay de cada una
const opcionesEstadoFiltro = computed(() => {
  const conteo = contar(todas.value, (r) => r.estado || 'Borrador')
  return [...conteo.keys()]
    .sort(compararEstados)
    .map((e) => ({ value: e, label: etiquetaEstado(e), total: conteo.get(e) }))
})
const opcionesDependenciaFiltro = computed(() => {
  const conteo = contar(todas.value, nombreDependencia)
  return [...conteo.keys()]
    .sort((a, b) => a.localeCompare(b, 'es'))
    .map((d) => ({ value: d, label: `${d} (${conteo.get(d)})` }))
})
const opcionesSupervisorFiltro = computed(() => {
  const conteo = contar(todas.value, (r) => r.supervisor || '')
  return [...conteo.keys()]
    .sort((a, b) => a.localeCompare(b, 'es'))
    .map((s) => ({ value: s, label: `${s} (${conteo.get(s)})` }))
})
const textoEstadosElegidos = computed(() => {
  const n = filtroEstados.value.length
  if (!n) return ''
  if (n === 1) return etiquetaEstado(filtroEstados.value[0])
  return `${n} estados`
})

const hayFiltros = computed(
  () =>
    filtroEstados.value.length > 0 ||
    !!filtroDependencia.value ||
    !!filtroSupervisor.value ||
    !!filtroFinDesde.value ||
    !!filtroFinHasta.value,
)

const rows = computed(() =>
  todas.value.filter((r) => {
    if (filtroEstados.value.length && !filtroEstados.value.includes(r.estado || 'Borrador')) return false
    if (filtroDependencia.value && nombreDependencia(r) !== filtroDependencia.value) return false
    if (filtroSupervisor.value && (r.supervisor || '') !== filtroSupervisor.value) return false
    if (filtroFinDesde.value || filtroFinHasta.value) {
      const dia = diaTerminacion(r)
      if (!dia) return false
      if (filtroFinDesde.value && dia < filtroFinDesde.value) return false
      if (filtroFinHasta.value && dia > filtroFinHasta.value) return false
    }
    return true
  }),
)

const resumenFiltros = computed(() => {
  const total = todas.value.length
  const visibles = filtro.value ? metodoFiltro(rows.value, filtro.value).length : rows.value.length
  if (!hayFiltros.value && !filtro.value) return `${total} ${total === 1 ? 'solicitud' : 'solicitudes'}`
  return `Mostrando ${visibles} de ${total}`
})

function limpiarFiltros() {
  filtroEstados.value = []
  filtroDependencia.value = null
  filtroSupervisor.value = null
  filtroFinDesde.value = ''
  filtroFinHasta.value = ''
}

watch([filtroEstados, filtroDependencia, filtroSupervisor, filtroFinDesde, filtroFinHasta, filtro], () => {
  // Al filtrar se vuelve a la primera página
  paginationTable.value = { ...paginationTable.value, page: 1 }
  try {
    sessionStorage.setItem(
      CLAVE_FILTROS,
      JSON.stringify({
        estados: filtroEstados.value,
        dependencia: filtroDependencia.value,
        supervisor: filtroSupervisor.value,
        finDesde: filtroFinDesde.value || '',
        finHasta: filtroFinHasta.value || '',
      }),
    )
  } catch {
    // sin almacenamiento de sesión: los filtros solo duran mientras la vista está abierta
  }
})

const formularioVacio = () => ({
  _id: null,
  numeroSolicitud: '',
  numeroContrato: '',
  contratista: '',
  supervisor: '',
  identificacion: '',
  telefono: '',
  dependenciaId: null,
  objeto: '',
  numeroSecop: '',
  fechaContrato: '',
  fechaInicio: '',
  fechaFin: '',
  fechaFinOriginal: '',
  fechaInicioOriginal: '',
  observacionRechazo: '',
  bienes: [],
})
const solicitud = ref(formularioVacio())
const guardando = ref(false)
const cargandoBienes = ref(false)
const errorBienes = ref(false)
const intentoGuardar = ref(false)
const inventarioRef = ref(null)
// Copia de lo que había al abrir el diálogo, para saber si hay algo que guardar
const original = ref('')
const huella = (sol) =>
  JSON.stringify({
    identificacion: String(sol.identificacion || '').trim(),
    telefono: String(sol.telefono || '').trim(),
    dependenciaId: sol.dependenciaId,
    objeto: String(sol.objeto || '').trim(),
    numeroSecop: normalizarSecop(sol.numeroSecop),
    fechaContrato: sol.fechaContrato || '',
    fechaInicio: aISO(sol.fechaInicio),
    fechaFin: aISO(sol.fechaFin),
    bienes: (sol.bienes || []).map((b) => [
      b.descripcion,
      b.codigo_inventario,
      b.cantidad,
      b.estado_bien,
    ]),
  })
const hayCambios = computed(
  () => !!solicitud.value._id && huella(solicitud.value) !== original.value,
)

const columns = [
  {
    name: 'numeroSolicitud',
    label: 'Solicitud',
    field: (row) => row.numeroSolicitud || row.solicitud || row.codigo || row.id || 'N/A',
    align: 'left',
    sortable: true,
  },
  {
    name: 'numeroContrato',
    label: 'Contrato',
    field: (row) => row.numeroContrato || row.contrato || row.numero_contrato || 'N/A',
    align: 'left',
    sortable: true,
  },
  {
    name: 'contratista',
    label: 'Contratista',
    field: (row) =>
      row.contratista ||
      row.nombreContratista ||
      row.nombre_contratista ||
      row.usuario?.nombre_completo ||
      row.usuario?.nombre ||
      'Contratista',
    align: 'left',
    sortable: true,
  },
  {
    name: 'dependencia',
    label: 'Dependencia',
    field: (row) =>
      row.dependencia?.nombre_dependencia || row.dependencia || row.nombreDependencia || '—',
    align: 'left',
    sortable: true,
  },
  {
    name: 'estado',
    label: 'Estado',
    field: (row) => etiquetaEstado(row.estado),
    align: 'center',
    sortable: true,
    sort: ordenColumnaEstado,
  },
  {
    name: 'acciones',
    label: 'Acciones',
    field: 'acciones',
    // A la izquierda: el formato y el inventario quedan en la misma posición en todas las filas
    align: 'left',
  },
]

function metodoFiltro(filas, termino) {
  const t = (termino || '').toLowerCase().trim()
  if (!t) return filas
  return filas.filter((r) => {
    const texto = [
      r.numeroSolicitud,
      r.solicitud,
      r.codigo,
      r.id,
      r.numeroContrato,
      r.contrato,
      r.contratista,
      r.nombreContratista,
      r.dependencia,
      r.responsable,
      r.documentoContratista,
      r.estado,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return texto.includes(t)
  })
}

// Trámite lineal (coincide con backend/src/utils/flujo.js):
//   el contratista edita y envía en Borrador o Rechazado; el supervisor aprueba lo que está
//   En revisión (EnProceso) y puede devolver lo que está en revisión o en firmas.
const ESTADOS_EDITABLES = ['Borrador', 'Rechazado']
const ESTADOS_EVALUABLES = ['EnProceso']
const ESTADOS_DEVOLVIBLES = ['EnProceso', 'Pendiente de Firmas']
// Estados en los que el coordinador puede pedirle la solicitud a su apoyo (o este la atiende)
const ESTADOS_CON_APOYO = ['EnProceso', 'Pendiente de Firmas']
const evaluandoId = ref(null)
const enviandoId = ref(null)

function enviarSolicitud(fila) {
  if (!fila.tieneCertificado) {
    $q.notify({
      type: 'warning',
      message: 'Antes de enviar, adjunte el certificado de Mi Inventario.',
    })
    abrirCertificado(fila)
    return
  }
  $q.dialog({
    title: 'Enviar a revisión',
    message: `¿Enviar la solicitud del contrato ${fila.numeroContrato} a su supervisor? Mientras la revisa no podrá modificarla.`,
    cancel: { label: 'Cancelar', flat: true },
    ok: { label: 'Enviar', color: 'positive', unelevated: true, icon: 'send' },
    persistent: true,
  }).onOk(async () => {
    enviandoId.value = fila._id
    try {
      const r = await store.enviarSolicitud(fila._id)
      $q.notify({ type: 'positive', message: r?.mensaje || 'Solicitud enviada a su supervisor.' })
    } catch (e) {
      $q.notify({
        type: 'negative',
        message: e.response?.data?.mensaje || 'No se pudo enviar la solicitud.',
      })
    } finally {
      enviandoId.value = null
    }
  })
}

// El supervisor aprueba firmando la fila 14 del formato
const dialogoAprobar = ref(false)
const filaAprobar = ref(null)
const canvasAprobarRef = ref(null)

function aprobarSolicitud(fila) {
  filaAprobar.value = fila
  dialogoAprobar.value = true
}

async function confirmarAprobacion() {
  const fila = filaAprobar.value
  const firma = canvasAprobarRef.value?.exportarBase64?.()
  if (!firma) {
    $q.notify({ type: 'warning', message: 'Dibuje, pegue o cargue su firma para aprobar.' })
    return
  }
  evaluandoId.value = fila._id
  try {
    const r = await store.evaluarSolicitud(fila._id, true, '', firma)
    dialogoAprobar.value = false
    $q.notify({ type: 'positive', message: r?.mensaje || 'Solicitud aprobada y firmada.' })
  } catch (e) {
    $q.notify({
      type: 'negative',
      message: e.response?.data?.mensaje || 'No se pudo aprobar la solicitud.',
    })
  } finally {
    evaluandoId.value = null
  }
}

// Certificado de Mi Inventario
const dialogoCertificado = ref(false)
const filaCertificado = ref(null)
const archivoCertificado = ref(null)
const subiendoCertificado = ref(false)

function abrirCertificado(fila) {
  filaCertificado.value = fila
  archivoCertificado.value = null
  dialogoCertificado.value = true
}

async function guardarCertificado() {
  if (!archivoCertificado.value || !filaCertificado.value) return
  subiendoCertificado.value = true
  try {
    await store.subirCertificado(filaCertificado.value._id, archivoCertificado.value)
    dialogoCertificado.value = false
    $q.notify({
      type: 'positive',
      message: 'Certificado adjuntado. Ya puede enviar la solicitud a revisión.',
    })
  } catch (e) {
    $q.notify({
      type: 'negative',
      message: e.response?.data?.mensaje || 'No se pudo adjuntar el certificado.',
    })
  } finally {
    subiendoCertificado.value = false
  }
}

async function verCertificadoInventario(fila) {
  try {
    await store.descargarCertificado(fila._id)
  } catch {
    $q.notify({ type: 'negative', message: 'No se pudo abrir el certificado de Mi Inventario.' })
  }
}

function devolverSolicitud(fila) {
  $q.dialog({
    title: 'Devolver al contratista',
    message: `Indique el motivo. La solicitud del contrato ${fila.numeroContrato} volverá a Borrador para que el contratista la corrija. Mientras tanto solo él la ve: volverá a su revisión cuando la reenvíe.`,
    prompt: {
      model: '',
      type: 'textarea',
      // Sin texto el botón queda deshabilitado: la pista explica por qué
      hint: 'Obligatorio. El contratista verá este motivo.',
      counter: true,
      maxlength: 1000,
      isValid: (v) => !!v && v.trim().length > 0 && v.length <= 1000,
    },
    cancel: { label: 'Cancelar', flat: true },
    ok: { label: 'Devolver', color: 'negative', unelevated: true },
    persistent: true,
  }).onOk(async (observacion) => {
    evaluandoId.value = fila._id
    try {
      const r = await store.evaluarSolicitud(fila._id, false, observacion.trim())
      $q.notify({ type: 'warning', message: r?.mensaje || 'Solicitud devuelta a Borrador.' })
    } catch (e) {
      $q.notify({
        type: 'negative',
        message: e.response?.data?.mensaje || 'No se pudo devolver la solicitud.',
      })
    } finally {
      evaluandoId.value = null
    }
  })
}

// ---- El coordinador le pide a su apoyo de supervisión que atienda una solicitud ----
const pidiendoApoyoId = ref(null)
const miId = () => String(auth.usuario?.id || auth.usuario?._id || '')
// Solo el coordinador asignado (no su apoyo) pide o retoma
const esCoordinadorAsignado = (fila) =>
  esSupervisor.value && String(fila?.supervisor_id?._id || fila?.supervisor_id || '') === miId()
// En revisión, o en firmas de las áreas si el coordinador tiene una casilla suya por firmar
// (p. ej. la de entrega del carné). Retomar se puede siempre que esté pedida.
const puedePedirApoyo = (fila) =>
  esCoordinadorAsignado(fila) &&
  (fila.estado === 'EnProceso' ||
    (fila.estado === 'Pendiente de Firmas' &&
      (!!fila.atencionApoyo || fila.coordinadorCasillaPendiente)))
const nombreApoyoPedido = (fila) => fila?.atencionApoyo?.apoyo?.nombre_completo || 'su apoyo'
const textoChipPedidoApoyo = (fila) => {
  if (esCoordinadorAsignado(fila)) return `Pedida a ${nombreApoyoPedido(fila)}`
  if (fila.comoApoyoSupervision) return 'Le piden atenderla'
  return `La atiende ${nombreApoyoPedido(fila)}`
}
const textoPedidoApoyo = (fila) => {
  const quien = fila.comoApoyoSupervision
    ? `${fila.supervisor || 'El coordinador'} le pidió que la atienda usted.`
    : `Se le pidió a ${nombreApoyoPedido(fila)}, apoyo de supervisión, que la atienda.`
  // La nota es entre el coordinador y su apoyo
  return fila.atencionApoyo?.nota && !esContratista.value
    ? `${quien} Nota: ${fila.atencionApoyo.nota}`
    : quien
}

function pedirApoyo(fila) {
  $q.dialog({
    title: 'Pedir a mi apoyo que la atienda',
    message:
      fila.estado === 'Pendiente de Firmas'
        ? `Se le enviará un correo a su apoyo de supervisión para que firme (o rechace) en su nombre la casilla que usted tiene pendiente en la solicitud del contrato ${fila.numeroContrato}. Puede retomarla cuando quiera.`
        : `Se le enviará un correo a su apoyo de supervisión para que revise la solicitud del contrato ${fila.numeroContrato} y la apruebe o la devuelva. Puede retomarla cuando quiera.`,
    prompt: {
      model: '',
      type: 'textarea',
      hint: 'Opcional. Por ejemplo: «Estoy en comisión hasta el viernes».',
      counter: true,
      maxlength: 300,
      isValid: (v) => (v || '').length <= 300,
    },
    cancel: { label: 'Cancelar', flat: true },
    ok: { label: 'Pedírselo', color: 'deep-orange', unelevated: true },
    persistent: true,
  }).onOk(async (nota) => {
    pidiendoApoyoId.value = fila._id
    try {
      const r = await store.pedirApoyo(fila._id, (nota || '').trim())
      $q.notify({ type: 'positive', message: r?.mensaje || 'Se le pidió a su apoyo.' })
    } catch (e) {
      $q.notify({
        type: 'negative',
        message: e.response?.data?.mensaje || 'No se pudo pedir al apoyo.',
      })
    } finally {
      pidiendoApoyoId.value = null
    }
  })
}

function retomarSolicitud(fila) {
  $q.dialog({
    title: 'Retomar la solicitud',
    message: `Volverá a atender usted la solicitud del contrato ${fila.numeroContrato}. Se le avisará a ${nombreApoyoPedido(fila)} que ya no necesita revisarla.`,
    cancel: { label: 'Cancelar', flat: true },
    ok: { label: 'Retomar', color: 'primary', unelevated: true },
    persistent: true,
  }).onOk(async () => {
    pidiendoApoyoId.value = fila._id
    try {
      const r = await store.retirarPedidoApoyo(fila._id)
      $q.notify({ type: 'positive', message: r?.mensaje || 'Retomó la solicitud.' })
    } catch (e) {
      $q.notify({
        type: 'negative',
        message: e.response?.data?.mensaje || 'No se pudo retomar la solicitud.',
      })
    } finally {
      pidiendoApoyoId.value = null
    }
  })
}

// ---- Plazo de la solicitud ----
const ESTADOS_EN_CURSO = ['EnProceso', 'Pendiente de Firmas', 'Pendiente de Firma del Contratista']
const DIAS_AVISO_PLAZO = 3
const vencePronto = (fila) => {
  if (!ESTADOS_EN_CURSO.includes(fila?.estado)) return false
  const dias = diasParaVencer(fila)
  return dias !== null && dias >= 0 && dias <= DIAS_AVISO_PLAZO
}
const textoVencePronto = (fila) => {
  const dias = diasParaVencer(fila)
  return dias === 0 ? 'Vence hoy' : `Vence en ${dias} día${dias === 1 ? '' : 's'}`
}
const textoPlazoVencido = (fila) => {
  const fecha = aDMY(fila.fecha_fin)
  if (['Borrador', 'Rechazado'].includes(fila.estado)) {
    return esContratista.value
      ? `La fecha de terminación (${fecha}) ya pasó. Actualice la fecha de inicio y la de terminación antes de enviarla.`
      : `La fecha de terminación (${fecha}) ya pasó. El contratista debe actualizar las fechas.`
  }
  return esContratista.value
    ? `La fecha de terminación (${fecha}) ya pasó. El trámite sigue: su supervisor puede ampliar el plazo.`
    : `La fecha de terminación (${fecha}) ya pasó. El trámite sigue; puede ampliar el plazo.`
}
const puedeAmpliarPlazo = (fila) =>
  ESTADOS_EN_CURSO.includes(fila?.estado) && (esAdmin.value || esMiContrato(fila))

const dialogoPlazo = ref(false)
const filaPlazo = ref(null)
const nuevaFechaPlazo = ref(null)
const motivoPlazo = ref('')
const ampliandoPlazo = ref(false)
// Además de las reglas generales, la nueva fecha debe ser posterior a la actual
const opcionesNuevaFecha = (fecha) =>
  opcionesAmpliarPlazo(fecha) &&
  (!filaPlazo.value?.fecha_fin || aISO(fecha) > aISO(filaPlazo.value.fecha_fin))

function abrirAmpliarPlazo(fila) {
  filaPlazo.value = fila
  nuevaFechaPlazo.value = null
  motivoPlazo.value = ''
  dialogoPlazo.value = true
}

async function confirmarAmpliarPlazo() {
  if (!filaPlazo.value || !nuevaFechaPlazo.value) return
  ampliandoPlazo.value = true
  try {
    const r = await store.ampliarPlazo(
      filaPlazo.value._id,
      aISO(nuevaFechaPlazo.value),
      motivoPlazo.value.trim(),
    )
    dialogoPlazo.value = false
    $q.notify({
      type: 'positive',
      message: r?.mensaje || 'Plazo ampliado.',
      caption:
        r?.correo_enviado === false
          ? 'No se pudo enviar el correo al contratista; avísele por otro medio.'
          : undefined,
    })
  } catch (e) {
    $q.notify({
      type: 'negative',
      message: e.response?.data?.mensaje || 'No se pudo ampliar el plazo.',
    })
  } finally {
    ampliandoPlazo.value = false
  }
}

function irAFirmar(fila) {
  if (!auth.tienePermiso(['RESPONSABLE_AREA'])) {
    $q.notify({
      type: 'warning',
      message:
        'Las casillas de las dependencias las firman sus responsables.',
      icon: 'lock',
    })
    return
  }
  if (fila.estado === 'Rechazado') {
    $q.dialog({
      title: 'Solicitud rechazada',
      message: `Una dependencia rechazó esta solicitud y no se puede firmar hasta que el contratista la corrija y la vuelva a enviar.

Motivo: "${fila.observacionRechazo || fila.observaciones_supervisor || 'Presenta novedades o bienes pendientes por subsanar.'}"`,
      color: 'negative',
      icon: 'block',
      ok: {
        label: 'Ver detalle',
        color: 'negative',
        unelevated: true,
      },
      cancel: {
        label: 'Cerrar',
        flat: true,
        color: 'grey-8',
      },
    }).onOk(() => {
      const codigo =
        fila.numeroSolicitud ||
        fila.solicitud ||
        fila.codigo ||
        fila.numeroContrato ||
        fila.contrato
      router.push({
        name: 'firmas',
        query: { codigo: codigo },
      })
    })
    return
  }
  const codigo = fila._id || fila.numeroContrato
  router.push({
    name: 'firmas',
    query: { codigo: codigo },
  })
}

// Abre el certificado con el recuadro de firma del contratista listo
function firmarComoContratista(fila) {
  router.push({
    name: 'certificado-pdf',
    query: { codigo: fila._id || fila.numeroContrato, firmar: '1' },
  })
}

function verCertificado(fila) {
  // El certificado carga todos sus datos desde el servidor a partir del _id
  router.push({
    name: 'certificado-pdf',
    query: { codigo: fila._id || fila.numeroContrato },
  })
}

async function guardarSolicitud() {
  intentoGuardar.value = true
  if (formRef.value && !(await formRef.value.validate(true))) return
  // Un bien escrito sin pulsar "Agregar bien" se agrega; si quedó incompleto, se avisa
  if (inventarioRef.value && !inventarioRef.value.confirmarPendiente()) {
    $q.notify({
      type: 'warning',
      message: inventarioRef.value.mensaje || 'Complete el bien que está escribiendo o bórrelo.',
    })
    return
  }
  const conInventario = !errorBienes.value
  if (conInventario && !solicitud.value.bienes.length) {
    $q.notify({ type: 'warning', message: 'Agregue al menos un bien al inventario.' })
    return
  }
  guardando.value = true
  try {
    // Solo se guarda si el servidor lo acepta (contrato en Borrador o Rechazado)
    await store.actualizarSolicitud(solicitud.value._id, {
      telefono: limpiarTelefono(solicitud.value.telefono),
      dependencia: solicitud.value.dependenciaId,
      objeto_contractual: String(solicitud.value.objeto || '').trim(),
      numero_secop: normalizarSecop(solicitud.value.numeroSecop),
      fecha_contrato: solicitud.value.fechaContrato || null,
      fecha_inicio: aISO(solicitud.value.fechaInicio),
      fecha_fin: aISO(solicitud.value.fechaFin),
      bienes: conInventario
        ? solicitud.value.bienes.map((b) => ({
            descripcion: b.descripcion,
            codigo_inventario: b.codigo_inventario,
            cantidad: b.cantidad || 1,
            estado_bien: b.estado_bien || 'Bueno',
          }))
        : undefined,
    })
    $q.notify({ type: 'positive', message: 'Solicitud actualizada correctamente.', timeout: 2500 })
    limpiarFormulario()
  } catch (err) {
    $q.notify({
      type: 'negative',
      message: err.response?.data?.mensaje || 'No se pudo guardar la solicitud en el servidor.',
      timeout: 4000,
    })
  } finally {
    guardando.value = false
  }
}

async function editarSolicitud(fila) {
  intentoGuardar.value = false
  errorBienes.value = false
  solicitud.value = {
    ...formularioVacio(),
    _id: fila._id,
    numeroSolicitud: fila.numeroSolicitud || '',
    numeroContrato: fila.numeroContrato || '',
    contratista: fila.contratista || '',
    supervisor: fila.supervisor || '',
    identificacion: fila.identificacion || '',
    telefono: fila.telefono || '',
    dependenciaId: fila.dependencia_id ? String(fila.dependencia_id) : null,
    objeto: fila.objeto_contractual || '',
    numeroSecop: fila.numero_secop || '',
    fechaContrato: fila.fecha_contrato ? String(fila.fecha_contrato).slice(0, 10) : '',
    fechaInicio: aISO(fila.fecha_inicio),
    fechaFin: aISO(fila.fecha_fin),
    fechaFinOriginal: aISO(fila.fecha_fin),
    fechaInicioOriginal: aISO(fila.fecha_inicio),
    observacionRechazo: fila.observacionRechazo || '',
    bienesFaltantes: fila.bienesFaltantes || [],
    bienes: [],
  }
  original.value = huella(solicitud.value)
  dialogo.value = true

  // El inventario se trae del detalle del contrato
  cargandoBienes.value = true
  try {
    const { data } = await api.get(`/contratos/${fila._id}`)
    const bienes = (data?.bienes || []).map((b) => ({
      descripcion: b.descripcion || '',
      codigo_inventario: b.codigo_inventario || '',
      cantidad: b.cantidad || 1,
      estado_bien: b.estado_bien || 'Bueno',
    }))
    if (solicitud.value._id === fila._id) {
      solicitud.value.bienes = bienes
      original.value = huella(solicitud.value)
    }
  } catch (e) {
    console.warn('No se pudo cargar el inventario:', e.message)
    errorBienes.value = true
  } finally {
    cargandoBienes.value = false
  }
}

function cancelar() {
  limpiarFormulario()
}

function limpiarFormulario() {
  solicitud.value = formularioVacio()
  dialogo.value = false
  if (formRef.value) {
    formRef.value.resetValidation()
  }
}
</script>

<style scoped>
.dialogo-editar {
  width: 720px;
  max-width: 95vw;
  max-height: 92vh;
}

.dialogo-editar__cuerpo {
  overflow-y: auto;
}

.seccion-editar {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 20px 0 10px;
  padding-bottom: 6px;
  border-bottom: 1px solid #e6ece3;
  color: #2b8a00;
  font-weight: 600;
  font-size: 0.95rem;
}

.dialogo-editar__fijos {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 8px 16px;
  padding: 10px 14px;
  border-radius: 8px;
  background: #f5f7f5;
  border: 1px solid #e0e6e0;
}

.banner {
  display: flex;
  align-items: center;
  gap: 10px;
  border-radius: 8px;
  padding: 14px 18px;
  font-weight: 600;
  margin-bottom: 18px;
}

.banner-exito {
  background: #e8f5e9;
  color: #2e7d32;
  border: 1px solid #c8e6c9;
}

.banner-error {
  background: #fdecea;
  color: #c62828;
  border: 1px solid #f5c6c0;
}

.campo {
  margin-bottom: 16px;
}

.campo label {
  display: block;
  font-size: 13px;
  font-weight: 700;
  color: #444;
  margin-bottom: 6px;
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 48px 24px;
}

.empty-titulo {
  color: #d32f2f;
  font-size: 22px;
  font-weight: 700;
  margin-top: 12px;
}

.empty-msj {
  color: #6b7280;
  font-size: 16px;
  margin-top: 8px;
  max-width: 440px;
}
</style>
