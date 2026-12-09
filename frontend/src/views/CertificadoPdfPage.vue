<template>
  <q-page class="page-formato">
    <div class="toolbar no-print">
      <!-- Lado Izquierdo: Volver -->
      <div class="toolbar-left row items-center">
        <q-btn
          flat
          dense
          color="grey-9"
          icon="arrow_back"
          label="Volver"
          class="text-weight-bold q-px-sm"
          @click="volver"
        />
        <q-chip
          v-if="datosSolicitud.estado === 'Rechazado'"
          dense
          color="red-1"
          text-color="negative"
          icon="cancel"
          class="text-weight-bold q-px-sm q-ml-sm"
        >
          Rechazado
        </q-chip>
      </div>

      <!-- Lado Derecho: Acciones principales con estilo homogéneo, espaciadas y legibles -->
      <div class="toolbar-right row items-center q-gutter-sm no-wrap">
        <!-- Botón Editar Formato -->
        <q-btn
          outline
          dense
          color="primary"
          icon="edit_note"
          label="Editar formato"
          class="q-px-md text-weight-bold"
          v-if="puedeEditarFormato"
          @click="abrirModalEditarDatos"
        >
          <q-tooltip>Elegir la clasificación de la información, la ciudad y la causal</q-tooltip>
        </q-btn>

        <!-- Botón Ajustar plantilla (dependencias que firman): supervisor del contrato o administrador,
             solo en Borrador (enviada a revisión queda fija; para ajustarla se devuelve) -->
        <q-btn
          outline
          dense
          color="primary"
          icon="fact_check"
          label="Ajustar plantilla"
          class="q-px-md text-weight-bold"
          v-if="puedeAjustarPlantilla"
          @click="dialogoPlantilla = true"
        >
          <q-tooltip>Elegir qué dependencias firman este paz y salvo y sus responsables</q-tooltip>
        </q-btn>

        <!-- Botón Imprimir: solo con el trámite finalizado (antes no es un paz y salvo válido) -->
        <q-btn
          v-if="datosSolicitud.estado === 'Finalizado'"
          unelevated
          dense
          color="positive"
          icon="print"
          label="Imprimir"
          class="q-px-lg text-weight-bold shadow-1"
          @click="imprimir"
        >
          <q-tooltip>Imprimir o guardar como PDF oficial</q-tooltip>
        </q-btn>
      </div>
    </div>

    <!-- Sin acceso a la solicitud (o no existe): no se muestra un formato vacío ni sus acciones -->
    <div v-if="errorCarga" class="row justify-center q-mt-xl no-print">
      <q-card flat bordered class="q-pa-lg text-center" style="max-width: 480px">
        <q-icon name="lock" size="48px" color="grey-6" />
        <div class="text-subtitle1 text-weight-bold q-mt-sm">No puede ver esta solicitud</div>
        <div class="text-body2 text-grey-8 q-mt-xs">{{ errorCarga }}</div>
        <q-btn unelevated color="primary" label="Ir a solicitudes" class="q-mt-md" @click="volver" />
      </q-card>
    </div>

    <template v-else>
    <!-- Devuelta por el supervisor: queda en manos del contratista hasta que la corrija y reenvíe -->
    <div
      v-if="datosSolicitud.estado === 'Borrador' && datosSolicitud.observacionRechazo"
      class="no-print q-mb-md"
    >
      <q-banner rounded class="bg-orange-1 text-orange-10">
        <template #avatar>
          <q-icon name="undo" color="orange-10" size="28px" />
        </template>
        <div class="text-weight-bold">Devuelta al contratista para corrección</div>
        <div class="text-body2 q-mt-xs">{{ datosSolicitud.observacionRechazo }}</div>
        <div class="text-caption q-mt-xs">
          Cuando el contratista la corrija y la reenvíe, volverá a revisión del supervisor.
        </div>
      </q-banner>
    </div>

    <!-- En revisión: el coordinador se la pidió a su apoyo o no está disponible -->
    <div v-if="avisoAtencion" class="no-print q-mb-md">
      <q-banner rounded class="bg-deep-orange-1 text-deep-orange-10">
        <template #avatar>
          <q-icon name="support_agent" color="deep-orange" size="28px" />
        </template>
        <div class="text-weight-bold">{{ avisoAtencion.titulo }}</div>
        <div v-if="avisoAtencion.texto" class="text-body2 q-mt-xs">{{ avisoAtencion.texto }}</div>
      </q-banner>
    </div>

    <!-- Banner informativo en pantalla si la solicitud fue rechazada -->
    <div
      v-if="datosSolicitud.estado === 'Rechazado'"
      class="banner-alerta-pantalla no-print q-mb-md"
    >
      <q-banner rounded class="bg-red-1 text-negative border-banner-rechazo shadow-2">
        <template #avatar>
          <q-avatar icon="error" color="negative" text-color="white" />
        </template>
        <div class="text-subtitle1 text-weight-bold">SOLICITUD DE PAZ Y SALVO RECHAZADA</div>
        <div class="text-body2 text-grey-9 q-mt-xs">
          Esta solicitud presenta novedades u obligaciones pendientes por subsanar.
          <strong>La firma del contratista permanece retenida</strong> y el documento no tiene
          validez legal como paz y salvo definitivo hasta que las dependencias validen y aprueben el
          trámite.
        </div>
        <div
          v-if="datosSolicitud.observacionRechazo"
          class="q-mt-sm q-pa-sm bg-white rounded-borders text-caption text-weight-bold text-negative border-novedad-rechazo"
        >
          Novedad / Observación reportada: {{ datosSolicitud.observacionRechazo }}
        </div>
      </q-banner>
    </div>

    <div class="aviso-deslizar no-print">
      <q-icon name="swipe" size="16px" class="q-mr-xs" />
      Deslice hacia los lados para ver el formato completo
    </div>

    <div class="documento-wrapper">
      <div class="documento">
        <!-- Marca de agua si la solicitud está rechazada -->
        <div v-if="datosSolicitud.estado === 'Rechazado'" class="marca-agua-rechazado">
          SOLICITUD RECHAZADA - NO VÁLIDO
        </div>
        <!-- Encabezado con Logo y Versión -->
        <div class="encabezado-topo">
          <div class="encabezado-spacer"></div>
          <div class="logo-box">
            <img :src="logoSena" alt="Logo SENA" class="logo-sena" />
          </div>

          <div class="version-box">
            <div class="version-fila">Versión: 1</div>
            <div class="version-fila">
              <div>Código:</div>
              <div>GCCON-F-088</div>
            </div>
          </div>
        </div>

        <!-- Títulos Principales en Bloques Negros y Blancos -->
        <div class="barra-negra">PROCESO</div>
        <div class="fila-blanca">GESTIÓN CONTRACTUAL</div>
        <div class="barra-negra">NOMBRE DEL FORMATO</div>
        <div class="fila-blanca texto-formato">
          ENTREGA DE BIENES E INFORMACIÓN DE EJECUCIÓN CONTRACTUAL POR EL CONTRATISTA
        </div>
        <div class="barra-negra">CLASIFICACIÓN DE LA INFORMACIÓN</div>

        <!-- Tabla de Clasificación de la Información (6 celdas exactas) -->
        <!-- Tabla de Clasificación de la Información (6 celdas exactas) -->
        <div
          class="clasificacion-tabla"
          :class="{ 'cursor-pointer': puedeEditarFormato }"
          @click="abrirModalEditarDatos"
          :title="
            puedeEditarFormato ? 'Clic para cambiar clasificación de la información' : undefined
          "
        >
          <div class="clasif-col">Pública</div>
          <div class="clasif-check">
            {{
              datosSolicitud.clasificacion === 'Publica' || !datosSolicitud.clasificacion ? 'X' : ''
            }}
          </div>
          <div class="clasif-col">Pública Clasificada</div>
          <div class="clasif-check">
            {{ datosSolicitud.clasificacion === 'Publica Clasificada' ? 'X' : '' }}
          </div>
          <div class="clasif-col">Pública Reservada</div>
          <div class="clasif-check">
            {{ datosSolicitud.clasificacion === 'Publica Reservada' ? 'X' : '' }}
          </div>
        </div>

        <!-- Datos del Contratista - Cuadrícula Oficial GCCON-F-088 -->
        <div
          class="seccion-datos"
          :class="{ 'cursor-pointer': puedeEditarFormato }"
          @click="abrirModalEditarDatos"
          :title="
            puedeEditarFormato
              ? 'Clic para editar o corregir datos del contratista, fechas o contrato'
              : undefined
          "
        >
          <!-- Fila 1: Nombres y Apellidos del Contratista | Identificación -->
          <div class="fila-contratista-1">
            <div class="celda-nombre-contratista">
              <span class="etiqueta-form">NOMBRES Y APELLIDOS DEL CONTRATISTA:</span>
              <span class="valor-form text-weight-bold">{{ datosSolicitud.contratista }}</span>
            </div>
            <div class="celda-identificacion-header">IDENTIFICACIÓN</div>
          </div>

          <!-- Fila 2: Ciudad | Fecha | Regional | Valor Identificación -->
          <div class="fila-contratista-2">
            <div class="bloque-ciudad-fecha-regional">
              <div class="celda-etiqueta celda-ciudad-lbl">CIUDAD</div>
              <div class="celda-valor celda-ciudad-val">{{ datosSolicitud.ciudad }}</div>
              <div class="celda-etiqueta celda-fecha-lbl">FECHA</div>
              <div class="celda-valor celda-fecha-val">{{ datosSolicitud.fecha }}</div>
              <div class="celda-etiqueta celda-regional-lbl">REGIONAL</div>
              <div class="celda-valor celda-regional-val">{{ datosSolicitud.regional }}</div>
            </div>
            <div class="celda-identificacion-valor">
              {{ datosSolicitud.identificacion }}
            </div>
          </div>

          <!-- Fila 3: Dirección u Oficina donde se ejecutó el contrato -->
          <div class="fila-contratista-3">
            <div class="celda-etiqueta celda-direccion-lbl">
              DIRECCIÓN U OFICINA DONDE SE EJECUTÓ EL CONTRATO:
            </div>
            <div class="celda-valor celda-direccion-val">{{ datosSolicitud.direccion }}</div>
          </div>

          <!-- Fila 4: Número y Fecha de Contrato -->
          <div class="fila-contratista-4">
            <div class="celda-etiqueta celda-contrato-lbl">NÚMERO Y FECHA DE CONTRATO:</div>
            <div class="celda-valor celda-contrato-val">
              <template v-if="datosSolicitud.numeroContrato && datosSolicitud.fechaContrato">
                <span class="text-weight-bold">{{ datosSolicitud.numeroContrato }}</span>
                del {{ datosSolicitud.fechaContrato }}
              </template>
              <template v-else-if="datosSolicitud.numeroContrato">
                <span class="text-weight-bold">{{ datosSolicitud.numeroContrato }}</span>
              </template>
              <template v-else>
                <span>{{ datosSolicitud.contrato }}</span>
              </template>
            </div>
          </div>
        </div>

        <!-- Causal de Terminación del Contrato -->
        <div class="titulo-causal">CAUSAL DE TERMINACIÓN DEL CONTRATO</div>

        <div
          class="fila-causales"
          :class="{ 'cursor-pointer': puedeEditarFormato }"
          @click="abrirModalEditarDatos"
          :title="puedeEditarFormato ? 'Clic para seleccionar causal de terminación' : undefined"
        >
          <div class="causal-item">
            <span class="causal-nombre">LIQUIDACIÓN POR MUTUO<br />ACUERDO</span>
            <div class="causal-caja-cuadrada">
              {{
                datosSolicitud.causalTerminacion === 'LIQUIDACION_MUTUO_ACUERDO' ||
                !datosSolicitud.causalTerminacion
                  ? 'X'
                  : ''
              }}
            </div>
          </div>
          <div class="causal-item">
            <span class="causal-nombre">CESIÓN</span>
            <div class="causal-caja-rect">
              {{ datosSolicitud.causalTerminacion === 'CESION' ? 'X' : '' }}
            </div>
          </div>
          <div class="causal-item">
            <span class="causal-nombre">LIQUIDACIÓN ANTICIPADA<br />POR MUTUO ACUERDO</span>
            <div class="causal-caja-cuadrada">
              {{ datosSolicitud.causalTerminacion === 'LIQUIDACION_ANTICIPADA' ? 'X' : '' }}
            </div>
          </div>
          <div class="causal-item">
            <span class="causal-nombre">TERMINACIÓN<br />UNILATERAL</span>
            <div class="causal-caja-cuadrada">
              {{ datosSolicitud.causalTerminacion === 'TERMINACION_UNILATERAL' ? 'X' : '' }}
            </div>
          </div>
        </div>

        <!-- Tabla de Dependencias Oficial (14 filas exactas de la foto) -->
        <div class="tabla-dep">
          <div class="tr-head">
            <div class="th-dep">DEPENDENCIA SENA</div>
            <div class="th-marca">Marcar<br />con x</div>
            <div class="th-resp-wrap">
              <div class="th-resp-top">RESPONSABLES</div>
              <div class="th-resp-sub">
                <div class="th-nombres">NOMBRES Y APELLIDOS</div>
                <div class="th-firma">FIRMA</div>
              </div>
            </div>
          </div>

          <!-- 14 Filas Oficiales GCCON-F-088 con soporte para firmas gráficas de área -->
          <div
            v-for="fila in filasDependencias"
            :key="fila.id"
            class="tr-row"
            :class="{ 'tr-no-aplica': fila.aplica === false }"
          >
            <div class="td-dep">
              <template v-for="(linea, i) in lineasDe(fila.dependencia)" :key="i"
                ><br v-if="i" />{{ linea }}</template
              >
            </div>
            <div class="td-marca" :class="{ 'td-marca-na': fila.aplica === false }">
              {{ fila.aplica === false ? 'N/A' : fila.marca || 'X' }}
            </div>
            <!-- Almacén: sin firma; el contratista anexa el reporte de Miinventario (formato oficial) -->
            <div v-if="esFilaInstruccion(fila)" class="td-instruccion">{{ fila.instruccion }}</div>
            <div
              v-if="!esFilaInstruccion(fila)"
              class="td-nombres"
              :class="{ 'td-nombres-na': fila.aplica === false }"
            >
              <span v-if="fila.aplica === false" class="texto-na-detalle">
                No Aplica — Trámite no requerido para este contrato
              </span>
              <span v-else>{{ fila.nombres }}</span>
            </div>
            <div
              v-if="!esFilaInstruccion(fila)"
              class="td-firma"
              :class="{
                'cursor-pointer': fila.aplica !== false,
                'cursor-default': fila.aplica === false,
              }"
              @click="alHacerClicFirmaFila(fila)"
              :title="
                fila.aplica === false
                  ? 'Esta dependencia no aplica para este contrato (N/A)'
                  : esFilaSupervision(fila)
                    ? 'El Supervisor firma esta fila al aprobar la solicitud'
                    : firmasTabla[fila.id]
                      ? 'Firma registrada de ' + fila.nombres
                      : puedeFirmarFila(fila)
                        ? 'Clic para firmar como responsable de esta dependencia'
                        : 'Firma reservada exclusivamente para ' + fila.nombres
              "
            >
              <!-- Si la dependencia no aplica en este contrato -->
              <div v-if="fila.aplica === false" class="badge-na-container">
                <span class="badge-na no-print">No Aplica</span>
                <span class="badge-na-print only-print">— N/A —</span>
              </div>
              <!-- Fila 14: el Supervisor la cumple al aprobar la solicitud (no es un casillero de firma) -->
              <div v-else-if="esFilaSupervision(fila)" class="sello-supervision">
                <!-- Aprobada: solo la firma (y quién firmó si fue el apoyo de supervisión) -->
                <template v-if="supervisionAprobada">
                  <img
                    v-if="firmaSupervisor"
                    :src="firmaSupervisor"
                    alt="Firma del Supervisor"
                    class="img-firma-tabla"
                  />
                  <div v-if="firmanteApoyo" class="texto-firmante-apoyo">
                    Firmó {{ firmanteApoyo }} (apoyo de supervisión)
                  </div>
                </template>
                <div
                  v-else-if="puedeFirmarSupervision"
                  class="btn-firmar-fila no-print cursor-pointer"
                  @click.stop="abrirFirmaSupervision(fila)"
                >
                  <span class="texto-firmar-fila">+ firmar y aprobar</span>
                </div>
                <span
                  v-else-if="
                    datosSolicitud.estado === 'Borrador' && datosSolicitud.observacionRechazo
                  "
                  class="texto-pendiente-fila"
                  >Devuelta al contratista para corrección</span
                >
                <span v-else class="texto-pendiente-fila"
                  >Pendiente de aprobación del Supervisor</span
                >
              </div>
              <div v-else-if="firmasTabla[fila.id]" class="firmas-casilla">
                <!-- La primera firma completa la casilla; otros responsables pueden agregar la suya -->
                <div
                  class="firmas-fila"
                  :class="{ varias: (firmasExtraTabla[fila.id] || []).length > 0 }"
                >
                  <img
                    :src="firmasTabla[fila.id]"
                    :alt="'Firma ' + fila.nombres"
                    class="img-firma-tabla"
                  />
                  <img
                    v-for="(extra, i) in firmasExtraTabla[fila.id] || []"
                    :key="'extra-' + i"
                    :src="extra.img"
                    :alt="'Firma ' + extra.nombre"
                    class="img-firma-tabla"
                  />
                </div>
                <!-- Firmó el apoyo de supervisión en nombre del coordinador responsable -->
                <div v-if="firmasEnNombreDe[fila.id]" class="texto-firmante-apoyo">
                  {{ firmasEnNombreDe[fila.id] }}
                </div>
                <div
                  v-if="puedeAgregarFirma(fila)"
                  class="btn-firmar-fila no-print cursor-pointer"
                  @click.stop="abrirFirmaAdicional(fila)"
                >
                  <span class="texto-firmar-fila">+ agregar mi firma (opcional)</span>
                </div>
              </div>
              <div
                v-else-if="puedeFirmarFila(fila)"
                class="btn-firmar-fila no-print cursor-pointer"
                @click.stop="abrirModalFirmaFila(fila)"
              >
                <span class="texto-firmar-fila">+ firmar</span>
              </div>
              <div v-else class="texto-pendiente-fila no-print">
                <span>Pendiente</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Sección Inferior: Elementos faltantes, Otros y Firma del Contratista -->
        <div class="seccion-inferior">
          <div class="fila-elementos">
            ELEMENTOS FALTANTES U OBLIGACIONES PENDIENTES (Relacionar con su respectivo valor)
          </div>
          <div class="espacio-elementos">
            <div v-if="listaNovedadesCertificado.length > 0" class="lista-elementos-pendientes">
              <div
                v-for="(nov, idx) in listaNovedadesCertificado"
                :key="idx"
                class="item-novedad-cert"
              >
                • <strong>{{ nov.dependencia }}:</strong> {{ nov.motivo }}
              </div>
            </div>
          </div>

          <div class="fila-otros-inf">
            <span class="otros-label">OTROS :</span>
            <span class="otros-puntos"></span>
          </div>

          <div class="linea-separador-inf"></div>

          <div class="zona-firma-inf">
            <div
              class="caja-firma-contratista"
              :class="{
                'cursor-pointer': contratistaPuedeFirmar,
                'cursor-default': !esContratista,
                'cursor-not-allowed': esContratista && !contratistaPuedeFirmar,
              }"
              @click="esContratista ? abrirModalFirma() : alHacerClicFirmaContratistaBloqueada()"
              :title="
                datosSolicitud.estado === 'Rechazado'
                  ? 'Firma retenida: solicitud rechazada por novedades pendientes'
                  : contratistaPuedeFirmar
                    ? 'Clic para firmar y cerrar el paz y salvo'
                    : esContratista
                      ? 'Disponible cuando todas las dependencias hayan firmado'
                      : 'Firma reservada exclusivamente para el Contratista'
              "
            >
              <div
                v-if="firmaGuardada && datosSolicitud.estado !== 'Rechazado'"
                class="contenedor-firma-img"
              >
                <img :src="firmaGuardada" alt="Firma del Contratista" class="img-firma-estampada" />
                <q-tooltip v-if="contratistaPuedeFirmar"
                  >Clic para editar, agrandar o ajustar su firma</q-tooltip
                >
              </div>
              <div v-else class="contenedor-firma-placeholder no-print">
                <q-btn
                  v-if="datosSolicitud.estado === 'Rechazado'"
                  flat
                  dense
                  size="xs"
                  color="negative"
                  icon="lock"
                  label="Firma bloqueada (Rechazado)"
                  @click.stop="abrirModalFirma"
                />
                <q-btn
                  v-else-if="contratistaPuedeFirmar"
                  flat
                  dense
                  size="xs"
                  color="primary"
                  icon="draw"
                  label="Clic para firmar y cerrar (Contratista)"
                  @click.stop="abrirModalFirma"
                />
                <span v-else-if="esContratista" class="text-caption text-grey-7 text-italic">
                  Podrá firmar cuando todas las dependencias hayan firmado
                </span>
                <span v-else class="text-caption text-grey-6 text-italic">
                  Pendiente de firma del contratista
                </span>
              </div>
              <div class="linea-firma-sola"></div>
              <div class="texto-firma-sola">Firma del Contratista</div>
            </div>
          </div>

          <div class="linea-separador-inf"></div>
        </div>
      </div>
    </div>
    </template>

    <!-- Diálogo para Pegar o Subir Firma directamente desde el Certificado -->
    <q-dialog
      v-model="dialogoFirma"
      persistent
      @hide="
        filaParaFirmar = null;
        firmaAdicional = false
      "
    >
      <q-card style="width: 520px; max-width: 95vw">
        <q-card-section class="bg-primary text-white row items-center justify-between no-wrap">
          <div class="text-h6">
            <q-icon name="edit_note" class="q-mr-sm" />
            {{
              firmaAdicional
                ? `Firma adicional: ${nombreFirmante}`
                : suplenciaFirmando
                  ? `Firma en nombre de ${suplenciaFirmando}`
                  : firmandoFila
                  ? `Firma: ${nombreFirmante}`
                  : 'Firma del Contratista'
            }}
          </div>
          <q-btn icon="close" flat round dense v-close-popup />
        </q-card-section>

        <q-card-section class="q-pa-md">
          <div class="text-caption text-grey-8 q-mb-sm">
            {{
              firmaAdicional
                ? 'La casilla ya está firmada, así que su firma es opcional: queda junto a la anterior en el formato. Dibújela, péguela con Ctrl + V o cárguela como imagen.'
                : suplenciaFirmando
                  ? `Usted firma como apoyo de supervisión de ${suplenciaFirmando}, que no puede hacerlo. En el formato quedará la constancia. Dibújela, péguela con Ctrl + V o cárguela como imagen.`
                : firmandoFila
                  ? `Firma de ${nombreFirmante}. Dibújela, péguela con Ctrl + V o cárguela como imagen.`
                  : 'Dibuje su firma, péguela con Ctrl + V o cárguela como imagen. Aparecerá en este formato.'
            }}
          </div>
          <FirmaCanvas ref="canvasRef" />
        </q-card-section>

        <q-card-actions align="right" class="q-pa-md">
          <q-btn flat label="Cancelar" color="grey-7" v-close-popup />
          <q-btn
            color="positive"
            icon="verified"
            label="Firmar"
            :loading="guardandoFirma"
            @click="guardarFirmaCertificado"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <!-- Diálogo para Editar y Guardar los Datos del Certificado GCCON-F-088 -->
    <q-dialog v-model="dialogoEditarDatos" persistent>
      <q-card style="width: 650px; max-width: 95vw; border-radius: 12px">
        <q-card-section
          class="bg-primary text-white row items-center justify-between no-wrap q-py-md"
        >
          <div class="text-h6 text-weight-bold">
            <q-icon name="edit_document" class="q-mr-sm" />
            Editar datos del formato GCCON-F-088
          </div>
          <q-btn icon="close" flat round dense v-close-popup />
        </q-card-section>

        <q-separator />

        <q-card-section class="q-pa-lg scroll" style="max-height: 75vh">
          <div class="text-caption text-grey-8 q-mb-md">
            Puede cambiar la clasificación de la información, la ciudad y la causal de terminación. El
            nombre y la identificación salen de su cuenta: si están mal, pida a su supervisor o al
            administrador que los corrijan.
          </div>

          <!-- Clasificación de la Información -->
          <div class="q-mb-md">
            <div class="text-subtitle2 text-weight-bold text-dark q-mb-xs">
              Clasificación de la Información:
            </div>
            <q-btn-toggle
              v-model="formularioEdicion.clasificacion"
              spread
              no-caps
              rounded
              unelevated
              toggle-color="primary"
              color="grey-3"
              text-color="dark"
              :options="[
                { label: 'Pública', value: 'Publica' },
                { label: 'Pública Clasificada', value: 'Publica Clasificada' },
                { label: 'Pública Reservada', value: 'Publica Reservada' },
              ]"
            />
          </div>

          <q-separator class="q-my-md" />

          <!-- Datos del Contratista -->
          <div class="row q-col-gutter-md q-mb-md">
            <div class="col-12 col-md-7">
              <q-input
                v-model="formularioEdicion.contratista"
                readonly
                label="Nombres y apellidos del contratista *"
                outlined
                dense
              >
                <template #prepend>
                  <q-icon name="person" color="primary" />
                </template>
              </q-input>
            </div>
            <div class="col-12 col-md-5">
              <q-input
                v-model="formularioEdicion.identificacion"
                readonly
                label="Identificación / Cédula *"
                hint="Tomada de su cuenta"
                outlined
                dense
              >
                <template #prepend>
                  <q-icon name="badge" color="primary" />
                </template>
              </q-input>
            </div>
          </div>

          <!-- Ciudad, Regional y Fecha -->
          <div class="row q-col-gutter-md q-mb-md">
            <div class="col-12 col-md-5">
              <q-select
                v-model="formularioEdicion.ciudad"
                :options="ciudadesFiltradas"
                use-input
                fill-input
                hide-selected
                @filter="filtrarCiudades"
                label="Ciudad (Santander) *"
                hint="Elija un municipio de la lista"
                outlined
                dense
              >
                <template #prepend>
                  <q-icon name="location_city" color="primary" />
                </template>
              </q-select>
            </div>
            <div class="col-12 col-md-4">
              <q-input
                v-model="formularioEdicion.regional"
                readonly
                label="Regional *"
                outlined
                dense
              >
                <template #prepend>
                  <q-icon name="map" color="primary" />
                </template>
              </q-input>
            </div>
            <div class="col-12 col-md-3">
              <q-input
                v-model="formularioEdicion.fecha"
                readonly
                label="Fecha de expedición *"
                outlined
                dense
              >
                <template #prepend>
                  <q-icon name="event" color="primary" />
                </template>
              </q-input>
            </div>
          </div>

          <!-- Dirección u Oficina donde se ejecutó el contrato -->
          <div class="q-mb-md">
            <q-input
              v-model="formularioEdicion.direccion"
              readonly
              label="Dirección u oficina donde se ejecutó el contrato *"
              outlined
              dense
              hint="La dependencia de su solicitud"
            >
              <template #prepend>
                <q-icon name="apartment" color="primary" />
              </template>
            </q-input>
          </div>

          <!-- Número y Fecha de Contrato -->
          <div class="row q-col-gutter-md q-mb-md">
            <div class="col-12 col-md-6">
              <q-input
                v-model="formularioEdicion.numeroContrato"
                readonly
                label="Número del contrato (SECOP)"
                placeholder="Ej. CO1.PCCNTR.1234567"
                outlined
                dense
              >
                <template #prepend>
                  <q-icon name="description" color="primary" />
                </template>
              </q-input>
            </div>
            <div class="col-12 col-md-6">
              <q-input
                v-model="formularioEdicion.fechaContrato"
                readonly
                label="Fecha del contrato"
                placeholder="Ej. 11/09/2026"
                outlined
                dense
              >
                <template #prepend>
                  <q-icon name="calendar_today" color="primary" />
                </template>
              </q-input>
            </div>
          </div>

          <!-- Supervisor Asignado al Contrato (Fila 14 y Fila 3) -->
          <div class="q-mb-md">
            <q-select
              v-model="formularioEdicion.responsable"
              :options="opcionesFirmantesSupervisor"
              label="Supervisor del contrato *"
              outlined
              dense
              use-input
              readonly
              new-value-mode="add-unique"
              :hint="
                esContratista
                  ? 'Supervisor asignado a su contrato (solo puede ser modificado por el Supervisor o Administrador)'
                  : 'Supervisor responsable de este contrato que firmará la fila 14 y la fila 3 del formato oficial'
              "
            >
              <template #prepend>
                <q-icon name="engineering" color="primary" />
              </template>
            </q-select>
          </div>

          <q-separator class="q-my-md" />

          <!-- Causal de Terminación del Contrato -->
          <div class="q-mb-sm">
            <div class="text-subtitle2 text-weight-bold text-dark q-mb-sm">
              Causal de Terminación del Contrato:
            </div>
            <div class="row q-col-gutter-sm">
              <div class="col-12 col-sm-6">
                <q-radio
                  v-model="formularioEdicion.causalTerminacion"
                  val="LIQUIDACION_MUTUO_ACUERDO"
                  label="Liquidación por Mutuo Acuerdo"
                  dense
                />
              </div>
              <div class="col-12 col-sm-6">
                <q-radio
                  v-model="formularioEdicion.causalTerminacion"
                  val="CESION"
                  label="Cesión"
                  dense
                />
              </div>
              <div class="col-12 col-sm-6">
                <q-radio
                  v-model="formularioEdicion.causalTerminacion"
                  val="LIQUIDACION_ANTICIPADA"
                  label="Liquidación Anticipada por Mutuo Acuerdo"
                  dense
                />
              </div>
              <div class="col-12 col-sm-6">
                <q-radio
                  v-model="formularioEdicion.causalTerminacion"
                  val="TERMINACION_UNILATERAL"
                  label="Terminación Unilateral"
                  dense
                />
              </div>
            </div>
          </div>
        </q-card-section>

        <q-separator />

        <q-card-actions align="right" class="q-pa-md bg-grey-1">
          <q-btn flat label="Cancelar" color="grey-8" v-close-popup />
          <q-btn
            unelevated
            icon="save"
            label="Guardar cambios"
            color="positive"
            @click="guardarDatosFormato"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <!-- Ajustar plantilla (dependencias que firman) sin salir del certificado -->
    <PlantillaContratoDialog
      v-model="dialogoPlantilla"
      :contrato="contratoParaPlantilla"
      @guardado="alGuardarPlantilla"
    />
  </q-page>
