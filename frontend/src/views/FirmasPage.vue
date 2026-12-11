<template>
  <q-page class="q-pa-lg">
    <!-- Encabezado Adaptativo por Rol -->
    <div class="row items-center justify-between q-mb-lg">
      <div>
        <div class="text-h4 text-primary text-weight-bold">
          {{ esContratista ? 'Seguimiento de su paz y salvo' : 'Firmas de las áreas' }}
        </div>
        <div class="text-subtitle2 text-grey-7">
          {{ esContratista ? 'Avance de las firmas de su paz y salvo' : 'Casillas de las dependencias a su cargo' }}
          {{ solicitudActual ? ` · Solicitud ${etiquetaSolicitud}` : '' }}
        </div>
      </div>

      <div class="q-gutter-sm">
        <q-btn
          v-if="solicitudActual"
          outline
          color="primary"
          icon="list"
          label="Ver todas"
          @click="volverALista"
        />
        <q-btn
          v-if="solicitudActual?.tieneCertificado"
          color="teal"
          icon="inventory_2"
          label="Certificado de Mi Inventario"
          unelevated
          @click="verCertificadoInventario"
        />
        <q-btn
          v-if="solicitudActual"
          color="red-7"
          icon="picture_as_pdf"
          label="Ver certificado"
          unelevated
          @click="imprimirCertificado"
        />
      </div>
    </div>

    <!-- Si no se especificó un código o no se encuentra -->
    <div v-if="!solicitudActual">
      <q-card flat bordered class="q-pa-md q-mb-lg">
        <q-card-section>
          <div class="text-h6 text-primary text-weight-bold q-mb-xs">
            {{ esContratista ? 'Mis solicitudes de paz y salvo' : 'Firmas pendientes de su área' }}
          </div>
          <div class="text-caption text-grey-7 q-mb-md">
            {{
              esContratista
                ? 'Consulte el avance de su trámite. Cuando todas las dependencias firmen, podrá firmar usted.'
                : 'Solicitudes aprobadas por el supervisor que esperan la firma de una dependencia a su cargo. Revise los bienes y firme la casilla o recházela con observaciones.'
            }}
          </div>

          <q-table
            class="tabla-movil"
            flat
            bordered
            :rows="solicitudesParaBandeja"
            :columns="columnasBandeja"
            row-key="id"
            wrap-cells
            :loading="cargandoBandeja"
            :no-data-label="
              esContratista
                ? 'No hay solicitudes registradas'
                : avisoBandeja || 'No tiene firmas pendientes. ¡Todo al día!'
            "
          >
            <template #body-cell-dependencia="props">
              <q-td :props="props">
                <template v-if="props.row.areasPendientes?.length">
                  <q-badge
                    v-for="area in props.row.areasPendientes"
                    :key="area"
                    color="amber-2"
                    text-color="brown-9"
                    class="q-mr-xs q-pa-xs"
                  >
                    <q-icon name="draw" size="12px" class="q-mr-xs" />{{ area }}
                  </q-badge>
                </template>
                <span v-else>{{ props.value }}</span>
              </q-td>
            </template>
            <template #body-cell-estado="props">
              <q-td :props="props" class="text-center">
                <q-badge :color="colorEstado(props.row.estado)" class="text-weight-bold q-pa-xs">
                  {{ etiquetaEstado(props.row.estado) }}
                </q-badge>
                <div v-if="plazoVencido(props.row)" class="q-mt-xs">
                  <q-chip
                    dense
                    size="xs"
                    color="red-1"
                    text-color="negative"
                    icon="event_busy"
                    class="q-ma-none text-weight-bold"
                  >
                    Plazo vencido
                    <q-tooltip class="bg-grey-9 text-caption">
                      La fecha de terminación ({{ aDMY(props.row.fecha_fin) }}) ya pasó
                    </q-tooltip>
                  </q-chip>
                </div>
              </q-td>
            </template>

            <template #body-cell-acciones="props">
              <q-td :props="props">
                <div class="acciones-fila">
                  <!-- Para CONTRATISTA: Botón según estado -->
                  <template v-if="esContratista">
                    <q-btn
                      v-if="props.row.estado === 'Rechazado'"
                      flat
                      dense
                      color="negative"
                      icon="report_problem"
                      @click="irADetalle(props.row)"
                      aria-label="Ver la novedad reportada"
                      class="btn-accion btn-accion--alerta"
                    >
                      <q-tooltip>Ver la novedad reportada</q-tooltip>
                    </q-btn>
                    <q-btn
                      v-else-if="props.row.estado === 'Firmado' || props.row.estado === 'Finalizado'"
                      flat
                      dense
                      color="positive"
                      icon="verified"
                      @click="irADetalle(props.row)"
                      aria-label="Ver el paz y salvo y sus firmas"
                      class="btn-accion btn-accion--ver"
                    >
                      <q-tooltip>Ver el paz y salvo y sus firmas</q-tooltip>
                    </q-btn>
                    <q-btn
                      v-else
                      flat
                      dense
                      color="warning"
                      icon="visibility"
                      @click="irADetalle(props.row)"
                      aria-label="Ver el estado del trámite"
                      class="btn-accion btn-accion--ver"
                    >
                      <q-tooltip>Ver el estado del trámite</q-tooltip>
                    </q-btn>
                  </template>

                  <!-- Quien firma (Responsable de Área o Supervisor con dependencia a cargo): la bandeja
                       solo trae solicitudes con una casilla pendiente de su área -->
                  <template v-else-if="!esContratista">
                    <!-- Botón Firmar / Dictamen Positivo -->
                    <q-btn
                      unelevated
                      dense
                      no-caps
                      color="positive"
                      icon="draw"
                      label="Firmar"
                      class="q-px-sm btn-accion-principal"
                      @click="seleccionarYFirmar(props.row)"
                    >
                      <q-tooltip>Firmar la casilla de su dependencia</q-tooltip>
                    </q-btn>

                    <!-- Botón Rechazar / Novedad con Observaciones o Bienes Faltantes -->
                    <q-btn
                      flat
                      dense
                      color="negative"
                      icon="report_problem"
                      @click="abrirModalRechazo(props.row)"
                      aria-label="Rechazar e indicar la novedad"
                      class="btn-accion btn-accion--alerta"
                    >
                      <q-tooltip>Rechazar e indicar la novedad</q-tooltip>
                    </q-btn>

                    <!-- Botón Revisar Detalle e Inventario -->
                    <q-btn
                      flat
                      dense
                      color="positive"
                      icon="inventory_2"
                      @click="irADetalle(props.row)"
                      aria-label="Ver los bienes del inventario"
                      class="btn-accion btn-accion--ver"
                    >
                      <q-tooltip>Ver los bienes del inventario</q-tooltip>
                    </q-btn>
                  </template>

                  <!-- Para Otros Roles (Supervisor / Administrador): Solo consulta de detalle -->
                  <template v-else>
                    <q-btn
                      flat
                      dense
                      color="primary"
                      icon="inventory_2"
                      @click="irADetalle(props.row)"
                      aria-label="Ver los bienes del inventario"
                      class="btn-accion btn-accion--ver"
                    >
                      <q-tooltip>Ver los bienes del inventario</q-tooltip>
                    </q-btn>
                  </template>

                  <!-- Ver el certificado GCCON-F-088 -->
                  <q-btn
                    flat
                    dense
                    color="red-7"
                    icon="description"
                    @click="verPdfFila(props.row)"
                    aria-label="Ver el formato GCCON-F-088"
                    class="btn-accion btn-accion--ver"
                  >
                    <q-tooltip>Ver el formato GCCON-F-088</q-tooltip>
                  </q-btn>
                </div>
              </q-td>
            </template>
          </q-table>
        </q-card-section>
      </q-card>

      <!-- Historial: casillas que su área ya firmó o rechazó (solo consulta) -->
      <q-card v-if="!esContratista" flat bordered class="q-pa-md">
        <q-card-section>
          <div class="text-h6 text-primary text-weight-bold q-mb-xs">
            Historial de firmas de su área
          </div>
          <div class="text-caption text-grey-7 q-mb-md">
            Casillas ya firmadas o rechazadas. Solo consulta.
          </div>
          <q-table
            class="tabla-movil"
            flat
            bordered
            :rows="historialFirmas"
            :columns="columnasHistorial"
            row-key="id"
            wrap-cells
            :loading="cargandoBandeja"
            no-data-label="Su área aún no ha firmado ni rechazado solicitudes"
            :pagination="{ rowsPerPage: 5, sortBy: 'fecha', descending: true }"
          >
            <template #body-cell-resultado="props">
              <q-td :props="props" class="text-center">
                <q-badge
                  :color="props.row.resultado === 'Aprobado' ? 'positive' : 'negative'"
                  class="text-weight-bold q-pa-xs"
                >
                  {{ props.row.resultado === 'Aprobado' ? 'Firmada' : 'Rechazada' }}
                </q-badge>
              </q-td>
            </template>
            <template #body-cell-acciones="props">
              <q-td :props="props">
                <div class="acciones-fila">
                  <q-btn
                    flat
                    dense
                    color="red-7"
                    icon="description"
                    @click="verPdfFila(props.row)"
                    aria-label="Ver el formato GCCON-F-088"
                    class="btn-accion btn-accion--ver"
                  >
                    <q-tooltip>Ver el formato GCCON-F-088</q-tooltip>
                  </q-btn>
                </div>
              </q-td>
            </template>
          </q-table>
        </q-card-section>
      </q-card>
    </div>

    <!-- Detalle de la Solicitud y Certificado -->
    <div v-else class="row q-col-gutter-md">
      <!-- Tarjeta Información del Paz y Salvo y Bienes -->
      <div class="col-12 col-md-8">
        <q-card flat bordered class="q-pa-md">
          <q-card-section>
            <div class="row items-center justify-between q-mb-md">
              <div class="text-h6 text-primary text-weight-bold">
                FORMATO GCCON-F-088 - PAZ Y SALVO CONTRACTUAL
              </div>
              <q-badge
                :color="colorEstado(solicitudActual.estado)"
                class="text-weight-bold q-pa-xs"
              >
                Estado: {{ etiquetaEstado(solicitudActual.estado) }}
              </q-badge>
            </div>
            <q-separator class="q-mb-md" />

            <!-- Banner Informativo si la Solicitud fue Rechazada -->
            <q-banner
              v-if="solicitudActual.estado === 'Rechazado'"
              rounded
              class="bg-red-1 text-negative q-mb-md border-negative"
            >
              <template #avatar>
                <q-icon name="error" color="negative" size="md" />
              </template>
              <div class="text-subtitle1 text-weight-bold">
                Dictamen con Observaciones / Trámite Rechazado
              </div>
              <div class="text-body2 q-mt-xs">
                <strong>Motivo / Novedad registrada:</strong>
                <div
                  class="q-pa-sm bg-white rounded-borders q-mt-xs text-grey-9 text-italic border-grey"
                >
                  "{{
                    solicitudActual.observacionRechazo ||
                    solicitudActual.observaciones_supervisor ||
                    'Bienes o requerimientos pendientes de entrega en el área correspondiente.'
                  }}"
                </div>
              </div>
              <BienesFaltantes
                :bienes="solicitudActual.bienesFaltantes || []"
                class="q-mt-sm"
              />
            </q-banner>

            <div class="row q-col-gutter-sm text-body2">
              <div class="col-12 col-sm-6">
                <strong>Número de solicitud:</strong>
                {{
                  solicitudActual.numeroSolicitud ||
                  solicitudActual.solicitud ||
                  solicitudActual.codigo ||
                  'N/A'
                }}
              </div>
              <div class="col-12 col-sm-6">
                <strong>Número de contrato:</strong>
                {{ solicitudActual.numeroContrato || solicitudActual.contrato }}
              </div>
              <div class="col-12 col-sm-6">
                <strong>Contratista:</strong>
                {{
                  solicitudActual.contratista ||
                  solicitudActual.nombreContratista ||
                  'No registrado'
                }}
              </div>
              <div class="col-12 col-sm-6">
                <strong>Dependencia:</strong>
                {{
                  solicitudActual.dependencia ||
                  solicitudActual.nombreDependencia ||
                  'No registrada'
                }}
              </div>
              <div class="col-12 col-sm-6">
                <strong>Supervisor:</strong>
                {{ solicitudActual.responsable || solicitudActual.supervisor || 'No asignado' }}
              </div>
              <div class="col-12 col-sm-6"><strong>Fecha:</strong> {{ solicitudActual.fecha }}</div>
            </div>

            <!-- Vista previa de firma estampada si ya se firmó -->
            <div v-if="firmaActual" class="q-mt-md q-pa-sm bg-grey-1 rounded-borders border-dashed">
              <div class="text-caption text-weight-bold text-grey-8 q-mb-xs">
                {{
                  esContratista
                    ? 'Firma Manuscrita del Contratista:'
                    : 'Firma Manuscrita del Responsable de Área:'
                }}
              </div>
              <img
                :src="firmaActual"
                alt="Firma Estampada"
                style="max-height: 55px; max-width: 160px; object-fit: contain; display: block"
              />
            </div>

            <!-- Sección de Inventario de Bienes a Cargo -->
            <div class="q-mt-lg">
              <div class="row items-center justify-between q-mb-xs">
                <div class="text-subtitle1 text-weight-bold text-primary">
                  <q-icon name="inventory_2" class="q-mr-xs" />
                  Inventario de bienes del contratista
                </div>
                <q-badge color="primary">{{ listaBienes.length }} {{ listaBienes.length === 1 ? 'elemento' : 'elementos' }}</q-badge>
              </div>
              <div class="text-caption text-grey-7 q-mb-sm">
                Verifique físicamente la devolución de cada elemento antes de otorgar el paz y
                salvo.
              </div>

              <q-table
                class="tabla-movil sin-columna-fija"
                flat
                bordered
                dense
                :rows="listaBienes"
                :columns="columnasBienes"
                row-key="codigo_inventario"
                no-data-label="No se encontraron bienes asignados en el inventario de este contrato"
                :pagination="{ rowsPerPage: 5 }"
              >
                <template #body-cell-estado_entrega="bProps">
                  <q-td :props="bProps" class="text-center">
                    <q-badge
                      :color="
                        bProps.row.estado_entrega === 'Devuelto' || esFirmado
                          ? 'positive'
                          : solicitudActual.estado === 'Rechazado'
                            ? 'negative'
                            : 'warning'
                      "
                      class="text-weight-bold"
                    >
                      {{ bProps.row.estado_entrega || (esFirmado ? 'Devuelto' : 'Pendiente') }}
                    </q-badge>
                  </q-td>
                </template>
              </q-table>
            </div>
          </q-card-section>
        </q-card>
      </div>

      <!-- Tarjeta Gestión de Firmas y Dictámenes -->
      <div class="col-12 col-md-4">
        <q-card flat bordered class="q-pa-md">
          <q-card-section>
            <div class="text-h6 text-primary text-weight-bold">Estado de las firmas</div>
            <div class="text-caption text-grey-7 q-mb-sm">Aprobación por responsables de área</div>
            <q-separator class="q-mb-md" />

            <q-list bordered separator class="rounded-borders">
              <!-- Paso 1: Supervisor -->
              <q-item>
                <q-item-section avatar>
                  <q-icon
                    :name="supervisorAprobo ? 'check_circle' : 'pending'"
                    :color="supervisorAprobo ? 'positive' : 'warning'"
                  />
                </q-item-section>
                <q-item-section>
                  <q-item-label class="text-weight-bold">Supervisor del contrato</q-item-label>
                  <q-item-label caption>
                    {{
                      supervisorAprobo
                        ? 'Aprobado para firmas'
                        : 'Pendiente de aprobación del supervisor'
                    }}
                  </q-item-label>
                </q-item-section>
              </q-item>

              <!-- Paso 2: Responsable de Área -->
              <q-item>
                <q-item-section avatar>
                  <q-icon
                    :name="
                      areasCompletas
                        ? 'check_circle'
                        : solicitudActual.estado === 'Rechazado'
                          ? 'cancel'
                          : 'pending'
                    "
                    :color="
                      areasCompletas
                        ? 'positive'
                        : solicitudActual.estado === 'Rechazado'
                          ? 'negative'
                          : 'warning'
                    "
                  />
                </q-item-section>
                <q-item-section>
                  <q-item-label class="text-weight-bold">Responsables de área</q-item-label>
                  <q-item-label caption>
                    {{
                      areasCompletas
                        ? 'Todas las dependencias firmaron'
                        : solicitudActual.estado === 'Rechazado'
                          ? 'Rechazado con Observaciones'
                          : solicitudActual.estado === 'Pendiente de Firmas'
                            ? 'Dependencias revisando y firmando'
                            : 'Aún no se abren las firmas'
                    }}
                  </q-item-label>
                </q-item-section>
              </q-item>

              <!-- Paso 3: Firma del Contratista -->
              <q-item>
                <q-item-section avatar>
                  <q-icon
                    :name="
                      solicitudActual.estado === 'Finalizado'
                        ? 'check_circle'
                        : solicitudActual.estado === 'Rechazado'
                          ? 'block'
                          : solicitudActual.estado === 'Pendiente de Firma del Contratista'
                            ? 'edit_note'
                            : 'lock'
                    "
                    :color="
                      solicitudActual.estado === 'Finalizado'
                        ? 'positive'
                        : solicitudActual.estado === 'Rechazado'
                          ? 'negative'
                          : solicitudActual.estado === 'Pendiente de Firma del Contratista'
                            ? 'primary'
                            : 'grey-6'
                    "
                  />
                </q-item-section>
                <q-item-section>
                  <q-item-label class="text-weight-bold">Firma del contratista</q-item-label>
                  <q-item-label caption>
                    {{
                      solicitudActual.estado === 'Finalizado'
                        ? 'Firma de cierre estampada: paz y salvo cerrado'
                        : solicitudActual.estado === 'Rechazado'
                          ? 'Firma bloqueada por novedades'
                          : solicitudActual.estado === 'Pendiente de Firma del Contratista'
                            ? 'Habilitada: Proceda a firmar'
                            : 'Cuando firmen todas las áreas'
                    }}
                  </q-item-label>
                </q-item-section>
              </q-item>
            </q-list>

            <!-- Acciones para CONTRATISTA -->
            <div v-if="esContratista" class="q-mt-lg column q-gutter-sm">
              <div
                v-if="solicitudActual.estado === 'Rechazado'"
                class="q-pa-sm bg-red-1 rounded-borders border-negative"
              >
                <div class="text-caption text-weight-bold text-negative">
                  <q-icon name="block" class="q-mr-xs" /> Firma retenida por novedades
                </div>
                <div class="text-caption text-grey-8">
                  Debe entregar o subsanar los bienes requeridos en la dependencia para que el área
                  reactive su trámite.
                </div>
              </div>
              <div v-else-if="!esFirmado" class="q-pa-sm bg-amber-1 rounded-borders border-warning">
                <div class="text-caption text-weight-bold text-amber-9">
                  <q-icon name="pending" class="q-mr-xs" /> En revisión de bienes
                </div>
                <div class="text-caption text-grey-8">
                  El responsable de área está validando el inventario. Una vez aprobado, se
                  habilitará su firma de cierre.
                </div>
              </div>

              <!-- Botón Firmar Contratista (Se habilita cuando está en orden) -->
              <q-btn
                v-if="contratistaPuedeFirmar"
                color="positive"
                icon="draw"
                label="Firmar mi paz y salvo"
                unelevated
                class="full-width text-weight-bold"
                @click="abrirModalFirma"
              />
              <q-btn
                v-else
                disable
                color="grey-6"
                :icon="solicitudActual.estado === 'Finalizado' ? 'verified' : 'lock'"
                :label="
                  solicitudActual.estado === 'Rechazado'
                    ? 'Firma retenida: una dependencia la rechazó'
                    : solicitudActual.estado === 'Finalizado'
                      ? 'Paz y salvo cerrado'
                      : 'Disponible cuando firmen todas las dependencias'
                "
                unelevated
                class="full-width"
              />

              <!-- Botón Ver PDF -->
              <q-btn
                outline
                color="red-7"
                icon="picture_as_pdf"
                label="Ver certificado"
                class="full-width"
                @click="imprimirCertificado"
              />
            </div>

            <!-- Acciones para RESPONSABLE DE ÁREA -->
            <div v-else-if="firmaComoArea" class="q-mt-lg column q-gutter-sm">
              <!-- Botón Firmar / Dictamen Positivo de Área -->
              <q-btn
                v-if="casillaPendiente || !casillaParaAgregar"
                color="positive"
                icon="draw"
                :label="
                  casillaPendiente
                    ? 'Aprobar y firmar por el área'
                    : 'Su área no tiene firmas pendientes en esta solicitud'
                "
                :disable="!casillaPendiente"
                unelevated
                class="full-width text-weight-bold"
                @click="abrirModalFirma"
              />
              <q-btn
                v-else
                outline
                color="positive"
                icon="draw"
                :label="textoFirmaAdicional"
                class="full-width text-weight-bold"
                @click="abrirFirmaAdicional"
              />

              <!-- Botón Rechazar con Observaciones / Novedad de Bienes -->
              <q-btn
                outline
                color="negative"
                icon="report_problem"
                label="Rechazar con observación"
                class="full-width text-weight-bold"
                :disable="!casillaPendiente"
                @click="abrirModalRechazo(solicitudActual)"
              />

              <!-- Botón Ver PDF -->
              <q-btn
                outline
                color="red-7"
                icon="picture_as_pdf"
                label="Ver certificado"
                class="full-width"
                @click="imprimirCertificado"
              />
            </div>

            <!-- Acciones para SUPERVISOR Y ADMINISTRADOR (Solo consulta y auditoría) -->
            <div v-else-if="esSupervisorOAdmin" class="q-mt-lg column q-gutter-sm">
              <q-btn
                v-if="casillaParaAgregar"
                outline
                color="positive"
                icon="draw"
                :label="textoFirmaAdicional"
                class="full-width text-weight-bold"
                @click="abrirFirmaAdicional"
              />
              <q-banner v-else dense rounded class="bg-blue-1 text-primary text-caption q-mb-xs">
                <template #avatar>
                  <q-icon name="verified_user" color="primary" />
                </template>
                <div>
                  <strong>Solo consulta:</strong> en esta solicitud no hay casillas a su cargo;
                  las firman los responsables de cada dependencia.
                </div>
              </q-banner>

              <q-btn
                outline
                color="red-7"
                icon="picture_as_pdf"
                label="Ver certificado"
                class="full-width text-weight-bold"
                @click="imprimirCertificado"
              />
            </div>
          </q-card-section>
        </q-card>
      </div>
    </div>

    <!-- Diálogo con Canvas para Dibujar y Capturar la Firma -->
    <q-dialog v-model="dialogoFirma" persistent @hide="firmaAdicional = false">
      <q-card style="width: 480px; max-width: 95vw">
        <q-card-section class="bg-primary text-white row items-center justify-between no-wrap">
          <div class="text-h6">
            <q-icon name="draw" class="q-mr-sm" />
            {{ firmaAdicional ? 'Su firma (opcional)' : 'Su firma' }}
          </div>
          <q-btn icon="close" flat round dense v-close-popup />
        </q-card-section>

        <q-card-section class="q-pa-md">
          <div v-if="firmaAdicional" class="text-caption text-grey-8 q-mb-sm">
            {{ casillaParaAgregar?.usuario_id?.nombre_completo || 'Otro responsable' }} ya firmó la
            casilla de {{ casillaParaAgregar?.area_id?.nombre_dependencia || 'su dependencia' }}. Su
            firma es opcional: queda junto a la anterior en el formato, con su propio código.
          </div>
          <template v-else-if="!esContratista">
            <q-select
              v-if="casillasDialogo.length > 1"
              v-model="casillaElegida"
              :options="casillasDialogo"
              emit-value
              map-options
              outlined
              dense
              label="Dependencia por la que firma *"
              hint="Responde por varias dependencias en esta solicitud: firme una a la vez."
              class="q-mb-md"
            />
            <div v-else-if="casillasDialogo.length === 1" class="text-body2 text-grey-9 q-mb-sm">
              Firma la casilla de <strong>{{ casillasDialogo[0].label }}</strong>.
            </div>
          </template>
          <div class="text-caption text-grey-8 q-mb-sm">
            Dibújela en el recuadro, péguela con Ctrl + V o cargue una imagen PNG o JPEG (máximo
            512 KB). Queda registrada con un código de verificación y aparece en el formato.
          </div>
          <FirmaCanvas ref="canvasRef" />
        </q-card-section>

        <q-card-actions align="right" class="q-pa-md">
          <q-btn flat label="Cancelar" color="grey-7" v-close-popup />
          <q-btn
            color="positive"
            icon="verified"
            label="Firmar"
            :loading="procesandoFirma"
            @click="solicitarConfirmacionFirma"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <!-- Diálogo / Pantalla de Observaciones y Novedad de Bienes -->
    <q-dialog v-model="dialogoRechazo" persistent>
      <q-card style="width: 520px; max-width: 95vw">
        <q-card-section class="bg-negative text-white row items-center justify-between no-wrap">
          <div class="text-h6 text-weight-bold">
            <q-icon name="report_problem" class="q-mr-sm" />
            Rechazar la casilla
          </div>
          <q-btn icon="close" flat round dense v-close-popup />
        </q-card-section>

        <q-card-section class="q-pa-md">
          <div class="text-caption text-grey-8 q-mb-md">
            Úselo si el contratista tiene bienes por devolver, elementos dañados o soportes
            incompletos con su dependencia. El trámite queda <strong>Rechazado</strong> y se le avisa
            al contratista y a su supervisor para que lo corrijan.
          </div>

          <!-- Resumen de la Solicitud -->
          <q-card flat bordered class="bg-grey-1 q-pa-sm q-mb-md">
            <div class="row q-col-gutter-xs text-caption">
              <div class="col-12 col-sm-6">
                <strong>Solicitud:</strong>
                {{ solicitudRechazar?.numeroSolicitud || solicitudRechazar?.numeroContrato || '—' }}
              </div>
              <div class="col-12 col-sm-6">
                <strong>Contrato:</strong>
                {{ solicitudRechazar?.numeroContrato || solicitudRechazar?.contrato || '—' }}
              </div>
              <div class="col-12">
                <strong>Contratista:</strong>
                {{ solicitudRechazar?.contratista || solicitudRechazar?.nombreContratista || '—' }}
              </div>
              <div v-if="casillasDialogo.length === 1" class="col-12">
                <strong>Casilla que rechaza:</strong>
                {{ casillasDialogo[0].label }}
              </div>
            </div>
          </q-card>

          <q-select
            v-if="casillasDialogo.length > 1"
            v-model="casillaElegida"
            :options="casillasDialogo"
            emit-value
            map-options
            outlined
            dense
            label="Dependencia que rechaza *"
            hint="Responde por varias dependencias en esta solicitud: elija la que tiene la novedad."
            class="q-mb-md"
          />

          <!-- Motivo Principal -->
          <div class="text-subtitle2 text-weight-bold text-grey-9 q-mb-xs">
            Motivo principal de la novedad / no paz y salvo *:
          </div>
          <q-select
            outlined
            dense
            v-model="motivoSeleccionado"
            :options="opcionesMotivos"
            label="Seleccione el motivo de la novedad"
            class="q-mb-md"
            @update:model-value="alCambiarMotivo"
          />

          <!-- Lista de Bienes con Checkbox para marcar faltantes -->
          <div v-if="bienesParaRechazo.length > 0" class="q-mb-md">
            <div class="text-subtitle2 text-weight-bold text-grey-9 q-mb-xs">
              Marque los bienes específicos que presentan novedad o están pendientes:
            </div>
            <q-list bordered separator dense class="rounded-borders">
              <q-item
                v-for="(bien, idx) in bienesParaRechazo"
                :key="idx"
                tag="label"
                v-ripple
                class="q-py-xs"
              >
                <q-item-section side top>
                  <q-checkbox
                    v-model="bien.marcadoFaltante"
                    color="negative"
                    @update:model-value="alCambiarCheckBien"
                  />
                </q-item-section>
                <q-item-section>
                  <q-item-label class="text-weight-medium text-body2">
                    {{ bien.descripcion || bien.nombre }}
                  </q-item-label>
                  <q-item-label caption>
                    Placa/Código: {{ bien.codigo_inventario || bien.codigo || 'S/C' }} | Cantidad:
                    {{ bien.cantidad || 1 }} | Estado físico: {{ bien.estado_bien || 'Bueno' }}
                  </q-item-label>
                </q-item-section>
                <q-item-section side>
                  <q-badge :color="bien.marcadoFaltante ? 'negative' : 'grey-5'">
                    {{ bien.marcadoFaltante ? 'Pendiente' : 'OK' }}
                  </q-badge>
                </q-item-section>
              </q-item>
            </q-list>
          </div>

          <!-- Observaciones Detalladas -->
          <div class="text-subtitle2 text-weight-bold text-grey-9 q-mb-xs">
            Observaciones detalladas para el contratista y supervisor *:
          </div>
          <q-input
            v-model="textoObservacionesRechazo"
            outlined
            type="textarea"
            rows="3"
            placeholder="Describa claramente los elementos pendientes por devolver o la justificación del no paz y salvo..."
            :maxlength="MAX_OBSERVACION"
            counter
            :rules="[
              (val) =>
                (!!val && val.trim().length >= 5) ||
                'Ingrese una observación detallada de al menos 5 caracteres',
            ]"
          />
        </q-card-section>

        <q-card-actions align="right" class="q-pa-md bg-grey-1">
          <q-btn flat label="Cancelar" color="grey-8" v-close-popup />
          <q-btn
            unelevated
            color="negative"
            icon="send"
            label="Rechazar casilla"
            :loading="guardandoRechazo"
            @click="confirmarDictamenRechazo"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useQuasar } from 'quasar'
