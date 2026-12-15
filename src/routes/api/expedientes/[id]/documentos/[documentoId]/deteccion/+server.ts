/**
 * BFF: DETECTAR los campos de un documento sin tipo (HU 4 de HITL, NEX-621, entrega 3) → `POST /expedientes/{id}/documentos/{doc}/deteccion` de
 * nexus_back. Gemini lee los pares campo: valor; cuesta y tarda, así que espera lo que una subida (`TIMEOUT_MS`). El `tenant` sale de la sesión (HU11).
 */

import type { RequestHandler } from '@sveltejs/kit';

import { reenviarANexus } from '$lib/server/expediente';
import { TIMEOUT_MS, tenantDe } from '$lib/server/nexus';

export const POST: RequestHandler = async ({ params, cookies, locals }) =>
	reenviarANexus(
		cookies,
		'POST',
		`/expedientes/${encodeURIComponent(params.id ?? '')}/documentos/${encodeURIComponent(params.documentoId ?? '')}/deteccion`,
		{ tenant: tenantDe(locals) },
		TIMEOUT_MS
	);