</template>

<script setup>
import { ref, computed, onMounted, nextTick } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useQuasar } from 'quasar'
import { useSolicitudesStore } from '../stores/useSolicitudesStore.js'
import { useContratistasStore } from '../stores/useContratistasStore.js'
import { useAuthStore } from '../stores/authStore.js'
import api from '../services/api'
import FirmaCanvas from '../components/FirmaCanvas.vue'
import PlantillaContratoDialog from '../components/PlantillaContratoDialog.vue'
import logoSena from '../images/logo-sena.png'
import { fechaISOColombia, fechaLargaColombia, fechaDMY } from '../utils/fechas.js'
import { documentoConPuntos } from '../utils/validaciones.js'

// Oficina donde se ejecuta el contrato (igual que en el servidor: backend/src/utils/datosFormato.js)
const OFICINA_EJECUCION = 'Centro Agroturístico y jurisdicción'

const $q = useQuasar()
const router = useRouter()
const route = useRoute()
const store = useSolicitudesStore()
const contratistasStore = useContratistasStore()
const auth = useAuthStore()

const esContratista = computed(() => auth.rolUsuario === 'CONTRATISTA')
// La firma del contratista cierra el trámite: solo se habilita cuando todas las áreas firmaron
const contratistaPuedeFirmar = computed(
  () => esContratista.value && datosSolicitud.value.estado === 'Pendiente de Firma del Contratista',
)
const esResponsableArea = computed(() => auth.rolUsuario === 'RESPONSABLE_AREA')

