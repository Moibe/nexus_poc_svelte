/**
 * BFF: descartar un ejemplo candidato (HU 8 de HITL, NEX-625): no se vuelve ejemplo; el documento se puede registrar otra vez más adelante.
 * El tenant sale de la sesión.
 */

import { json, type RequestHandler } from '@sveltejs/kit';

import { pedirANexus, segmento } from '$lib/server/etiquetado';
import { tenantDe } from '$lib/server/nexus';

export const POST: RequestHandler = async ({ params, cookies, locals }) => {
	const tipo = segmento(params.id);
	const candidato = segmento(params.candidato);
	if (!tipo || !candidato) return json({ mensaje: 'El tipo o el candidato no es válido.' }, { status: 400 });
	return pedirANexus(cookies, `/tipos-documentales/${tipo}/ejemplos-candidatos/${candidato}/descarte`, { metodo: 'POST', cuerpo: { tenant: tenantDe(locals) } });
};
