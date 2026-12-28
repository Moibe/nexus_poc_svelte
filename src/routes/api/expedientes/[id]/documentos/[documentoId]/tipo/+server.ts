/**
 * BFF: CONFIRMAR el tipo documental de un documento del expediente, o ELEGIR OTRO (HU 4 de HITL, NEX-621, entrega 2) →
 * `POST /expedientes/{id}/documentos/{doc}/tipo` de nexus_back. Con el tipo que ya tiene, solo lo confirma; con otro, nexus_back vuelve a extraer el archivo
 * con ese tipo (Document AI), así que espera lo que una subida (`TIMEOUT_MS`). Del navegador solo se lee `tipo`; el `tenant` sale de la sesión (HU11). Si el tipo
 * con que se quedó se verifica al cargar, la verificación empieza aquí (NEX-678).
 */

import { json, type RequestHandler } from '@sveltejs/kit';

import { reenviarANexus } from '$lib/server/expediente';
import { TIMEOUT_MS, tenantDe } from '$lib/server/nexus';
import { verificarTrasResponder } from '$lib/server/verificacion';

export const POST: RequestHandler = async ({ params, cookies, locals, request }) => {
	const entrada = await request.json().catch(() => null);
	const tipo = typeof entrada?.tipo === 'string' ? entrada.tipo : '';
	if (!tipo) return json({ mensaje: 'Falta el tipo documental.' }, { status: 400 });
	const tenant = tenantDe(locals);
	const respuesta = await reenviarANexus(
		cookies,
		'POST',
		`/expedientes/${encodeURIComponent(params.id ?? '')}/documentos/${encodeURIComponent(params.documentoId ?? '')}/tipo`,
		{ tenant, tipo },
		TIMEOUT_MS
	);
	return verificarTrasResponder(respuesta, cookies, tenant, params.id ?? '', params.documentoId);
};
