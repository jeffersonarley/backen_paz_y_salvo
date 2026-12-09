const DependenciaArea = require('../models/DependenciaArea');
const Usuario = require('../models/Usuario');
const TrazabilidadFirma = require('../models/TrazabilidadFirma');

// Desde que se abren las firmas el formato queda fijo: si después se desactiva una dependencia o
// un responsable, la solicitud (y el paz y salvo ya emitido) sigue mostrando sus filas y nombres.
const ESTADOS_CON_FIRMAS = ['Pendiente de Firmas', 'Pendiente de Firma del Contratista', 'Finalizado', 'Rechazado'];
const { FILAS_GCCON, TEMPLATAS, normalizar } = require('../constants/plantillas');

const nombreCompleto = (usuario) =>
    usuario?.nombre_completo || usuario?.nombre || usuario?.correo_institucional || '';

// Devuelve las dependencias de la base de datos con sus responsables cargados
async function obtenerDependenciasConResponsables() {
    return DependenciaArea.find()
        .populate('responsable_id', 'nombre_completo correo_institucional rol activo')
        .populate('responsables_ids', 'nombre_completo correo_institucional rol activo')
        .sort({ nombre_dependencia: 1 });
}

// Busca la dependencia de la base de datos que corresponde a una fila del formato.
// Solo se consideran las dependencias activas: una dependencia desactivada no genera
// casillero de firma, así que tampoco debe mostrarse como firmante en la plantilla.
// La excepción son las que ya tienen casillero en la solicitud (idsConCasillero): esas se
// buscan primero y siguen en el formato aunque se hayan desactivado después.
function buscarDependenciaParaFila(fila, dependencias, idsConCasillero = new Set()) {
    // Las filas fijas (Almacén) no se relacionan con ninguna dependencia
    if (fila.sinFirma) return null;
    if (!fila.alias || fila.alias.length === 0) return null;
    const aliasNormalizados = fila.alias.map(normalizar);
    const coincide = (dep) =>
        aliasNormalizados.some((alias) => normalizar(dep.nombre_dependencia).includes(alias));
    return (
        dependencias.find((dep) => idsConCasillero.has(String(dep._id)) && coincide(dep)) ||
        dependencias.find((dep) => dep.activo !== false && coincide(dep)) ||
        null
    );
}

// Normaliza la lista de responsables de una dependencia (sin duplicados)
function responsablesDeDependencia(dep, { soloActivos = false } = {}) {
    const lista = [];
    const agregar = (usuario) => {
        if (!usuario) return;
        if (soloActivos && usuario.activo === false) return;
        const id = String(usuario._id || usuario.id || usuario);
        if (lista.some((r) => String(r.id) === id)) return;
        lista.push({
            id,
            nombre: nombreCompleto(usuario),
            correo: usuario.correo_institucional || usuario.correo || '',
            rol: usuario.rol || '',
        });
    };
    (dep.responsables_ids || []).forEach(agregar);
    if (dep.responsable_id) agregar(dep.responsable_id);
    return lista;
}

// Construye las filas del formato combinando la plantilla con las dependencias reales
function construirFilas({
    dependencias = [],
    tipoPlantilla = 'COMPLETA',
    filasGuardadas = null,
    supervisor = null,
    apoyoSupervision = null,
    // Dependencias con casillero en la solicitud: siguen en el formato aunque estén inactivas
    idsConCasillero = new Set(),
    // Antes de abrir las firmas solo figuran como responsables los usuarios activos
    soloActivos = false,
}) {
    const plantilla = TEMPLATAS[tipoPlantilla] || TEMPLATAS.COMPLETA;
    const activo = (usuario) => !soloActivos || usuario?.activo !== false;
    const guardadasPorId = new Map(
        (filasGuardadas || []).map((fila) => [Number(fila.id_fila), fila])
    );

    return FILAS_GCCON.map((filaBase) => {
        const guardada = guardadasPorId.get(filaBase.id);
        // Fila fija del formato (Almacén): no tiene dependencia, responsables ni casilla de firma
        const filaFija = filaBase.sinFirma === true;
        const dependencia = filaFija
            ? null
            : guardada?.dependencia_id
                ? dependencias.find((d) => String(d._id) === String(guardada.dependencia_id)) ||
                  buscarDependenciaParaFila(filaBase, dependencias, idsConCasillero)
                : buscarDependenciaParaFila(filaBase, dependencias, idsConCasillero);

        const aplicaPorPlantilla = plantilla.filasAplica
            ? plantilla.filasAplica.includes(filaBase.id)
            : true;
        // Sin dependencia registrada (o desactivada) en la base de datos no hay casillero de firma
        const sinDependencia = filaBase.id !== 14 && !filaFija && (
            !dependencia || (dependencia.activo === false && !idsConCasillero.has(String(dependencia._id)))
        );
        const aplica = guardada
            ? guardada.aplica !== false && !sinDependencia
            : aplicaPorPlantilla && !sinDependencia;

        let responsables = [];
        let nombres = [];

        if (filaBase.id === 14) {
            // La fila 14 la firma el Supervisor (Coordinador) y su apoyo de supervisión
            if (supervisor && activo(supervisor)) {
                responsables.push({
                    id: String(supervisor._id || supervisor.id),
                    nombre: nombreCompleto(supervisor),
                    correo: supervisor.correo_institucional || supervisor.correo || '',
                    rol: supervisor.rol || 'Supervisor',
                });
            }
            if (apoyoSupervision && activo(apoyoSupervision)) {
                responsables.push({
                    id: String(apoyoSupervision._id || apoyoSupervision.id),
                    nombre: nombreCompleto(apoyoSupervision),
                    correo: apoyoSupervision.correo_institucional || apoyoSupervision.correo || '',
                    rol: apoyoSupervision.rol || '',
                });
            }
            nombres = responsables.map((r) => r.nombre);
        } else if (dependencia) {
            responsables = responsablesDeDependencia(dependencia, { soloActivos });
            nombres = responsables.map((r) => r.nombre);
        }

        // El coordinador puede asignar firmantes puntuales para esta fila
        if (!filaFija && guardada && Array.isArray(guardada.responsables) && guardada.responsables.length) {
            const asignados = guardada.responsables
                .filter((r) => activo(r))
                .map((r) => ({
                    id: String(r._id || r.id || r),
                    nombre: nombreCompleto(r),
                    correo: r.correo_institucional || r.correo || '',
                    rol: r.rol || '',
                }))
                .filter((r) => r.id);
            if (asignados.length) {
                responsables = asignados;
                nombres = asignados.map((r) => r.nombre);
            }
        }

        if (guardada && !filaFija) {
            // El coordinador puede haber asignado firmantes manualmente
            const manuales = (guardada.nombres || []).filter(Boolean);
            if (manuales.length) nombres = manuales;
        }

        return {
            id_fila: filaBase.id,
            dependencia: filaBase.dependencia,
            dependenciaSimple: filaBase.dependenciaSimple,
            dependencia_id: dependencia?._id || null,
            dependencia_nombre: dependencia?.nombre_dependencia || filaBase.dependenciaSimple,
            responsables,
            nombres,
            aplica,
            marca: aplica ? 'X' : 'N/A',
            // Fila sin casilla de firma (Almacén): muestra la instrucción en lugar de firmante y firma
            sin_firma: filaBase.sinFirma === true,
            instruccion: filaBase.instruccion || null,
        };
    });
}

