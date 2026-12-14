/**
 * BFF: DEVOLVER al expediente un documento descartado (HU 4 de HITL, NEX-621) → `POST /expedientes/{id}/documentos/{doc}/devolucion` de nexus_back. Vuelve a
 * contar en el expediente y su descarte queda cerrado con quién y cuándo. El cuerpo del navegador no se lee; el `tenant` sale de la sesión (HU11).
 */

import type { RequestHandler } from '@sveltejs/kit';

import { reenviarANexus } from '$lib/server/expediente';
import { tenantDe } from '$lib/server/nexus';

export const POST: RequestHandler = async ({ params, cookies, locals }) =>
	reenviarANexus(
		cookies,
		'POST',
		`/expedientes/${encodeURIComponent(params.id ?? '')}/documentos/${encodeURIComponent(params.documentoId ?? '')}/devolucion`,
		{ tenant: tenantDe(locals) }
	);