const firmaGuardada = ref(null)
// Firma del supervisor (fila 14), estampada al aprobar la solicitud
const firmaSupervisor = ref(null)
const dialogoFirma = ref(false)
const canvasRef = ref(null)
const filaParaFirmar = ref(null)
const firmandoFila = computed(() => filaParaFirmar.value)
// Quien firma es siempre la persona con la sesión abierta (la fila puede tener varios responsables)
const nombreFirmante = computed(() => auth.usuario?.nombre || filaParaFirmar.value?.nombres || '')
// Nombre del coordinador si la casilla que se firma es suya (el usuario firma como su apoyo)
const suplenciaFirmando = computed(() => {
  const dep = filaParaFirmar.value?.dependencia_id
  if (!dep) return ''
  const s = casillasEnNombreDe.value.find((c) => c.area_id === String(dep))
  return s?.en_nombre_de?.nombre_completo || ''
})

const firmasTabla = ref({})
// Firmas opcionales de otros responsables en una casilla ya firmada (por fila) y quiénes firmaron
const firmasExtraTabla = ref({})
const firmantesPorFila = ref({})
const firmaAdicional = ref(false)

const plantillaSeleccionada = ref('COMPLETA')

// Las filas del formato se obtienen del backend (dependencias reales + responsables)
// El Supervisor/Coordinador las define en el menú "Plantillas"; el Contratista solo las consulta.
const filasDependencias = ref([])

const nombresOficialesDependencias = {
  1: 'Franklin Rolando Chacon Lopez',
  2: 'Hilda Lucia Ramirez Alvarado',
  3: 'Johon Fredy Sanabria Muñoz',
  4: 'Lic. Martha Almacén (Generar reporte de https://miinventario.sena.edu.co/Inicio.aspx)',
  5: 'Juan David Silva Guierrez',
  6: 'Zaida Leny Melgarejo Ballesteros',
  7: 'Nelcy Mabel Mayorga Pinto',
  8: 'Johon Fredy Sanabria Muñoz',
  9: 'Andrea Juliana Celis Camacho / Yudith Milagros Martinez Bautista',
  10: 'Zaida Jeleidy Garcia Jaimes',
  11: 'Erika Johana Gómez Verdugo',
  12: 'Nelson Fabian Duarte Peñaloza / Eileen Erlensi Hurtado Ariza',
  13: 'Karen Andrea Garcia Carreño',
  14: 'Ing. Carlos Supervisor',
}

// El nombre de la dependencia trae saltos de línea como "<br>": se parte en líneas y cada una se
// muestra como texto (antes se usaba v-html, que ejecutaría cualquier HTML guardado en estos datos).
function lineasDe(texto) {
  return String(texto ?? '').split(/<br\s*\/?>/i)
}

// Normaliza la respuesta del backend al formato que usa la tabla del certificado
function normalizarFilasPlantilla(filas) {
  return (filas || []).map((fila) => {
    const id = Number(fila.id_fila ?? fila.id)
    const responsables = (fila.responsables || []).map((r) => ({
      id: String(r.id || r._id || ''),
      nombre: r.nombre || r.nombre_completo || '',
      correo: r.correo || r.correo_institucional || '',
    }))
    let nombres = Array.isArray(fila.nombres)
      ? fila.nombres.filter(Boolean).join(' / ')
      : fila.nombres ||
        responsables
          .map((r) => r.nombre)
          .filter(Boolean)
          .join(' / ')

    if (!nombres || String(nombres).trim() === '') {
      nombres = nombresOficialesDependencias[id] || ''
    }

    return {
      id,
      id_fila: id,
      dependencia: fila.dependencia || fila.dependenciaSimple || '',
      dependenciaSimple: fila.dependenciaSimple || fila.dependencia_nombre || '',
      dependencia_id: fila.dependencia_id || null,
      dependencia_nombre: fila.dependencia_nombre || '',
      aplica: fila.aplica !== false,
      marca: fila.aplica !== false ? fila.marca || 'X' : 'N/A',
      nombres,
      responsables,
      sin_firma: fila.sin_firma === true,
      instruccion: fila.instruccion || '',
    }
  })
}

// Texto de la fila de Almacén (igual que en el servidor: backend/src/constants/plantillas.js)
const INSTRUCCION_MIINVENTARIO =
  'Generar reporte de https://miinventario.sena.edu.co/Inicio.aspx y anexar al formato, garantizando que no tiene elementos a su cargo.'

// Respaldo mínimo: las 14 filas oficiales (sin responsables) cuando la API no responde
const filasRespaldo = [
  { id: 1, dependencia: 'GESTIÓN DE TIC', dependenciaSimple: 'Gestión de TIC' },
  {
    id: 2,
    dependencia: 'ADMINISTRACIÓN DE DOCUMENTOS',
    dependenciaSimple: 'Administración de Documentos',
  },
  {
    id: 3,
    dependencia:
      'ENTREGA CARNÉ (Al Supervisor del Contrato en las Regionales y Centros de Formación)<br>SECRETARÍA GENERAL',
    dependenciaSimple: 'Entrega Carné (Al Supervisor del Contrato) / Secretaría General',
  },
  {
    id: 4,
    dependencia: 'ALMACÉN E INVENTARIOS',
    dependenciaSimple: 'Almacén e Inventarios',
    sin_firma: true,
    instruccion: INSTRUCCION_MIINVENTARIO,
  },
  {
    id: 5,
    dependencia: 'SERVICIOS GENERALES, ADQUISICIONES<br>(Administración de edificio; Contratación)',
    dependenciaSimple: 'Servicios Generales, Adquisiciones',
  },
  { id: 6, dependencia: 'CONTABILIDAD', dependenciaSimple: 'Contabilidad' },
  { id: 7, dependencia: 'TESORERIA', dependenciaSimple: 'Tesorería' },
  {
    id: 8,
    dependencia: 'COORDINACIÓN DE:<br>ÁREA/GRUPO/ ACADEMICA',
    dependenciaSimple: 'Coordinación Académica',
  },
  { id: 9, dependencia: 'BIBLIOTECA', dependenciaSimple: 'Biblioteca' },
  { id: 10, dependencia: 'OTRO (LIDER SIGA)', dependenciaSimple: 'Líder SIGA' },
  {
    id: 11,
    dependencia: 'OTRO (ADMINISTRACION EDUCATIVA)',
    dependenciaSimple: 'Administración Educativa',
  },
  {
    id: 12,
    dependencia: 'APOYO AL SEGUIMIENTO DE LOS PROCESOS ADMINISTRATIVOS Y NOVEDADES',
    dependenciaSimple: 'Apoyo a Procesos Administrativos y Novedades',
  },
  { id: 13, dependencia: 'APOYO ETAPA PRODUCTIVA', dependenciaSimple: 'Apoyo Etapa Productiva' },
  { id: 14, dependencia: 'SUPERVISOR DE CONTRATO', dependenciaSimple: 'Supervisor de Contrato' },
].map((f) => ({
  ...f,
  id_fila: f.id,
  dependencia_id: null,
  dependencia_nombre: '',
  aplica: true,
  marca: 'X',
  nombres: nombresOficialesDependencias[f.id] || '',
  responsables: [],
}))

