/**
 * BFF: VOLVER A PROCESAR un documento del expediente (HU 4 de HITL, NEX-621) → `POST /expedientes/{id}/documentos/{doc}/reproceso` de nexus_back. Usa el
 * archivo guardado: si el documento ya tiene tipo documental vuelve a extraer con él; si no, primero lo clasifica. Cuesta lo mismo que subirlo (Document AI)
 * y tarda lo mismo, así que espera lo que espera una subida (`TIMEOUT_MS`), no lo de una escritura corta. El `tenant` sale de la sesión (HU11).
 */

import type { RequestHandler } from '@sveltejs/kit';

import { reenviarANexus } from '$lib/server/expediente';
import { TIMEOUT_MS, tenantDe } from '$lib/server/nexus';

export const POST: RequestHandler = async ({ params, cookies, locals }) =>
	reenviarANexus(
		cookies,
		'POST',
		`/expedientes/${encodeURIComponent(params.id ?? '')}/documentos/${encodeURIComponent(params.documentoId ?? '')}/reproceso`,
		{ tenant: tenantDe(locals) },
		TIMEOUT_MS
	);
