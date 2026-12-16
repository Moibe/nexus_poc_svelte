/**
 * La llamada a `POST /conectores/<id>/consultar` de nexus_back («Consultar API» del motor de reglas, 2026-12-04), compartida por el BFF del lienzo
 * (`/api/conectores/<id>/consultar`, con los valores de ejemplo) y el de ejecuciones (`/api/ejecuciones`, con los reales). nexus_back llama a la API
 * del tercero con la credencial guardada (que nunca pasa por aquí) y devuelve la respuesta ya interpretada.
 */
import type { Cookies } from '@sveltejs/kit';

import type { PedidoDeConsulta, RespuestaDeConsulta } from '$lib/reglas/reglas';
import { mensajeDeError, urlNexus } from '$lib/server/nexus';
import { cabecerasConSesion } from '$lib/server/sesion';

/** nexus_back espera 15 s por petición, y con OAuth2 una consulta puede costar hasta cinco (el token de dos formas, la API, otro token y la API). */
export const ESPERA_MS = 80_000;

/** `ok`: la API contestó (aunque sea con un error suyo: eso es un dato). Si no: no se le pudo preguntar (el conector ya no existe, el tope, la red). */
export type Consultado = { ok: true; respuesta: RespuestaDeConsulta } | { ok: false; status: number; mensaje: string };

export async function consultarConector(cookies: Cookies, tenant: string, pedido: Pick<PedidoDeConsulta, 'conectorId' | 'operacionId' | 'parametros'>): Promise<Consultado> {
	let r: Response;
	try {
		r = await fetch(urlNexus(`/conectores/${encodeURIComponent(pedido.conectorId)}/consultar`), {
			method: 'POST',
			headers: cabecerasConSesion(cookies, { 'Content-Type': 'application/json' }),
			body: JSON.stringify({ tenant, operacion: pedido.operacionId, parametros: pedido.parametros }),
			signal: AbortSignal.timeout(ESPERA_MS)
		});
	} catch {
		return { ok: false, status: 504, mensaje: 'el servidor no respondió.' };
	}
	const cuerpo = await r.json().catch(() => null);
	if (!r.ok) return { ok: false, status: r.status, mensaje: mensajeDeError(cuerpo, r.status) };
	const estatus = typeof cuerpo?.estatus === 'number' ? cuerpo.estatus : null;
	// Sin estatus no se habló con la API (la guarda la rechazó, no respondió): no es un dato, es que no se pudo preguntar.
	if (estatus === null) return { ok: false, status: 502, mensaje: typeof cuerpo?.error === 'string' ? cuerpo.error : 'la API no respondió.' };
	return {
		ok: true,
		respuesta: { ok: cuerpo?.ok === true, estatus, json: cuerpo?.json ?? null, error: typeof cuerpo?.error === 'string' ? cuerpo.error : null }
	};
}