// Carga la plantilla del contrato; si no hay contrato, carga la plantilla general
async function cargarPlantillaDesdeBackend(contratoId) {
  try {
    let resp = null
    if (contratoId) {
      resp = await api.get(`/contratos/${contratoId}/plantilla`)
    }
    if (!resp) {
      resp = await api.get('/plantillas/filas')
    }

    const tipo = resp.data?.tipo || resp.data?.plantilla_tipo || 'COMPLETA'
    plantillaSeleccionada.value = tipo
    const filas = normalizarFilasPlantilla(resp.data?.filas)
    if (filas.length) {
      filasDependencias.value = filas
      return true
    }
  } catch (err) {
    console.warn('No se pudo cargar la plantilla desde el backend:', err.message)
    if (!filasDependencias.value.length) {
      filasDependencias.value = filasRespaldo.map((f) => ({ ...f }))
    }
  }
  return false
}

const opcionesFirmantesSupervisor = computed(() => {
  const sups = [datosSolicitud.value.responsable].filter(Boolean)
  return Array.from(new Set(sups))
})

function sincronizarSupervisorConFilas(forzar = false) {
  const responsable = datosSolicitud.value.responsable
  const supervisor = datosSolicitud.value.supervisor

  const supReal =
    (typeof supervisor === 'string' && supervisor.trim() !== ''
      ? supervisor
      : supervisor?.nombre_completo || supervisor?.nombre || '') ||
    (typeof responsable === 'string'
      ? responsable
      : responsable?.nombre_completo || responsable?.nombre || '') ||
    (auth.rolUsuario === 'SUPERVISOR' ? auth.usuario?.nombre : null) ||
    ''

  const f14 = filasDependencias.value.find((f) => f.id === 14)
  if (f14) {
    if (
      forzar ||
      !f14.nombres ||
      f14.nombres === 'Johon Fredy Sanabria Muñoz' ||
      f14.nombres === 'Ing. Carlos Supervisor'
    ) {
      f14.nombres = supReal
    }
  }

  // Garantizar que ninguna fila quede con nombres vacíos
  filasDependencias.value.forEach((f) => {
    if (!f.nombres || String(f.nombres).trim() === '') {
      f.nombres = nombresOficialesDependencias[f.id] || ''
    }
  })
}

function alHacerClicFirmaContratistaBloqueada() {
  $q.notify({
    type: 'warning',
    message: 'Este recuadro es exclusivo para la firma del contratista.',
    icon: 'lock',
  })
}

function abrirModalFirma() {
  if (!esContratista.value) {
    $q.notify({
      type: 'warning',
      message: 'Esta firma corresponde exclusivamente al Contratista.',
      icon: 'lock',
    })
    return
  }
  filaParaFirmar.value = null
  if (datosSolicitud.value.estado === 'Rechazado') {
    $q.dialog({
      title: 'Solicitud rechazada',
      message: `Una dependencia rechazó la solicitud, por eso todavía no se puede firmar.

Motivo:
"${datosSolicitud.value.observacionRechazo || 'Presenta novedades o bienes pendientes por subsanar ante las dependencias.'}"

Corrija lo indicado y vuelva a enviar la solicitud a su supervisor desde Solicitudes.`,
      color: 'negative',
      icon: 'block',
      ok: {
        label: 'Entendido',
        color: 'negative',
        unelevated: true,
      },
    })
    return
  }
  if (!contratistaPuedeFirmar.value) {
    $q.notify({
      type: 'info',
      icon: 'hourglass_top',
      message:
        datosSolicitud.value.estado === 'Finalizado'
          ? 'Este paz y salvo ya está cerrado; la firma no se puede modificar.'
          : 'Podrá firmar cuando todas las dependencias hayan firmado su casilla.',
    })
    return
  }
  dialogoFirma.value = true
  if (firmaGuardada.value) {
    nextTick(() => {
      if (canvasRef.value && typeof canvasRef.value.cargarDataUrl === 'function') {
        canvasRef.value.cargarDataUrl(firmaGuardada.value)
      }
    })
  }
}

