/**
 * BFF: probar una operación de un conector. El servidor la llama con los parámetros dados y la credencial guardada, y contesta 200 aunque la API
 * haya fallado (`ok`, `estatus` y `error` lo dicen).
 */

import { json, type RequestHandler } from '@sveltejs/kit';

import { ESPERA_MS } from '$lib/server/conectores';
import { reenviarANexus } from '$lib/server/expediente';
import { tenantDe } from '$lib/server/nexus';

export const POST: RequestHandler = async ({ cookies, request, locals, params }) => {
	const datos = await request.json().catch(() => null);
	const operacion = typeof datos?.operacion === 'string' ? datos.operacion : '';
	if (!operacion) return json({ mensaje: 'Elige la operación que quieres probar.' }, { status: 400 });
	const parametros = datos?.parametros && typeof datos.parametros === 'object' && !Array.isArray(datos.parametros) ? datos.parametros : {};
	return reenviarANexus(cookies, 'POST', `/conectores/${encodeURIComponent(params.id ?? '')}/probar`, { tenant: tenantDe(locals), operacion, parametros }, ESPERA_MS);
};
