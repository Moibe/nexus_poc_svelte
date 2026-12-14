/**
 * BFF: «Está bien» a un campo que pide revisión (HU 3 de HITL, NEX-620) → `POST /expedientes/documentos/{id}/datos/confirmaciones` de nexus_back. El
 * valor no cambia y no cuenta como corrección: queda quién y cuándo, y el campo deja de pedir revisión. Devuelve el campo como queda.
 *
 * El `tenant` lo fija el servidor desde la sesión (`tenantDe`), nunca el navegador (HU11), y se reenvía el JWT de la persona: nexus_back exige que su rol pueda
 * organizar (403 para quien solo consulta; la guardia de rutas ya lo corta antes). Del cuerpo solo pasa `ruta`.
 */

import { json, type RequestHandler } from '@sveltejs/kit';

import { reenviarANexus } from '$lib/server/expediente';
import { tenantDe } from '$lib/server/nexus';

const MAX_RUTA = 300;

export const POST: RequestHandler = async ({ params, cookies, locals, request }) => {
	const cuerpo = (await request.json().catch(() => null)) as { ruta?: unknown } | null;
	const ruta = typeof cuerpo?.ruta === 'string' ? cuerpo.ruta : '';
	if (!ruta || ruta.length > MAX_RUTA) return json({ mensaje: 'Falta el campo que está bien.' }, { status: 400 });
	return reenviarANexus(cookies, 'POST', `/expedientes/documentos/${encodeURIComponent(params.id ?? '')}/datos/confirmaciones`, {
		tenant: tenantDe(locals),
		ruta
	});
};
