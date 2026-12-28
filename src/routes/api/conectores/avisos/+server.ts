/**
 * BFF: los conectores cuya credencial está por vencer o ya venció (NEX-679, 2026-12-24). Lo pide el aviso de la barra (`AvisoDeCredenciales`), solo para
 * quien administra (`guardia-de-rutas`, y nexus_back otra vez). Trae el nombre del conector y la fecha; de la credencial, nada.
 */

import { json, type RequestHandler } from '@sveltejs/kit';

import { TIMEOUT_MS, mensajeDeError, tenantDe, urlNexus } from '$lib/server/nexus';
import { cabecerasConSesion } from '$lib/server/sesion';

export const GET: RequestHandler = async ({ cookies, locals }) => {
	let respuesta: Response;
	try {
		respuesta = await fetch(urlNexus(`/conectores/avisos?tenant=${encodeURIComponent(tenantDe(locals))}`), {
			headers: cabecerasConSesion(cookies),
			signal: AbortSignal.timeout(TIMEOUT_MS)
		});
	} catch {
		return json({ mensaje: 'No se pudo contactar a nexus_back.' }, { status: 504 });
	}
	const cuerpo = await respuesta.json().catch(() => null);
	if (!respuesta.ok) return json({ mensaje: mensajeDeError(cuerpo, respuesta.status) }, { status: respuesta.status });
	return json({ porVencer: Array.isArray(cuerpo?.porVencer) ? cuerpo.porVencer : [] }, { headers: { 'Cache-Control': 'no-store' } });
};