function normalizarTexto(txt) {
  return (txt || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

// Fila sin casilla de firma (Almacén): muestra la instrucción en lugar de firmante y firma
function esFilaInstruccion(fila) {
  return fila?.sin_firma === true && fila.aplica !== false
}

// Fila 14 (Supervisor de Contrato): se cumple con la aprobación del supervisor, no se firma aparte
function esFilaSupervision(fila) {
  return Number(fila?.id) === 14
}

// Estados a los que solo se llega después de que el supervisor aprobó la solicitud
const supervisionAprobada = computed(() =>
  ['Pendiente de Firmas', 'Pendiente de Firma del Contratista', 'Finalizado'].includes(
    datosSolicitud.value.estado,
  ),
)

// Supervisor asignado a este contrato (un Supervisor también puede ver contratos de otros
// supervisores cuando responde por una dependencia del formato y tiene casilla en ellos)
const supervisorIdContrato = ref('')
const puedeSupervisarContrato = ref(false)
const firmanteApoyo = ref('')
const atencionApoyo = ref(null)
// Casillas que el usuario puede firmar en nombre de un coordinador (como su apoyo) y leyendas
const casillasEnNombreDe = ref([])
const firmasEnNombreDe = ref({})
const supervisorNoDisponible = ref(null)
const comoApoyo = ref(false)
const nombreSupervisor = ref('')
const dmyIso = (iso) =>
  String(iso || '')
    .split('-')
    .reverse()
    .join('/')
// Aviso de quién atiende la revisión cuando el coordinador no puede
const avisoAtencion = computed(() => {
  // Apoyo de supervisión con casillas por firmar en nombre de un coordinador que no puede hacerlo
  if (casillasEnNombreDe.value.length && datosSolicitud.value.estado === 'Pendiente de Firmas') {
    const nombres = [
      ...new Set(
        casillasEnNombreDe.value.map((c) => c.en_nombre_de?.nombre_completo).filter(Boolean),
      ),
    ]
    return {
      titulo: `Puede firmar en nombre de ${nombres.join(', ') || 'su coordinador'}`,
      texto:
        'Su coordinador no está disponible o le pidió atender esta solicitud. Las casillas que firme ' +
        'quedarán con la constancia «apoyo de supervisión».',
    }
  }
  // Solo para el contratista y para quien la supervisa (coordinador o su apoyo)
  if (!esContratista.value && !puedeSupervisarContrato.value) return null
  const coordinador = nombreSupervisor.value || 'El coordinador'
  if (atencionApoyo.value) {
    const apoyo = atencionApoyo.value.apoyo?.nombre_completo || 'su apoyo de supervisión'
    return {
      titulo: comoApoyo.value
        ? `${coordinador} le pidió que atienda usted esta solicitud`
        : esContratista.value
          ? `La revisará ${apoyo}, apoyo de supervisión`
          : `Se la pidió a ${apoyo}, su apoyo de supervisión`,
      texto: esContratista.value ? '' : atencionApoyo.value.nota || '',
    }
  }
  if (supervisorNoDisponible.value) {
    const hasta = dmyIso(supervisorNoDisponible.value.hasta)
    return {
      titulo: comoApoyo.value
        ? `${coordinador} no está disponible hasta el ${hasta}: le corresponde a usted`
        : esContratista.value
          ? `Su supervisor no está disponible hasta el ${hasta}`
          : `No está disponible hasta el ${hasta}`,
      texto: esContratista.value
        ? 'Mientras tanto la revisa su apoyo de supervisión.'
        : comoApoyo.value
          ? ''
          : 'Mientras tanto la atiende su apoyo de supervisión.',
    }
  }
  return null
})
// El coordinador asignado o su apoyo de supervisión (que actúa en su nombre: revisa, ajusta la
// plantilla, aprueba firmando la fila 14 o devuelve)
const esSupervisorDelContrato = computed(
  () =>
    puedeSupervisarContrato.value ||
    (auth.rolUsuario === 'SUPERVISOR' &&
      !!supervisorIdContrato.value &&
      supervisorIdContrato.value === String(auth.usuario?.id || auth.usuario?._id || '')),
)

// Fila 14: el Supervisor del contrato la firma al aprobar
const puedeFirmarSupervision = computed(
  () => esSupervisorDelContrato.value && datosSolicitud.value.estado === 'EnProceso',
)

function abrirFirmaSupervision(fila) {
  if (!puedeFirmarSupervision.value) return
  filaParaFirmar.value = fila
  dialogoFirma.value = true
}

// Otro responsable de la dependencia puede agregar su firma a una casilla ya firmada, hasta que
// el contratista firme (con eso el paz y salvo queda emitido)
function puedeAgregarFirma(fila) {
  if (!fila?.dependencia_id || !firmasTabla.value[fila.id]) return false
  if (!['Pendiente de Firmas', 'Pendiente de Firma del Contratista'].includes(datosSolicitud.value.estado))
    return false
  const rol = (auth.rolUsuario || '').toUpperCase()
  if (rol !== 'RESPONSABLE_AREA' && rol !== 'SUPERVISOR') return false
  const idUsuario = String(auth.usuario?.id || auth.usuario?._id || '')
  if (!idUsuario) return false
  const esResponsable = (fila.responsables || []).some(
    (r) => String(r.id || r._id || '') === idUsuario,
  )
  return esResponsable && !(firmantesPorFila.value[fila.id] || []).includes(idUsuario)
}

function abrirFirmaAdicional(fila) {
  if (!puedeAgregarFirma(fila)) return
  filaParaFirmar.value = fila
  firmaAdicional.value = true
  dialogoFirma.value = true
}

function puedeFirmarFila(fila) {
  if (!fila) return false
  if (esFilaSupervision(fila)) return false
  if (datosSolicitud.value.estado === 'Rechazado') return false
  if (fila.aplica === false) return false

  const u = auth.usuario
  if (!u) return false

  const rol = (auth.rolUsuario || '').toUpperCase()

  // CONTRATISTA NUNCA PUEDE FIRMAR FILAS DE DEPENDENCIAS (1 al 14) NI SUPERVISIÓN
  // Su firma es exclusivamente la de abajo ("Firma del Contratista")
  if (rol === 'CONTRATISTA' || esContratista.value) {
    return false
  }

  // Administrador NO firma: firmas exclusivas de Supervisor, Responsable de Área y Contratista
  if (rol.includes('ADMIN')) {
    return false
  }

  // Apoyo de supervisión: casilla de un coordinador que no puede firmar (no disponible o se la pidió)
  if (
    datosSolicitud.value.estado === 'Pendiente de Firmas' &&
    fila.dependencia_id &&
    !firmasTabla.value[fila.id] &&
    casillasEnNombreDe.value.some((c) => c.area_id === String(fila.dependencia_id))
  ) {
    return true
  }

  const idFila = Number(fila.id)

  const nombreUsuario = normalizarTexto(u.nombre || u.nombre_completo)
  const correoUsuario = normalizarTexto(u.correo || u.correo_institucional)
  const depUsuario = normalizarTexto(u.dependencia)
  const cargoUsuario = normalizarTexto(u.cargo)
  const nombresFila = normalizarTexto(fila.nombres)
  const responsableContratoNorm = normalizarTexto(datosSolicitud.value.responsable)
  const idUsuario = String(u.id || u._id || '')

  const esSupervisor =
    rol === 'SUPERVISOR' ||
    rol.includes('SUPER') ||
    rol.includes('COORD') ||
    cargoUsuario.includes('supervisor') ||
    cargoUsuario.includes('coordinad') ||
    correoUsuario.includes('supervisor')

  // Si la fila tiene responsables asignados (desde el backend), solo ellos pueden firmar
  const responsablesFila = Array.isArray(fila.responsables) ? fila.responsables : []
  const esResponsableDeLaFila = responsablesFila.some((r) => {
    const idResp = String(r.id || r._id || '')
    const correoResp = normalizarTexto(r.correo || r.correo_institucional || '')
    return (idUsuario && idResp === idUsuario) || (correoUsuario && correoResp === correoUsuario)
  })
  // Filas 1 a 13: firma el Responsable de Área, o el Supervisor que responde por esa dependencia
  // (p. ej. Secretaría General o Coordinación Académica). Se compara la cuenta, no el nombre.
  // Las casillas de las dependencias solo existen tras la aprobación del supervisor
  if (idFila !== 14 && datosSolicitud.value.estado !== 'Pendiente de Firmas') return false
  if (idFila !== 14 && !esResponsableArea.value) {
    return rol === 'SUPERVISOR' && esResponsableDeLaFila
  }
  // Con responsables identificados por cuenta, solo ellos firman
  if (responsablesFila.some((r) => r.id || r._id)) return esResponsableDeLaFila
  if (responsablesFila.length) {
    const coincideResp = responsablesFila.some((r) => {
      const idResp = String(r.id || r._id || '')
      if (idUsuario && idResp && idUsuario === idResp) return true

      const nombreResp = normalizarTexto(r.nombre || r.nombre_completo || '')
      if (nombreResp && nombreUsuario) {
        if (nombreResp === nombreUsuario) return true
        if (nombreResp.length >= 6 && nombreUsuario.length >= 6) {
          if (nombreResp.includes(nombreUsuario) || nombreUsuario.includes(nombreResp)) return true
        }
      }

      const correoResp = normalizarTexto(r.correo || r.correo_institucional || '')
      if (correoResp && correoUsuario && correoResp === correoUsuario) return true

      return false
    })
    if (coincideResp) return true
  }

  // 1. Fila 14 (SUPERVISOR DE CONTRATO)
  if (idFila === 14) {
    if (esSupervisor) return true
    if (
      responsableContratoNorm &&
      nombreUsuario &&
      (nombreUsuario === responsableContratoNorm ||
        (nombreUsuario.length >= 6 && responsableContratoNorm.includes(nombreUsuario)) ||
        (responsableContratoNorm.length >= 6 && nombreUsuario.includes(responsableContratoNorm)))
    ) {
      return true
    }
    if (
      nombresFila &&
      nombreUsuario &&
      (nombresFila === nombreUsuario ||
        (nombreUsuario.length >= 6 && nombresFila.includes(nombreUsuario)) ||
        (nombresFila.length >= 6 && nombreUsuario.includes(nombresFila)))
    ) {
      return true
    }
    return false
  }

  // Si el usuario es SUPERVISOR y la fila NO es la 14 (es dependencia 1 a 13):
  // Solo puede firmar si su nombre figura explícitamente asignado en la fila.
  // NO puede firmar en nombre de Johon Fredy Sanabria ni ningún otro Responsable de Área.
  if (esSupervisor && idFila !== 14) {
    if (nombresFila && nombreUsuario) {
      if (
        nombresFila === nombreUsuario ||
        (nombreUsuario.length >= 6 && nombresFila.includes(nombreUsuario)) ||
        (nombresFila.length >= 6 && nombreUsuario.includes(nombresFila))
      ) {
        return true
      }
    }
    return false
  }

  // 2. Fila 3 (ENTREGA CARNÉ - Secretaría General / Responsable de Área)
  if (idFila === 3) {
    if (
      nombresFila &&
      nombreUsuario &&
      (nombresFila === nombreUsuario ||
        (nombreUsuario.length >= 6 && nombresFila.includes(nombreUsuario)) ||
        (nombresFila.length >= 6 && nombreUsuario.includes(nombresFila)))
    ) {
      return true
    }
    if (
      nombreUsuario.includes('johon') ||
      nombreUsuario.includes('sanabria') ||
      correoUsuario.includes('sanabria') ||
      correoUsuario.includes('secretaria') ||
      depUsuario.includes('secretaria') ||
      cargoUsuario.includes('secretaria')
    ) {
      return true
    }
    return false
  }

  // 3. Fila 9 (BIBLIOTECA - Múltiples firmantes autorizados)
  if (idFila === 9) {
    if (
      nombreUsuario.includes('andrea') ||
      nombreUsuario.includes('juliana') ||
      nombreUsuario.includes('celis') ||
      nombreUsuario.includes('yudith') ||
      nombreUsuario.includes('milagros') ||
      nombreUsuario.includes('martinez') ||
      nombreUsuario.includes('jorge') ||
      nombreUsuario.includes('biblioteca') ||
      depUsuario.includes('biblio') ||
      cargoUsuario.includes('biblio') ||
      correoUsuario.includes('biblio') ||
      correoUsuario.includes('celis') ||
      correoUsuario.includes('martinez')
    ) {
      return true
    }
  }

  // 4. Solo RESPONSABLE_AREA (o Supervisor asignado) puede firmar dependencias (filas 1 a 13)
  if (!esResponsableArea.value && !esSupervisor) {
    return false
  }

  // Coincidencia directa por nombre asignado a la fila
  if (nombreUsuario && nombresFila) {
    if (nombresFila.includes(nombreUsuario) || nombreUsuario.includes(nombresFila)) {
      return true
    }
  }

  // Coincidencias por correo institucional
  if (correoUsuario) {
    if (fila.id === 1 && (correoUsuario.includes('tic') || correoUsuario.includes('chacon')))
      return true
    if (fila.id === 2 && (correoUsuario.includes('document') || correoUsuario.includes('ramirez')))
      return true
    if (
      fila.id === 4 &&
      (correoUsuario.includes('almacen') || correoUsuario.includes('inventario'))
    )
      return true
    if (fila.id === 5 && (correoUsuario.includes('servicios') || correoUsuario.includes('silva')))
      return true
    if (fila.id === 6 && (correoUsuario.includes('contab') || correoUsuario.includes('melgarejo')))
      return true
    if (fila.id === 7 && (correoUsuario.includes('tesor') || correoUsuario.includes('mayorga')))
      return true
    if (
      fila.id === 8 &&
      (correoUsuario.includes('coordinac') || correoUsuario.includes('sanabria'))
    )
      return true
    if (
      fila.id === 10 &&
      (correoUsuario.includes('siga') ||
        correoUsuario.includes('garcia') ||
        correoUsuario.includes('jaimes'))
    )
      return true
    if (fila.id === 11 && (correoUsuario.includes('educat') || correoUsuario.includes('gomez')))
      return true
    if (
      fila.id === 12 &&
      (correoUsuario.includes('duarte') ||
        correoUsuario.includes('hurtado') ||
        correoUsuario.includes('novedad'))
    )
      return true
    if (
      fila.id === 13 &&
      (correoUsuario.includes('productiv') || correoUsuario.includes('carreno'))
    )
      return true
  }

  // Coincidencias por nombre
  if (nombreUsuario) {
    if (fila.id === 1 && (nombreUsuario.includes('franklin') || nombreUsuario.includes('chacon')))
      return true
    if (
      fila.id === 2 &&
      (nombreUsuario.includes('hilda') ||
        (nombreUsuario.includes('lucia') && nombreUsuario.includes('ramirez')))
    )
      return true
    if (fila.id === 4 && (nombreUsuario.includes('martha') || depUsuario.includes('almacen')))
      return true
    if (
      fila.id === 5 &&
      (nombreUsuario.includes('juan david') ||
        (nombreUsuario.includes('silva') &&
          (nombreUsuario.includes('guierrez') || nombreUsuario.includes('gutierrez'))))
    )
      return true
    if (
      fila.id === 6 &&
      (nombreUsuario.includes('zaida leny') ||
        (nombreUsuario.includes('zaida') && nombreUsuario.includes('melgarejo')))
    )
      return true
    if (fila.id === 7 && (nombreUsuario.includes('nelcy') || nombreUsuario.includes('mayorga')))
      return true
    if (fila.id === 8 && (nombreUsuario.includes('johon') || nombreUsuario.includes('sanabria')))
      return true
    if (
      fila.id === 10 &&
      (nombreUsuario.includes('zaida jeleidy') ||
        (nombreUsuario.includes('jeleidy') && nombreUsuario.includes('garcia')) ||
        (nombreUsuario.includes('zaida') && nombreUsuario.includes('jaimes')))
    )
      return true
    if (
      fila.id === 11 &&
      (nombreUsuario.includes('erika') ||
        (nombreUsuario.includes('johana') && nombreUsuario.includes('gomez')))
    )
      return true
    if (
      fila.id === 12 &&
      (nombreUsuario.includes('nelson') ||
        nombreUsuario.includes('duarte') ||
        nombreUsuario.includes('eileen') ||
        nombreUsuario.includes('erlensi') ||
        nombreUsuario.includes('hurtado'))
    )
      return true
    if (
      fila.id === 13 &&
      (nombreUsuario.includes('karen') ||
        (nombreUsuario.includes('andrea') && nombreUsuario.includes('carreno')))
    )
      return true
  }

  // Coincidencia por dependencia configurada en el perfil
  if (depUsuario) {
    if (fila.id === 1 && (depUsuario.includes('tic') || depUsuario.includes('tecnol'))) return true
    if (fila.id === 2 && (depUsuario.includes('document') || depUsuario.includes('archivo')))
      return true
    if (fila.id === 3 && (depUsuario.includes('secretaria') || depUsuario.includes('carne')))
      return true
    if (fila.id === 4 && (depUsuario.includes('almacen') || depUsuario.includes('inventario')))
      return true
    if (
      fila.id === 5 &&
      (depUsuario.includes('servicios') ||
        depUsuario.includes('adquisic') ||
        depUsuario.includes('edificio'))
    )
      return true
    if (fila.id === 6 && depUsuario.includes('contab')) return true
    if (fila.id === 7 && depUsuario.includes('tesor')) return true
    if (fila.id === 8 && (depUsuario.includes('coordinac') || depUsuario.includes('academ')))
      return true
    if (fila.id === 9 && depUsuario.includes('biblio')) return true
    if (fila.id === 10 && (depUsuario.includes('siga') || depUsuario.includes('calidad')))
      return true
    if (fila.id === 11 && (depUsuario.includes('educat') || depUsuario.includes('admin educ')))
      return true
    if (fila.id === 12 && (depUsuario.includes('novedad') || depUsuario.includes('proceso admin')))
      return true
    if (fila.id === 13 && (depUsuario.includes('etapa') || depUsuario.includes('productiv')))
      return true
  }

  // Coincidencia por cargo
  if (cargoUsuario) {
    if (fila.id === 1 && (cargoUsuario.includes('tic') || cargoUsuario.includes('tecnol')))
      return true
    if (fila.id === 4 && (cargoUsuario.includes('almacen') || cargoUsuario.includes('inventario')))
      return true
    if (fila.id === 6 && cargoUsuario.includes('contab')) return true
    if (fila.id === 7 && cargoUsuario.includes('tesor')) return true
    if (fila.id === 9 && cargoUsuario.includes('biblio')) return true
    if (fila.id === 10 && cargoUsuario.includes('siga')) return true
  }

  // Caso especial: Usuario demo
  if (nombreUsuario.includes('demo') && rol === 'RESPONSABLE_AREA' && !depUsuario) {
    return fila.id === 1
  }

  return false
}

function alHacerClicFirmaFila(fila) {
  if (fila.aplica === false) {
    $q.notify({
      type: 'info',
      message: 'Esta dependencia no aplica (N/A) para este contrato.',
      icon: 'info',
    })
    return
  }

  if (esFilaSupervision(fila)) {
    if (puedeFirmarSupervision.value) {
      abrirFirmaSupervision(fila)
      return
    }
    $q.notify({
      type: 'info',
      icon: 'info',
      message: supervisionAprobada.value
        ? 'El Supervisor firmó esta fila al aprobar la solicitud.'
        : 'El Supervisor firma esta fila cuando aprueba la solicitud.',
    })
    return
  }

  // Una firma ya registrada en el servidor no se puede quitar ni reemplazar
  if (firmasTabla.value[fila.id]) {
    $q.notify({
      type: 'info',
      message: `La dependencia ${fila.dependenciaSimple || fila.id} ya firmó. La firma está registrada en el sistema.`,
      icon: 'verified',
    })
    return
  }

  abrirModalFirmaFila(fila)
}

function abrirModalFirmaFila(fila) {
  if (!puedeFirmarFila(fila)) {
    if (esContratista.value) {
      $q.notify({
        type: 'info',
        message:
          'Como contratista, su firma se realiza al final de la hoja en "Firma del Contratista". Las dependencias son firmadas por sus responsables.',
        icon: 'info',
      })
      return
    }
    const r = (auth.rolUsuario || '').toUpperCase()
    if (r.includes('ADMIN')) {
      $q.notify({
        type: 'info',
        message:
          'El rol Administrador no firma en este formato. Las firmas son exclusivas del Supervisor, Responsables de Área y Contratista.',
        icon: 'info',
      })
      return
    }
    if (r.includes('SUPER') || r.includes('COORD')) {
      $q.notify({
        type: 'warning',
        message: `Como Supervisor, su firma corresponde a la Fila 14 (Supervisor de Contrato). La Fila ${fila.id} corresponde al Responsable de Área: ${fila.nombres || 'el área'}.`,
        icon: 'lock',
        timeout: 4500,
      })
      return
    }
    $q.notify({
      type: 'warning',
      message: `Esta firma corresponde exclusivamente a ${fila.nombres || 'el responsable'} (${(fila.dependencia || '').replace(/<[^>]*>/g, ' ')}).`,
      icon: 'lock',
    })
    return
  }
  if (datosSolicitud.value.estado === 'Rechazado') {
    $q.dialog({
      title: 'Solicitud rechazada',
      message: 'Una dependencia rechazó esta solicitud. No se pueden firmar casillas hasta que el contratista la corrija y la vuelva a enviar.',
      color: 'negative',
      icon: 'block',
    })
    return
  }
  filaParaFirmar.value = fila
  dialogoFirma.value = true
  if (firmasTabla.value[fila.id]) {
    nextTick(() => {
      if (canvasRef.value && typeof canvasRef.value.cargarDataUrl === 'function') {
        canvasRef.value.cargarDataUrl(firmasTabla.value[fila.id])
      }
    })
  }
}

// Registra la firma de una casilla de dependencia en el backend (casillero exacto)
async function registrarFirmaCasillero(fila, dataUrl) {
  if (esContratista.value) return false
  if (!fila?.dependencia_id) {
    $q.notify({
      type: 'warning',
      message: 'Esta fila no tiene una dependencia del sistema asociada.',
    })
    return false
  }

  const contratoId = contratoActualId.value
  if (!contratoId) return false

  try {
    const firmaBase64 = dataUrl.replace(/^data:image\/\w+;base64,/, '')
    await api.post('/firmas/procesar', {
      contratoId,
      dependencia_id: fila.dependencia_id,
      accion: 'Aprobar',
      firma_base64: firmaBase64,
    })
    $q.notify({
      type: 'positive',
      message: `Firma registrada en ${fila.dependenciaSimple}.`,
      icon: 'verified',
    })
    return true
  } catch (err) {
    $q.notify({
      type: 'negative',
      message: err.response?.data?.mensaje || 'No fue posible registrar la firma en el sistema.',
    })
    return false
  }
}

async function guardarFirmaCertificado() {
  if (!canvasRef.value) return
  const dataUrl = canvasRef.value.exportarBase64()
  if (!dataUrl) {
    $q.notify({
      type: 'warning',
      message: 'Dibuje, pegue o cargue su firma antes de firmar.',
      icon: 'warning',
    })
    return
  }
  const contratoId = contratoActualId.value
  if (!contratoId) {
    $q.notify({ type: 'negative', message: 'No hay una solicitud cargada para firmar.' })
    return
  }

  guardandoFirma.value = true
  try {
    if (filaParaFirmar.value && esFilaSupervision(filaParaFirmar.value)) {
      // Fila 14: el Supervisor firma y con eso aprueba la solicitud (abre las firmas de las áreas)
      const r = await store.evaluarSolicitud(contratoId, true, '', dataUrl)
      filaParaFirmar.value = null
      await recargarDesdeServidor()
      $q.notify({
        type: 'positive',
        message:
          r?.mensaje ||
          'Solicitud aprobada con su firma. Se habilitaron las firmas de las dependencias.',
        icon: 'verified',
      })
    } else if (filaParaFirmar.value && firmaAdicional.value) {
      // Firma opcional en una casilla que ya firmó otro responsable de la dependencia
      const fila = filaParaFirmar.value
      await api.post('/firmas/adicional', {
        contratoId,
        dependencia_id: fila.dependencia_id,
        firma_base64: dataUrl.replace(/^data:image\/\w+;base64,/, ''),
      })
      filaParaFirmar.value = null
      firmaAdicional.value = false
      await recargarDesdeServidor()
      $q.notify({
        type: 'positive',
        message: `Su firma se agregó a ${fila.dependenciaSimple}.`,
        icon: 'verified',
      })
    } else if (filaParaFirmar.value) {
      // Firma de un Responsable de Área en su casilla: solo se muestra si el servidor la registró
      const fila = filaParaFirmar.value
      const ok = await registrarFirmaCasillero(fila, dataUrl)
      if (!ok) return
      filaParaFirmar.value = null
      // El servidor confirma la firma; se muestra en la casilla aunque el rol no vea la trazabilidad
      firmasTabla.value = { ...firmasTabla.value, [fila.id]: dataUrl }
      await recargarDesdeServidor()
    } else {
      // Firma del contratista (RF-11): se guarda en el servidor. Si todas las áreas ya
      // firmaron, el backend cierra el trámite (Finalizado) y envía el PDF por correo.
      const res = await api.put(`/contratos/${contratoId}/firma-contratista`, {
        firma_contratista: dataUrl,
      })
      await recargarDesdeServidor()
      store.cargarSolicitudes()
      $q.notify({
        type: 'positive',
        message:
          res.data?.contrato?.estado === 'Finalizado'
            ? res.data?.correo_enviado === false
              ? 'Paz y salvo cerrado y firma registrada. No se pudo enviar el PDF a su correo: descárguelo desde el sistema.'
              : 'Paz y salvo cerrado: firma registrada y certificado PDF enviado a su correo.'
            : 'Firma del contratista guardada en el sistema.',
        icon: 'verified',
      })
    }
    dialogoFirma.value = false
  } catch (e) {
    $q.notify({
      type: 'negative',
      message: e.response?.data?.mensaje || 'No se pudo guardar la firma en el servidor.',
    })
  } finally {
    guardandoFirma.value = false
  }
}

// Debe coincidir con backend/src/utils/datosFormato.js (el servidor solo acepta estas ciudades)
const listaCiudadesSantander = [
  'San Gil',
  'Socorro',
  'Bucaramanga',
  'Floridablanca',
  'Girón',
  'Piedecuesta',
  'Barrancabermeja',
  'Barbosa',
  'Vélez',
  'Charalá',
  'Málaga',
  'Zapatoca',
  'Oiba',
  'Pinchote',
  'Curití',
  'Barichara',
  'Aratoca',
  'Valle de San José',
  'Mogotes',
  'San Joaquín',
  'Onzaga',
  'Simacota',
  'Suaita',
  'Palmas del Socorro',
  'Villanueva',
  'Cabrera',
  'Guavatá',
  'Puente Nacional',
  'Cimitarra',
  'Lebrija',
  'Rionegro',
  'Sabana de Torres',
  'San Vicente de Chucurí',
  'El Playón',
  'Matanza',
  'Suratá',
  'California',
  'Vetas',
]

const ciudadesFiltradas = ref([...listaCiudadesSantander])

function filtrarCiudades(val, update) {
  if (val === '') {
    update(() => {
      ciudadesFiltradas.value = listaCiudadesSantander
    })
    return
  }

  update(() => {
    const aguja = val.toLowerCase()
    ciudadesFiltradas.value = listaCiudadesSantander.filter(
      (v) => v.toLowerCase().indexOf(aguja) > -1,
    )
  })
}

const datosSolicitud = ref({
  _id: null,
  contratista: '',
  identificacion: '',
  ciudad: '',
  fecha: fechaLargaColombia(new Date()),
  regional: '',
  direccion: '',
  contrato: '',
  numeroContrato: '',
  fechaContrato: '',
  causalTerminacion: 'LIQUIDACION_MUTUO_ACUERDO',
  clasificacion: 'Publica',
  responsable: '',
  supervisor: '',
  estado: '',
  observacionRechazo: '',
  dependenciaRechazo: '',
  novedades: [],
  bienesFaltantes: [],
  firmas: [],
})

const dialogoEditarDatos = ref(false)
const formularioEdicion = ref({
  contratista: '',
  identificacion: '',
  ciudad: '',
  fecha: '',
  regional: '',
  direccion: '',
  numeroContrato: '',
  fechaContrato: '',
  causalTerminacion: 'LIQUIDACION_MUTUO_ACUERDO',
  clasificacion: 'Publica',
  responsable: '',
})

function abrirModalEditarDatos() {
  // Las zonas del formato son clicables, pero solo abren la edición a quien puede editar ahora
  if (!puedeEditarFormato.value) return
  const ciudadActual = datosSolicitud.value.ciudad
  const regionalActual = datosSolicitud.value.regional

  let idenActual = datosSolicitud.value.identificacion || ''
  if (!idenActual || idenActual === '—') {
    const nomCon = (datosSolicitud.value.contratista || '').trim().toLowerCase()
    const cMatch = contratistasStore.contratistas?.find(
      (c) => (c.nombre || '').trim().toLowerCase() === nomCon,
    )
    if (cMatch?.documento) {
      idenActual = cMatch.documento
    } else if (
      auth.usuario?.documento &&
      (auth.rolUsuario === 'CONTRATISTA' ||
        (auth.usuario?.nombre || '').trim().toLowerCase() === nomCon)
    ) {
      idenActual = auth.usuario.documento
    } else if (auth.usuario?.identificacion) {
      idenActual = auth.usuario.identificacion
    }
  }

  formularioEdicion.value = {
    contratista: datosSolicitud.value.contratista || '',
    identificacion: idenActual,
    ciudad: ciudadActual || 'San Gil',
    fecha: datosSolicitud.value.fecha || fechaISOColombia(),
    regional: regionalActual || 'Santander',
    direccion: datosSolicitud.value.direccion || '',
    numeroContrato: datosSolicitud.value.numeroContrato || datosSolicitud.value.contrato || '',
    fechaContrato: datosSolicitud.value.fechaContrato || '',
    causalTerminacion: datosSolicitud.value.causalTerminacion || 'LIQUIDACION_MUTUO_ACUERDO',
    clasificacion: datosSolicitud.value.clasificacion || 'Publica',
    responsable: datosSolicitud.value.responsable || '',
  }
  ciudadesFiltradas.value = [...listaCiudadesSantander]
  dialogoEditarDatos.value = true
}

async function guardarDatosFormato() {
  const contratoId = contratoActualId.value
  if (!contratoId) {
    $q.notify({ type: 'negative', message: 'No hay una solicitud cargada para guardar.' })
    return
  }
  const f = formularioEdicion.value
  try {
    await api.put(`/contratos/${contratoId}/formato`, {
      causal_terminacion: f.causalTerminacion,
      clasificacion: f.clasificacion,
      ciudad: (f.ciudad || '').trim() || null,
    })
    await recargarDesdeServidor()
    store.cargarSolicitudes()
    dialogoEditarDatos.value = false
    $q.notify({
      type: 'positive',
      message: 'Datos del formato guardados en el sistema.',
      icon: 'save',
    })
  } catch (e) {
    $q.notify({
      type: 'negative',
      message: e.response?.data?.mensaje || 'No se pudieron guardar los datos del formato.',
    })
  }
}

const listaNovedadesCertificado = computed(() => {
  const est = (datosSolicitud.value.estado || '').toLowerCase().trim()

  // Si la solicitud está FIRMADA, APROBADA o en PAZ Y SALVO VIGENTE, el contratista está a paz y salvo:
  // NO deben aparecer novedades ni observaciones de rechazo en el recuadro de obligaciones pendientes.
  if (
    est === 'firmado' ||
    est === 'aprobado' ||
    est === 'vigente' ||
    est === 'finalizado' ||
    est === 'paz y salvo'
  ) {
    return []
  }

  // Las novedades u observaciones de rechazo solo deben mostrarse si la solicitud está formalmente en 'Rechazado'
  if (est !== 'rechazado') {
    return []
  }

  if (Array.isArray(datosSolicitud.value.novedades) && datosSolicitud.value.novedades.length > 0) {
    return datosSolicitud.value.novedades
  }
  if (
    Array.isArray(datosSolicitud.value.bienesFaltantes) &&
    datosSolicitud.value.bienesFaltantes.length > 0
  ) {
    return datosSolicitud.value.bienesFaltantes.map((b) => ({
      dependencia: b.dependencia || 'Almacén e Inventarios',
      motivo: `${b.descripcion || 'Bien pendiente'} (${b.codigo_inventario || 'S/C'})`,
    }))
  }
  if (datosSolicitud.value.observacionRechazo) {
    return [
      {
        dependencia:
          datosSolicitud.value.dependenciaRechazo ||
          datosSolicitud.value.direccion ||
          'Área Evaluadora',
        motivo: datosSolicitud.value.observacionRechazo,
      },
    ]
  }
  return []
})

// ---------------------------------------------------------------------------
// Carga del certificado: TODO viene del servidor (contrato, datos del formato,
// firma del contratista, firmas de las áreas y plantilla). No se usa localStorage.
// ---------------------------------------------------------------------------
const contratoActualId = ref(null)
// Mensaje cuando la solicitud no se pudo cargar (sin permiso o inexistente)
const errorCarga = ref('')
const guardandoFirma = ref(false)

// Igual que el servidor: solo el contratista elige la clasificación, la ciudad y la causal, mientras la
// solicitud está en sus manos (Borrador o Rechazado). La supervisión, si algo está mal, la devuelve.
const puedeEditarFormato = computed(() => {
  if (!contratoActualId.value || auth.rolUsuario !== 'CONTRATISTA') return false
  return ['Borrador', 'Rechazado'].includes(datosSolicitud.value.estado || 'Borrador')
})

// Ajustar plantilla: mismas reglas que el servidor (Supervisor del contrato o Administrador, solo en Borrador)
const dialogoPlantilla = ref(false)
const puedeAjustarPlantilla = computed(() => {
  if (!contratoActualId.value) return false
  const estado = datosSolicitud.value.estado || 'Borrador'
  const autorizado = auth.rolUsuario === 'ADMINISTRADOR' || esSupervisorDelContrato.value
  // Igual que el servidor: la plantilla solo se cambia en Borrador (enviada a revisión queda fija)
  return autorizado && estado === 'Borrador'
})
const contratoParaPlantilla = computed(() => ({
  _id: contratoActualId.value,
  numero_contrato: datosSolicitud.value.numeroContrato,
  nombre_contratista: datosSolicitud.value.contratista,
}))

async function alGuardarPlantilla() {
  const id = contratoActualId.value
  if (!id) return
  try {
    const trazabilidad = await cargarDesdeServidor(id)
    await cargarPlantillaDesdeBackend(id)
    sincronizarSupervisorConFilas()
    aplicarFirmasDeAreas(trazabilidad)
    store.cargarSolicitudes()
  } catch (e) {
    console.warn('No se pudo recargar el certificado tras ajustar la plantilla:', e.message)
  }
}

// El parámetro de la ruta puede ser el _id, el número de contrato o el número de solicitud
function resolverContratoId(codigo) {
  if (!codigo) return null
  const item = store.obtenerPorCodigo?.(codigo)
  if (item?._id) return String(item._id)
  return /^[a-f0-9]{24}$/i.test(String(codigo)) ? String(codigo) : null
}

function aDataUrl(base64) {
  if (!base64) return null
  return String(base64).startsWith('data:') ? base64 : `data:image/png;base64,${base64}`
}

async function cargarDesdeServidor(id) {
  const { data } = await api.get(`/contratos/${id}`)
  const c = data?.contrato || {}
  supervisorIdContrato.value = String(c.supervisor?._id || c.supervisor || '')
  // El servidor indica si este usuario actúa como supervisor (coordinador asignado o su apoyo)
  puedeSupervisarContrato.value = c.puede_supervisar === true
  // El coordinador se la pidió a su apoyo, o no está disponible (aviso arriba del formato)
  atencionApoyo.value = ['EnProceso', 'Pendiente de Firmas'].includes(c.estado)
    ? c.atencion_apoyo || null
    : null
  casillasEnNombreDe.value = Array.isArray(c.casillas_en_nombre_de) ? c.casillas_en_nombre_de : []
  supervisorNoDisponible.value =
    c.estado === 'EnProceso' ? c.supervisor_no_disponible || null : null
  comoApoyo.value = c.como_apoyo_supervision === true
  nombreSupervisor.value = c.supervisor?.nombre_completo || ''
  // Si la fila 14 la firmó el apoyo de supervisión en nombre del coordinador
  const firmanteId = String(c.firmante_supervisor?._id || c.firmante_supervisor || '')
  firmanteApoyo.value =
    firmanteId && firmanteId !== supervisorIdContrato.value
      ? c.firmante_supervisor?.nombre_completo || ''
      : ''
  const trazabilidad = Array.isArray(data?.trazabilidad) ? data.trazabilidad : []
  const rechazos = trazabilidad.filter((t) => t.estado === 'Rechazado' && t.observacion_rechazo)
  const ultimoRechazo = rechazos[rechazos.length - 1]
  const estado = c.estado || 'Borrador'

  datosSolicitud.value = {
    ...datosSolicitud.value,
    _id: c._id,
    contratoId: c._id,
    contratista: c.nombre_contratista || c.usuario?.nombre_completo || '',
    // Con puntos de miles, como en el formato oficial
    identificacion: documentoConPuntos(c.identificacion_contratista),
    ciudad: c.ciudad || 'San Gil',
    // Instante de la última actualización, en hora de Colombia y en letras («Diciembre 16 de 2026»)
    fecha: fechaLargaColombia(c.updatedAt) || fechaLargaColombia(new Date()),
    regional: c.regional || 'Santander',
    direccion: c.direccion_oficina || OFICINA_EJECUCION,
    // Número del contrato en SECOP y fecha en que se firmó; las solicitudes antiguas no lo tienen
    numeroContrato: c.numero_secop || c.numero_contrato || '',
    fechaContrato: c.fecha_contrato ? fechaDMY(c.fecha_contrato) : '',
    contrato: c.numero_secop || c.numero_contrato || '',
    causalTerminacion: c.causal_terminacion || 'LIQUIDACION_MUTUO_ACUERDO',
    clasificacion: c.clasificacion || 'Publica',
    valorObligacionesPendientes: c.valor_obligaciones_pendientes || '',
    responsable: c.supervisor?.nombre_completo || '',
    supervisor: c.supervisor?.nombre_completo || '',
    estado,
    // Las observaciones solo se muestran mientras aplican (RF-13): rechazo de un área,
    // o devolución del supervisor mientras la solicitud sigue en Borrador.
    observacionRechazo:
      estado === 'Rechazado'
        ? ultimoRechazo?.observacion_rechazo || c.observaciones_supervisor || ''
        : estado === 'Borrador'
          ? c.observaciones_supervisor || ''
          : '',
    dependenciaRechazo: estado === 'Rechazado' ? ultimoRechazo?.area || '' : '',
    novedades: [],
    bienesFaltantes: [],
    bienes: Array.isArray(data?.bienes) ? data.bienes : [],
    firmas: trazabilidad,
  }
  firmaGuardada.value = aDataUrl(c.firma_contratista)
  firmaSupervisor.value = aDataUrl(c.firma_supervisor)
  return trazabilidad
}

// Ubica la firma de cada área (guardada en el servidor) en su fila del formato.
// Si el rol no recibe la trazabilidad (Responsable de Área) se conserva lo ya mostrado.
function aplicarFirmasDeAreas(trazabilidad) {
  if (!trazabilidad || trazabilidad.length === 0) return
  const porDependencia = new Map(
    trazabilidad
      .filter((t) => t.estado === 'Aprobado' && t.firma_imagen)
      .map((t) => [String(t.area_id?._id || t.area_id), aDataUrl(t.firma_imagen)]),
  )
  // Respaldo por nombre de dependencia (si la fila no trae dependencia_id)
  const porNombre = new Map(
    trazabilidad
      .filter(
        (t) =>
          t.estado === 'Aprobado' && t.firma_imagen && (t.area || t.area_id?.nombre_dependencia),
      )
      .map((t) => [
        normalizarTexto(t.area || t.area_id?.nombre_dependencia),
        aDataUrl(t.firma_imagen),
      ]),
  )
  const tabla = {}
  filasDependencias.value.forEach((fila) => {
    let img = fila.dependencia_id ? porDependencia.get(String(fila.dependencia_id)) : null
    if (!img && fila.dependencia_nombre)
      img = porNombre.get(normalizarTexto(fila.dependencia_nombre))
    if (img) tabla[fila.id] = img
  })
  firmasTabla.value = tabla

  // Constancia de las casillas que firmó el apoyo de supervisión en nombre de un coordinador
  const enNombre = new Map(
    trazabilidad
      .filter((t) => t.estado === 'Aprobado' && t.nombre_en_nombre_de)
      .map((t) => [
        String(t.area_id?._id || t.area_id),
        `Firmó ${t.nombre_firmante || t.usuario_id?.nombre_completo || 'su apoyo'} (apoyo de supervisión de ${t.nombre_en_nombre_de})`,
      ]),
  )
  const leyendas = {}
  filasDependencias.value.forEach((fila) => {
    const texto = fila.dependencia_id ? enNombre.get(String(fila.dependencia_id)) : null
    if (texto) leyendas[fila.id] = texto
  })
  firmasEnNombreDe.value = leyendas

  const extras = {}
  const firmantes = {}
  filasDependencias.value.forEach((fila) => {
    if (!fila.dependencia_id) return
    const t = trazabilidad.find(
      (x) =>
        x.estado === 'Aprobado' && String(x.area_id?._id || x.area_id) === String(fila.dependencia_id),
    )
    if (!t) return
    const adicionales = Array.isArray(t.firmas_adicionales) ? t.firmas_adicionales : []
    extras[fila.id] = adicionales
      .filter((a) => a.firma_imagen)
      .map((a) => ({ img: aDataUrl(a.firma_imagen), nombre: a.nombre_firmante || '' }))
    firmantes[fila.id] = [
      String(t.usuario_id?._id || t.usuario_id || ''),
      ...adicionales.map((a) => String(a.usuario_id?._id || a.usuario_id || '')),
    ]
  })
  firmasExtraTabla.value = extras
  firmantesPorFila.value = firmantes
}

async function recargarDesdeServidor() {
  const id = contratoActualId.value
  if (!id) return
  const trazabilidad = await cargarDesdeServidor(id)
  aplicarFirmasDeAreas(trazabilidad)
}

onMounted(async () => {
  try {
    await store.cargarSolicitudes()
  } catch (e) {
    console.warn('Error al cargar solicitudes en certificado:', e)
  }

  const codigo = route.query.codigo || route.params.id || ''
  let id = resolverContratoId(codigo)
  // Sin código, el contratista ve su solicitud más reciente
  if (!id && !codigo && esContratista.value && store.solicitudes.length) {
    id = String(store.solicitudes[0]._id)
  }
  contratoActualId.value = id

  let trazabilidad = []
  if (id) {
    try {
      trazabilidad = await cargarDesdeServidor(id)
    } catch (e) {
      // Sin la solicitud no se muestran el formato ni sus acciones (Editar formato, Ajustar plantilla...)
      errorCarga.value =
        e.response?.data?.mensaje || e.mensaje || 'No se pudo cargar la solicitud desde el servidor.'
      contratoActualId.value = null
      return
    }
  } else if (codigo) {
    errorCarga.value = 'No se encontró la solicitud indicada.'
    return
  }

  await cargarPlantillaDesdeBackend(id)
  sincronizarSupervisorConFilas()
  aplicarFirmasDeAreas(trazabilidad)

  // Desde "Firmar" (Solicitudes o el inicio): se abre directo el recuadro de firma del contratista
  if (route.query.firmar) {
    router.replace({ query: { ...route.query, firmar: undefined } }).catch(() => {})
    if (contratistaPuedeFirmar.value) abrirModalFirma()
  }
})

function volver() {
  router.push({ name: 'solicitudes' })
}

function imprimir() {
  // El botón solo aparece con el trámite finalizado
  if (datosSolicitud.value.estado !== 'Finalizado') return
  window.print()
}
</script>

<style scoped>
.page-formato {
  background: #7a7a7a;
  min-height: 100vh;
  padding: 20px 10px 40px;
  font-family: Arial, Helvetica, sans-serif;
  color: #000000;
  box-sizing: border-box;
  overflow-wrap: anywhere;
}

.toolbar {
  max-width: 820px;
  width: 100%;
  margin: 0 auto 14px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: #ffffff;
  padding: 8px 16px;
  border-radius: 8px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.1);
  border: 1px solid #e0e0e0;
  box-sizing: border-box;
}

.toolbar-left,
.toolbar-right {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
}

.documento-wrapper {
  width: 100%;
  display: flex;
  /* "safe": si el documento no cabe (celular), queda alineado a la izquierda
     y se recorre con scroll horizontal en vez de cortarse por ambos lados */
  justify-content: safe center;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  padding-bottom: 16px;
}

.aviso-deslizar {
  display: none;
  align-items: center;
  justify-content: center;
  margin: 0 auto 6px;
  color: #ffffff;
  font-size: 12px;
}

.banner-alerta-pantalla {
  max-width: 820px;
  margin: 0 auto;
}

.border-banner-rechazo {
  border: 1.5px solid #d32f2f;
}

.border-novedad-rechazo {
  border: 1px dashed #e57373;
}

.marca-agua-rechazado {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%) rotate(-30deg);
  font-size: 38px;
  font-weight: 900;
  color: rgba(211, 47, 47, 0.22);
  border: 4px dashed rgba(211, 47, 47, 0.35);
  padding: 10px 24px;
  border-radius: 8px;
  pointer-events: none;
  z-index: 100;
  text-align: center;
  letter-spacing: 2px;
  white-space: nowrap;
}

