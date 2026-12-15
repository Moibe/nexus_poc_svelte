/**
 * BFF: ACEPTAR COMO GENÉRICO lo detectado en un documento sin tipo (HU 4 de HITL, NEX-621, entrega 3) →
 * `POST /expedientes/{id}/documentos/{doc}/generico` de nexus_back. El documento queda «Revisado · Genérico». El `tenant` sale de la sesión (HU11).
 */

import type { RequestHandler } from '@sveltejs/kit';

import { reenviarANexus } from '$lib/server/expediente';
import { tenantDe } from '$lib/server/nexus';

export const POST: RequestHandler = async ({ params, cookies, locals }) =>
	reenviarANexus(
		cookies,
		'POST',
		`/expedientes/${encodeURIComponent(params.id ?? '')}/documentos/${encodeURIComponent(params.documentoId ?? '')}/generico`,
		{ tenant: tenantDe(locals) }
	);
