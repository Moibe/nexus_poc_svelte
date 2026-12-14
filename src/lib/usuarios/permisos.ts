/**
 * Lo que cada rol puede ADMINISTRAR (NEX-472, 2026-10-22).
 *
 * Administrar es configurar lo que un tercero usa de NexusDoc y lo que define cómo se procesa: API Keys, webhooks, el motor de
 * reglas y la biblioteca de tipos documentales. Es el espejo de `roles.PUEDEN_ADMINISTRAR` de nexus_back, que es quien MANDA: el
 * servidor responde 403 `sin_permiso` a cualquier otro rol aunque este archivo diga otra cosa. Aquí solo se decide qué se
 * le OFRECE a la persona, para no enseñarle una puerta cerrada (mismo criterio que la pestaña «Usuarios»).
 *
 * Propuesta de producto, pendiente de confirmar con César: Administrador y Supervisor, y el administrador de plataforma.
 * Si cambia, cambia en los dos lados.
 *
 * El rol sale del JWT, que dura 15 minutos: a quien acaban de ascender, el menú le aparece al renovarse la sesión.
 */
import type { Usuario } from '$lib/server/sesion';

const ROLES_QUE_ADMINISTRAN = new Set(['ADMIN', 'SUPERVISOR']);

export function puedeAdministrar(usuario: Pick<Usuario, 'esAdminPlataforma' | 'rol'> | null | undefined): boolean {
	if (!usuario) return false;
	return usuario.esAdminPlataforma || (usuario.rol !== null && ROLES_QUE_ADMINISTRAN.has(usuario.rol));
}

/**
 * Quién puede USAR el producto (2026-10-30): trabajar el centro operativo documental y consultar los expedientes. Es TODO el que pertenece
 * a una organización con algún rol (Administrador, Supervisor, Analista, Operador, Compliance Officer, Auditor o Viewer) y el administrador
 * de plataforma: nexus_back deja LEER y operar el pipeline a cualquiera de ellos (`aislamiento.exigir`). Lo único que se le quita a un rol de
 * consulta es lo que MUEVE el trabajo (`puedeOrganizar`) y lo que se configura (`puedeAdministrar`).
 */
export function puedeUsar(usuario: Pick<Usuario, 'esAdminPlataforma' | 'rol'> | null | undefined): boolean {
	if (!usuario) return false;
	return usuario.esAdminPlataforma || usuario.rol !== null;
}

/**
 * Las opciones del engrane de la barra, y a quién se le OFRECE cada una (2026-10-30). Antes el engrane entero era de quien administra;
 * ahora lo ve cualquiera que use el producto, y cada opción aparece solo a quien le toca. Es la ÚNICA tabla de esta decisión: la barra
 * filtra con ella, y la sección «Roles» de Nexus Monitor la muestra tal cual (si cambia aquí, cambia allá).
 *
 *   modulo-de-uso            → todos los roles (`puedeUsar`)
 *   las demás                → quien administra (`puedeAdministrar`: Administrador, Supervisor y administrador de plataforma)
 *
 * «Conectores» tiene pantalla desde el 2026-12-04 (`/conectores`) y es de quien administra, igual que en nexus_back. «Auditoría y trazabilidad»
 * todavía no: queda con quien administra hasta que se defina quién más la usa (el diseño habla de Auditor y Compliance Officer).
 *
 * «Motor de reglas» ya no es una opción del engrane (2026-11-03): se entra por «Módulo de configuración › Procesos», que solo ve quien administra.
 */
export type OpcionDelEngrane =
	| 'modulo-de-uso'
	| 'modulo-de-configuracion'
	| 'conectores'
	| 'auditoria-y-trazabilidad'
	| 'api-key'
	| 'webhooks';

export function puedeVerOpcionDelEngrane(
	usuario: Pick<Usuario, 'esAdminPlataforma' | 'rol'> | null | undefined,
	opcion: OpcionDelEngrane
): boolean {
	return opcion === 'modulo-de-uso' ? puedeUsar(usuario) : puedeAdministrar(usuario);
}

/**
 * Lo que cada rol puede ORGANIZAR (2026-10-24): crear un expediente y, cuando haya pantalla para ello, meter o sacar documentos de él.
 * Espejo de `roles.PUEDEN_ORGANIZAR` de nexus_back, que es quien MANDA (responde 403 `sin_permiso` a los demás): Administrador,
 * Supervisor, Analista y Operador, que son quienes trabajan la bandeja, y el administrador de plataforma. Compliance, Auditor y Viewer
 * consultan y no mueven el trabajo de otro: ven los expedientes sin el botón de crear. Propuesta de producto pendiente de confirmar
 * con César; si cambia, cambia en los dos lados.
 */
const ROLES_QUE_ORGANIZAN = new Set(['ADMIN', 'SUPERVISOR', 'ANALISTA', 'OPERADOR']);

export function puedeOrganizar(usuario: Pick<Usuario, 'esAdminPlataforma' | 'rol'> | null | undefined): boolean {
	if (!usuario) return false;
	return usuario.esAdminPlataforma || (usuario.rol !== null && ROLES_QUE_ORGANIZAN.has(usuario.rol));
}

/**
 * Quién puede DECIDIR el resultado final de una ejecución (HU 7 de HITL, NEX-624, 2026-12-14): elegirlo cuando el proceso terminó en una salida que
 * «Requiere decisión humana», o cuestionar uno que no la pedía. Espejo de `roles.PUEDEN_DECIDIR` de nexus_back, que es quien MANDA: Administrador,
 * Supervisor y Analista (el catálogo dice que «resuelve casos estándar»), y el administrador de plataforma. Los demás ven la decisión, no deciden.
 * Decisión mía, por confirmar con Moibe; si cambia, cambia en los tres lados (back, front y la tabla de Roles del Monitor).
 */
const ROLES_QUE_DECIDEN = new Set(['ADMIN', 'SUPERVISOR', 'ANALISTA']);

export function puedeDecidir(usuario: Pick<Usuario, 'esAdminPlataforma' | 'rol'> | null | undefined): boolean {
	if (!usuario) return false;
	return usuario.esAdminPlataforma || (usuario.rol !== null && ROLES_QUE_DECIDEN.has(usuario.rol));
}