import { useSolicitudesStore } from '../stores/useSolicitudesStore.js'
import { useAuthStore } from '../stores/authStore.js'
import FirmaCanvas from '../components/FirmaCanvas.vue'
import BienesFaltantes from '../components/BienesFaltantes.vue'
import api from '../services/api'
import { etiquetaEstado, colorEstado } from '../utils/estados'
import { plazoVencido, aDMY } from '../utils/rangoFechas.js'

const route = useRoute()
const router = useRouter()
const $q = useQuasar()
const store = useSolicitudesStore()
const auth = useAuthStore()

const esContratista = computed(() => auth.rolUsuario === 'CONTRATISTA')
const esResponsableArea = computed(() => auth.rolUsuario === 'RESPONSABLE_AREA')
const esSupervisorOAdmin = computed(
  () => auth.rolUsuario === 'SUPERVISOR' || auth.rolUsuario === 'ADMINISTRADOR',
)
// Firma como área: el Responsable de Área, o el Supervisor con una casilla pendiente de una
// dependencia a su cargo en esta solicitud
const firmaComoArea = computed(
  () => esResponsableArea.value || (auth.rolUsuario === 'SUPERVISOR' && casillaPendiente.value),
)

function normalizarTexto(txt) {
  return (txt || '')
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

const solicitudesParaBandeja = computed(() => {
  const lista = store.solicitudes || []
  if (!auth.usuario) return lista

  const rol = (auth.rolUsuario || '').toUpperCase()

  // 1. Si es CONTRATISTA: Solo sus solicitudes (NUNCA mostrar las de otros)
  if (rol === 'CONTRATISTA') {
    const u = auth.usuario
    const miNombre = normalizarTexto(u.nombre || u.nombre_completo)
    const miDocumento = String(u.documento || u.identificacion || '').trim()
    const miCorreo = normalizarTexto(u.correo || u.correo_institucional)
    const miContrato = normalizarTexto(u.numeroContrato || u.contrato)
    const miId = String(u.id || u._id || '').trim()

    return lista.filter((s) => {
      const nom = normalizarTexto(s.contratista || s.nombreContratista)
      const doc = String(s.documentoContratista || s.identificacion || s.documento || '').trim()
      const cor = normalizarTexto(s.correo || s.correoContratista)
      const con = normalizarTexto(s.numeroContrato || s.contrato)
      const conId = String(s.contratista_id || s.usuario_id || s.usuario?._id || '').trim()

      if (miDocumento && doc && miDocumento === doc) return true
      if (miId && conId && miId === conId) return true
      if (miCorreo && cor && miCorreo === cor) return true
      if (miContrato && con && (miContrato === con || con.includes(miContrato))) return true
      if (miNombre && nom && (nom.includes(miNombre) || miNombre.includes(nom))) return true

      return false
    })
  }

  // 2. Responsable de Área o Supervisor: solo las solicitudes con una casilla PENDIENTE de una
  // dependencia a su cargo (las finalizadas o ya firmadas pasan al historial)
  const porContrato = new Map()
  for (const p of bandejaPendientes.value) {
    const id = String(p.contrato_id?._id || p.contrato_id || '')
    if (!id) continue
    const areas = porContrato.get(id) || []
    // Casilla de un coordinador que no puede firmar: la firma su apoyo en su nombre
    const nombreArea = p.area_id?.nombre_dependencia
      ? `${p.area_id.nombre_dependencia}${p.en_nombre_de ? ` (en nombre de ${p.en_nombre_de.nombre_completo})` : ''}`
      : ''
    if (nombreArea && !areas.includes(nombreArea)) areas.push(nombreArea)
    porContrato.set(id, areas)
  }
  // Con la solicitud en firmas (si una dependencia la rechazó, vuelve al contratista)
  return lista
    .filter((s) => porContrato.has(String(s._id)) && s.estado === 'Pendiente de Firmas')
    .map((s) => ({ ...s, areasPendientes: porContrato.get(String(s._id)) }))
})

// Casillas pendientes y ya resueltas de las dependencias a cargo del usuario
const bandejaPendientes = ref([])
const historialFirmas = ref([])
// Casillas ya resueltas tal como llegan del servidor (incluyen las firmas adicionales)
const historialCrudo = ref([])

// Casilla de su dependencia que ya firmó otro responsable: puede agregar su firma (opcional)
// mientras la solicitud no esté emitida
const firmaAdicional = ref(false)
const casillaParaAgregar = computed(() => {
  const id = String(solicitudActual.value?._id || '')
  const yo = String(auth.usuario?.id || auth.usuario?._id || '')
  if (!id || !yo || casillaPendiente.value) return null
  return (
    historialCrudo.value.find(
      (t) =>
        String(t.contrato_id?._id || t.contrato_id) === id &&
        t.estado === 'Aprobado' &&
        ['Pendiente de Firmas', 'Pendiente de Firma del Contratista'].includes(t.contrato_id?.estado) &&
        String(t.usuario_id?._id || t.usuario_id) !== yo &&
        !(t.firmas_adicionales || []).some((a) => String(a.usuario_id) === yo),
    ) || null
  )
})
const textoFirmaAdicional = computed(
  () =>
    `Agregar mi firma a ${casillaParaAgregar.value?.area_id?.nombre_dependencia || 'la casilla'} (opcional)`,
)
function abrirFirmaAdicional() {
  firmaAdicional.value = true
  dialogoFirma.value = true
}
const cargandoBandeja = ref(false)
// Motivo por el que no se pudieron cargar sus casillas (p. ej. no tiene dependencia asignada): se
// muestra en lugar de "¡Todo al día!", que daría a entender que no tiene nada por firmar
const avisoBandeja = ref('')
async function cargarBandeja() {
  if (esContratista.value) return
  cargandoBandeja.value = true
  try {
    const [pend, hist] = await Promise.allSettled([
      api.get('/firmas/pendientes'),
      api.get('/firmas/historial'),
    ])
    bandejaPendientes.value =
      pend.status === 'fulfilled' && Array.isArray(pend.value.data) ? pend.value.data : []
    avisoBandeja.value =
      pend.status === 'rejected'
        ? pend.reason?.response?.data?.mensaje || pend.reason?.mensaje || 'No se pudieron cargar sus casillas de firma.'
        : ''
    const historial =
      hist.status === 'fulfilled' && Array.isArray(hist.value.data) ? hist.value.data : []
    historialCrudo.value = historial
    historialFirmas.value = historial
      .filter((t) => ['Aprobado', 'Rechazado'].includes(t.estado) && t.contrato_id)
      .map((t) => ({
        id: t._id,
        _id: t.contrato_id?._id || t.contrato_id,
        numeroContrato: t.contrato_id?.numero_contrato || '—',
        contratista: t.contrato_id?.nombre_contratista || '—',
        area: t.area_id?.nombre_dependencia || t.nombre_area || '—',
        resultado: t.estado,
        firmadoPor:
          (t.usuario_id?.nombre_completo || t.nombre_firmante || '') +
          (t.nombre_en_nombre_de ? ` (en nombre de ${t.nombre_en_nombre_de})` : ''),
        // Firmas opcionales de otros responsables de la dependencia
        firmadoTambien: (t.firmas_adicionales || []).map((f) => f.nombre_firmante).filter(Boolean).join(', '),
        fecha: t.fecha_firma || t.updatedAt || null,
      }))
  } finally {
    cargandoBandeja.value = false
  }
}

const columnasHistorial = [
  { name: 'contrato', label: 'Contrato', field: 'numeroContrato', align: 'left', sortable: true },
  {
    name: 'contratista',
    label: 'Contratista',
    field: 'contratista',
    align: 'left',
    sortable: true,
  },
  { name: 'area', label: 'Dependencia', field: 'area', align: 'left', sortable: true },
  { name: 'resultado', label: 'Resultado', field: 'resultado', align: 'center' },
  {
    name: 'firmadoPor',
    label: 'Firmó',
    field: (row) => (row.firmadoTambien ? `${row.firmadoPor} · también ${row.firmadoTambien}` : row.firmadoPor),
    align: 'left',
  },
  {
    name: 'fecha',
    label: 'Fecha',
    field: 'fecha',
    align: 'left',
    sortable: true,
    format: (v) =>
      v ? new Date(v).toLocaleDateString('es-CO', { timeZone: 'America/Bogota' }) : '—',
  },
  { name: 'acciones', label: '', align: 'center' },
]

const dialogoFirma = ref(false)
const dialogoRechazo = ref(false)
const canvasRef = ref(null)
const procesandoFirma = ref(false)
const guardandoRechazo = ref(false)
const firmaActual = ref(null)

const solicitudRechazar = ref(null)
const motivoSeleccionado = ref('Bienes o inventario pendiente por entregar / devolver')
const textoObservacionesRechazo = ref('')
const bienesParaRechazo = ref([])

const opcionesMotivos = [
  'Bienes o inventario pendiente por entregar / devolver',
  'Equipo o herramienta devuelta con daños o incompleta',
  'Falta carnet institucional o credencial de acceso',
  'Documentación o informe de entregables contractuales pendiente',
  'Otro motivo / Novedad administrativa en el área',
]

const columnasBandeja = [
  {
    name: 'solicitud',
    label: 'Código de solicitud',
    field: (row) => row.numeroSolicitud || row.solicitud || row.codigo || '—',
    align: 'left',
  },
  {
    name: 'contrato',
    label: 'Contrato',
    field: (row) => row.numeroContrato || row.contrato || '—',
    align: 'left',
  },
  {
    name: 'contratista',
    label: 'Contratista',
    field: (row) => row.contratista || row.nombreContratista || '—',
    align: 'left',
  },
  {
    name: 'dependencia',
    label: 'Dependencia que firma',
    field: (row) => row.dependencia || row.nombreDependencia || '—',
    align: 'left',
  },
  { name: 'estado', label: 'Estado', field: 'estado', align: 'center' },
  { name: 'acciones', label: 'Acciones', align: 'center' },
]

const columnasBienes = [
  {
    name: 'codigo',
    label: 'Código / Inventario',
    field: (row) => row.codigo_inventario || row.codigo || 'S/C',
    align: 'left',
  },
  {
    name: 'descripcion',
    label: 'Descripción del bien',
    field: (row) => row.descripcion || row.nombre || '—',
    align: 'left',
  },
  { name: 'cantidad', label: 'Cantidad', field: (row) => row.cantidad || 1, align: 'center' },
  {
    name: 'estado_bien',
    label: 'Estado físico',
    field: (row) => row.estado_bien || 'Bueno',
    align: 'center',
  },
  { name: 'estado_entrega', label: 'Estado de devolución', field: 'estado_entrega', align: 'center' },
]

// Obtener el código enviado por query params: /app/firmas?codigo=SOL-2026-001
const codigoSolicitud = computed(() => route.query.codigo)
// En el encabezado se muestra el número de la solicitud y del contrato, no el id interno de la base
const etiquetaSolicitud = computed(() => {
  const s = solicitudActual.value
  if (!s) return ''
  const partes = [s.numeroSolicitud, s.numeroContrato].filter(Boolean)
  return partes.length ? partes.join(' · ') : codigoSolicitud.value
})

// Buscar la solicitud en el store comprobando múltiples nombres de propiedad
// El código puede ser el _id, el número de contrato o el número de solicitud
async function verCertificadoInventario() {
  try {
    await store.descargarCertificado(solicitudActual.value._id)
  } catch {
    $q.notify({ type: 'negative', message: 'No se pudo abrir el certificado de Mi Inventario.' })
  }
}

const solicitudActual = computed(() => {
  if (!codigoSolicitud.value) return null
  return store.obtenerPorCodigo(codigoSolicitud.value) || null
})

// Estados posteriores a la aprobación del supervisor / a la firma de todas las áreas
const supervisorAprobo = computed(() =>
  ['Pendiente de Firmas', 'Pendiente de Firma del Contratista', 'Finalizado', 'Rechazado'].includes(
    solicitudActual.value?.estado,
  ),
)
const areasCompletas = computed(() =>
  ['Pendiente de Firma del Contratista', 'Finalizado'].includes(solicitudActual.value?.estado),
)

const esFirmado = computed(() => {
  const est = solicitudActual.value?.estado
  return est === 'Firmado' || est === 'Finalizado' || est === 'Aprobado'
})

// Inventario real del contrato, consultado en el servidor
const bienesServidor = ref([])
const cargandoBienes = ref(false)
// El servidor indica si el responsable aún tiene un casillero Pendiente en esta solicitud
const casillaPendiente = ref(false)
// La firma del contratista cierra el trámite: solo cuando todas las áreas firmaron
const contratistaPuedeFirmar = computed(
  () =>
    esContratista.value && solicitudActual.value?.estado === 'Pendiente de Firma del Contratista',
)

const listaBienes = computed(() => {
  if (!solicitudActual.value) return []
  const estado = solicitudActual.value.estado
  return bienesServidor.value.map((b) => ({
    ...b,
    // Con todas las áreas firmadas (solo falta el contratista) los bienes ya se recibieron
    estado_entrega:
      esFirmado.value || estado === 'Pendiente de Firma del Contratista'
        ? 'Devuelto'
        : estado === 'Rechazado'
          ? 'Pendiente'
          : 'En revisión',
  }))
})

async function cargarBienes(contratoId) {
  bienesServidor.value = []
  casillaPendiente.value = false
  if (!contratoId) return
  cargandoBienes.value = true
  try {
    const { data } = await api.get(`/contratos/${contratoId}`)
    bienesServidor.value = Array.isArray(data?.bienes) ? data.bienes : []
    if (esResponsableArea.value || auth.rolUsuario === 'SUPERVISOR') {
      const { data: pendientes } = await api.get('/firmas/pendientes')
      casillaPendiente.value = (Array.isArray(pendientes) ? pendientes : []).some(
        (p) => String(p.contrato_id?._id || p.contrato_id) === String(contratoId),
      )
    }
  } catch (e) {
    console.warn('No se pudo cargar el inventario del contrato:', e.message)
  } finally {
    cargandoBienes.value = false
  }
}

watch(
  () => solicitudActual.value?._id,
  (id) => {
    cargarBienes(id)
    cargarFirmaLocal()
  },
)

onMounted(() => {
  if (!esResponsableArea.value && !esSupervisorOAdmin.value) {
    $q.notify({
      type: 'warning',
      message:
        'El módulo de firmas y evaluación de dependencias es exclusivo para los Responsables de Área y Supervisores.',
      icon: 'lock',
    })
    router.replace({ name: 'solicitudes' })
    return
  }
  store.cargarSolicitudes()
  cargarBandeja()
  if (solicitudActual.value?._id) {
    cargarBienes(solicitudActual.value._id)
    cargarFirmaLocal()
  }
})

async function cargarFirmaLocal() {
  // La firma del contratista está en el servidor; las de las áreas solo se ven en el certificado
  firmaActual.value = null
  const contratoId = solicitudActual.value?._id
  if (!esContratista.value || !contratoId) return
  try {
    const { data } = await api.get(`/contratos/${contratoId}`)
    const f = data?.contrato?.firma_contratista
    if (f) firmaActual.value = String(f).startsWith('data:') ? f : `data:image/png;base64,${f}`
  } catch (e) {
    console.warn('No se pudo consultar la firma en el servidor:', e.message)
  }
}

function volverALista() {
  router.push({ name: 'firmas' })
}

function irADetalle(fila) {
  const cod = fila._id || fila.numeroContrato
  router.push({ name: 'firmas', query: { codigo: cod } })
}

// Casillas pendientes del usuario en la solicitud del diálogo. Quien responde por varias
// dependencias elige cuál firma o rechaza: sin indicarla, el servidor tomaba la primera pendiente
// y un rechazo podía quedar a nombre de otra dependencia.
const casillasDialogo = ref([])
const casillaElegida = ref(null)

async function cargarCasillasDialogo(contratoId) {
  casillasDialogo.value = []
  casillaElegida.value = null
  if (!contratoId || esContratista.value) return
  try {
    const { data } = await api.get('/firmas/pendientes')
    casillasDialogo.value = (Array.isArray(data) ? data : [])
      .filter((p) => String(p.contrato_id?._id || p.contrato_id) === String(contratoId))
      .map((p) => {
        const nombre = p.area_id?.nombre_dependencia || p.nombre_area || 'Dependencia'
        return {
          value: String(p.area_id?._id || p.area_id),
          label: p.en_nombre_de?.nombre_completo
            ? `${nombre} (en nombre de ${p.en_nombre_de.nombre_completo})`
            : nombre,
        }
      })
    if (casillasDialogo.value.length === 1) casillaElegida.value = casillasDialogo.value[0].value
  } catch (e) {
    console.warn('No se pudieron consultar sus casillas pendientes:', e.message)
  }
}

const nombreCasillaElegida = computed(
  () => casillasDialogo.value.find((c) => c.value === casillaElegida.value)?.label || '',
)

// Con varias casillas hay que elegir una antes de firmar o rechazar
function faltaElegirCasilla() {
  if (casillasDialogo.value.length > 1 && !casillaElegida.value) {
    $q.notify({ type: 'warning', message: 'Elija la dependencia por la que responde.' })
    return true
  }
  return false
}

function abrirModalFirma() {
  if (!firmaAdicional.value) cargarCasillasDialogo(solicitudActual.value?._id)
  dialogoFirma.value = true
}

function seleccionarYFirmar(fila) {
  const cod = fila._id || fila.numeroContrato
  router.push({ name: 'firmas', query: { codigo: cod } })
  cargarCasillasDialogo(fila._id)
  setTimeout(() => {
    dialogoFirma.value = true
  }, 200)
}

function verPdfFila(fila) {
  router.push({ name: 'certificado-pdf', query: { codigo: fila._id || fila.numeroContrato } })
}

async function abrirModalRechazo(fila) {
  solicitudRechazar.value = fila
  motivoSeleccionado.value = 'Bienes o inventario pendiente por entregar / devolver'
  cargarCasillasDialogo(fila?._id)

  let bienesOrigen = Array.isArray(fila.bienes) ? fila.bienes : []
  if (bienesOrigen.length === 0 && fila._id) {
    try {
      const { data } = await api.get(`/contratos/${fila._id}`)
      bienesOrigen = Array.isArray(data?.bienes) ? data.bienes : []
    } catch (e) {
      console.warn('No se pudo cargar el inventario del contrato:', e.message)
    }
  }

  // Ningún bien sale marcado: el responsable marca solo los que faltan. Antes salían todos y,
  // si no desmarcaba los que sí recibió, el rechazo reclamaba bienes ya entregados.
  bienesParaRechazo.value = bienesOrigen.map((b) => ({
    ...b,
    marcadoFaltante: false,
  }))

  textoAutoRechazo = ''
  textoObservacionesRechazo.value = ''
  ponerTextoAutoRechazo(
    'Novedad registrada en el área: No se concede el paz y salvo por requerimientos pendientes.',
  )

  dialogoRechazo.value = true
}

// El texto sugerido (según el motivo y los bienes marcados) se actualiza sin borrar lo que el
// responsable agregó después. Si editó la parte sugerida, se respeta su texto tal cual.
let textoAutoRechazo = ''
function ponerTextoAutoRechazo(nuevo) {
  const actual = textoObservacionesRechazo.value || ''
  if (actual && !actual.startsWith(textoAutoRechazo)) return
  const agregado = actual.slice(textoAutoRechazo.length)
  textoAutoRechazo = nuevo
  textoObservacionesRechazo.value = nuevo + agregado
}

// El servidor acepta observaciones de hasta 1000 caracteres
const MAX_OBSERVACION = 1000

// Texto con los bienes marcados que cabe en el límite junto con lo que el responsable agregó:
// primero «descripción (código)»; si no cabe, solo los códigos; si aún no cabe, los que quepan
// y «y N bienes más». Con muchos bienes la lista completa superaba el límite y el rechazo fallaba.
function textoBienesMarcados() {
  const marcados = bienesParaRechazo.value.filter((b) => b.marcadoFaltante)
  if (marcados.length === 0) return null
  const actual = textoObservacionesRechazo.value || ''
  const agregado = actual.startsWith(textoAutoRechazo) ? actual.slice(textoAutoRechazo.length) : ''
  const limite = MAX_OBSERVACION - agregado.length
  const intro = 'El contratista tiene pendiente la devolución en el área de los siguientes bienes: '
  const armar = (items, resto = 0) =>
    `${intro}${items.join(', ')}${resto ? ` y ${resto} ${resto === 1 ? 'bien' : 'bienes'} más` : ''}.`

  const completos = armar(marcados.map((b) => `${b.descripcion} (${b.codigo_inventario || 'S/C'})`))
  if (completos.length <= limite) return completos
  const codigos = marcados.map((b) => b.codigo_inventario || b.descripcion)
  for (let n = codigos.length; n > 0; n--) {
    const texto = armar(codigos.slice(0, n), codigos.length - n)
    if (texto.length <= limite) return texto
  }
  return `El contratista tiene pendiente la devolución en el área de ${marcados.length} bienes.`
}

function alCambiarMotivo(nuevoMotivo) {
  if (nuevoMotivo === 'Bienes o inventario pendiente por entregar / devolver') {
    ponerTextoAutoRechazo(
      textoBienesMarcados() ||
        'Pendiente devolución de inventario institucional a cargo en el área.',
    )
  } else if (nuevoMotivo === 'Falta carnet institucional o credencial de acceso') {
    ponerTextoAutoRechazo(
      'El contratista tiene pendiente la devolución del carnet institucional y credenciales de acceso a las instalaciones.',
    )
  } else if (nuevoMotivo === 'Equipo o herramienta devuelta con daños o incompleta') {
    ponerTextoAutoRechazo(
      'Los elementos devueltos presentan daños físicos o componentes faltantes (cargador/periféricos) pendientes de subsanar.',
    )
  } else if (nuevoMotivo === 'Documentación o informe de entregables contractuales pendiente') {
    ponerTextoAutoRechazo(
      'Falta presentar los soportes e informe final de ejecución contractual ante la supervisión.',
    )
  }
}

function alCambiarCheckBien() {
  ponerTextoAutoRechazo(
    textoBienesMarcados() ||
      'Novedad registrada en el área: No se concede el paz y salvo por requerimientos pendientes.',
  )
}

async function confirmarDictamenRechazo() {
  if (faltaElegirCasilla()) return
  // Con el motivo de bienes hay que decir cuáles faltan (si la solicitud tiene bienes listados);
  // los demás motivos se explican solo en la observación.
  if (
    motivoSeleccionado.value === opcionesMotivos[0] &&
    bienesParaRechazo.value.length > 0 &&
    !bienesParaRechazo.value.some((b) => b.marcadoFaltante)
  ) {
    $q.notify({
      type: 'warning',
      message: 'Marque los bienes que faltan por devolver o elija otro motivo.',
    })
    return
  }
  if (!textoObservacionesRechazo.value || textoObservacionesRechazo.value.trim().length < 5) {
    $q.notify({
      type: 'warning',
      message: 'Por favor describa las observaciones detalladas del rechazo.',
    })
    return
  }

  guardandoRechazo.value = true
  try {
    const idBusqueda =
      solicitudRechazar.value?._id ||
      solicitudRechazar.value?.numeroContrato ||
      solicitudRechazar.value?.numeroSolicitud ||
      solicitudRechazar.value?.id ||
      solicitudRechazar.value?.codigo

    // Los bienes marcados se guardan como "pendientes de devolver" solo con ese motivo
    const faltantes =
      motivoSeleccionado.value === opcionesMotivos[0]
        ? bienesParaRechazo.value.filter((b) => b.marcadoFaltante)
        : []

    await store.rechazarSolicitudConDictamen(
      idBusqueda,
      textoObservacionesRechazo.value,
      faltantes,
      casillaElegida.value,
    )

    // Si estamos en la vista de detalle de esta misma solicitud, actualizar estado reactivo
    if (
      solicitudActual.value &&
      (solicitudActual.value._id === idBusqueda ||
        solicitudActual.value.numeroSolicitud === idBusqueda ||
        solicitudActual.value.numeroContrato === idBusqueda)
    ) {
      solicitudActual.value.estado = 'Rechazado'
      solicitudActual.value.observacionRechazo = textoObservacionesRechazo.value
      casillaPendiente.value = false
    }

    dialogoRechazo.value = false
    cargarBandeja()
    $q.notify({
      type: 'warning',
      icon: 'report_problem',
      message: 'Dictamen registrado exitosamente: Solicitud rechazada con observaciones.',
    })
  } catch (err) {
    $q.notify({
      type: 'negative',
      message: err.response?.data?.mensaje || 'Error al registrar el dictamen de rechazo.',
    })
  } finally {
    guardandoRechazo.value = false
  }
}

function solicitarConfirmacionFirma() {
  if (!firmaAdicional.value && faltaElegirCasilla()) return
  // Se avisa antes de pedir la confirmación si aún no hay firma en el recuadro
  if (!canvasRef.value?.exportarBase64()) {
    $q.notify({
      type: 'warning',
      message: 'Dibuje, pegue o cargue su firma antes de firmar.',
    })
    return
  }
  $q.dialog({
    title: 'Confirmar firma',
    message: esContratista.value
      ? '¿Firma su paz y salvo? Con su firma termina el trámite.'
      : firmaAdicional.value
        ? '¿Agrega su firma a la casilla? Es opcional y queda junto a la que ya está.'
        : nombreCasillaElegida.value
          ? `¿Firma la casilla de ${nombreCasillaElegida.value}? Con su firma certifica que el contratista está a paz y salvo con ella.`
          : '¿Firma la casilla de su dependencia? Con su firma certifica que el contratista está a paz y salvo con ella.',
    ok: {
      label: 'Sí, firmar',
      color: 'positive',
      icon: 'verified',
    },
    cancel: {
      label: 'Cancelar',
      flat: true,
      color: 'grey-8',
    },
    persistent: true,
  }).onOk(() => {
    confirmarFirma()
  })
}

async function confirmarFirma() {
  if (!canvasRef.value) return
  const dataUrl = canvasRef.value.exportarBase64()
  if (!dataUrl) {
    $q.notify({
      type: 'warning',
      message: 'Dibuje, pegue o cargue su firma antes de firmar.',
    })
    return
  }
  const contratoId = solicitudActual.value?._id
  if (!contratoId) {
    $q.notify({ type: 'negative', message: 'No se encontró la solicitud en el servidor.' })
    return
  }

  procesandoFirma.value = true
  try {
    let mensaje
    if (firmaAdicional.value && casillaParaAgregar.value) {
      await api.post('/firmas/adicional', {
        contratoId,
        dependencia_id: String(
          casillaParaAgregar.value.area_id?._id || casillaParaAgregar.value.area_id,
        ),
        firma_base64: dataUrl.replace(/^data:image\/\w+;base64,/, ''),
      })
      mensaje = 'Su firma se agregó a la casilla.'
    } else if (firmaComoArea.value) {
      // Dictamen de aprobación del área: firma e imagen quedan en el servidor
      const resp = await api.post('/firmas/procesar', {
        contratoId,
        accion: 'Aprobar',
        firma_base64: dataUrl.replace(/^data:image\/\w+;base64,/, ''),
        ...(casillaElegida.value ? { dependencia_id: casillaElegida.value } : {}),
      })
      mensaje =
        resp.data?.contrato?.estado === 'Pendiente de Firma del Contratista'
          ? 'Todas las áreas firmaron. La solicitud vuelve al contratista para su firma final.'
          : 'Dictamen de área aprobado y firmado exitosamente.'
    } else {
      // Firma de cierre del contratista
      const resp = await api.put(`/contratos/${contratoId}/firma-contratista`, {
        firma_contratista: dataUrl,
      })
      mensaje =
        resp.data?.contrato?.estado === 'Finalizado'
          ? resp.data?.correo_enviado === false
            ? 'Paz y salvo cerrado y firma registrada. No se pudo enviar el PDF a su correo: descárguelo desde el sistema.'
            : 'Paz y salvo cerrado: firma registrada y certificado PDF enviado a su correo.'
          : 'Firma del contratista guardada en el sistema.'
    }
    firmaActual.value = dataUrl
    await store.cargarSolicitudes()
    await cargarBienes(contratoId)
    cargarBandeja()
    dialogoFirma.value = false
    $q.notify({ type: 'positive', icon: 'verified', message: mensaje })
  } catch (e) {
    $q.notify({
      type: 'negative',
      message: e.response?.data?.mensaje || 'No se pudo registrar la firma en el servidor.',
    })
  } finally {
    procesandoFirma.value = false
  }
}

function imprimirCertificado() {
  const s = solicitudActual.value
  if (s) {
    router.push({ name: 'certificado-pdf', query: { codigo: s._id || codigoSolicitud.value } })
  } else {
    window.print()
  }
}
</script>

<style scoped>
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

.border-dashed {
  border: 1px dashed #bdbdbd;
}

.border-negative {
  border: 1px solid #ef5350;
}

.border-grey {
  border: 1px solid #e0e0e0;
}
</style>
