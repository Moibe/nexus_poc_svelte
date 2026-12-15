/**
 * Conectores (2026-12-04) · la lista de las APIs de terceros de la organización. Se entra por el engrane (Conectores), que solo ve quien
 * administra; pero la dirección se puede escribir a mano, así que aquí se decide otra vez y, a quien no administra, no se le pide nada al back.
 *
 * Si el back no contesta, la página lo dice en su lugar (no la pantalla de error entera): se puede reintentar recargando.
 */

import { isHttpError, isRedirect, redirect } from '@sveltejs/kit';

import type { Conector } from '$lib/conectores/conectores';
import { conectoresOcultos } from '$lib/server/ambiente';
import { leerDeNexus, listaDe } from '$lib/server/expediente';
import { tenantDe } from '$lib/server/nexus';
import { puedeAdministrar } from '$lib/usuarios/permisos';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, cookies, url }) => {
	// El ambiente esconde Conectores (`OCULTAR_CONECTORES=1`, 2026-12-14): la dirección escrita a mano lleva al inicio.
	if (conectoresOcultos()) redirect(303, '/');
	if (!puedeAdministrar(locals.usuario)) return { puedeAdministrar: false, conectores: [] as Conector[], cifradoDisponible: false, fallo: '' };
	try {
		const r = await leerDeNexus(`/conectores/?tenant=${encodeURIComponent(tenantDe(locals))}`, { cookies, url }, 'No se pudieron leer los conectores.');
		return { puedeAdministrar: true, conectores: listaDe<Conector>(r, 'conectores'), cifradoDisponible: r?.cifradoDisponible !== false, fallo: '' };
	} catch (err) {
		if (isRedirect(err)) throw err;
		const fallo = isHttpError(err) ? err.body.message : 'No se pudieron leer los conectores.';
		return { puedeAdministrar: true, conectores: [] as Conector[], cifradoDisponible: true, fallo };
	}
};
