<template>
  <!-- Inventario de bienes a cargo del contratista: agregar, editar y quitar bienes
       (descripción, código de inventario, cantidad y estado). Se usa al crear y al editar. -->
  <div class="inventario">
    <q-list v-if="bienes.length" bordered separator class="rounded-borders lista">
      <q-item
        v-for="(b, i) in bienes"
        :key="i"
        :class="{ 'en-edicion': editando === i }"
        class="q-py-sm"
      >
        <q-item-section avatar>
          <q-avatar size="34px" color="green-1" text-color="primary" icon="inventory_2" />
        </q-item-section>
        <q-item-section>
          <q-item-label class="text-weight-medium">{{ b.descripcion }}</q-item-label>
          <q-item-label caption class="row items-center q-gutter-x-sm">
            <span>Código: {{ b.codigo_inventario }}</span>
            <span>· Cantidad: {{ b.cantidad || 1 }}</span>
            <q-badge
              :color="colorEstado(b.estado_bien)"
              :label="b.estado_bien || 'Bueno'"
              class="q-ml-sm"
            />
          </q-item-label>
        </q-item-section>
        <q-item-section side>
          <div class="row no-wrap q-gutter-x-xs">
            <q-btn
              flat
              round
              dense
              color="primary"
              icon="edit"
              :aria-label="`Editar ${b.descripcion}`"
              :disable="disable"
              @click="editar(i)"
            >
              <q-tooltip>Editar</q-tooltip>
            </q-btn>
            <q-btn
              flat
              round
              dense
              color="negative"
              icon="delete_outline"
              :aria-label="`Quitar ${b.descripcion}`"
              :disable="disable"
              @click="quitar(i)"
            >
              <q-tooltip>Quitar</q-tooltip>
            </q-btn>
          </div>
        </q-item-section>
      </q-item>
    </q-list>

    <div class="caja-bien" :class="{ 'caja-bien--editando': editando !== null }">
      <div class="text-caption text-weight-medium q-mb-sm" :class="tituloClase">
        <q-icon :name="editando !== null ? 'edit' : 'add_circle_outline'" size="16px" />
        {{ editando !== null ? `Editando el bien #${editando + 1}` : 'Agregar un bien' }}
      </div>
      <div class="row q-col-gutter-sm">
        <div class="col-12 col-sm-6">
          <q-input
            ref="campoDescripcion"
            v-model="borrador.descripcion"
            outlined
            dense
            label="Descripción del bien *"
            placeholder="Ej. Portátil Lenovo ThinkPad"
            maxlength="500"
            :disable="disable"
            @keydown.enter.prevent="guardarBien"
          />
        </div>
        <div class="col-12 col-sm-6">
          <q-input
            v-model="borrador.codigo_inventario"
            outlined
            dense
            label="Código de inventario / placa *"
            placeholder="Ej. INV-TIC-1042"
            maxlength="100"
            :disable="disable"
            @keydown.enter.prevent="guardarBien"
          />
        </div>
        <div class="col-6 col-sm-3">
          <q-input
            v-model.number="borrador.cantidad"
            outlined
            dense
            type="number"
            min="1"
            step="1"
            label="Cantidad *"
            :disable="disable"
            @keydown.enter.prevent="guardarBien"
          />
        </div>
        <div class="col-6 col-sm-4">
          <q-select
            v-model="borrador.estado_bien"
            outlined
            dense
            label="Estado *"
            :options="ESTADOS"
            :disable="disable"
          />
        </div>
        <div class="col-12 col-sm-5 row items-start q-gutter-x-sm justify-end">
          <q-btn
            v-if="editando !== null"
            flat
            no-caps
            color="grey-8"
            label="Cancelar"
            :disable="disable"
            @click="limpiar"
          />
          <q-btn
            unelevated
            no-caps
            color="primary"
            :icon="editando !== null ? 'check' : 'add'"
            :label="editando !== null ? 'Guardar cambios' : 'Agregar bien'"
            class="boton-bien"
            :disable="disable"
            @click="guardarBien"
          />
        </div>
      </div>
      <div v-if="mensaje" class="text-caption text-negative q-mt-xs" role="alert">
        {{ mensaje }}
      </div>
    </div>

    <div v-if="mostrarError && !bienes.length" class="text-caption text-negative q-mt-xs">
      Agregue al menos un bien al inventario.
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'

