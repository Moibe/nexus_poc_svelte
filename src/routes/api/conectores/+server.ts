/**
 * BFF: dar de alta un conector (2026-12-04; ver `$lib/conectores/conectores`). El tenant lo fija el servidor desde la sesión y se reenvía el JWT
 * de la persona: nexus_back decide si administra (también lo decide antes `guardia-de-rutas`). La credencial viaja una sola vez, de aquí al
 * back; la respuesta no la trae y lleva `Cache-Control: no-store`.
 */

import { json, type RequestHandler } from '@sveltejs/kit';

import { reenviarANexus } from '$lib/server/expediente';
import { tenantDe } from '$lib/server/nexus';

export const POST: RequestHandler = async ({ cookies, request, locals }) => {
	const datos = await request.json().catch(() => null);
	if (!datos || typeof datos !== 'object') return json({ mensaje: 'Faltan los datos del conector.' }, { status: 400 });
	const { nombre, descripcion, urlBase, spec, operaciones, auth } = datos as Record<string, unknown>;
	return reenviarANexus(cookies, 'POST', '/conectores/', { tenant: tenantDe(locals), nombre, descripcion, urlBase, spec, operaciones, auth });
};
