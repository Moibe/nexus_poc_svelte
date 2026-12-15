/**
 * BFF: dar por verificado un documento (0027; Moibe, 2026-12-08: la columna «Verificación» del expediente) → `POST /expedientes/documentos/{id}/datos/verificacion`
 * de nexus_back. Queda quién y cuándo, y si la extracción pedía verificación. Devuelve el estado como queda.
 *
 * El `tenant` lo fija el servidor desde la sesión (`tenantDe`), nunca el navegador (HU11), y se reenvía el JWT de la persona: nexus_back exige que su rol pueda
 * organizar (403 para quien solo consulta; la guardia de rutas ya lo corta antes). El cuerpo del navegador no se lee: no hay nada que mandar.
 */

import type { RequestHandler } from '@sveltejs/kit';

import { reenviarANexus } from '$lib/server/expediente';
import { tenantDe } from '$lib/server/nexus';

export const POST: RequestHandler = async ({ params, cookies, locals }) =>
	reenviarANexus(cookies, 'POST', `/expedientes/documentos/${encodeURIComponent(params.id ?? '')}/datos/verificacion`, { tenant: tenantDe(locals) });