const ESTADOS = ['Bueno', 'Regular', 'Malo']
// Textos para bienes sin placa: se pueden repetir (igual que en el backend)
const SIN_PLACA = /^(n\/?a|s\/?n|sin\s*(placa|c[oó]digo)|no\s*aplica|-+|0+)$/i

const props = defineProps({
  // Lista de bienes: { descripcion, codigo_inventario, cantidad, estado_bien }
  modelValue: { type: Array, default: () => [] },
  // Muestra "Agregue al menos un bien" (solo después de intentar guardar)
  mostrarError: { type: Boolean, default: false },
  disable: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue'])

const bienes = computed(() => props.modelValue || [])
const vacio = () => ({ descripcion: '', codigo_inventario: '', cantidad: 1, estado_bien: 'Bueno' })
const borrador = ref(vacio())
const editando = ref(null)
const mensaje = ref('')
const campoDescripcion = ref(null)

const tituloClase = computed(() => (editando.value !== null ? 'text-warning' : 'text-primary'))

function colorEstado(estado) {
  return estado === 'Malo' ? 'negative' : estado === 'Regular' ? 'warning' : 'positive'
}

// Valida el bien que se está escribiendo; devuelve el bien limpio o null (y deja el mensaje)
function validarBorrador() {
  const descripcion = String(borrador.value.descripcion || '').trim()
  const codigo = String(borrador.value.codigo_inventario || '').trim()
  const cantidad = Number(borrador.value.cantidad)
  if (!descripcion || !codigo) {
    mensaje.value = 'Escriba la descripción y el código de inventario del bien.'
    return null
  }
  if (!Number.isInteger(cantidad) || cantidad < 1) {
    mensaje.value = 'La cantidad debe ser un número entero mayor a 0.'
    return null
  }
  // Misma regla del backend: un código no se repite en la solicitud (sin distinguir mayúsculas),
  // salvo los textos para bienes sin placa (N/A, S/N, Sin placa…).
  const clave = codigo.toUpperCase()
  const repetido =
    !SIN_PLACA.test(clave) &&
    bienes.value.some(
      (b, i) =>
        i !== editando.value &&
        String(b.codigo_inventario || '')
          .trim()
          .toUpperCase() === clave,
    )
  if (repetido) {
    mensaje.value = `El código ${codigo} ya está en la lista: cada bien debe tener su propio código.`
    return null
  }
  return {
    descripcion,
    codigo_inventario: codigo,
    cantidad,
    estado_bien: ESTADOS.includes(borrador.value.estado_bien)
      ? borrador.value.estado_bien
      : 'Bueno',
  }
}

function guardarBien() {
  const bien = validarBorrador()
  if (!bien) return false
  const lista = [...bienes.value]
  if (editando.value !== null) lista.splice(editando.value, 1, bien)
  else lista.push(bien)
  emit('update:modelValue', lista)
  limpiar()
  return true
}

function editar(i) {
  const b = bienes.value[i]
  borrador.value = {
    descripcion: b.descripcion || '',
    codigo_inventario: b.codigo_inventario || '',
    cantidad: b.cantidad || 1,
    estado_bien: b.estado_bien || 'Bueno',
  }
  editando.value = i
  mensaje.value = ''
  campoDescripcion.value?.focus()
}

function quitar(i) {
  const lista = [...bienes.value]
  lista.splice(i, 1)
  emit('update:modelValue', lista)
  if (editando.value === i) limpiar()
  else if (editando.value !== null && editando.value > i) editando.value -= 1
}

function limpiar() {
  borrador.value = vacio()
  editando.value = null
  mensaje.value = ''
}

// Antes de guardar la solicitud: si quedó un bien escrito sin agregar, se agrega.
// Devuelve false si quedó a medio escribir (para no perderlo ni guardarlo incompleto).
function confirmarPendiente() {
  const b = borrador.value
  const escrito = String(b.descripcion || '').trim() || String(b.codigo_inventario || '').trim()
  if (!escrito) {
    if (editando.value !== null) limpiar()
    return true
  }
  return guardarBien()
}

defineExpose({ confirmarPendiente, mensaje })
</script>

<style scoped>
.lista {
  margin-bottom: 12px;
  background: #fff;
}
.en-edicion {
  background: #fff8e1;
}
.caja-bien {
  border: 1px dashed #c5d9bc;
  border-radius: 10px;
  padding: 12px;
  background: #fafcf9;
}
.caja-bien--editando {
  border-color: #f2c26b;
  background: #fffdf5;
}
.boton-bien {
  min-height: 40px;
}
</style>
