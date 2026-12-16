/**
 * BFF: qué operaciones de un conector puede usar la Búsqueda (NEX-659, 2026-12-16). GET: cada una, si se puede usar y qué datos trae; PUT: elegir cuáles.
 * Solo quien administra (`guardia-de-rutas`, y nexus_back otra vez).
 */

import { json, type RequestHandler } from '@sveltejs/kit';

import { reenviarANexus } from '$lib/server/expediente';
import { TIMEOUT_MS, mensajeDeError, tenantDe, urlNexus } from '$lib/server/nexus';
import { cabecerasConSesion } from '$lib/server/sesion';

const ruta = (id: string | undefined) => `/conectores/${encodeURIComponent(id ?? '')}/busqueda`;

export const GET: RequestHandler = async ({ cookies, locals, params }) => {
	let respuesta: Response;
	try {
		respuesta = await fetch(urlNexus(`${ruta(params.id)}?tenant=${encodeURIComponent(tenantDe(locals))}`), {
			headers: cabecerasConSesion(cookies),
			signal: AbortSignal.timeout(TIMEOUT_MS)
		});
	} catch {
		return json({ mensaje: 'No se pudo contactar a nexus_back.' }, { status: 504 });
	}
	const cuerpo = await respuesta.json().catch(() => null);
	if (!respuesta.ok) return json({ mensaje: mensajeDeError(cuerpo, respuesta.status) }, { status: respuesta.status });
	return json(cuerpo, { headers: { 'Cache-Control': 'no-store' } });
};

export const PUT: RequestHandler = async ({ cookies, request, locals, params }) => {
	const datos = await request.json().catch(() => null);
	const operaciones = Array.isArray(datos?.operaciones) ? datos.operaciones.filter((x: unknown) => typeof x === 'string') : null;
	if (!operaciones) return json({ mensaje: 'Faltan las operaciones.' }, { status: 400 });
	return reenviarANexus(cookies, 'PUT', ruta(params.id), { tenant: tenantDe(locals), operaciones });
};
