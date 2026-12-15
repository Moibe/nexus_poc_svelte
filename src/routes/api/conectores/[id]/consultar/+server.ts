/**
 * BFF: una consulta de «Consultar API» desde el LIENZO del motor de reglas, con los valores de ejemplo (2026-12-04). La ejecución no pasa por aquí: el
 * BFF de ejecuciones llama a nexus_back directo. Devuelve `{ok, estatus, json, error}` si se le pudo preguntar a la API.
 */
import { json, type RequestHandler } from '@sveltejs/kit';

import { consultarConector } from '$lib/server/conectores';
import { tenantDe } from '$lib/server/nexus';

export const POST: RequestHandler = async ({ cookies, request, locals, params }) => {
	const datos = await request.json().catch(() => null);
	const operacionId = typeof datos?.operacion === 'string' ? datos.operacion : '';
	const crudos = datos?.parametros && typeof datos.parametros === 'object' && !Array.isArray(datos.parametros) ? datos.parametros : {};
	const parametros = Object.fromEntries(Object.entries(crudos as Record<string, unknown>).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
	if (!operacionId) return json({ mensaje: 'Falta la operación.' }, { status: 400 });
	const r = await consultarConector(cookies, tenantDe(locals), { conectorId: params.id ?? '', operacionId, parametros });
	if (!r.ok) return json({ mensaje: r.mensaje }, { status: r.status });
	return json(r.respuesta, { headers: { 'Cache-Control': 'no-store' } });
};
