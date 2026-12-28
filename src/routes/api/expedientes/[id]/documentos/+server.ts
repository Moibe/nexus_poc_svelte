/**
 * BFF: sube UN archivo directo a un expediente (2026-10-30, pedido de Moibe: «al picar un expediente, poderle subir archivos»). Reenvía el
 * archivo a `POST /expedientes/{id}/documentos` de nexus_back, que guarda los bytes, anota el documento con `canal: MANUAL` (como una carga
 * manual: sale en «Archivos procesados») y lo mete a ESE expediente, todo en una llamada. Un archivo por petición: la pantalla sube los de
 * un lote uno por uno y dice cómo le fue a cada uno.
 *
 * Desde el 2026-11-02 la misma llamada CLASIFICA el archivo (Moibe: «los dos clasifican»; sin confianza mínima): la respuesta trae, además del
 * documento, `clasificacion` (estado, tipo y confianza); esa clasificación guardada es lo que dice de qué tipo es el documento. Se devuelve
 * tal cual: clasificar no tumba la subida, así que un 201 puede traer `clasificacion.estado: "no_clasificado"` y el archivo ya está subido.
 * (Hasta el 2026-11-05 la respuesta traía también `expedientesVirtuales`, a cuáles había entrado solo el archivo; los expedientes virtuales
 * se quitaron y el back ya no los manda.) Tarda lo que tarde Document AI, por eso el tiempo de espera de abajo es el largo y no el de una
 * subida a secas.
 *
 * Mismo patrón que `/api/documentos` (la carga manual del Pipeline): el `tenant` NO lo manda el navegador, lo fija el servidor desde la
 * sesión (`tenantDe`), y se reenvía el JWT de la persona para que nexus_back compruebe que puede organizar ahí (HU11). El `sha256`, si el
 * navegador lo calculó, viaja solo para VERIFICAR la transferencia.
 *
 * Un expediente de otra organización contesta 404 igual que uno que no existe; un rol que solo lee, 403.
 *
 * Desde el 2026-12-24 (NEX-678), si el tipo documental que se le reconoció tiene puesta una «Verificación al cargar», la respuesta lo dice (`verificacionAlCargar`)
 * y aquí empieza esa verificación, sin esperarla: su veredicto se pide en `…/documentos/<doc>/verificacion`.
 */

import { json, type RequestHandler } from '@sveltejs/kit';

import { TIMEOUT_MS, mensajeDeError, tenantDe, urlNexus } from '$lib/server/nexus';
import { rechazarSiNoEsDocumento } from '$lib/server/subidas';
import { cabecerasConSesion } from '$lib/server/sesion';
import { verificarTrasExtraer } from '$lib/server/verificacion';

// Los mismos tres números alineados que el resto de las subidas: el dropzone, este guardia y MAX_SUBIDA_MB en el .env del back.
const MAX_MB = 20;
const MAX_BYTES = MAX_MB * 1024 * 1024;
const LIMITE_TEXTO = `${MAX_MB + 5}M`;

function fallo(mensaje: string, status: number) {
	return json({ mensaje }, { status });
}

export const POST: RequestHandler = async ({ cookies, locals, request, params }) => {
	const tenant = tenantDe(locals);
	let entrada: FormData;
	try {
		entrada = await request.formData();
	} catch (err) {
		// Ver el comentario gemelo en `/api/documentos`: adapter-node aborta el cuerpo antes de que este handler lo vea si pesa más que
		// BODY_SIZE_LIMIT, y sin distinguirlo el mensaje culparía al formulario cuando el archivo estaba bien.
		const status = (err as { status?: number } | null)?.status;
		if (status === 413) {
			return fallo(
				`El archivo excede el límite de subida del servidor. Súbele BODY_SIZE_LIMIT en el .env del server (hoy debería ser ${LIMITE_TEXTO}).`,
				413
			);
		}
		return fallo('La petición no traía un formulario válido.', 400);
	}

	const archivo = entrada.get('archivo');
	if (!(archivo instanceof File)) return fallo('Falta el archivo a subir.', 400);
	if (archivo.size === 0) return fallo('El archivo llegó vacío.', 400);
	if (archivo.size > MAX_BYTES) return fallo(`El archivo excede el límite de ${MAX_MB} MB.`, 413);
	// La firma del archivo, no su nombre ni el tipo que dijo el navegador (NEX-563).
	const noEsDocumento = await rechazarSiNoEsDocumento(archivo);
	if (noEsDocumento) return noEsDocumento;

	const salida = new FormData();
	salida.append('archivo', archivo, archivo.name);
	salida.append('tenant', tenant);
	const sha256 = entrada.get('sha256');
	if (typeof sha256 === 'string' && sha256 !== '') salida.append('sha256', sha256);

	let respuesta: Response;
	try {
		respuesta = await fetch(urlNexus(`/expedientes/${encodeURIComponent(params.id ?? '')}/documentos`), {
			method: 'POST',
			headers: cabecerasConSesion(cookies),
			body: salida,
			signal: AbortSignal.timeout(TIMEOUT_MS)
		});
	} catch (err) {
		const esTimeout = err instanceof Error && err.name === 'TimeoutError';
		return fallo(
			esTimeout
				? 'La subida tardó demasiado y se canceló del lado del navegador.'
				: 'No se pudo contactar a nexus_back. ¿Está arriba la API en el 8083?',
			504
		);
	}

	const texto = await respuesta.text().catch(() => '');
	if (!respuesta.ok) {
		let mensaje = mensajeDeError(null, respuesta.status);
		try {
			mensaje = mensajeDeError(JSON.parse(texto), respuesta.status);
		} catch {
			/* respuesta no-JSON: se queda el mensaje genérico */
		}
		return fallo(mensaje, respuesta.status);
	}

	let cuerpo: unknown;
	try {
		cuerpo = JSON.parse(texto);
	} catch {
		return fallo('nexus_back respondió algo que no es JSON.', 502);
	}
	verificarTrasExtraer(cookies, tenant, params.id ?? '', cuerpo);
	return json(cuerpo, { status: 201 });
};
