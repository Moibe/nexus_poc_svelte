/**
 * La VERIFICACIÓN de un documento al cargarlo (NEX-678): «al terminar la extracción el archivo se envía a la API sin ninguna acción mía». Si su tipo documental tiene
 * puesto un proceso («Verificación al cargar»), al terminar de extraerlo se corre ese proceso sobre él y su resultado es el VEREDICTO del documento.
 *
 * Se corre aquí y no en nexus_back porque aquí vive el motor de reglas, y en el servidor y no en el navegador para que no dependa de que la ventana siga abierta. La
 * subida (el reproceso, el reemplazo, el cambio de tipo, la separación) contesta en cuanto el documento está extraído y la verificación sigue por su cuenta: una API
 * lenta no detiene lo que se está subiendo. Quien está mirando la espera con `/api/expedientes/<id>/documentos/<doc>/verificacion`.
 *
 * Lo que está en curso vive en la memoria del proceso, como los topes de `frecuencia.ts` (el front es un solo proceso). El veredicto no: ese se guarda en el historial
 * de ejecuciones. Si el front se reinicia a media verificación, esa se pierde y el documento queda «Sin verificar», con su botón para pedirla.
 */
import type { Cookies } from '@sveltejs/kit';

import { ejecutarProceso, type SalidaDeEjecucion } from '$lib/server/ejecutarProceso';

/** Cuánto se recuerda una verificación que ya terminó: lo que tarda en preguntar por ella quien la estaba esperando. */
const RECUERDO_MS = 120_000;

type Verificacion = { tenant: string; expedienteId: string; documentoId: string; promesa: Promise<SalidaDeEjecucion>; terminadaEn: number | null };

/** Las que están en curso y las que acaban de terminar. */
const verificaciones = new Map<string, Verificacion>();
const llaveDe = (tenant: string, expedienteId: string, documentoId: string) => JSON.stringify([tenant, expedienteId, documentoId]);

function olvidarViejas(): void {
	const limite = Date.now() - RECUERDO_MS;
	for (const [llave, v] of verificaciones) if (v.terminadaEn !== null && v.terminadaEn < limite) verificaciones.delete(llave);
}

/** Empieza una verificación (después de la que ese documento tenga en curso, si tiene) y la anota. Nunca rechaza: lo que falle es una salida con su mensaje. */
function empezar(cookies: Cookies, tenant: string, expedienteId: string, documentoId: string): Promise<SalidaDeEjecucion> {
	olvidarViejas();
	const llave = llaveDe(tenant, expedienteId, documentoId);
	const anterior = verificaciones.get(llave);
	const promesa = (async (): Promise<SalidaDeEjecucion> => {
		try {
			if (anterior) await anterior.promesa;
			return await ejecutarProceso(cookies, tenant, { expedienteId, documentoId });
		} catch (e) {
			console.error('No se pudo verificar el documento', e);
			return { ok: false, status: 500, mensaje: 'No se pudo verificar el documento. Intenta de nuevo.' };
		}
	})();
	const esta: Verificacion = { tenant, expedienteId, documentoId, promesa, terminadaEn: null };
	verificaciones.set(llave, esta);
	void promesa.then((salida) => {
		esta.terminadaEn = Date.now();
		if (!salida.ok) console.warn(`La verificación de ${documentoId} no se guardó (${salida.status}${salida.codigo ? `, ${salida.codigo}` : ''}).`);
	});
	return promesa;
}

type Extraido = { documento?: { id?: unknown } | null; verificacionAlCargar?: { procesoId?: unknown } | null } | null | undefined;

/**
 * Lo que sigue a una extracción: empieza la verificación de cada documento que la pida, según lo que contestó nexus_back (`verificacionAlCargar`: su tipo tiene un
 * proceso puesto y se le extrajo algo). No se espera. `documentoId` es el de la ruta, para las respuestas que no lo traen (volver a procesar, cambiar el tipo).
 */
export function verificarTrasExtraer(cookies: Cookies, tenant: string, expedienteId: string, cuerpo: unknown, documentoId?: string): void {
	const partes = (cuerpo as { partes?: unknown } | null)?.partes;
	for (const extraido of (Array.isArray(partes) ? partes : [cuerpo]) as Extraido[]) {
		const id = typeof extraido?.documento?.id === 'string' ? extraido.documento.id : documentoId;
		if (id && typeof extraido?.verificacionAlCargar?.procesoId === 'string') void empezar(cookies, tenant, expedienteId, id);
	}
}

/** Lo mismo cuando lo que hay a la mano es la respuesta que se le va a dar al navegador (`reenviarANexus`): se lee una copia y se devuelve tal cual. */
export async function verificarTrasResponder(respuesta: Response, cookies: Cookies, tenant: string, expedienteId: string, documentoId?: string): Promise<Response> {
	if (respuesta.ok) verificarTrasExtraer(cookies, tenant, expedienteId, await respuesta.clone().json().catch(() => null), documentoId);
	return respuesta;
}

/** Alguien la pidió («Verificar», «Reintentar», «Volver a verificar»): se une a la que ya está en curso o empieza una. */
export function verificarAhora(cookies: Cookies, tenant: string, expedienteId: string, documentoId: string): Promise<SalidaDeEjecucion> {
	const actual = verificaciones.get(llaveDe(tenant, expedienteId, documentoId));
	return actual && actual.terminadaEn === null ? actual.promesa : empezar(cookies, tenant, expedienteId, documentoId);
}

/** La verificación en curso de ese documento, o la que acaba de terminar; `null` si no hay. */
export function verificacionDe(tenant: string, expedienteId: string, documentoId: string): Promise<SalidaDeEjecucion> | null {
	olvidarViejas();
	return verificaciones.get(llaveDe(tenant, expedienteId, documentoId))?.promesa ?? null;
}

/** Los documentos de ese expediente que se están verificando ahora. */
export function verificandoEn(tenant: string, expedienteId: string): string[] {
	olvidarViejas();
	return [...verificaciones.values()].filter((v) => v.terminadaEn === null && v.tenant === tenant && v.expedienteId === expedienteId).map((v) => v.documentoId);
}
