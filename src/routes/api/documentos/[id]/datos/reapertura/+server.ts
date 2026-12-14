/**
 * BFF: reabrir un documento «Revisado» (HU 3 de HITL, NEX-620) → `POST /expedientes/documentos/{id}/datos/reapertura` de nexus_back. Vuelve a lo que digan
 * sus campos («En duda» si alguno pedía revisión); nada se borra. Devuelve el estado como queda.
 *
 * El `tenant` lo fija el servidor desde la sesión (`tenantDe`), nunca el navegador (HU11), y se reenvía el JWT de la persona: nexus_back exige que su rol pueda
 * organizar (403 para quien solo consulta; la guardia de rutas ya lo corta antes). El cuerpo del navegador no se lee: no hay nada que mandar.
 */

import type { RequestHandler } from '@sveltejs/kit';

import { reenviarANexus } from '$lib/server/expediente';
import { tenantDe } from '$lib/server/nexus';

export const POST: RequestHandler = async ({ params, cookies, locals }) =>
	reenviarANexus(cookies, 'POST', `/expedientes/documentos/${encodeURIComponent(params.id ?? '')}/datos/reapertura`, { tenant: tenantDe(locals) });