.documento {
  position: relative;
  width: 100%;
  max-width: 820px;
  min-width: 680px;
  margin: 0 auto;
  background: #ffffff;
  border: 1.5px solid #000000;
  box-sizing: border-box;
  box-shadow: 0 4px 15px rgba(0, 0, 0, 0.35);
  flex-shrink: 0;
}

/* Encabezado simétrico: el logo queda 100% centrado sobre la barra PROCESO */
.encabezado-topo {
  display: grid;
  grid-template-columns: 120px 1fr 120px;
  align-items: stretch;
  border-bottom: 1.5px solid #000000;
  min-height: 72px;
}

.encabezado-spacer {
  width: 100%;
}

.logo-box {
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 8px 10px;
}

.logo-sena {
  height: 60px;
  width: auto;
  display: block;
}

.version-box {
  width: 100%;
  border-left: 1.5px solid #000000;
  display: flex;
  flex-direction: column;
}

.version-fila {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  font-size: 10.5px;
  font-weight: 700;
  text-align: center;
  padding: 4px;
  line-height: 1.2;
}

.version-fila:first-child {
  border-bottom: 1px solid #000000;
}

/* Barras Negras y Blancas */
.barra-negra {
  background: #000000;
  color: #ffffff;
  font-weight: 800;
  font-size: 10.5px;
  text-align: center;
  padding: 3.5px 4px;
  letter-spacing: 0.5px;
  border-bottom: 1px solid #000000;
}

