/**
 * BFF: SEPARAR un PDF por páginas (HU 4 de HITL, NEX-621, entrega 3) → `POST /expedientes/{id}/documentos/{doc}/separacion` de nexus_back. Cada parte
 * se clasifica y se extrae como una subida, así que espera el doble de una subida (`TIMEOUT_MS`). Del navegador solo se lee `paginas` («1-2, 3-5»);
 * el `tenant` sale de la sesión (HU11). Cada parte cuyo tipo se verifica al cargar empieza su verificación (NEX-678).
 */

import { json, type RequestHandler } from '@sveltejs/kit';

import { reenviarANexus } from '$lib/server/expediente';
import { TIMEOUT_MS, tenantDe } from '$lib/server/nexus';
import { verificarTrasResponder } from '$lib/server/verificacion';

export const POST: RequestHandler = async ({ params, cookies, locals, request }) => {
	const entrada = await request.json().catch(() => null);
	const paginas = typeof entrada?.paginas === 'string' ? entrada.paginas.slice(0, 500) : '';
	if (!paginas.trim()) return json({ mensaje: 'Escribe las páginas de cada documento, por ejemplo «1-2, 3-5».' }, { status: 400 });
	const tenant = tenantDe(locals);
	const respuesta = await reenviarANexus(
		cookies,
		'POST',
		`/expedientes/${encodeURIComponent(params.id ?? '')}/documentos/${encodeURIComponent(params.documentoId ?? '')}/separacion`,
		{ tenant, paginas },
		TIMEOUT_MS * 2
	);
	return verificarTrasResponder(respuesta, cookies, tenant, params.id ?? '');
};
