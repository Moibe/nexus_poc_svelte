/**
 * BFF: registrar un documento ya revisado como ejemplo CANDIDATO de su tipo documental (HU 8 de HITL, NEX-625) →
 * `/expedientes/documentos/{id}/ejemplo-candidato` de nexus_back.
 *
 * GET dice si se puede (`puede`), y si no, por qué (`bloqueo: { codigo, mensaje }`), de qué tipo sería, cuántos valores se corrigieron y cuántos solo
 * se confirmaron, y el candidato que ya tiene. POST lo registra (quien organiza; la guardia de rutas lo corta antes para los demás).
 *
 * El `tenant` lo fija el servidor desde la sesión (`tenantDe`), nunca el navegador (HU11).
 */

import { json, type RequestHandler } from '@sveltejs/kit';

import { pedirANexus, segmento } from '$lib/server/etiquetado';
import { reenviarANexus } from '$lib/server/expediente';
import { tenantDe } from '$lib/server/nexus';

export const GET: RequestHandler = async ({ params, cookies, locals }) => {
	const documento = segmento(params.id);
	if (!documento) return json({ mensaje: 'El documento no es válido.' }, { status: 400 });
	return pedirANexus(cookies, `/expedientes/documentos/${documento}/ejemplo-candidato?tenant=${encodeURIComponent(tenantDe(locals))}`, { metodo: 'GET' });
};

export const POST: RequestHandler = async ({ params, cookies, locals }) => {
	const documento = segmento(params.id);
	if (!documento) return json({ mensaje: 'El documento no es válido.' }, { status: 400 });
	return reenviarANexus(cookies, 'POST', `/expedientes/documentos/${documento}/ejemplo-candidato`, { tenant: tenantDe(locals) });
};
