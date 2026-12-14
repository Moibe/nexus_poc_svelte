/**
 * BFF: elegir cuál documento de un TIPO DOCUMENTAL REPETIDO se usa (HU 4 de HITL, NEX-621) → `POST /expedientes/{id}/tipos-repetidos/eleccion` de nexus_back.
 * Los demás de su mismo tipo quedan descartados a favor de ese, con quién y cuándo. Del navegador solo se lee `documento`; el `tenant` sale de la sesión
 * (HU11). Si ya no hay otro de su tipo, nexus_back contesta 409 `sin_repetidos` y se reenvía con su código.
 */

import { json, type RequestHandler } from '@sveltejs/kit';

import { reenviarANexus } from '$lib/server/expediente';
import { tenantDe } from '$lib/server/nexus';

export const POST: RequestHandler = async ({ params, cookies, locals, request }) => {
	const entrada = await request.json().catch(() => null);
	const documento = typeof entrada?.documento === 'string' ? entrada.documento : '';
	if (!documento) return json({ mensaje: 'Falta el documento que se usa.' }, { status: 400 });
	return reenviarANexus(cookies, 'POST', `/expedientes/${encodeURIComponent(params.id ?? '')}/tipos-repetidos/eleccion`, { tenant: tenantDe(locals), documento });
};
