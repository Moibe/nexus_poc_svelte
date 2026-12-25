/**
 * La VERIFICACIÓN de un documento al cargarlo (NEX-678): «al terminar la extracción el archivo se envía a la API sin ninguna acción mía». Si su tipo documental tiene
 * puesto un proceso («Verificación al cargar»), al terminar de extraerlo se corre ese proceso sobre él y su resultado es el VEREDICTO del documento. Uno que ya
 * venía procesado se verifica al entrar al expediente («Agregar a expediente», desde Archivos procesados).
 *
 * Se corre aquí y no en nexus_back porque aquí vive el motor de reglas, y en el servidor y no en el navegador para que no dependa de que la ventana siga abierta. La
 * subida (el reproceso, el reemplazo, el cambio de tipo, la separación) contesta en cuanto el documento está extraído y la verificación sigue por su cuenta: una API
 * lenta no detiene lo que se está subiendo. Quien está mirando la espera con `/api/expedientes/<id>/documentos/<doc>/verificacion`.
 *
 * Van por turnos, unas cuantas a la vez por organización: agregar 50 documentos de golpe no le suelta 50 llamadas juntas a la API del tercero.
 *
 * Corre con la sesión de quien cargó el documento (la ejecución queda a su nombre), y esa sesión puede vencer a la mitad. Entonces no se guarda nada y la verificación
 * se queda A MEDIAS: se retoma con la sesión nueva de esa misma persona en cuanto la vuelve a esperar, desde la ventana de subir si sigue abierta o al abrir el
 * expediente.
 *
 * Lo que está en curso vive en la memoria del proceso, como los topes de `frecuencia.ts` (el front es un solo proceso). El veredicto no: ese se guarda en el historial
 * de ejecuciones. Si el front se reinicia a media verificación, esa se pierde y el documento queda «Sin verificar», con su botón para pedirla.
 */
import type { Cookies } from '@sveltejs/kit';

import { ejecutarProceso, type SalidaDeEjecucion } from '$lib/server/ejecutarProceso';
import { personaDe } from '$lib/server/sesion';

/** Cuánto se recuerda una verificación que ya terminó: lo que tarda en preguntar por ella quien la estaba esperando. */
const RECUERDO_MS = 120_000;
/** Y una que se quedó a medias: lo que se le espera a su persona. */
const RECUERDO_A_MEDIAS_MS = 24 * 3600_000;

type Verificacion = {
	tenant: string;
	expedienteId: string;
	documentoId: string;
	/** De quién es la sesión con que corre (su guid). */
	persona: string | null;
	promesa: Promise<SalidaDeEjecucion>;
	terminadaEn: number | null;
	/** Terminó sin guardar nada porque esa sesión venció. */
	aMedias: boolean;
};

/** nexus_back dijo que la sesión con que corría ya no vale. */
const vencioLaSesion = (salida: SalidaDeEjecucion) => !salida.ok && salida.status === 401;

/** Cuántas verificaciones de una misma organización corren a la vez; las demás esperan su turno, en el orden en que llegaron. */
const A_LA_VEZ = 4;
const turnos = new Map<string, { corriendo: number; esperando: (() => void)[] }>();

async function enSuTurno<T>(tenant: string, tarea: () => Promise<T>): Promise<T> {
	const t = turnos.get(tenant) ?? { corriendo: 0, esperando: [] };
	turnos.set(tenant, t);
	// Quien termina le pasa su lugar al siguiente: por eso `corriendo` solo sube aquí y solo baja cuando ya nadie espera.
	if (t.corriendo >= A_LA_VEZ) await new Promise<void>((pasar) => t.esperando.push(pasar));
	else t.corriendo++;
	try {
		return await tarea();
	} finally {
		const siguiente = t.esperando.shift();
		if (siguiente) siguiente();
		else if (--t.corriendo === 0) turnos.delete(tenant);
	}
}

