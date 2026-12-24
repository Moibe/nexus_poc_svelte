/**
 * BFF: REEMPLAZAR el archivo de un documento del expediente (HU 4 de HITL, NEX-621) → `POST /expedientes/{id}/documentos/{doc}/reemplazo` de nexus_back.
 * Sube el archivo nuevo a ese expediente (se clasifica y se extrae, como cualquier subida) y DESCARTA el documento de antes a favor del nuevo; el de antes
 * no se borra y se puede devolver. Mismas comprobaciones que `/api/expedientes/[id]/documentos` (tamaño, firma del archivo, un archivo por petición) y
 * el mismo tiempo de espera largo. El `tenant` lo fija el servidor desde la sesión (`tenantDe`), nunca el navegador (HU11). Como en una subida, si el tipo del
 * documento nuevo se verifica al cargar, esa verificación empieza aquí (NEX-678).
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
	if (!(archivo instanceof File)) return fallo('Falta el archivo que lo reemplaza.', 400);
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
		respuesta = await fetch(urlNexus(`/expedientes/${encodeURIComponent(params.id ?? '')}/documentos/${encodeURIComponent(params.documentoId ?? '')}/reemplazo`), {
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