// Una dependencia con el nombre de una fila fija (Almacén e Inventarios) no tiene sentido: esa fila
// no la firma nadie, el contratista anexa el reporte de Mi Inventario
function esNombreDeFilaFija(nombre) {
    const n = normalizar(nombre || '');
    return FILAS_GCCON.some((fila) => fila.sinFirma && (fila.alias || []).some((alias) => n.includes(normalizar(alias))));
}

// Casillas de una dependencia que ya se eliminó (p. ej. Líder SIGA): la solicitud ya firmada la
// sigue mostrando en su fila, con el nombre guardado del área y de quien firmó
function dependenciasEliminadasConCasillero(casilleros, dependencias) {
    const existentes = new Set(dependencias.map((d) => String(d._id)));
    return casilleros
        .filter((t) => t.area_id && t.nombre_area && !existentes.has(String(t.area_id)))
        .map((t) => ({
            _id: t.area_id,
            nombre_dependencia: t.nombre_area,
            activo: false,
            responsables_ids: t.usuario_id && t.nombre_firmante
                ? [{ _id: t.usuario_id, nombre_completo: t.nombre_firmante, activo: true }]
                : [],
        }));
}

// Devuelve la plantilla de un contrato: la guardada por el coordinador o la calculada
async function obtenerPlantillaContrato(contrato, opciones = {}) {
    const tipoPlantilla = contrato.plantilla_tipo || opciones.tipoPredeterminado || 'COMPLETA';
    const dependencias = await obtenerDependenciasConResponsables();

    // Los firmantes guardados por el coordinador se cargan con sus datos de usuario
    if (Array.isArray(contrato.plantilla_firmantes) && contrato.plantilla_firmantes.length) {
        try {
            await contrato.populate('plantilla_firmantes.responsables', 'nombre_completo correo_institucional rol activo');
        } catch (e) {
            console.warn('No se pudieron poblar los firmantes de la plantilla:', e.message);
        }
    }

    let supervisor = null;
    let apoyoSupervision = null;
    if (contrato.supervisor) {
        supervisor = await Usuario.findById(contrato.supervisor);
    }
    if (supervisor?.apoyo_supervision_id) {
        apoyoSupervision = await Usuario.findById(supervisor.apoyo_supervision_id);
    }

    // Con las firmas abiertas, el formato se arma con las dependencias que tienen casillero
    const conFirmas = ESTADOS_CON_FIRMAS.includes(contrato.estado);
    const casilleros = conFirmas && contrato._id
        ? await TrazabilidadFirma.find({ contrato_id: contrato._id, estado: { $ne: 'Cancelado' } })
            .select('area_id nombre_area usuario_id nombre_firmante')
        : [];
    const idsConCasillero = new Set(casilleros.map((t) => String(t.area_id)));

    const filas = construirFilas({
        dependencias: [...dependencias, ...dependenciasEliminadasConCasillero(casilleros, dependencias)],
        tipoPlantilla,
        filasGuardadas: contrato.plantilla_firmantes,
        supervisor,
        apoyoSupervision,
        idsConCasillero,
        soloActivos: !conFirmas,
    });

    return { tipo: tipoPlantilla, filas };
}

module.exports = {
    obtenerDependenciasConResponsables,
    buscarDependenciaParaFila,
    esNombreDeFilaFija,
    responsablesDeDependencia,
    construirFilas,
    obtenerPlantillaContrato,
    FILAS_GCCON,
    TEMPLATAS,
};
