/**
 * BFF: en qué estado están unos documentos (`GET /expedientes/documentos/estados` de nexus_back, hasta 100 en `ids`). Lo pregunta el Pipeline de la pantalla de
 * inicio al terminar de leer uno y al volver a ella, para decir lo mismo que «Archivos procesados». La organización la fija la sesión.
 */

import { json, type RequestHandler } from '@sveltejs/kit';

import { leerDeNexus } from '$lib/server/expediente';
import { tenantDe } from '$lib/server/nexus';

export const GET: RequestHandler = async ({ cookies, locals, url }) => {
	const pedido = new URLSearchParams([['tenant', tenantDe(locals)], ...url.searchParams.getAll('ids').map((id) => ['ids', id])]);
	const estados = await leerDeNexus(`/expedientes/documentos/estados?${pedido}`, { cookies, url }, 'No se pudo leer el estado de los documentos.');
	return json(estados, { headers: { 'Cache-Control': 'no-store' } });
};
