/**
 * Módulo de configuración · el mosaico de secciones (2026-10-25).
 *
 * Solo dice si quien entra ADMINISTRA, para enseñar las secciones o explicar por qué no hay nada que tocar. Casi no pide datos (solo cuántas respuestas de la búsqueda esperan
 * revisión, para el contador de su sección): cada sección pide lo suyo cuando se entra en ella.
 *
 * El engrane solo se le muestra a quien administra (`puedeConfigurar` en `TopBar.svelte`, NEX-472), pero la dirección se puede
 * escribir a mano: aquí se decide otra vez, y las pantallas de cada sección vuelven a decidir por su cuenta.
 */

import { isRedirect } from '@sveltejs/kit';

import { leerDeNexus, listaDe } from '$lib/server/expediente';
import { tenantDe } from '$lib/server/nexus';
import { puedeAdministrar } from '$lib/usuarios/permisos';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, cookies, url }) => {
	const administra = puedeAdministrar(locals.usuario);
	// «Ejemplos de búsqueda» (2026-11-30, antes un enlace en /busqueda): son de una ORGANIZACIÓN, así que el administrador de plataforma, en
	// su espacio, no tiene esa sección. El contador es lo único que se pide aquí; si falla, la sección sale sin él.
	const conEjemplos = administra && Boolean(locals.usuario?.tenantGuid);
	let porRevisar = 0;
	if (conEjemplos) {
		try {
			const r = await leerDeNexus(`/busqueda/por-revisar?tenant=${encodeURIComponent(tenantDe(locals))}`, { cookies, url }, 'No se pudo leer.');
			porRevisar = listaDe<unknown>(r, 'preguntas').length;
		} catch (err) {
			if (isRedirect(err)) throw err;
		}
	}
	return { puedeAdministrar: administra, conEjemplos, porRevisar };
};
