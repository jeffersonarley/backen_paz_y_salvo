const swaggerUi = require('swagger-ui-express');

// Documentación OpenAPI de la API Paz y Salvo SENA (GCCON-F-088).
// Se sirve en /api-docs: siempre en desarrollo; en producción solo con ENABLE_DOCS=true.
// Al agregar o cambiar una ruta en src/routes, actualice también este archivo
// (tests/swagger.test.js comprueba que todas las rutas estén documentadas).

const ROLES = ['Administrador', 'Supervisor', 'ResponsableArea', 'Contratista'];
const ESTADOS_CONTRATO = ['Borrador', 'EnProceso', 'Pendiente de Firmas', 'Pendiente de Firma del Contratista', 'Aprobado', 'Rechazado', 'Finalizado'];
const CAUSALES = ['LIQUIDACION_MUTUO_ACUERDO', 'CESION', 'LIQUIDACION_ANTICIPADA', 'TERMINACION_UNILATERAL'];
const PLANTILLAS = ['COMPLETA', 'SERVICIOS_PROFESIONALES', 'INSTRUCTORES', 'PERSONALIZADA'];

// ---------- Ayudantes para no repetir estructura ----------
const ref = (nombre) => ({ $ref: `#/components/schemas/${nombre}` });
const texto = (descripcion, extra = {}) => ({ type: 'string', description: descripcion, ...extra });
const idMongo = (descripcion) => texto(descripcion, { pattern: '^[a-f0-9]{24}$', example: '665f1c2e9b1e8a0012345678' });
const pathId = (nombre = 'id', descripcion = 'Id (ObjectId) del registro') => ({
  name: nombre, in: 'path', required: true, schema: { type: 'string', pattern: '^[a-f0-9]{24}$' }, description: descripcion
});
const query = (nombre, descripcion, schema = { type: 'string' }) => ({ name: nombre, in: 'query', required: false, schema, description: descripcion });
const cuerpo = (schema, requerido = true) => ({ required: requerido, content: { 'application/json': { schema } } });
const objeto = (properties, required) => ({ type: 'object', properties, ...(required ? { required } : {}) });

const R = {
  ok: (descripcion = 'Operación exitosa', schema) => ({ description: descripcion, ...(schema ? { content: { 'application/json': { schema } } } : {}) }),
  400: { description: 'Datos inválidos', content: { 'application/json': { schema: ref('Error') } } },
  401: { description: 'Sin token o token inválido/vencido', content: { 'application/json': { schema: ref('Error') } } },
  403: { description: 'El rol del usuario no tiene permiso para esta acción', content: { 'application/json': { schema: ref('Error') } } },
  404: { description: 'No encontrado', content: { 'application/json': { schema: ref('Error') } } },
  409: { description: 'El estado actual del registro no permite la acción', content: { 'application/json': { schema: ref('Error') } } },
  429: { description: 'Demasiadas peticiones', content: { 'application/json': { schema: ref('Error') } } }
};

// Operación protegida con JWT: agrega seguridad, roles en la descripción y respuestas comunes
const op = ({ tag, resumen, roles, descripcion, params, body, respuestas = {}, publica = false }) => {
  const partes = [];
  if (roles) partes.push(`**Roles:** ${roles.join(', ')}.`);
  else if (!publica) partes.push('**Roles:** cualquier usuario autenticado.');
  if (descripcion) partes.push(descripcion);
  return {
    tags: [tag],
    summary: resumen,
    ...(partes.length ? { description: partes.join('\n\n') } : {}),
    ...(publica ? {} : { security: [{ bearerAuth: [] }] }),
    ...(params ? { parameters: params } : {}),
    ...(body ? { requestBody: body } : {}),
    responses: {
      ...respuestas,
      ...(body ? { 400: R[400] } : {}),
      ...(publica ? {} : { 401: R[401] }),
      ...(roles ? { 403: R[403] } : {}),
      429: R[429]
    }
  };
};

