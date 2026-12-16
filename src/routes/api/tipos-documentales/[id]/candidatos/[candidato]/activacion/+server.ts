/**
 * BFF: activar un ejemplo candidato (HU 8 de HITL, NEX-625). El cuerpo lleva `{ ejemplo }`: el id del documento de ejemplo que la pantalla ya
 * agregó al tipo con el archivo del candidato; sus valores validados quedan como las etiquetas de ese ejemplo. El tenant sale de la sesión.
 */

import { json, type RequestHandler } from '@sveltejs/kit';

import { pedirANexus, segmento } from '$lib/server/etiquetado';
import { tenantDe } from '$lib/server/nexus';

export const POST: RequestHandler = async ({ params, cookies, locals, request }) => {
	const tipo = segmento(params.id);
	const candidato = segmento(params.candidato);
	if (!tipo || !candidato) return json({ mensaje: 'El tipo o el candidato no es válido.' }, { status: 400 });
	const datos = await request.json().catch(() => null);
	const ejemplo = segmento(typeof datos?.ejemplo === 'string' ? datos.ejemplo : undefined);
	if (!ejemplo) return json({ mensaje: 'Falta el documento de ejemplo.' }, { status: 400 });
	return pedirANexus(cookies, `/tipos-documentales/${tipo}/ejemplos-candidatos/${candidato}/activacion`, {
		metodo: 'POST',
		cuerpo: { tenant: tenantDe(locals), ejemplo }
	});
};
