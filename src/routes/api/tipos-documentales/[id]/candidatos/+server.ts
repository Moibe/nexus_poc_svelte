/**
 * BFF: los ejemplos candidatos que esperan en un tipo documental (HU 8 de HITL, NEX-625): documentos que alguien revisó en su expediente y dejó
 * como candidato. Cada uno con su documento, quién lo registró y sus campos (valor validado, lo que se había leído, cómo se revisó).
 * Solo quien administra tipos. El tenant sale de la sesión.
 */

import { json, type RequestHandler } from '@sveltejs/kit';

import { pedirANexus, segmento } from '$lib/server/etiquetado';
import { tenantDe } from '$lib/server/nexus';

export const GET: RequestHandler = async ({ params, cookies, locals }) => {
	const tipo = segmento(params.id);
	if (!tipo) return json({ mensaje: 'El tipo documental no es válido.' }, { status: 400 });
	return pedirANexus(cookies, `/tipos-documentales/${tipo}/ejemplos-candidatos?tenant=${encodeURIComponent(tenantDe(locals))}`, { metodo: 'GET' });
};
