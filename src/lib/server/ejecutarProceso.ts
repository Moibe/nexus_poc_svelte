/**
 * EJECUTAR un proceso sobre un expediente, en el servidor del front: es donde corre el motor de reglas (nexus_back prepara los datos y guarda lo que sale). Hasta el
 * 2026-12-24 vivía dentro del BFF `/api/ejecuciones`; desde NEX-678 lo usan dos:
 *
 *   · `/api/ejecuciones`, cuando alguien ejecuta un proceso desde el expediente;
 *   · `$lib/server/verificacion`, para VERIFICAR un documento al terminar su extracción (o al reintentarlo). Ahí viene `documentoId`: el proceso es el que tiene
 *     puesto su tipo documental y, de ese tipo, se usa ESE documento aunque el expediente traiga otros.
 *
 * Los pasos:
 *
 *   1. `GET /ejecuciones/preparar`: el proceso con su dibujo, los tipos documentales que usa y los valores REALES de los documentos del expediente (o los
 *      duplicados). El back ya comprobó que el proceso es de la organización, está activo y trae su Resultado con una regla conectada; cada cosa que falta vuelve con
 *      su `codigo`. A la vez se lee el expediente, para saber qué documentos piden revisión (HU 6 de HITL, NEX-623).
 *   2. Las consultas de «Consultar API» con los valores reales, en vueltas: una puede usar el dato de otra. Que la API conteste con un error suyo, no conteste o no
 *      acepte la credencial es parte de la ejecución: se guarda, con «faltan datos» y su causa (NEX-678 y 679).
 *   3. Los «Parecido a» se miden con IA.
 *   4. `correr` (`$lib/reglas/ejecutar`): la MISMA lógica del lienzo con esos valores en lugar de los de ejemplo. Con duplicados, o una regla incompleta, no se
 *      corre: no hay con qué decidir, y eso no se guarda.
 *   5. `POST /ejecuciones`: al historial. El back toma los nombres y el dibujo del proceso de su base y comprueba que la palabra del Resultado sea la del proceso.
 *
 * La diferencia entre las dos: si NEXUS no deja preguntar (el conector ya no existe, el tope de consultas, la red) o la IA no contesta, una ejecución pedida por
 * alguien no se ejecuta y se le dice, porque está ahí para intentarlo otra vez; una verificación se guarda como «faltan datos» con esa causa, porque nadie la está
 * mirando y el documento tiene que decir por qué no tiene veredicto.
 */
import type { Cookies } from '@sveltejs/kit';

import { documentosSinRevisar, type EjecucionCompleta } from '$lib/ejecuciones/ejecuciones';
import type { DocumentoDeExpediente } from '$lib/expedientes/expedientes';
import { causaDe, consultasPorPedir, correr, paresPorMedir, parecidosMedidos, type DetalleDeCorrida, type Duplicado, type Preparacion } from '$lib/reglas/ejecutar';
import type { Parecidos, RespuestaDeConsulta } from '$lib/reglas/reglas';
import { consultarConector } from '$lib/server/conectores';
import { codigoDe } from '$lib/server/expediente';
import { mensajeDeError, urlNexus } from '$lib/server/nexus';
import { medirParecidos } from '$lib/server/parecido';
import { cabecerasConSesion } from '$lib/server/sesion';

const ESPERA_MS = 60_000;
/** Vueltas de «Consultar API»: una consulta puede usar el dato de otra; más de esto es un dibujo raro y lo que falte queda como faltante. */
const VUELTAS_DE_CONSULTA = 5;

/** Qué se ejecuta. Con `documentoId` es la verificación de ese documento, y sin `procesoId` el proceso es el de su tipo documental. */
export type PorEjecutar = { expedienteId: string; procesoId?: string; documentoId?: string };

/** La ejecución ya guardada, o por qué no se ejecutó (con el estado HTTP que le toca y el `codigo` con que cada pantalla lo distingue). */
export type SalidaDeEjecucion = { ok: true; ejecucion: EjecucionCompleta } | { ok: false; status: number; mensaje: string; codigo?: string; duplicados?: Duplicado[] };

const SIN_RESPUESTA: SalidaDeEjecucion = { ok: false, status: 504, mensaje: 'No se pudo contactar a nexus_back.' };
const NO_SE_ENTIENDE: SalidaDeEjecucion = { ok: false, status: 502, mensaje: 'No se pudo ejecutar el proceso: lo que entregó nexus_back no se entiende.' };

const conMayuscula = (frase: string) => frase.replace(/^./, (c) => c.toUpperCase());

