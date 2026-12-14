/**
 * BFF: decidir el resultado final de una ejecución, o cuestionarlo (HU 7 de HITL, NEX-624, 2026-12-14). `{caso, justificacion}` → nexus_back
 * `POST /ejecuciones/{id}/decision`, que exige el rol (Administrador, Supervisor o Analista: `roles.PUEDEN_DECIDIR`), valida que el caso sea una salida
 * del proceso que no pida decisión ni sea el original, y guarda UNA decisión por ejecución (409 `ya_decidida` la segunda vez). El tenant lo fija el
 * servidor desde la sesión. Devuelve la ejecución ya con su `decision`.
 */

import { json } from '@sveltejs/kit';

import { codigoDe } from '$lib/server/expediente';
import { mensajeDeError, tenantDe, urlNexus } from '$lib/server/nexus';
import { cabecerasConSesion } from '$lib/server/sesion';
import type { RequestHandler } from './$types';

const ESPERA_MS = 30_000;

export const POST: RequestHandler = async ({ cookies, locals, params, request }) => {
	const entrada = (await request.json().catch(() => null)) as { caso?: unknown; justificacion?: unknown } | null;
	if (!entrada || typeof entrada.caso !== 'string' || typeof entrada.justificacion !== 'string') {
		return json({ mensaje: 'Elige un resultado y escribe por qué.' }, { status: 400 });
	}
	let respuesta: Response;
	try {
		respuesta = await fetch(urlNexus(`/ejecuciones/${encodeURIComponent(params.id)}/decision`), {
			method: 'POST',
			headers: cabecerasConSesion(cookies, { 'Content-Type': 'application/json' }),
			body: JSON.stringify({ tenant: tenantDe(locals), caso: entrada.caso, justificacion: entrada.justificacion }),
			signal: AbortSignal.timeout(ESPERA_MS)
		});
	} catch {
		return json({ mensaje: 'No se pudo contactar a nexus_back.' }, { status: 504 });
	}
	const cuerpo = await respuesta.json().catch(() => null);
	if (!respuesta.ok) return json({ mensaje: mensajeDeError(cuerpo, respuesta.status), codigo: codigoDe(cuerpo) }, { status: respuesta.status });
	return json(cuerpo, { headers: { 'Cache-Control': 'no-store' } });
};