// ---------- Esquemas reutilizables ----------
const schemas = {
  Error: objeto({ mensaje: texto('Descripción del error', { example: 'Datos inválidos.' }) }),
  Mensaje: objeto({ mensaje: texto('Resultado de la operación') }),
  Usuario: objeto({
    _id: idMongo('Id del usuario'),
    nombre_completo: texto('Nombre completo'),
    correo_institucional: texto('Correo', { format: 'email' }),
    documento: texto('Número de documento'),
    telefono: texto('Teléfono'),
    cargo: texto('Cargo'),
    rol: { type: 'string', enum: ROLES },
    activo: { type: 'boolean' },
    dependencia_id: idMongo('Dependencia (Responsables de Área)'),
    supervisor_id: idMongo('Supervisor que lo creó o al que pertenece'),
    apoyo_supervision_id: idMongo('Supervisor al que apoya (Responsable de Área como apoyo de supervisión)'),
    plantilla_predeterminada: { type: 'string', enum: PLANTILLAS }
  }),
  Bien: objeto({
    descripcion: texto('Descripción del bien', { maxLength: 500, example: 'Portátil HP' }),
    codigo_inventario: texto('Código de inventario', { maxLength: 100, example: 'INV-0001' }),
    cantidad: { type: 'integer', minimum: 1, maximum: 100000, default: 1 },
    estado_bien: texto('Estado del bien', { maxLength: 100, example: 'Bueno' })
  }, ['descripcion', 'codigo_inventario']),
  Contrato: objeto({
    _id: idMongo('Id del contrato'),
    numero_contrato: texto('Número asignado por el sistema', { example: 'CNT-2026-001' }),
    vigencia: { type: 'integer', example: 2026 },
    estado: { type: 'string', enum: ESTADOS_CONTRATO },
    telefono: texto('Teléfono del contratista'),
    dependencia: idMongo('Dependencia del contrato'),
    objeto_contractual: texto('Objeto contractual'),
    fecha_inicio: { type: 'string', format: 'date' },
    fecha_fin: { type: 'string', format: 'date' },
    bienes: { type: 'array', items: ref('Bien') },
    plantilla_tipo: { type: 'string', enum: PLANTILLAS },
    causal_terminacion: { type: 'string', enum: CAUSALES }
  }),
  Dependencia: objeto({
    _id: idMongo('Id de la dependencia'),
    nombre_dependencia: texto('Nombre'),
    activo: { type: 'boolean' },
    responsable_ids: { type: 'array', items: idMongo('Responsable de Área') }
  }),
  FilaPlantilla: objeto({
    id_fila: { type: 'integer', enum: [1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 13, 14, 15], description: 'Fila del formato GCCON-F-088 (14 es el Supervisor; 15 es Apoyo a Novedades; 10 y 11 están retiradas)' },
    aplica: { type: 'boolean', description: 'Si el área debe firmar este paz y salvo' },
    dependencia_id: idMongo('Dependencia que firma la fila (opcional)')
  }, ['id_fila', 'aplica'])
};

const firmaPng = texto('Imagen PNG en base64 (data URL), máx. 512 KB. No puede ser una firma en blanco.', {
  example: 'data:image/png;base64,iVBORw0KGgo...'
});