export async function ejecutarProceso(cookies: Cookies, tenant: string, { expedienteId, procesoId, documentoId }: PorEjecutar): Promise<SalidaDeEjecucion> {
	// 1 · Preparar: el proceso y los datos reales. A la vez, el expediente: qué documentos piden revisión ahora.
	const sinRevisar = leerSinRevisar(cookies, tenant, expedienteId);
	let respuesta: Response;
	try {
		const consulta = new URLSearchParams({ tenant, expediente: expedienteId, ...(procesoId ? { proceso: procesoId } : {}), ...(documentoId ? { documento: documentoId } : {}) });
		respuesta = await fetch(urlNexus(`/ejecuciones/preparar?${consulta}`), { headers: cabecerasConSesion(cookies), signal: AbortSignal.timeout(ESPERA_MS) });
	} catch {
		return SIN_RESPUESTA;
	}
	const preparado = await respuesta.json().catch(() => null);
	if (!respuesta.ok) return { ok: false, status: respuesta.status, mensaje: mensajeDeError(preparado, respuesta.status), codigo: codigoDe(preparado) };
	const preparacion = preparado as Preparacion;

	// 2 · Las consultas a APIs.
	const consultas: Record<string, RespuestaDeConsulta> = {};
	try {
		for (let vuelta = 0; vuelta < VUELTAS_DE_CONSULTA; vuelta++) {
			const pedidos = consultasPorPedir(preparacion, consultas);
			if (pedidos.length === 0) break;
			const respuestas = await Promise.all(pedidos.map((p) => consultarConector(cookies, tenant, p)));
			for (const [i, r] of respuestas.entries()) {
				if (r.ok) {
					consultas[pedidos[i].llave] = r.respuesta;
					continue;
				}
				const mensaje = r.status === 404 ? 'el conector que usa el proceso ya no existe.' : r.mensaje;
				if (!documentoId) return { ok: false, status: r.status === 429 ? 429 : 502, mensaje: `No se ejecutó: ${mensaje}`, codigo: 'consulta_no_disponible' };
				consultas[pedidos[i].llave] = { ok: false, estatus: null, error: conMayuscula(mensaje) };
			}
		}
	} catch (e) {
		console.error('No se pudieron preparar las consultas del proceso', e);
		return NO_SE_ENTIENDE;
	}

	// 3 · Los «Parecido a» (2026-11-10), con los valores REALES. A quien ejecuta a mano no se le guarda como «faltan datos» que la IA no contestara: culparía a los
	// documentos de algo que no les falta.
	let medidos: Parecidos = {};
	let sinIA: string | null = null;
	try {
		const pares = paresPorMedir(preparacion, consultas);
		if (pares.length > 0) {
			const m = await medirParecidos(cookies, tenant, pares);
			if (m.ok) medidos = parecidosMedidos(pares, m.resultados);
			else if (!documentoId) return { ok: false, status: m.status === 429 ? 429 : 502, mensaje: `No se ejecutó: ${m.mensaje}`, codigo: 'parecido_no_disponible' };
			else sinIA = conMayuscula(m.mensaje);
		}
	} catch (e) {
		console.error('No se pudieron preparar los «Parecido a» del proceso', e);
		return NO_SE_ENTIENDE;
	}

	// 4 · Correr: la lógica del lienzo con los valores reales.
	let salida: ReturnType<typeof correr>;
	try {
		salida = correr(preparacion, medidos, undefined, consultas);
	} catch (e) {
		console.error('No se pudo correr el proceso', e);
		return NO_SE_ENTIENDE;
	}
	if (!salida.corre) {
		const { codigo, mensaje } = salida.motivo;
		return { ok: false, status: 409, mensaje, codigo, ...(salida.motivo.codigo === 'duplicados' ? { duplicados: salida.motivo.duplicados } : {}) };
	}

	// 5 · Guardar en el historial.
	const detalle: DetalleDeCorrida = { ...salida.corrida.detalle };
	const pendientes = await sinRevisar;
	if (pendientes) {
		// Lo que se le dice de una verificación es de los documentos que usó: los demás del expediente no tienen que ver con su veredicto.
		const usados = new Set(preparacion.documentos.map((d) => d.encontrados[0]?.id));
		detalle.sinRevisar = documentoId ? pendientes.filter((p) => usados.has(p.id)) : pendientes;
	}
	if (documentoId) {
		const causa = salida.corrida.resultado.caso === 'sin' ? (sinIA ?? causaDe(detalle)) : null;
		detalle.verificacion = { documentoId, ...(causa ? { causa } : {}) };
	}
	let guardada: Response;
	try {
		guardada = await fetch(urlNexus('/ejecuciones/'), {
			method: 'POST',
			headers: cabecerasConSesion(cookies, { 'Content-Type': 'application/json' }),
			body: JSON.stringify({
				tenant,
				expedienteId,
				procesoId: preparacion.proceso.id,
				procesoRevision: preparacion.proceso.revision,
				resultado: salida.corrida.resultado,
				valoresFinales: salida.corrida.valoresFinales,
				detalle,
				...(documentoId ? { documentoId } : {})
			}),
			signal: AbortSignal.timeout(ESPERA_MS)
		});
	} catch {
		return SIN_RESPUESTA;
	}
	const cuerpo = await guardada.json().catch(() => null);
	if (!guardada.ok) return { ok: false, status: guardada.status, mensaje: mensajeDeError(cuerpo, guardada.status), codigo: codigoDe(cuerpo) };
	return { ok: true, ejecucion: cuerpo as EjecucionCompleta };
}

/** Los documentos del expediente que piden revisión ahora (la MISMA regla que cuenta «Con dudas · N»), o `null` si no se pudo saber: eso no impide ejecutar. */
async function leerSinRevisar(cookies: Cookies, tenant: string, expedienteId: string): Promise<{ id: string; nombre: string }[] | null> {
	try {
		const r = await fetch(urlNexus(`/expedientes/${encodeURIComponent(expedienteId)}?tenant=${encodeURIComponent(tenant)}`), {
			headers: cabecerasConSesion(cookies),
			signal: AbortSignal.timeout(ESPERA_MS)
		});
		if (!r.ok) return null;
		const cuerpo = (await r.json().catch(() => null)) as { documentos?: unknown } | null;
		return Array.isArray(cuerpo?.documentos) ? documentosSinRevisar(cuerpo.documentos as DocumentoDeExpediente[]) : null;
	} catch {
		return null;
	}
}
