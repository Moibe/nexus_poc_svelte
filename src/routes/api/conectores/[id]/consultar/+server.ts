/**
 * BFF: una consulta de «Consultar API» desde el LIENZO del motor de reglas, con los valores de ejemplo (2026-12-04). La ejecución no pasa por aquí: el
 * BFF de ejecuciones llama a nexus_back directo. Devuelve `{ok, estatus, json, error}` si la API contestó; si no contestó o no se le pudo llamar, 502 con por qué
 * en `mensaje`, que el lienzo enseña en el nodo con «Reintentar».
 */
import { json, type RequestHandler } from '@sveltejs/kit';

import { respuestaInservible } from '$lib/reglas/reglas';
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
	if (r.respuesta.estatus === null) return json({ mensaje: respuestaInservible(r.respuesta)?.motivo ?? 'La API no respondió.' }, { status: 502 });
	return json(r.respuesta, { headers: { 'Cache-Control': 'no-store' } });
};