// ---------- Rutas ----------
const paths = {
  // ===== Auth =====
  '/api/auth/login': {
    post: op({
      tag: 'Auth', publica: true, resumen: 'Iniciar sesión (Flujo 1)',
      descripcion: 'Acepta correo o número de documento. Tras varios intentos fallidos la cuenta se bloquea temporalmente. Límite: 10 intentos cada 3 minutos por IP.',
      body: cuerpo(objeto({
        correo_institucional: texto('Correo o número de documento', { maxLength: 254 }),
        password: texto('Contraseña', { format: 'password' })
      }, ['correo_institucional', 'password'])),
      respuestas: {
        200: R.ok('Sesión iniciada', objeto({ token: texto('JWT; envíelo como "Authorization: Bearer <token>"'), usuario: ref('Usuario') })),
        401: { description: 'Credenciales inválidas o usuario deshabilitado', content: { 'application/json': { schema: ref('Error') } } },
        403: { description: 'Cuenta bloqueada temporalmente por intentos fallidos', content: { 'application/json': { schema: ref('Error') } } }
      }
    })
  },
  '/api/auth/recuperar': {
    post: op({
      tag: 'Auth', publica: true, resumen: 'Solicitar recuperación de contraseña (Flujo 5)',
      descripcion: 'Envía un enlace al correo registrado si la cuenta existe (se busca por correo o por número de documento). La respuesta es la misma exista o no, para no revelar qué correos están registrados.',
      body: cuerpo(objeto({ correo_institucional: texto('Correo institucional o número de documento de la cuenta', { maxLength: 254 }) }, ['correo_institucional'])),
      respuestas: { 200: R.ok('Solicitud recibida', ref('Mensaje')) }
    })
  },
  '/api/auth/restablecer': {
    post: op({
      tag: 'Auth', publica: true, resumen: 'Restablecer contraseña con el token del correo',
      body: cuerpo(objeto({
        token: texto('Token recibido en el enlace del correo', { maxLength: 256 }),
        nueva_password: texto('Nueva contraseña (debe cumplir la política de seguridad)', { format: 'password', maxLength: 128 })
      }, ['token', 'nueva_password'])),
      respuestas: { 200: R.ok('Contraseña restablecida', ref('Mensaje')) }
    })
  },
  '/api/auth/restablecer/validar': {
    post: op({
      tag: 'Auth', publica: true, resumen: 'Comprobar si un enlace o código de recuperación sigue vigente',
      body: cuerpo(objeto({
        token: texto('Token recibido en el enlace o código del correo', { maxLength: 256 })
      }, ['token'])),
      respuestas: { 200: R.ok('Vigente: devuelve { valido, expira }') }
    })
  },
  '/api/auth/cambiar-password': {
    put: op({
      tag: 'Auth', resumen: 'Cambiar la contraseña propia (RF-015)',
      body: cuerpo(objeto({
        password_actual: texto('Contraseña actual', { format: 'password', maxLength: 128 }),
        nueva_password: texto('Nueva contraseña', { format: 'password', maxLength: 128 })
      }, ['password_actual', 'nueva_password'])),
      respuestas: { 200: R.ok('Contraseña actualizada; devuelve un token nuevo para conservar la sesión') }
    })
  },

  // ===== Usuarios =====
  '/api/usuarios': {
    post: op({
      tag: 'Usuarios', roles: ['Administrador', 'Supervisor'], resumen: 'Crear usuario (cadena jerárquica)',
      descripcion: 'El Administrador crea Supervisores y Responsables de Área; el Supervisor crea Contratistas y Responsables de Área.',
      body: cuerpo(objeto({
        nombre_completo: texto('Nombre completo'),
        correo_institucional: texto('Correo', { format: 'email' }),
        password: texto('Contraseña inicial', { format: 'password', maxLength: 128 }),
        rol: { type: 'string', enum: ROLES },
        documento: texto('Número de documento: solo números, de 5 a 10 dígitos (obligatorio para contratistas)'),
        telefono: texto('Teléfono: 10 dígitos, sin el indicativo +57 (opcional)', { example: '3001234567' }),
        cargo: texto('Cargo'),
        dependencia_id: idMongo('Dependencia (obligatoria para Responsables de Área)'),
        apoyo_supervision_id: idMongo('Supervisor al que apoya (opcional, solo Responsables de Área)')
      }, ['nombre_completo', 'correo_institucional', 'password', 'rol'])),
      respuestas: { 201: R.ok('Usuario creado', objeto({ mensaje: texto('Resultado'), usuario: ref('Usuario') })) }
    }),
    get: op({
      tag: 'Usuarios', roles: ['Administrador', 'Supervisor'], resumen: 'Listar usuarios',
      descripcion: 'El Supervisor solo ve los usuarios de su cadena.',
      params: [query('rol', 'Filtrar por rol', { type: 'string', enum: ROLES })],
      respuestas: { 200: R.ok('Lista de usuarios', { type: 'array', items: ref('Usuario') }) }
    })
  },
  '/api/usuarios/estado/{id}': {
    patch: op({
      tag: 'Usuarios', roles: ['Administrador', 'Supervisor'], resumen: 'Activar o desactivar usuario (Flujo 7)',
      descripcion: 'El Supervisor activa o desactiva los contratistas que creó y cualquier Responsable de Área. Al desactivar a alguien con trabajo pendiente la respuesta trae un aviso. No se desactiva al apoyo de supervisión de un coordinador con un periodo de no disponible vigente o programado (409).',
      params: [pathId()],
      body: cuerpo(objeto({ activo: { type: 'boolean' } }, ['activo'])),
      respuestas: { 200: R.ok('Estado actualizado'), 403: R[403], 404: R[404], 409: R[409] }
    })
  },
  '/api/usuarios/firmantes': {
    get: op({
      tag: 'Usuarios', roles: ['Administrador', 'Supervisor', 'ResponsableArea'], resumen: 'Firmantes que se pueden asignar en una plantilla',
      descripcion: 'Responsables de Área y Supervisores activos, solo con nombre, correo institucional y rol. La consultan el administrador, los supervisores y el apoyo de supervisión de un coordinador (otro Responsable de Área: 403).',
      params: [query('rol', 'Solo un rol (otro rol: 400)', { type: 'string', enum: ['ResponsableArea', 'Supervisor'] })],
      respuestas: { 200: R.ok('Lista de firmantes'), 400: R[400], 403: R[403] }
    })
  },
  '/api/usuarios/me/apoyo/candidatos': {
    get: op({
      tag: 'Usuarios', roles: ['Supervisor'], resumen: 'Personas que pueden ser su apoyo de supervisión',
      descripcion: 'Responsables de Área y otros coordinadores activos (sin incluirse a sí mismo).',
      respuestas: { 200: R.ok('Lista de candidatos') }
    })
  },
  '/api/usuarios/me/apoyo': {
    put: op({
      tag: 'Usuarios', roles: ['Supervisor'], resumen: 'Elegir su apoyo de supervisión',
      descripcion: 'El coordinador elige (o quita, con apoyo_id null) quién lo apoya en la supervisión. Se avisa por correo al nuevo apoyo y al anterior; los pedidos hechos al anterior dejan de aplicar. No puede quedarse sin apoyo con un periodo de no disponible marcado.',
      body: cuerpo(objeto({ apoyo_id: { type: 'string', nullable: true, example: '665f1c2e9b1d4a0012345678' } })),
      respuestas: { 200: R.ok('Apoyo actualizado'), 400: R[400], 404: R[404], 409: R[409] }
    })
  },
  '/api/usuarios/me/disponibilidad': {
    put: op({
      tag: 'Usuarios', roles: ['Supervisor'], resumen: 'Marcar fechas en que el coordinador no está disponible',
      descripcion: 'Entre las fechas indicadas (ambas incluidas, máximo 180 días) su apoyo de supervisión atiende sus solicitudes: los correos de solicitudes nuevas le llegan como responsable. Requiere un apoyo de supervisión activo. Se le avisa por correo.',
      body: cuerpo(objeto({
        desde: { type: 'string', format: 'date', example: '2027-01-10' },
        hasta: { type: 'string', format: 'date', example: '2027-01-20' },
        nota: texto('Nota para el apoyo (opcional)', { maxLength: 300 })
      }, ['desde', 'hasta'])),
      respuestas: { 200: R.ok('Periodo guardado'), 400: R[400], 409: R[409] }
    }),
    delete: op({
      tag: 'Usuarios', roles: ['Supervisor'], resumen: 'Quitar el periodo de no disponible',
      descripcion: 'Si el periodo estaba en curso o por venir, se le avisa al apoyo de supervisión.',
      respuestas: { 200: R.ok('Vuelve a estar disponible') }
    })
  },
  '/api/usuarios/{id}': {
    get: op({
      tag: 'Usuarios', resumen: 'Ver un usuario',
      descripcion: 'Cada usuario puede ver su propio perfil; Administrador y Supervisor ven los de su cadena.',
      params: [pathId()],
      respuestas: { 200: R.ok('Usuario', ref('Usuario')), 403: R[403], 404: R[404] }
    }),
    patch: op({
      tag: 'Usuarios', roles: ['Administrador', 'Supervisor'], resumen: 'Editar usuario (envíe solo los campos a cambiar)',
      descripcion: 'El Supervisor edita los usuarios de su cadena y cualquier Responsable de Área; en los responsables que no creó no puede cambiar el rol, el correo ni la contraseña (403). Cambiar el rol vuelve a validar la jerarquía. Un correo ya registrado o inválido responde 400, igual que una plantilla predeterminada que no existe. Quien se edita a sí mismo sin ser Administrador no puede cambiar su nombre, correo, documento ni dependencias (403).',
      params: [pathId()],
      body: cuerpo(objeto({
        nombre_completo: texto('Nombre completo'),
        correo_institucional: texto('Correo', { format: 'email' }),
        documento: texto('Número de documento: solo números, de 5 a 10 dígitos (no se puede quitar a un contratista)'),
        telefono: texto('Teléfono: 10 dígitos, sin el indicativo +57 (opcional)', { example: '3001234567' }),
        cargo: texto('Cargo', { maxLength: 100 }),
        password: texto('Nueva contraseña (opcional)', { format: 'password' }),
        rol: { type: 'string', enum: ROLES },
        dependencia_id: idMongo('Dependencia'),
        apoyo_supervision_id: { ...idMongo('Supervisor al que apoya; null para quitarlo'), nullable: true },
        plantilla_predeterminada: { type: 'string', enum: PLANTILLAS },
        supervisor_id: idMongo('Supervisor al que pertenece (solo Administrador)')
      }), false),
      respuestas: { 200: R.ok('Usuario actualizado', objeto({ mensaje: texto('Resultado'), usuario: ref('Usuario') })), 404: R[404] }
    }),
    put: op({
      tag: 'Usuarios', roles: ['Administrador', 'Supervisor'], resumen: 'Editar usuario (igual que PATCH)',
      params: [pathId()],
      body: cuerpo(ref('Usuario'), false),
      respuestas: { 200: R.ok('Usuario actualizado'), 404: R[404] }
    }),
    delete: op({
      tag: 'Usuarios', roles: ['Administrador'], resumen: 'Eliminar usuario',
      descripcion: 'Solo cuentas sin historial: ninguna solicitud (ni siquiera un borrador), firma, dependencia a cargo ni usuario vinculado. Si lo tiene responde 409 y la cuenta se conserva (desactívela). Un coordinador recién creado se elimina con su dependencia «- Supervisión» si nadie más la usa. En la interfaz, el botón está solo en Contratistas, para los contratistas inactivos.',
      params: [pathId()],
      respuestas: { 200: R.ok('Usuario eliminado', ref('Mensaje')), 404: R[404], 409: R[409] }
    })
  },

  // ===== Contratos =====
  '/api/contratos': {
    post: op({
      tag: 'Contratos', roles: ['Contratista'], resumen: 'Registrar contrato e inventario (Flujo 2)',
      descripcion: 'Crea el contrato en Borrador. El número lo asigna el sistema (consecutivo de la vigencia). Un número de SECOP que ya tiene otra solicitud responde 409 (si es del mismo contratista, el mensaje indica cuál continuar).',
      body: cuerpo(ref('NuevoContrato')),
      respuestas: { 201: R.ok('Contrato creado', objeto({ mensaje: texto('Resultado'), contrato: ref('Contrato') })) }
    }),
    get: op({
      tag: 'Contratos', roles: ['Contratista', 'Supervisor', 'Administrador', 'ResponsableArea'], resumen: 'Listar contratos según el rol',
      descripcion: 'Contratista: los suyos. Supervisor: los de sus contratistas y los de quien apoya. Responsable de Área: los de su dependencia. Administrador: todos. Los Borrador (también los devueltos) solo aparecen a su contratista.',
      respuestas: { 200: R.ok('Lista de contratos', { type: 'array', items: ref('Contrato') }) }
    })
  },
  '/api/contratos/nuevo': {
    post: op({
      tag: 'Contratos', roles: ['Contratista'], resumen: 'Registrar contrato (alias de POST /api/contratos)',
      body: cuerpo(ref('NuevoContrato')),
      respuestas: { 201: R.ok('Contrato creado') }
    })
  },
  '/api/contratos/siguiente-numero': {
    get: op({
      tag: 'Contratos', roles: ['Contratista'], resumen: 'Número que se asignará al próximo contrato',
      params: [query('vigencia', 'Año de la vigencia (por defecto el actual)', { type: 'integer', example: 2026 })],
      respuestas: { 200: R.ok('Número sugerido', objeto({ numero: texto('Número', { example: 'CNT-2026-002' }) })) }
    })
  },
  '/api/contratos/mis-solicitudes': {
    get: op({
      tag: 'Contratos', roles: ['Contratista'], resumen: 'Mis solicitudes (RF-005)',
      respuestas: { 200: R.ok('Contratos del usuario', { type: 'array', items: ref('Contrato') }) }
    })
  },
  '/api/contratos/{id}': {
    get: op({
      tag: 'Contratos', resumen: 'Detalle de un contrato',
      descripcion: 'Solo si el usuario participa en el trámite (dueño, supervisor, área firmante o Administrador). Un Borrador, también el devuelto por el supervisor, solo lo ve su contratista (los demás: 403).',
      params: [pathId()],
      respuestas: { 200: R.ok('Contrato', ref('Contrato')), 403: R[403], 404: R[404] }
    }),
    put: op({
      tag: 'Contratos', roles: ['Contratista'], resumen: 'Actualizar contrato en Borrador o Rechazado',
      params: [pathId()],
      body: cuerpo(objeto({
        telefono: texto('Teléfono: 10 dígitos, sin el indicativo +57 (se quitan espacios y guiones)', { maxLength: 30, example: '3001234567' }),
        dependencia: idMongo('Dependencia'),
        objeto_contractual: texto('Objeto contractual', { maxLength: 2000 }),
        numero_secop: texto('Número del contrato en SECOP II (CO1.PCCNTR.NNNN). Un número solo puede tener una solicitud: si ya la tiene otra responde 409', { example: 'CO1.PCCNTR.1234567' }),
        fecha_contrato: { type: 'string', format: 'date', description: 'Fecha en que se firmó el contrato' },
        fecha_inicio: { type: 'string', format: 'date' },
        fecha_fin: { type: 'string', format: 'date', description: 'No puede ser anterior a fecha_inicio' }
      }), false),
      respuestas: { 200: R.ok('Contrato actualizado'), 404: R[404], 409: R[409] }
    }),
    delete: op({
      tag: 'Contratos', roles: ['Contratista'], resumen: 'Cancelar contrato en Borrador',
      params: [pathId()],
      respuestas: { 200: R.ok('Contrato cancelado', ref('Mensaje')), 404: R[404], 409: R[409] }
    })
  },
  '/api/contratos/{id}/enviar': {
    put: op({
      tag: 'Contratos', roles: ['Contratista'], resumen: 'Enviar a revisión del supervisor',
      descripcion: 'Pasa el contrato a EnProceso y notifica al supervisor por correo. Requiere al menos un bien, el certificado de inventario en PDF adjunto, objeto contractual, número de SECOP y fecha del contrato, plazo vigente y horario de oficina. Si hay solicitudes duplicadas de antes con el mismo SECOP, solo se envía la más antigua (409).',
      params: [pathId()],
      respuestas: { 200: R.ok('Enviado'), 404: R[404], 409: R[409] }
    })
  },
  '/api/contratos/{id}/apoyo': {
    put: op({
      tag: 'Contratos', roles: ['Supervisor'], resumen: 'Pedir al apoyo de supervisión que atienda la revisión',
      descripcion: 'El coordinador asignado, si no puede firmar en ese momento, le pide a su apoyo de supervisión que revise la solicitud (EnProceso). Se le envía un correo con la nota y la solicitud queda marcada (atencion_apoyo) hasta que se apruebe, se devuelva o el coordinador la retome.',
      params: [pathId()],
      body: cuerpo(objeto({ nota: texto('Nota para el apoyo (opcional)', { maxLength: 300 }) })),
      respuestas: { 200: R.ok('Pedido al apoyo'), 400: R[400], 403: R[403], 404: R[404], 409: R[409] }
    }),
    delete: op({
      tag: 'Contratos', roles: ['Supervisor'], resumen: 'Retomar la solicitud pedida al apoyo',
      descripcion: 'Quita la marca y avisa al apoyo por correo de que ya no necesita atenderla.',
      params: [pathId()],
      respuestas: { 200: R.ok('Retomada'), 403: R[403], 404: R[404] }
    })
  },
  '/api/contratos/{id}/plazo': {
    put: op({
      tag: 'Contratos', roles: ['Supervisor', 'ResponsableArea', 'Administrador'], resumen: 'Ampliar el plazo (fecha de terminación)',
      descripcion: 'El supervisor del contrato, su apoyo de supervisión o el administrador amplían la fecha de terminación de una solicitud en trámite (EnProceso, Pendiente de Firmas o Pendiente de Firma del Contratista). La nueva fecha debe ser un día hábil, posterior a la actual, desde hoy y como máximo un mes después. Se avisa al contratista por correo.',
      params: [pathId()],
      body: cuerpo(objeto({
        fecha_fin: { type: 'string', format: 'date', example: '2027-01-15' },
        motivo: texto('Motivo de la ampliación (opcional; más de 500 caracteres responde 400)', { maxLength: 500 })
      }, ['fecha_fin'])),
      respuestas: { 200: R.ok('Plazo ampliado'), 400: R[400], 403: R[403], 404: R[404], 409: R[409] }
    })
  },
  '/api/contratos/{id}/formato': {
    put: op({
      tag: 'Contratos', roles: ['Contratista'], resumen: 'Datos del formato GCCON-F-088 (RF-15/RF-16)',
      descripcion: 'Solo el contratista dueño, con la solicitud en Borrador o Rechazado (otro estado: 409; otro usuario: 403). Solo se modifican la clasificación, la ciudad (municipio de Santander de la lista), la dirección u oficina donde se ejecutó el contrato (máx. 100 caracteres; vacía vuelve a «Centro Agroturístico y jurisdicción») y la causal: cualquier otro campo responde 400. El nombre y la identificación salen de la cuenta del contratista; la regional es Santander.',
      params: [pathId()],
      body: cuerpo(objeto({
        causal_terminacion: { type: 'string', enum: CAUSALES, nullable: true },
        clasificacion: { type: 'string', enum: ['Publica', 'Publica Clasificada', 'Publica Reservada'], nullable: true },
        ciudad: texto('Municipio de Santander (de la lista del formulario)', { maxLength: 100 }),
        direccion_oficina: texto('Dirección u oficina donde se ejecutó el contrato (vacía: valor por defecto)', { maxLength: 100, nullable: true })
      }), false),
      respuestas: { 200: R.ok('Datos guardados'), 400: R[400], 403: R[403], 404: R[404], 409: R[409] }
    })
  },
  '/api/contratos/{id}/firma-contratista': {
    put: op({
      tag: 'Contratos', roles: ['Contratista'], resumen: 'Firma final del contratista',
      descripcion: 'Disponible en el estado "Pendiente de Firma del Contratista"; al firmar, el trámite queda Finalizado y se envía el PDF por correo.',
      params: [pathId()],
      body: cuerpo(objeto({ firma_contratista: firmaPng }, ['firma_contratista'])),
      respuestas: { 200: R.ok('Firmado'), 404: R[404], 409: R[409] }
    })
  },
  '/api/contratos/{id}/adjunto': {
    post: op({
      tag: 'Contratos', roles: ['Contratista'], resumen: 'Subir el PDF adjunto (RF-06)',
      params: [pathId()],
      body: cuerpo(objeto({
        nombre: texto('Nombre del archivo', { maxLength: 255, example: 'inventario.pdf' }),
        archivo_base64: texto('Contenido del PDF en base64')
      }, ['archivo_base64'])),
      respuestas: { 200: R.ok('Adjunto guardado'), 404: R[404], 409: R[409] }
    }),
    get: op({
      tag: 'Contratos', resumen: 'Descargar el PDF adjunto',
      params: [pathId()],
      respuestas: { 200: { description: 'Archivo PDF', content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } } }, 403: R[403], 404: R[404] }
    }),
    delete: op({
      tag: 'Contratos', roles: ['Contratista'], resumen: 'Eliminar el PDF adjunto',
      params: [pathId()],
      respuestas: { 200: R.ok('Adjunto eliminado'), 404: R[404], 409: R[409] }
    })
  },
  '/api/contratos/{id}/pdf': {
    get: op({
      tag: 'Contratos', roles: ['Contratista', 'Supervisor', 'Administrador', 'ResponsableArea'], resumen: 'Descargar el paz y salvo en PDF (RF-010)',
      params: [pathId()],
      respuestas: { 200: { description: 'Archivo PDF', content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } } }, 404: R[404] }
    })
  },
  '/api/contratos/{id}/observaciones': {
    get: op({
      tag: 'Contratos', resumen: 'Observaciones y rechazos del trámite',
      params: [pathId()],
      respuestas: { 200: R.ok('Observaciones'), 403: R[403], 404: R[404] }
    })
  },
  '/api/contratos/{id}/bienes/{bienId}': {
    delete: op({
      tag: 'Contratos', roles: ['Contratista'], resumen: 'Eliminar un bien del inventario',
      params: [pathId(), pathId('bienId', 'Id del bien')],
      respuestas: { 200: R.ok('Bien eliminado'), 404: R[404], 409: R[409] }
    })
  },
  '/api/contratos/{id}/plantilla': {
    get: op({
      tag: 'Plantillas', resumen: 'Ver qué áreas deben firmar el contrato',
      params: [pathId(), query('tipo', 'Vista previa con otra plantilla (sin guardarla)', { type: 'string', enum: PLANTILLAS })],
      respuestas: { 200: R.ok('Plantilla del contrato'), 400: R[400], 403: R[403], 404: R[404] }
    }),
    put: op({
      tag: 'Plantillas', roles: ['Supervisor', 'Administrador', 'ResponsableArea'], resumen: 'Elegir las áreas que firman (en la revisión del supervisor)',
      descripcion: 'Las plantillas predefinidas (COMPLETA, SERVICIOS_PROFESIONALES, INSTRUCTORES) no se editan: se envía solo plantilla_tipo (con filas responde 400) y firman sus dependencias con sus responsables. Solo PERSONALIZADA acepta la lista de filas. Solo con la solicitud en revisión (EnProceso), antes de aprobarla; en Borrador, Rechazado, en firmas o finalizada responde 409. Al aprobar, las casillas se abren con esta plantilla. Las filas deben existir en el formato y sus dependencias y responsables deben ser ids válidos y existentes (si no, 400); las filas que el formato retiró se ignoran.',
      params: [pathId()],
      body: cuerpo(objeto({
        plantilla_tipo: { type: 'string', enum: PLANTILLAS },
        filas: { type: 'array', items: ref('FilaPlantilla'), description: 'Obligatorio con PERSONALIZADA' }
      })),
      respuestas: { 200: R.ok('Plantilla guardada'), 400: R[400], 404: R[404], 409: R[409] }
    })
  },

  // ===== Supervisión =====
  '/api/contratos/evaluar/{id}': {
    put: op({
      tag: 'Supervisión', roles: ['Supervisor', 'ResponsableArea'], resumen: 'Aprobar o devolver la solicitud (Flujo 3)',
      descripcion: 'El Responsable de Área solo puede hacerlo como apoyo de supervisión. Al aprobar (EnProceso) se requiere la firma y se abren las firmas de las áreas; al devolver (EnProceso o Pendiente de Firmas) se requieren observaciones, la solicitud vuelve a Borrador y solo la ve el contratista hasta que la reenvía.',
      params: [pathId()],
      body: cuerpo(objeto({
        aprobado: { type: 'boolean' },
        observaciones_supervisor: texto('Motivo de la devolución (obligatorio si aprobado = false; más de 1000 caracteres responde 400)', { maxLength: 1000 }),
        firma_supervisor: firmaPng
      }, ['aprobado'])),
      respuestas: { 200: R.ok('Solicitud evaluada'), 404: R[404], 409: R[409] }
    })
  },

  // ===== Firmas =====
  '/api/firmas/procesar': {
    post: op({
      tag: 'Firmas', roles: ['ResponsableArea', 'Supervisor'], resumen: 'Firmar o rechazar como área (Flujo 4)',
      descripcion: 'Cada firma se sella con un hash SHA-256 verificable. Al completarse todas, el trámite pasa a la firma del contratista.',
      body: cuerpo(objeto({
        contratoId: idMongo('Contrato'),
        accion: { type: 'string', enum: ['Aprobar', 'Rechazar'] },
        firma_base64: { ...firmaPng, description: 'Obligatoria al aprobar. ' + firmaPng.description },
        observacion_rechazo: texto('Obligatoria al rechazar'),
        bienes_faltantes: { type: 'array', maxItems: 200, items: { type: 'string', pattern: '^[a-f0-9]{24}$' }, description: 'Al rechazar: ids de los bienes de la solicitud que faltan por devolver (opcional)' },
        dependencia_id: idMongo('Área por la que firma (si el usuario responde por varias)')
      }, ['contratoId', 'accion'])),
      respuestas: { 200: R.ok('Firma registrada'), 404: R[404], 409: R[409] }
    })
  },
  '/api/firmas/adicional': {
    post: op({
      tag: 'Firmas', roles: ['ResponsableArea', 'Supervisor'], resumen: 'Agregar una firma opcional a una casilla ya firmada',
      descripcion: 'Otro responsable de la misma dependencia agrega su firma junto a la que completó la casilla. '
        + 'No cambia el avance del trámite. Solo mientras la solicitud espera firmas o la firma del contratista.',
      body: cuerpo(objeto({
        contratoId: idMongo('Contrato'),
        dependencia_id: idMongo('Dependencia de la casilla'),
        firma_base64: firmaPng
      }, ['contratoId', 'dependencia_id', 'firma_base64'])),
      respuestas: { 200: R.ok('Firma agregada'), 400: R[400], 403: R[403], 404: R[404], 409: R[409] }
    })
  },
  '/api/firmas/pendientes': {
    get: op({
      tag: 'Firmas', roles: ['ResponsableArea', 'Supervisor', 'Administrador'], resumen: 'Solicitudes pendientes de firma (RF-013)',
      respuestas: { 200: R.ok('Pendientes') }
    })
  },
  '/api/firmas/historial': {
    get: op({
      tag: 'Firmas', roles: ['ResponsableArea', 'Supervisor', 'Administrador'], resumen: 'Historial de firmas',
      respuestas: { 200: R.ok('Historial') }
    })
  },
  '/api/firmas/verificar/{hash}': {
    get: op({
      tag: 'Firmas', publica: true, resumen: 'Verificar la autenticidad de una firma',
      descripcion: 'Público: permite validar un PDF impreso con el código que trae cada firma.',
      params: [{ name: 'hash', in: 'path', required: true, schema: { type: 'string', pattern: '^[a-f0-9]{64}$' }, description: 'Hash de 64 caracteres hexadecimales' }],
      respuestas: { 200: R.ok('Firma válida'), 400: R[400], 404: { description: 'No corresponde a ninguna firma registrada' } }
    })
  },

  // ===== Dependencias =====
  '/api/dependencias': {
    get: op({
      tag: 'Dependencias', resumen: 'Listar dependencias',
      respuestas: { 200: R.ok('Dependencias', { type: 'array', items: ref('Dependencia') }) }
    }),
    post: op({
      tag: 'Dependencias', roles: ['Supervisor', 'Administrador'], resumen: 'Crear dependencia (RF-012)',
      body: cuerpo(objeto({
        nombre_dependencia: texto('Nombre', { example: 'Almacén' }),
        responsable_id: idMongo('Responsable de Área (opcional)'),
        responsable_ids: { type: 'array', items: idMongo('Responsable de Área'), description: 'Varios responsables (opcional)' }
      }, ['nombre_dependencia'])),
      respuestas: { 201: R.ok('Dependencia creada'), 409: { description: 'Ya existe una dependencia con ese nombre' } }
    })
  },
  '/api/dependencias/{id}': {
    put: op({
      tag: 'Dependencias', roles: ['Supervisor', 'Administrador'], resumen: 'Editar dependencia',
      params: [pathId()],
      body: cuerpo(objeto({ nombre_dependencia: texto('Nombre'), activo: { type: 'boolean' } }), false),
      respuestas: { 200: R.ok('Dependencia actualizada'), 404: R[404] }
    }),
    delete: op({
      tag: 'Dependencias', roles: ['Supervisor', 'Administrador'], resumen: 'Activar/desactivar dependencia (no la borra)',
      params: [pathId()],
      respuestas: { 200: R.ok('Estado cambiado'), 404: R[404] }
    })
  },
  '/api/dependencias/{id}/responsable': {
    post: op({
      tag: 'Dependencias', roles: ['Supervisor', 'Administrador'], resumen: 'Asignar un responsable de área',
      params: [pathId()],
      body: cuerpo(objeto({ responsable_id: idMongo('Responsable de Área') }, ['responsable_id'])),
      respuestas: { 200: R.ok('Responsable asignado'), 404: R[404] }
    })
  },
  '/api/dependencias/{id}/responsables': {
    put: op({
      tag: 'Dependencias', roles: ['Supervisor', 'Administrador'], resumen: 'Reemplazar la lista de responsables',
      params: [pathId()],
      body: cuerpo(objeto({ responsable_ids: { type: 'array', items: idMongo('Responsable de Área') } }, ['responsable_ids'])),
      respuestas: { 200: R.ok('Responsables actualizados'), 404: R[404] }
    })
  },

  // ===== Plantillas =====
  '/api/plantillas/filas': {
    get: op({
      tag: 'Plantillas', resumen: 'Filas del formato GCCON-F-088 y plantillas disponibles',
      respuestas: { 200: R.ok('Filas y plantillas') }
    })
  },
  '/api/plantillas/dependencias': {
    get: op({
      tag: 'Plantillas', resumen: 'Dependencias con sus responsables (para armar la plantilla)',
      respuestas: { 200: R.ok('Dependencias con responsables') }
    })
  },
  '/api/plantillas/predeterminada': {
    put: op({
      tag: 'Plantillas', roles: ['Supervisor', 'Administrador'], resumen: 'Plantilla predeterminada del usuario',
      body: cuerpo(objeto({ plantilla_tipo: { type: 'string', enum: PLANTILLAS } }, ['plantilla_tipo'])),
      respuestas: { 200: R.ok('Plantilla predeterminada guardada') }
    })
  },

  // ===== Formato =====
  '/api/formatos/vigente': {
    get: op({
      tag: 'Formato', publica: true, resumen: 'Versión vigente del formato (RF-004)',
      respuestas: { 200: R.ok('Formato vigente') }
    })
  },
  '/api/formatos/actualizar': {
    put: op({
      tag: 'Formato', roles: ['Administrador'], resumen: 'Publicar nueva versión del formato GCCON-F-088 (Flujo 6)',
      body: cuerpo(objeto({
        numero_version: { type: 'number', example: 2 },
        fecha_vigencia: { type: 'string', format: 'date' },
        texto_encabezado: texto('Texto del encabezado'),
        campos_obligatorios: { type: 'array', items: { type: 'string' } }
      }, ['numero_version'])),
      respuestas: { 200: R.ok('Formato actualizado') }
    })
  },

  // ===== Auditoría =====
  '/api/auditoria': {
    get: op({
      tag: 'Auditoría', roles: ['Administrador'], resumen: 'Trazabilidad de acciones (RNF-003)',
      params: [
        query('desde', 'Desde (día de Colombia)', { type: 'string', format: 'date' }),
        query('hasta', 'Hasta (día de Colombia)', { type: 'string', format: 'date' }),
        query('accion', 'Nombre de la acción', { type: 'string', example: 'ACTUALIZAR_PLANTILLA_CONTRATO' }),
        query('limite', 'Cantidad máxima de registros', { type: 'integer' })
      ],
      respuestas: { 200: R.ok('Registros de auditoría') }
    })
  }
};

