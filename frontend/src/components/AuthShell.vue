<template>
  <!-- Marco de las pantallas de acceso (recuperar, restablecer y cambiar contraseña):
       mismo diseño del inicio de sesión, con panel institucional y tarjeta del formulario. -->
  <div class="auth">
    <section class="auth-marca" aria-hidden="true">
      <div class="marca-contenido">
        <div class="marca-logo">
          <img :src="logoSena" alt="" />
        </div>
        <div class="marca-codigo">GCCON-F-088</div>
        <h1 class="marca-titulo">{{ tituloMarca }}</h1>
        <p class="marca-texto">{{ textoMarca }}</p>

        <ul v-if="puntos.length" class="puntos">
          <li v-for="p in puntos" :key="p.texto">
            <span class="punto-icono"><q-icon :name="p.icono" size="18px" /></span>
            <span>{{ p.texto }}</span>
          </li>
        </ul>
      </div>
      <div class="marca-pie">Servicio Nacional de Aprendizaje · SENA</div>
    </section>

    <main class="auth-form">
      <div class="form-caja">
        <div class="form-logo-movil">
          <img :src="logoSena" alt="Logo SENA" />
          <div>
            <div class="text-weight-bold text-primary">GCCON-F-088</div>
            <div class="text-caption text-grey-7">Paz y Salvo Contractual</div>
          </div>
        </div>

        <div v-if="icono" class="form-icono" :class="`form-icono--${tono}`">
          <q-icon :name="icono" size="28px" />
        </div>
        <h2 class="form-titulo">{{ titulo }}</h2>
        <p v-if="subtitulo" class="form-subtitulo">{{ subtitulo }}</p>

        <slot />

        <div v-if="$slots.pie" class="form-enlaces">
          <slot name="pie" />
        </div>
      </div>
      <div class="form-pie">© {{ anio }} SENA · Sistema de gestión del formato GCCON-F-088</div>
    </main>
  </div>
</template>

<script setup>
import logoSena from '../images/logo-sena.png'

defineProps({
  titulo: { type: String, required: true },
  subtitulo: { type: String, default: '' },
  icono: { type: String, default: '' },
  // primary (verde), info (azul) o warning (ámbar)
  tono: { type: String, default: 'primary' },
  tituloMarca: { type: String, default: 'Paz y Salvo Contractual' },
  textoMarca: { type: String, default: '' },
  puntos: { type: Array, default: () => [] },
})

const anio = new Date().getFullYear()
</script>

<style scoped>
.auth {
  min-height: 100vh;
  display: grid;
  grid-template-columns: minmax(380px, 46%) 1fr;
  background: #f6f8f5;
}

/* ---- Panel institucional (igual al del inicio de sesión) ---- */
.auth-marca {
  position: relative;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 48px 56px 28px;
  color: #fff;
  background:
    radial-gradient(circle at 85% 10%, rgba(255, 255, 255, 0.14) 0, transparent 38%),
    radial-gradient(circle at 10% 95%, rgba(0, 0, 0, 0.18) 0, transparent 45%),
    linear-gradient(150deg, #39a900 0%, #2b8a00 55%, #1f6b00 100%);
}
.auth-marca::after {
  content: '';
  position: absolute;
  right: -120px;
  bottom: -120px;
  width: 360px;
  height: 360px;
  border-radius: 50%;
  border: 46px solid rgba(255, 255, 255, 0.07);
}
.marca-contenido {
  position: relative;
  z-index: 1;
  max-width: 480px;
}
.marca-logo {
  width: 84px;
  height: 84px;
  border-radius: 50%;
  background: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
  margin-bottom: 28px;
}
.marca-logo img {
  width: 58px;
}
.marca-codigo {
  display: inline-block;
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.12em;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.18);
}
.marca-titulo {
  font-size: 2.4rem;
  line-height: 1.15;
  font-weight: 700;
  margin: 14px 0 12px;
}
.marca-texto {
  font-size: 1rem;
  line-height: 1.55;
  opacity: 0.92;
  margin: 0 0 28px;
}
.puntos {
  list-style: none;
  padding: 0;
  margin: 0;
}
.puntos li {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  margin-bottom: 16px;
  line-height: 1.45;
}
.punto-icono {
  flex: 0 0 30px;
  height: 30px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #fff;
  color: #2b8a00;
}
.marca-pie {
  position: relative;
  z-index: 1;
  font-size: 0.8rem;
  opacity: 0.8;
  margin-top: 24px;
}

/* ---- Formulario ---- */
.auth-form {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 40px 24px 20px;
}
.form-caja {
  width: 100%;
  max-width: 440px;
  background: #fff;
  border-radius: 18px;
  padding: 36px 36px 30px;
  box-shadow: 0 12px 40px rgba(31, 107, 0, 0.1);
}
.form-logo-movil {
  display: none;
  align-items: center;
  gap: 12px;
  margin-bottom: 22px;
}
.form-logo-movil img {
  width: 48px;
}
.form-icono {
  width: 56px;
  height: 56px;
  border-radius: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 18px;
}
.form-icono--primary {
  background: #eaf6e3;
  color: #2b8a00;
}
.form-icono--info {
  background: #e8f1fb;
  color: #1565c0;
}
.form-icono--warning {
  background: #fff4e0;
  color: #b26a00;
}
.form-titulo {
  font-size: 1.6rem;
  font-weight: 700;
  color: #1f2d1a;
  margin: 0 0 6px;
  line-height: 1.2;
}
.form-subtitulo {
  color: #6b6b6b;
  margin: 0 0 24px;
  line-height: 1.5;
}
.form-enlaces {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px 16px;
  margin-top: 22px;
  padding-top: 18px;
  border-top: 1px solid #eee;
}
.form-enlaces :deep(a),
.form-enlaces :deep(button.enlace) {
  color: #2b8a00;
  font-weight: 500;
  font-size: 0.9rem;
  text-decoration: none;
  background: none;
  border: 0;
  padding: 0;
  cursor: pointer;
  font-family: inherit;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.form-enlaces :deep(a:hover),
.form-enlaces :deep(a:focus-visible),
.form-enlaces :deep(button.enlace:hover),
.form-enlaces :deep(button.enlace:focus-visible) {
  text-decoration: underline;
}
.form-pie {
  margin-top: 24px;
  color: #9e9e9e;
  font-size: 0.75rem;
  text-align: center;
}

@media (max-width: 900px) {
  .auth {
    grid-template-columns: 1fr;
  }
  .auth-marca {
    display: none;
  }
  .form-logo-movil {
    display: flex;
  }
  .form-caja {
    padding: 28px 22px 24px;
  }
}
</style>