.fila-blanca {
  background: #ffffff;
  color: #000000;
  font-weight: 800;
  font-size: 10.5px;
  text-align: center;
  padding: 4.5px 4px;
  border-bottom: 1px solid #000000;
  letter-spacing: 0.3px;
}

.texto-formato {
  font-size: 9.5px;
  padding: 5px 4px;
}

/* Clasificación de la Información */
.clasificacion-tabla {
  display: grid;
  grid-template-columns: 2.2fr 1fr 2.5fr 1fr 2.5fr 1fr;
  border-bottom: 1px solid #000000;
  background: #ffffff;
}

.clasif-col {
  padding: 3px 4px;
  font-size: 9.5px;
  font-weight: 800;
  text-align: center;
  border-right: 1px solid #000000;
  display: flex;
  align-items: center;
  justify-content: center;
}

.clasif-check {
  padding: 2px;
  font-size: 10.5px;
  font-weight: 800;
  text-align: center;
  border-right: 1px solid #000000;
  display: flex;
  align-items: center;
  justify-content: center;
}

.clasif-check:last-child {
  border-right: none;
}

/* Datos del Contratista - Exacto a Formato Oficial GCCON-F-088 */
.seccion-datos {
  border-bottom: 2px solid #000000;
  font-size: 8.5px;
  font-weight: 700;
  background: #ffffff;
}

.fila-contratista-1 {
  display: flex;
  border-bottom: 1px solid #000000;
  min-height: 25px;
}

.celda-nombre-contratista {
  flex: 1;
  display: flex;
  align-items: center;
  padding: 3px 6px;
  border-right: 1px solid #000000;
}

.celda-identificacion-header {
  width: 22%;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-weight: 800;
  padding: 3px 6px;
}

.fila-contratista-2 {
  display: flex;
  border-bottom: 1px solid #000000;
  min-height: 25px;
}

.bloque-ciudad-fecha-regional {
  flex: 1;
  display: flex;
  border-right: 1px solid #000000;
}