schemas.NuevoContrato = objeto({
  telefono: texto('Teléfono: 10 dígitos, sin el indicativo +57 (se quitan espacios y guiones)', { maxLength: 30, example: '3001234567' }),
  dependencia: idMongo('Dependencia del contrato'),
  objeto_contractual: texto('Objeto contractual', { maxLength: 2000 }),
  numero_secop: texto('Número del contrato en SECOP II (CO1.PCCNTR.NNNN). Un número solo puede tener una solicitud: si ya la tiene otra responde 409', { example: 'CO1.PCCNTR.1234567' }),
  fecha_contrato: { type: 'string', format: 'date', description: 'Fecha en que se firmó el contrato' },
  fecha_inicio: { type: 'string', format: 'date' },
  fecha_fin: { type: 'string', format: 'date', description: 'No puede ser anterior a fecha_inicio' },
  vigencia: { type: 'integer', minimum: 2000, maximum: 2100 },
  bienes: { type: 'array', minItems: 1, maxItems: 200, items: ref('Bien') }
}, ['telefono', 'dependencia', 'bienes']);

const swaggerDocument = {
  openapi: '3.0.3',
  info: {
    title: 'API Paz y Salvo Contractual SENA (GCCON-F-088)',
    version: '1.1.0',
    description:
      'Gestión de paz y salvo contractual: autenticación, cadena jerárquica de usuarios, registro contractual con inventario, ' +
      'validación del supervisor, ronda de firmas con SHA-256, PDF, recuperación de contraseña y auditoría.\n\n' +
      '**Cómo probar:** ejecute `POST /api/auth/login`, copie el `token` de la respuesta, pulse **Authorize** y péguelo. ' +
      'Las respuestas nunca incluyen contraseñas ni tokens de recuperación.'
  },
  // Relativo: funciona en local y en el despliegue sin cambiar nada
  servers: [{ url: '/', description: 'Este servidor' }],
  tags: [
    { name: 'Auth' }, { name: 'Usuarios' }, { name: 'Contratos' }, { name: 'Supervisión' }, { name: 'Firmas' },
    { name: 'Plantillas' }, { name: 'Dependencias' }, { name: 'Formato' }, { name: 'Auditoría' }
  ],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas
  },
  paths
};

module.exports = { swaggerUi, swaggerDocument };
