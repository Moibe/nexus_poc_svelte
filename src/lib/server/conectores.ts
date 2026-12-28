/**
 * La llamada a `POST /conectores/<id>/consultar` de nexus_back («Consultar API» del motor de reglas, 2026-12-04), compartida por el BFF del lienzo
 * (`/api/conectores/<id>/consultar`, con los valores de ejemplo) y el de ejecuciones (`/api/ejecuciones`, con los reales). nexus_back llama a la API
 * del tercero con la credencial guardada (que nunca pasa por aquí) y devuelve la respuesta ya interpretada.
 *
 * Que la API no conteste, o que no se le pueda llamar porque la credencial del conector venció o le falta un parámetro, también es una respuesta (`estatus: null`
 * con su `error`): el proceso que la usa termina en «faltan datos» y dice por qué (NEX-678, 679 y 680; hasta el 2026-12-24 volvía como un fallo y la ejecución no se
 * guardaba).
 */
import type { Cookies } from '@sveltejs/kit';

import type { PedidoDeConsulta, RespuestaDeConsulta } from '$lib/reglas/reglas';
import { mensajeDeError, urlNexus } from '$lib/server/nexus';
import { cabecerasConSesion } from '$lib/server/sesion';

/** nexus_back espera 15 s por petición, y con OAuth2 una consulta puede costar hasta cinco (el token de dos formas, la API, otro token y la API). */
export const ESPERA_MS = 80_000;

/** `ok`: nexus_back hizo la consulta (o dice por qué la API no contestó: ver `respuestaInservible`). Si no, no se le pudo pedir: el conector ya no existe, el tope, la red. */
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
	if (!cuerpo || typeof cuerpo !== 'object') return { ok: false, status: 502, mensaje: 'la respuesta del servidor no se entiende.' };
	const estatus = typeof cuerpo.estatus === 'number' ? cuerpo.estatus : null;
	return {
		ok: true,
		respuesta: {
			ok: cuerpo.ok === true,
			estatus,
			json: cuerpo.json ?? null,
			error: typeof cuerpo.error === 'string' ? cuerpo.error : null,
			...(cuerpo.credencialVencida === true ? { credencialVencida: true } : {}),
			// Sin dirección no se llegó a llamar: lo que no servía era un valor (NEX-680).
			...(estatus === null && cuerpo.url === null ? { sinLlamar: true } : {}),
			...(cuerpo.metodo === 'GET' || cuerpo.metodo === 'POST' ? { metodo: cuerpo.metodo } : {}),
			...(typeof cuerpo.ruta === 'string' ? { ruta: cuerpo.ruta } : {}),
			// El texto solo cuando no era JSON: es lo que el historial enseña como respuesta recibida.
			...((cuerpo.json ?? null) === null && typeof cuerpo.cuerpo === 'string' && cuerpo.cuerpo ? { cuerpo: cuerpo.cuerpo } : {})
		}
	};
}
