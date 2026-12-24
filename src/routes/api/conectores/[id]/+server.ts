/**
 * BFF: un conector — leerlo con su especificación (GET, para editarlo), editarlo (PUT: lo que no se manda se conserva; sin `auth.secreto`, la
 * credencial también, mientras `urlBase` no cambie de servidor) y borrarlo (DELETE). `postAutorizadas`: las POST que se autorizan en esta edición
 * como operaciones de consulta (NEX-680); las que el conector ya exponía no hace falta repetirlas.
 */

import { json, type RequestHandler } from '@sveltejs/kit';

import { reenviarANexus } from '$lib/server/expediente';
import { TIMEOUT_MS, mensajeDeError, tenantDe, urlNexus } from '$lib/server/nexus';
import { cabecerasConSesion } from '$lib/server/sesion';

const ruta = (id: string, tenant: string) => `/conectores/${encodeURIComponent(id)}?tenant=${encodeURIComponent(tenant)}`;

export const GET: RequestHandler = async ({ cookies, locals, params }) => {
	let respuesta: Response;
	try {
		respuesta = await fetch(urlNexus(ruta(params.id ?? '', tenantDe(locals))), { headers: cabecerasConSesion(cookies), signal: AbortSignal.timeout(TIMEOUT_MS) });
	} catch {
		return json({ mensaje: 'No se pudo contactar a nexus_back.' }, { status: 504 });
	}
	const cuerpo = await respuesta.json().catch(() => null);
	if (!respuesta.ok) return json({ mensaje: mensajeDeError(cuerpo, respuesta.status) }, { status: respuesta.status });
	return json(cuerpo, { headers: { 'Cache-Control': 'no-store' } });
};

export const PUT: RequestHandler = async ({ cookies, request, locals, params }) => {
	const datos = await request.json().catch(() => null);
	if (!datos || typeof datos !== 'object') return json({ mensaje: 'Faltan los cambios.' }, { status: 400 });
	const cambios: Record<string, unknown> = { tenant: tenantDe(locals) };
	for (const campo of ['nombre', 'descripcion', 'urlBase', 'spec', 'operaciones', 'auth', 'postAutorizadas']) {
		if (campo in datos) cambios[campo] = (datos as Record<string, unknown>)[campo];
	}
	return reenviarANexus(cookies, 'PUT', `/conectores/${encodeURIComponent(params.id ?? '')}`, cambios);
};

export const DELETE: RequestHandler = ({ cookies, locals, params }) => reenviarANexus(cookies, 'DELETE', ruta(params.id ?? '', tenantDe(locals)));