.celda-identificacion-valor {
  width: 22%;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-weight: 700;
  padding: 3px 6px;
}

.celda-ciudad-lbl {
  width: 55px;
  flex-shrink: 0;
}

.celda-ciudad-val {
  flex: 1.2;
  border-right: 1px solid #000000;
}

.celda-fecha-lbl {
  width: 50px;
  flex-shrink: 0;
}

.celda-fecha-val {
  flex: 1;
  border-right: 1px solid #000000;
}

.celda-regional-lbl {
  width: 70px;
  flex-shrink: 0;
  border-right: 1px solid #000000;
}

.celda-regional-val {
  flex: 1.5;
}

.fila-contratista-3 {
  display: flex;
  border-bottom: 1px solid #000000;
  min-height: 25px;
}

.celda-direccion-lbl {
  width: 335px;
  flex-shrink: 0;
}

.celda-direccion-val {
  flex: 1;
}

.fila-contratista-4 {
  display: flex;
  min-height: 25px;
}

.celda-contrato-lbl {
  width: 225px;
  flex-shrink: 0;
}

.celda-contrato-val {
  flex: 1;
}

.celda-etiqueta {
  display: flex;
  align-items: center;
  padding: 2.5px 6px;
  border-right: 1px solid #000000;
  font-weight: 800;
  white-space: nowrap;
}

.celda-valor {
  display: flex;
  align-items: center;
  padding: 2.5px 6px;
  font-weight: 700;
  /* Un texto largo sin espacios (dirección, correo, URL) no debe salirse de la hoja */
  min-width: 0;
  overflow-wrap: anywhere;
}

.etiqueta-form {
  font-weight: 800;
  margin-right: 6px;
  white-space: nowrap;
}

.valor-form {
  font-weight: 700;
}

/* Causal de Terminación */
.titulo-causal {
  text-align: center;
  font-size: 11px;
  font-weight: 800;
  padding: 8px 4px 5px;
  letter-spacing: 0.5px;
}

.fila-causales {
  display: grid;
  grid-template-columns: 1.25fr 1.3fr 1.35fr 1.1fr;
  padding: 3px 6px 8px;
  align-items: center;
  gap: 6px;
  border-bottom: 1.5px solid #000000;
}

.causal-item {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 5px;
}

.causal-nombre {
  font-size: 7.5px;
  font-weight: 800;
  text-align: right;
  line-height: 1.15;
}

.causal-caja-cuadrada {
  width: 26px;
  height: 26px;
  border: 1.5px solid #000000;
  background: #ffffff;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 800;
  font-size: 14px;
}

.causal-caja-rect {
  width: 65px;
  height: 26px;
  border: 1.5px solid #000000;
  background: #ffffff;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 800;
  font-size: 14px;
}

/* Tabla de Dependencias */
.tabla-dep {
  border-bottom: 1.5px solid #000000;
  font-size: 7.5px;
  font-weight: 700;
}

.tr-head {
  display: grid;
  grid-template-columns: 155px 44px 1fr;
  border-bottom: 1.5px solid #000000;
  min-height: 28px;
}

.th-dep {
  border-right: 1px solid #000000;
  padding: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-weight: 800;
  font-size: 8px;
}

.th-marca {
  border-right: 1.5px solid #000000;
  padding: 2px;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-weight: 800;
  font-size: 7px;
  line-height: 1.1;
}

.th-resp-wrap {
  display: flex;
  flex-direction: column;
}

.th-resp-top {
  text-align: center;
  padding: 2px;
  border-bottom: 1px solid #000000;
  font-size: 7.5px;
  font-weight: 800;
}

.th-resp-sub {
  display: grid;
  grid-template-columns: 1.4fr 1fr;
  flex: 1;
}

.th-nombres {
  border-right: 1px solid #000000;
  padding: 2px 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 7.5px;
  font-weight: 800;
}

.th-firma {
  padding: 2px 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 7.5px;
  font-weight: 800;
}

.tr-row {
  display: grid;
  grid-template-columns: 155px 44px 1.4fr 1fr;
  border-bottom: 1px solid #000000;
  min-height: 24.5px;
}

.tr-row:last-child {
  border-bottom: none;
}

.td-dep {
  border-right: 1px solid #000000;
  padding: 3px 5px;
  display: flex;
  align-items: center;
  font-size: 7.2px;
  line-height: 1.2;
}

.td-marca {
  border-right: 1.5px solid #000000;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 9.5px;
  font-weight: 800;
}

.td-nombres {
  border-right: 1px solid #000000;
  padding: 3px 5px;
  display: flex;
  align-items: center;
  font-size: 7.2px;
  line-height: 1.2;
}

/* Ocupa las columnas de nombres y firma (fila de Almacén) */
.td-instruccion {
  grid-column: 3 / 5;
  padding: 3px 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-size: 7.2px;
  font-weight: bold;
  line-height: 1.2;
}

.td-firma {
  padding: 2px 4px;
  min-height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* Casilla con varias firmas: la primera y las opcionales, lado a lado */
.firmas-casilla {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 100%;
}

.firmas-fila {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 100%;
}

/* Con varias firmas, cada una ocupa la misma caja (mismo ancho y alto) */
.firmas-fila.varias .img-firma-tabla {
  flex: 1 1 0;
  width: 0;
  min-width: 0;
  max-width: none;
  height: 34px;
  object-fit: contain;
}

.img-firma-tabla {
  max-width: 170px;
  max-height: 40px;
  object-fit: contain;
  display: block;
}

.btn-firmar-fila {
  display: inline-flex;
  align-items: center;
  color: #1976d2;
  font-size: 7.5px;
  font-weight: 700;
  opacity: 0.9;
  cursor: pointer;
  padding: 1px 4px;
  border-radius: 3px;
  transition: background-color 0.15s ease;
}

.btn-firmar-fila:hover {
  opacity: 1;
  background-color: rgba(25, 118, 210, 0.1);
  text-decoration: underline;
}

.texto-pendiente-fila {
  display: inline-flex;
  align-items: center;
  color: #9e9e9e;
  font-size: 7px;
  font-weight: 500;
  font-style: italic;
}

/* Sección Inferior */
.seccion-inferior {
  font-size: 7.5px;
  font-weight: 700;
}

.fila-elementos {
  padding: 4px 6px 0;
  font-size: 7.5px;
  font-weight: 700;
  letter-spacing: 0.1px;
}

.espacio-elementos {
  min-height: 22px;
  padding: 2px 6px;
}

.lista-elementos-pendientes {
  font-size: 7px;
  color: #c62828;
  line-height: 1.3;
}

.item-novedad-cert {
  margin-bottom: 2px;
}

.fila-otros-inf {
  display: flex;
  align-items: baseline;
  padding: 2px 6px 6px;
}

.otros-label {
  white-space: nowrap;
  margin-right: 4px;
  font-weight: 700;
  font-size: 7.5px;
}

.otros-puntos {
  flex: 1;
  border-bottom: 1px dotted #000000;
  height: 1px;
  margin-bottom: 2px;
}

.linea-separador-inf {
  border-bottom: 1.5px solid #000000;
  width: 100%;
}

.zona-firma-inf {
  min-height: 86px;
  display: flex;
  justify-content: flex-end;
  align-items: flex-end;
  padding: 8px 30px 12px 8px;
}

.sello-supervision {
  font-size: 9px;
  text-align: center;
  line-height: 1.2;
}

.sello-supervision .img-firma-tabla {
  margin: 0 auto;
}

.caja-firma-contratista {
  width: 240px;
  text-align: center;
}

.contenedor-firma-img {
  width: 100%;
  height: 84px;
  display: flex;
  justify-content: center;
  align-items: flex-end;
  margin-bottom: 3px;
}

.img-firma-estampada {
  max-width: 230px;
  max-height: 80px;
  object-fit: contain;
  transition: transform 0.15s ease;
}

.caja-firma-contratista:hover .img-firma-estampada {
  transform: scale(1.04);
}

.linea-firma-sola {
  width: 100%;
  border-bottom: 1.5px solid #000000;
  margin-bottom: 3px;
}

.texto-firma-sola {
  font-size: 8px;
  font-weight: 800;
  letter-spacing: 0.3px;
  color: #000000;
  text-align: center;
}

/* ===================== ESTILOS DEPENDENCIAS NO APLICAN (N/A) ===================== */
.tr-no-aplica {
  background-color: #fafbfc;
}

.td-marca-na {
  color: #616161;
  font-size: 7px;
  font-weight: 800;
}

.td-nombres-na {
  color: #757575;
  font-style: italic;
}

.texto-na-detalle {
  font-size: 6.5px;
  color: #8c8c8c;
}

.badge-na-container {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.badge-na {
  display: inline-block;
  padding: 1px 5px;
  background-color: #eceff1;
  color: #607d8b;
  border-radius: 3px;
  font-size: 6.5px;
  font-weight: 700;
  text-transform: uppercase;
  border: 1px solid #cfd8dc;
  letter-spacing: 0.3px;
}

.badge-na-print {
  display: none;
  font-size: 7.5px;
  font-weight: 700;
  color: #000000;
}

.only-print {
  display: none !important;
}

.p-card {
  transition: all 0.2s ease;
  border: 1.5px solid #e0e0e0;
}

.p-card:hover {
  border-color: #26a69a;
}

.border-primary-active {
  border-color: #2e7d32 !important;
  box-shadow: 0 0 0 1px #2e7d32;
}

.fila-config-item {
  border-radius: 6px;
  border: 1px solid #e0e0e0;
  transition: background-color 0.2s ease;
}

.opacity-75 {
  opacity: 0.75;
}

/* ===================== IMPRESIÓN OFICIAL 1 HOJA GCCON-F-088 ===================== */
@media print {
  /* Margen 0: el navegador no imprime su encabezado/pie (URL y fecha); el margen real
     lo da el padding de .page-formato */
  @page {
    size: letter portrait;
    margin: 0;
  }

  *,
  *::before,
  *::after {
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
    box-sizing: border-box;
  }

  :global(html),
  :global(body) {
    background: #ffffff !important;
    margin: 0 !important;
    padding: 0 !important;
    height: auto !important;
    font-family: Arial, Helvetica, sans-serif !important;
  }

  .toolbar,
  .no-print,
  .banner-alerta-pantalla {
    display: none !important;
  }

  /* Sombra del menú lateral abierto (pantallas angostas): no debe salir en el papel */
  :global(.q-drawer__backdrop) {
    display: none !important;
  }

  .only-print {
    display: inline-block !important;
  }

  .badge-na-container .no-print {
    display: none !important;
  }

  .badge-na-print {
    display: inline-block !important;
    font-size: 8px !important;
    font-weight: 800 !important;
  }

  .tr-no-aplica {
    background-color: #ffffff !important;
  }

  .page-formato {
    background: #ffffff !important;
    padding: 7mm 8mm !important;
    margin: 0 !important;
    min-height: auto !important;
    height: auto !important;
  }

  .documento-wrapper {
    overflow: visible !important;
    padding: 0 !important;
    margin: 0 auto !important;
    display: block !important;
    max-width: none !important;
    width: 100% !important;
  }

  /* Ocupa exactamente el ancho imprimible: así el navegador no reduce la hoja para que quepa
     (al reducirla se perdían las líneas de 1px de la tabla de dependencias) */
  .documento {
    width: 100% !important;
    max-width: none !important;
    min-width: 0 !important;
    margin: 0 auto !important;
    border: 1.5px solid #000000 !important;
    box-shadow: none !important;
    background: #ffffff !important;
    page-break-after: avoid !important;
    page-break-before: avoid !important;
    page-break-inside: avoid !important;
    break-inside: avoid !important;
  }

  .tr-row {
    min-height: 26px !important;
  }

  /* Líneas de la tabla de dependencias más firmes: las de 1px desaparecían en la vista previa
     y al imprimir con escala */
  .tr-head,
  .tr-row,
  .th-resp-top {
    border-bottom-width: 1.3px !important;
  }
  .tr-row:last-child {
    border-bottom: none !important;
  }
  .th-dep,
  .th-nombres,
  .td-dep,
  .td-nombres {
    border-right-width: 1.3px !important;
  }
  .th-marca,
  .td-marca {
    border-right-width: 1.5px !important;
  }

  /* Firmas de las dependencias legibles en papel */
  .img-firma-tabla {
    max-width: 170px !important;
    max-height: 32px !important;
  }

  .td-dep,
  .td-nombres {
    font-size: 7.3px !important;
  }

  .zona-firma-inf {
    min-height: 100px !important;
  }

  .contenedor-firma-img {
    height: 78px !important;
  }

  .img-firma-estampada {
    max-height: 75px !important;
  }

  .marca-agua-rechazado {
    color: rgba(211, 47, 47, 0.28) !important;
    border-color: rgba(211, 47, 47, 0.35) !important;
  }
}

@media (max-width: 600px) {
  .aviso-deslizar {
    display: flex;
  }
  .page-formato {
    padding: 8px 4px 16px;
  }
  .toolbar {
    padding: 6px 10px;
    margin-bottom: 8px;
    flex-wrap: wrap;
    gap: 6px;
  }
  .toolbar-right {
    flex-wrap: wrap;
    justify-content: flex-end;
  }
}
.texto-firmante-apoyo {
  font-size: 7px;
  color: #555;
  line-height: 1.1;
}
</style>
