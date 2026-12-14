/**
 * Expediente · UN expediente de MI organización, con sus documentos. Lo pide el servidor, que es quien tiene el JWT en la cookie.
 *
 * Un expediente de otra organización contesta 404 igual que uno que no existe (HU11): el navegador no puede distinguir «no es tuyo»
 * de «no hay tal». Todos los roles pueden VERLO.
 *
 * Moibe, 2026-11-05: se quitaron los expedientes virtuales, así que la respuesta ya no trae `expedientesVirtuales` y aquí tampoco se leen los
 * tipos de expediente virtual. En su lugar el back marca los DUPLICADOS del expediente entero: cada documento trae `duplicado` y el detalle
 * trae `duplicados`, los tipos documentales de los que hay DOS O MÁS documentos (un proceso que use uno de esos tipos no se ejecuta sobre el
 * expediente mientras haya más de uno). Un servidor anterior no manda `duplicados` y se toma como ninguno.
 *
 * Moibe, 2026-11-06: se quitaron los grupos de expedientes («en aras de la simplicidad»), así que aquí tampoco se leen los grupos de la
 * organización ni el expediente trae el suyo.
 *
 * Moibe, 2026-11-06: «Ejecuciones ahora existirá dentro del Expediente»: desde el expediente se ejecuta un proceso, así que además se leen los procesos
 * activos de la organización (`procesos`, y `procesosFallo` si no se pudieron leer). Solo ejecuta quien organiza: a los demás roles ni se les leen.
 *
 * Moibe, 2026-11-07: «quita ejecuciones de la sección aparte». La pantalla de Ejecuciones desapareció y su historial se mudó aquí: el de ESTE expediente
 * (`historial`, y `historialFallo` si no se pudo leer). Lo ven todos los roles que ven el expediente, no solo quien organiza.
 */

import { error } from '@sveltejs/kit';

import type { ProcesoOfrecido } from '$lib/ejecuciones/ejecuciones';
import { COOKIE_VISTA_DOCUMENTOS, vistaDeDocumentos, type DocumentoDescartado, type DuplicadoDeTipo, type ExpedienteConDocumentos } from '$lib/expedientes/expedientes';
import { leerHistorialDeExpediente, leerProcesosOfrecidos } from '$lib/server/ejecuciones';
import { leerDeNexus, listaDe } from '$lib/server/expediente';
import { tenantDe } from '$lib/server/nexus';
import { puedeOrganizar } from '$lib/usuarios/permisos';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, locals, params, url }) => {
	const tenant = encodeURIComponent(tenantDe(locals));
	const organiza = puedeOrganizar(locals.usuario);
	// Las tres lecturas van juntas (no dependen una de otra) y con `Promise.all`: si el expediente no existe y esa lectura falla, las otras no quedan colgadas
	// con un rechazo que nadie atiende.
	const [cuerpo, ofrecidos, leido] = await Promise.all([
		leerDeNexus(
			`/expedientes/${encodeURIComponent(params.id)}?tenant=${tenant}`,
			{ cookies, url },
			'No se pudo cargar el expediente.',
			'Ese expediente no existe.'
		),
		organiza ? leerProcesosOfrecidos(tenant, { cookies, url }) : Promise.resolve({ procesos: [] as ProcesoOfrecido[], fallo: false }),
		leerHistorialDeExpediente(tenant, params.id, { cookies, url })
	]);
	if (typeof cuerpo?.id !== 'string') error(502, 'La respuesta del servidor no es válida.');
	return {
		expediente: {
			...cuerpo,
			documentos: listaDe(cuerpo, 'documentos'),
			duplicados: listaDe<DuplicadoDeTipo>(cuerpo, 'duplicados'),
			// Los descartados (HU 4 de HITL, NEX-621): fuera de la lista y de las cuentas, con quién y cuándo; se pueden devolver. Un servidor anterior no los manda.
			descartados: listaDe<DocumentoDescartado>(cuerpo, 'descartados')
		} as unknown as ExpedienteConDocumentos,
		puedeOrganizar: organiza,
		procesos: ofrecidos.procesos,
		procesosFallo: ofrecidos.fallo,
		historial: leido.historial,
		historialFallo: leido.fallo,
		// Lista o mosaico de los documentos (2026-12-08): se lee aquí, así la página llega pintada en la que se eligió, sin destello de la otra.
		vistaDocumentos: vistaDeDocumentos(cookies.get(COOKIE_VISTA_DOCUMENTOS))
	};
};
