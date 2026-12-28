/**
 * BFF: dar de alta un conector (2026-12-04; ver `$lib/conectores/conectores`). El tenant lo fija el servidor desde la sesión y se reenvía el JWT
 * de la persona: nexus_back decide si administra (también lo decide antes `guardia-de-rutas`). La credencial viaja una sola vez, de aquí al
 * back; la respuesta no la trae y lleva `Cache-Control: no-store`.
 *
 * `postAutorizadas` (NEX-680, 2026-12-24): las operaciones POST que quien administra autorizó como operaciones de consulta. Sin estar ahí, nexus_back
 * no deja exponer una POST.
 */

import { json, type RequestHandler } from '@sveltejs/kit';

import { reenviarANexus } from '$lib/server/expediente';
import { mensajeDeError, tenantDe, urlNexus } from '$lib/server/nexus';
import { cabecerasConSesion } from '$lib/server/sesion';

/** La lista (sin especificaciones ni credenciales): la pide el lienzo del motor de reglas para sus nodos «Consultar API» (2026-12-04). */
export const GET: RequestHandler = async ({ cookies, locals }) => {
	let r: Response;
	try {
		r = await fetch(urlNexus(`/conectores/?tenant=${encodeURIComponent(tenantDe(locals))}`), { headers: cabecerasConSesion(cookies), signal: AbortSignal.timeout(30_000) });
	} catch {
		return json({ mensaje: 'No se pudo contactar a nexus_back.' }, { status: 504 });
	}
	const cuerpo = await r.json().catch(() => null);
	if (!r.ok) return json({ mensaje: mensajeDeError(cuerpo, r.status) }, { status: r.status });
	return json({ conectores: Array.isArray(cuerpo?.conectores) ? cuerpo.conectores : [] }, { headers: { 'Cache-Control': 'no-store' } });
};

export const POST: RequestHandler = async ({ cookies, request, locals }) => {
	const datos = await request.json().catch(() => null);
	if (!datos || typeof datos !== 'object') return json({ mensaje: 'Faltan los datos del conector.' }, { status: 400 });
	const { nombre, descripcion, urlBase, spec, operaciones, auth, postAutorizadas } = datos as Record<string, unknown>;
	return reenviarANexus(cookies, 'POST', '/conectores/', { tenant: tenantDe(locals), nombre, descripcion, urlBase, spec, operaciones, auth, postAutorizadas });
};
