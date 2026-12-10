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
// ¿El nombre de la dependencia corresponde a la fila (por sus alias)?
function dependenciaCoincideConFila(fila, dep) {
    if (!dep || fila.sinFirma || !fila.alias || fila.alias.length === 0) return false;
    const nombre = normalizar(dep.nombre_dependencia);
    return fila.alias.some((alias) => nombre.includes(normalizar(alias)));
}

function buscarDependenciaParaFila(fila, dependencias, idsConCasillero = new Set()) {
    // Las filas fijas (Almacén) no se relacionan con ninguna dependencia
    if (fila.sinFirma) return null;
    if (!fila.alias || fila.alias.length === 0) return null;
    const coincide = (dep) => dependenciaCoincideConFila(fila, dep);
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
    // Con las firmas abiertas, solo aplican las filas que tienen casillero (y la del supervisor)
    conFirmas = false,
}) {
    const plantilla = TEMPLATAS[tipoPlantilla] || TEMPLATAS.COMPLETA;
    const activo = (usuario) => !soloActivos || usuario?.activo !== false;
    const guardadasPorId = new Map(
        (filasGuardadas || []).map((fila) => [Number(fila.id_fila), fila])
    );

    return FILAS_GCCON.map((filaBase) => {
        // Fila fija del formato (Almacén): no tiene dependencia, responsables ni casilla de firma
        const filaFija = filaBase.sinFirma === true;
        const guardadaEnFila = guardadasPorId.get(filaBase.id);
        const depGuardada = guardadaEnFila?.dependencia_id
            ? dependencias.find((d) => String(d._id) === String(guardadaEnFila.dependencia_id))
            : null;
        // Una fila guardada con una dependencia que pertenece a OTRA fila del formato (p. ej.
        // "Apoyo a Novedades" ocupaba la fila 12 y ahora tiene la 15) no se usa: se recalcula.
        // Una dependencia que no coincide con ninguna fila sí se respeta (asignación manual).
        const deOtraFila = Boolean(depGuardada) && filaBase.id !== 14
            && !dependenciaCoincideConFila(filaBase, depGuardada)
            && FILAS_GCCON.some((otra) => otra.id !== filaBase.id && dependenciaCoincideConFila(otra, depGuardada));
        const guardada = deOtraFila ? null : guardadaEnFila;
        const dependencia = filaFija
            ? null
            : (guardada && depGuardada) ||
              buscarDependenciaParaFila(filaBase, dependencias, idsConCasillero);
        const tieneCasillero = Boolean(dependencia && idsConCasillero.has(String(dependencia._id)));

        // Las filas retiradas (Líder SIGA, Administración Educativa) solo siguen en las
        // solicitudes que alcanzaron a tener su casilla
        if (filaBase.retirada && !tieneCasillero) return null;

        const aplicaPorPlantilla = plantilla.filasAplica
            ? plantilla.filasAplica.includes(filaBase.id)
            : true;
        // Sin dependencia registrada (o desactivada) en la base de datos no hay casillero de firma
        const sinDependencia = filaBase.id !== 14 && !filaFija && (
            !dependencia || (dependencia.activo === false && !tieneCasillero)
        );
        // Abiertas las firmas, una dependencia sin casillero no firma esta solicitud
        const sinCasilla = conFirmas && filaBase.id !== 14 && !filaFija && !tieneCasillero;
        // Abiertas las firmas, el formato quedó fijo al aprobar: firma la dependencia que tiene
        // casillero (también la de una fila retirada, que ya no está en ninguna plantilla)
        const aplica = conFirmas && tieneCasillero
            ? true
            : (guardada
                ? guardada.aplica !== false && !sinDependencia
                : aplicaPorPlantilla && !sinDependencia) && !sinCasilla;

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
    }).filter(Boolean);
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
// opciones.tipo: vista previa de otra plantilla (al elegirla en el diálogo, antes de guardar)
async function obtenerPlantillaContrato(contrato, opciones = {}) {
    const tipoPlantilla = (opciones.tipo && TEMPLATAS[opciones.tipo] ? opciones.tipo : null)
        || contrato.plantilla_tipo || opciones.tipoPredeterminado || 'COMPLETA';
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

    // Las plantillas predefinidas no se editan: antes de abrir las firmas se arman solo con la
    // definición y los responsables de cada dependencia. Los ajustes guardados valen en la
    // Personalizada y, ya abiertas las firmas, en cualquiera (el formato quedó fijo al aprobar).
    const usaGuardadas = TEMPLATAS[tipoPlantilla]?.editable || (conFirmas && !opciones.tipo);
    const filas = construirFilas({
        dependencias: [...dependencias, ...dependenciasEliminadasConCasillero(casilleros, dependencias)],
        tipoPlantilla,
        filasGuardadas: usaGuardadas ? contrato.plantilla_firmantes : null,
        supervisor,
        apoyoSupervision,
        idsConCasillero,
        soloActivos: !conFirmas,
        conFirmas,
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
