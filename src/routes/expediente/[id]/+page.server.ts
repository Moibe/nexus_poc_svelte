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
 *
 * NEX-678, 2026-12-24: cada documento trae su veredicto (`verificacionAlCargar`), y `verificando` dice cuáles se están verificando en este momento.
 */

import { error, isRedirect } from '@sveltejs/kit';

import type { ProcesoOfrecido } from '$lib/ejecuciones/ejecuciones';
import { COOKIE_VISTA_DOCUMENTOS, vistaDeDocumentos, type DocumentoDescartado, type DuplicadoDeTipo, type ExpedienteConDocumentos } from '$lib/expedientes/expedientes';
import { leerHistorialDeExpediente, leerProcesosOfrecidos } from '$lib/server/ejecuciones';
import { leerDeNexus, listaDe } from '$lib/server/expediente';
import { tenantDe } from '$lib/server/nexus';
import { verificandoEn } from '$lib/server/verificacion';
import { puedeDecidir, puedeOrganizar } from '$lib/usuarios/permisos';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, locals, params, url }) => {
	const tenant = encodeURIComponent(tenantDe(locals));
	const organiza = puedeOrganizar(locals.usuario);
	// Las tres lecturas van juntas (no dependen una de otra) y con `Promise.all`: si el expediente no existe y esa lectura falla, las otras no quedan colgadas
	// con un rechazo que nadie atiende.
	/**
	 * Los tipos documentales ACTIVOS con su procesador (HU 4 de HITL, entrega 2): con ellos quien organiza elige otro tipo para un documento con
	 * clasificación dudosa. Solo a quien organiza; si la lectura falla, ninguno (el detalle ofrece igual los tipos cercanos).
	 */
	async function tiposActivos(): Promise<{ id: string; nombre: string }[]> {
		if (!organiza) return [];
		try {
			const tipos = listaDe<{ id: string; datos?: { estado?: string; nombre?: string; procesadorId?: string } }>(
				await leerDeNexus(`/tipos-documentales/?tenant=${tenant}`, { cookies, url }, 'No se pudo leer.'),
				'tipos'
			);
			return tipos
				.filter((t) => t.datos?.estado === 'activo' && t.datos.procesadorId && t.datos.nombre?.trim())
				.map((t) => ({ id: t.id, nombre: t.datos!.nombre!.trim() }))
				.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
		} catch (err) {
			if (isRedirect(err)) throw err;
			return [];
		}
	}
	// Qué se está verificando se pregunta ANTES de leer el expediente: si una termina entre las dos, la página la cree en curso, pregunta por ella y se pone al día;
	// al revés, el documento saldría «Sin verificar» hasta la siguiente recarga.
	const verificando = verificandoEn(tenantDe(locals), params.id, organiza ? (locals.usuario?.guid ?? null) : null);
	const [cuerpo, ofrecidos, leido, tipos] = await Promise.all([
		leerDeNexus(
			`/expedientes/${encodeURIComponent(params.id)}?tenant=${tenant}`,
			{ cookies, url },
			'No se pudo cargar el expediente.',
			'Ese expediente no existe.'
		),
		organiza ? leerProcesosOfrecidos(tenant, { cookies, url }) : Promise.resolve({ procesos: [] as ProcesoOfrecido[], fallo: false }),
		leerHistorialDeExpediente(tenant, params.id, { cookies, url }),
		tiposActivos()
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
		// HU 7 de HITL: decidir el resultado final de una ejecución (Administrador, Supervisor y Analista).
		puedeDecidir: puedeDecidir(locals.usuario),
		tiposActivos: tipos,
		procesos: ofrecidos.procesos,
		procesosFallo: ofrecidos.fallo,
		historial: leido.historial,
		historialFallo: leido.fallo,
		// Lista o mosaico de los documentos (2026-12-08): se lee aquí, así la página llega pintada en la que se eligió, sin destello de la otra.
		vistaDocumentos: vistaDeDocumentos(cookies.get(COOKIE_VISTA_DOCUMENTOS)),
		verificando
	};
};
