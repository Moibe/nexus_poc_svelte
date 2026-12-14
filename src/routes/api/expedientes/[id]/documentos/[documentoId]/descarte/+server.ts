/**
 * BFF: DESCARTAR un documento del expediente (HU 4 de HITL, NEX-621) → `POST /expedientes/{id}/documentos/{doc}/descarte` de nexus_back. Sale del expediente
 * y queda «Descartado», con quién, cuándo y el motivo si se da; el archivo no se borra y se puede devolver.
 *
 * Del navegador solo se lee `motivo` (opcional). El `tenant` lo fija el servidor desde la sesión (`tenantDe`), nunca el navegador (HU11), y se reenvía el JWT:
 * nexus_back exige que el rol pueda organizar (la guardia de rutas ya lo corta antes).
 */

import type { RequestHandler } from '@sveltejs/kit';

import { reenviarANexus } from '$lib/server/expediente';
import { tenantDe } from '$lib/server/nexus';

export const POST: RequestHandler = async ({ params, cookies, locals, request }) => {
	const entrada = await request.json().catch(() => null);
	const motivo = typeof entrada?.motivo === 'string' && entrada.motivo.trim() ? entrada.motivo : undefined;
	return reenviarANexus(
		cookies,
		'POST',
		`/expedientes/${encodeURIComponent(params.id ?? '')}/documentos/${encodeURIComponent(params.documentoId ?? '')}/descarte`,
		{ tenant: tenantDe(locals), ...(motivo ? { motivo } : {}) }
	);
};