/** Las que están en curso (o esperando su turno) y las que acaban de terminar. */
const verificaciones = new Map<string, Verificacion>();
const llaveDe = (tenant: string, expedienteId: string, documentoId: string) => JSON.stringify([tenant, expedienteId, documentoId]);

function olvidarViejas(): void {
	const ahora = Date.now();
	for (const [llave, v] of verificaciones) if (v.terminadaEn !== null && ahora - v.terminadaEn > (v.aMedias ? RECUERDO_A_MEDIAS_MS : RECUERDO_MS)) verificaciones.delete(llave);
}

/** Empieza una verificación (después de la que ese documento tenga en curso, si tiene) y la anota. Nunca rechaza: lo que falle es una salida con su mensaje. */
function empezar(cookies: Cookies, tenant: string, expedienteId: string, documentoId: string): Promise<SalidaDeEjecucion> {
	olvidarViejas();
	const llave = llaveDe(tenant, expedienteId, documentoId);
	const anterior = verificaciones.get(llave);
	const promesa = (async (): Promise<SalidaDeEjecucion> => {
		try {
			if (anterior) await anterior.promesa;
			return await enSuTurno(tenant, () => ejecutarProceso(cookies, tenant, { expedienteId, documentoId }));
		} catch (e) {
			console.error('No se pudo verificar el documento', e);
			return { ok: false, status: 500, mensaje: 'No se pudo verificar el documento. Intenta de nuevo.' };
		}
	})();
	const esta: Verificacion = { tenant, expedienteId, documentoId, persona: personaDe(cookies), promesa, terminadaEn: null, aMedias: false };
	verificaciones.set(llave, esta);
	void promesa.then((salida) => {
		esta.terminadaEn = Date.now();
		esta.aMedias = vencioLaSesion(salida);
		if (!salida.ok) console.warn(`La verificación de ${documentoId} no se guardó (${salida.status}${salida.codigo ? `, ${salida.codigo}` : ''}).`);
	});
	return promesa;
}

type Extraido = { documento?: { id?: unknown } | null; verificacionAlCargar?: { procesoId?: unknown } | null } | null | undefined;

/**
 * Lo que sigue a una extracción: empieza la verificación de cada documento que la pida, según lo que contestó nexus_back (`verificacionAlCargar`: su tipo tiene un
 * proceso puesto y se le extrajo algo). No se espera. `documentoId` es el de la ruta, para las respuestas que no lo traen (volver a procesar, cambiar el tipo,
 * agregar al expediente uno ya procesado).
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

/**
 * Espera la verificación de ese documento: la que está en curso o la que acaba de terminar; `null` si no hay ninguna. La que se quedó a medias se retoma aquí con la
 * sesión de quien espera, si es la misma persona; si es otra que tiene abierto el expediente, `null`: la ejecución quedaría a nombre de quien solo estaba mirando.
 */
export async function esperarVerificacion(cookies: Cookies, tenant: string, expedienteId: string, documentoId: string): Promise<SalidaDeEjecucion | null> {
	olvidarViejas();
	const esta = verificaciones.get(llaveDe(tenant, expedienteId, documentoId));
	if (!esta) return null;
	const salida = await esta.promesa;
	if (!vencioLaSesion(salida)) return salida;
	return esta.persona === personaDe(cookies) ? verificarAhora(cookies, tenant, expedienteId, documentoId) : null;
}

/** Los documentos de ese expediente que se están verificando ahora y, de los que se quedaron a medias, los de `persona` (`null`: ninguno), que al esperarlos se retoman. */
export function verificandoEn(tenant: string, expedienteId: string, persona: string | null): string[] {
	olvidarViejas();
	return [...verificaciones.values()]
		.filter((v) => v.tenant === tenant && v.expedienteId === expedienteId && (v.terminadaEn === null || (v.aMedias && persona !== null && v.persona === persona)))
		.map((v) => v.documentoId);
}
