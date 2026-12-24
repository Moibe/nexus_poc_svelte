/**
 * BFF: el VEREDICTO de un documento del expediente (NEX-678). Su tipo documental tiene puesta una «Verificación al cargar» y eso corre solo al extraerlo
 * (`$lib/server/verificacion`); por aquí se le pide o se le espera:
 *
 *   · `POST` sin cuerpo: verificarlo AHORA («Verificar», «Reintentar», «Volver a verificar»). Si ya hay una en curso se une a ella.
 *   · `POST {esperar: true}`: esperar la que empezó sola al cargarlo, sin lanzar otra. 404 `sin_verificacion_en_curso` si no hay ninguna (terminó hace rato, o el
 *     servidor se reinició a la mitad): quien pregunta recarga el expediente y ve lo que haya.
 *
 * Contesta la ejecución guardada, igual que `/api/ejecuciones`, o por qué no se pudo verificar. Escribe, así que es de quien organiza (la guardia de rutas y nexus_back).
 */
import { json, type RequestHandler } from '@sveltejs/kit';

import { tenantDe } from '$lib/server/nexus';
import { verificacionDe, verificarAhora } from '$lib/server/verificacion';

export const POST: RequestHandler = async ({ params, cookies, locals, request }) => {
	const entrada = await request.json().catch(() => null);
	const tenant = tenantDe(locals);
	const expedienteId = params.id ?? '';
	const documentoId = params.documentoId ?? '';
	const enCurso = entrada?.esperar === true ? verificacionDe(tenant, expedienteId, documentoId) : verificarAhora(cookies, tenant, expedienteId, documentoId);
	if (!enCurso) return json({ mensaje: 'Ese documento no se está verificando.', codigo: 'sin_verificacion_en_curso' }, { status: 404 });
	let salida = await enCurso;
	// La que empezó sola usa la sesión con que se subió el documento: si esa venció a media extracción, se repite con la de quien está preguntando.
	if (!salida.ok && salida.status === 401) salida = await verificarAhora(cookies, tenant, expedienteId, documentoId);
	if (!salida.ok) {
		const { status, mensaje, codigo, duplicados } = salida;
		return json({ mensaje, codigo, ...(duplicados ? { duplicados } : {}) }, { status });
	}
	return json(salida.ejecucion, { status: 201, headers: { 'Cache-Control': 'no-store' } });
};
