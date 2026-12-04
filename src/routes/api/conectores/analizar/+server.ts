/**
 * BFF: analizar una especificación OpenAPI sin guardar nada (pegada en `spec` o desde una `url`, que el servidor descarga detrás de su guarda
 * contra SSRF). Devuelve las operaciones de lectura con sus parámetros y la URL base que declara.
 */

import { json, type RequestHandler } from '@sveltejs/kit';

import { reenviarANexus } from '$lib/server/expediente';
import { tenantDe } from '$lib/server/nexus';

export const POST: RequestHandler = async ({ cookies, request, locals }) => {
	const datos = await request.json().catch(() => null);
	const spec = typeof datos?.spec === 'string' ? datos.spec : null;
	const url = typeof datos?.url === 'string' ? datos.url : null;
	if (!spec?.trim() && !url?.trim()) return json({ mensaje: 'Pega la especificación o escribe su dirección.' }, { status: 400 });
	return reenviarANexus(cookies, 'POST', '/conectores/analizar', { tenant: tenantDe(locals), spec, url });
};
