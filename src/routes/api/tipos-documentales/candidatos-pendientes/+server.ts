/**
 * BFF: cuántos ejemplos candidatos esperan en cada tipo documental de la organización (HU 8 de HITL, NEX-625): `{ pendientes: { tipoId: n } }`.
 * Solo quien administra tipos (lo exige el back y la guardia de rutas). El tenant sale de la sesión.
 */

import type { RequestHandler } from '@sveltejs/kit';

import { pedirANexus } from '$lib/server/etiquetado';
import { tenantDe } from '$lib/server/nexus';

export const GET: RequestHandler = async ({ cookies, locals }) =>
	pedirANexus(cookies, `/tipos-documentales/ejemplos-candidatos/pendientes?tenant=${encodeURIComponent(tenantDe(locals))}`, { metodo: 'GET' });
