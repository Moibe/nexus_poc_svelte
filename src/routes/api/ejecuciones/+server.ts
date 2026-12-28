/**
 * BFF: ejecutar un proceso sobre un expediente (POST) y pedir más renglones del historial (GET) (2026-11-03, Moibe: «adelante, házlo»).
 *
 * POST es donde se EJECUTA, y se ejecuta AQUÍ, en el servidor del front, no en el navegador ni en nexus_back: el navegador solo dice QUÉ
 * (`expedienteId` y `procesoId`), el resultado no lo puede inventar nadie. Los pasos (preparar los datos reales, consultar las APIs, medir los «Parecido a», correr
 * la misma lógica del lienzo y guardar en el historial) están en `$lib/server/ejecutarProceso`, que también usa la verificación de un documento al cargarlo
 * (NEX-678). Con duplicados, o una regla incompleta, NO se corre: no hay con qué decidir, y eso no se guarda (409 con su `codigo` y, con duplicados, cuáles); si el
 * proceso cambió mientras tanto, 409 `proceso_cambio` y hay que volver a ejecutar. Que una API no contestara, o que la credencial de su conector venciera, sí se
 * guarda: la ejecución termina en «faltan datos» y dice por qué (NEX-679).
 *
 * `documentoId` es solo para «Ejecutar de nuevo» en el detalle de una verificación: vuelve a verificar ESE documento con ese proceso.
 *
 * Desde el 2026-11-05 (Moibe: quitar los expedientes virtuales) se ejecuta sobre el EXPEDIENTE completo: ya no viaja `virtualId`, ni a `preparar` ni al
 * historial, y un proceso corre sobre cualquier expediente de la organización (ya no hay `no_corre_aqui`). Si un navegador con la pantalla vieja todavía
 * manda `virtualId`, se ignora.
 *
 * El tenant lo fija el servidor desde la sesión (`tenantDe`), nunca el navegador, y se reenvía el JWT de la persona para que nexus_back lo compruebe
 * (HU11). Quién puede ejecutar lo decide el back (`roles.PUEDEN_ORGANIZAR`): a los demás roles responde 403 `sin_permiso` y aquí se reenvía tal cual.
 *
 * El historial de un expediente se lee en el `load` de `/expediente/[id]` (que ya corre en el servidor); el GET de aquí solo trae las páginas siguientes («Ver más»).
 *
 * HU 6 de HITL (NEX-623): el detalle que se guarda lleva `sinRevisar`, los documentos que pedían revisión al ejecutarse, con la MISMA regla que cuenta
 * «Con dudas · N». El aviso de «Ejecutar de todos modos» es de la pantalla; aquí no se pide.
 */

import { json, type RequestHandler } from '@sveltejs/kit';

import { ejecutarProceso } from '$lib/server/ejecutarProceso';
import { mensajeDeError, tenantDe, urlNexus } from '$lib/server/nexus';
import { cabecerasConSesion } from '$lib/server/sesion';

const ESPERA_MS = 60_000;

export const POST: RequestHandler = async ({ cookies, request, locals }) => {
	const datos = await request.json().catch(() => null);
	const { expedienteId, procesoId, documentoId } = (datos ?? {}) as Record<string, unknown>;
	if (typeof expedienteId !== 'string' || !expedienteId || typeof procesoId !== 'string' || !procesoId) {
		return json({ mensaje: 'Elige el expediente y el proceso que quieres ejecutar.' }, { status: 400 });
	}
	const salida = await ejecutarProceso(cookies, tenantDe(locals), { expedienteId, procesoId, documentoId: typeof documentoId === 'string' && documentoId ? documentoId : undefined });
	if (!salida.ok) {
		const { status, mensaje, codigo, duplicados } = salida;
		return json({ mensaje, codigo, ...(duplicados ? { duplicados } : {}) }, { status });
	}
	return json(salida.ejecucion, { status: 201, headers: { 'Cache-Control': 'no-store' } });
};

/**
 * El historial: más renglones (`?expediente=<id>&antes=<id de la última que ya se vio>&limite=`). Desde el 2026-11-07 el historial se ve DENTRO de cada expediente
 * (Moibe: «quita ejecuciones de la sección aparte»), así que lo único que se pide es el de un expediente. Lo demás que traiga la dirección se descarta (también
 * los filtros de la pantalla vieja: fecha, proceso, estado y persona; nexus_back los sigue entendiendo, pero ya nadie los manda), y el tenant es el de la sesión.
 */
export const GET: RequestHandler = async ({ cookies, locals, url }) => {
	const consulta = new URLSearchParams({ tenant: tenantDe(locals) });
	for (const clave of ['expediente', 'limite', 'antes']) {
		const valor = url.searchParams.get(clave);
		if (valor) consulta.set(clave, valor);
	}
	let respuesta: Response;
	try {
		respuesta = await fetch(urlNexus(`/ejecuciones/?${consulta}`), { headers: cabecerasConSesion(cookies), signal: AbortSignal.timeout(ESPERA_MS) });
	} catch {
		return json({ mensaje: 'No se pudo contactar a nexus_back.' }, { status: 504 });
	}
	const cuerpo = await respuesta.json().catch(() => null);
	if (!respuesta.ok) return json({ mensaje: mensajeDeError(cuerpo, respuesta.status) }, { status: respuesta.status });
	return json(cuerpo, { headers: { 'Cache-Control': 'no-store' } });
};
