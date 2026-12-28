/**
 * BFF: cómo se verifica el FORMATO de los documentos de un tipo (NEX-677, 2026-12-25): la coincidencia mínima, con cuántos ejemplos de referencia se compara y el
 * registro de cambios (quién, cuándo, de cuánto a cuánto). La mínima se cambia al guardar el tipo (`umbralFormato`), no aquí. Solo lo ve quien administra tipos
 * (nexus_back lo exige igual). El tenant sale de la sesión.
 */

import { json, type RequestHandler } from '@sveltejs/kit';

import { pedirANexus, segmento } from '$lib/server/etiquetado';
import { tenantDe } from '$lib/server/nexus';

export const GET: RequestHandler = async ({ params, cookies, locals }) => {
	const tipo = segmento(params.id);
	if (!tipo) return json({ mensaje: 'El tipo documental no es válido.' }, { status: 400 });
	return pedirANexus(cookies, `/tipos-documentales/${tipo}/formato?tenant=${encodeURIComponent(tenantDe(locals))}`, { metodo: 'GET' });
};
