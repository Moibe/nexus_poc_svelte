/**
 * BFF: el VEREDICTO de un documento del expediente (NEX-678). Su tipo documental tiene puesta una «Verificación al cargar» y eso corre solo al extraerlo
 * (`$lib/server/verificacion`); por aquí se le pide o se le espera:
 *
 *   · `POST` sin cuerpo: verificarlo AHORA («Verificar», «Reintentar», «Volver a verificar»). Si ya hay una en curso se une a ella.
 *   · `POST {esperar: true}`: esperar la que empezó sola al cargarlo (o retomarla, si se quedó a medias porque venció la sesión de esta persona). 404
 *     `sin_verificacion_en_curso` si no hay ninguna (terminó hace rato, o el servidor se reinició a la mitad): quien pregunta recarga el expediente y ve lo que haya.
 *
 * Un 401 es que la sesión de ESTA petición venció mientras se verificaba: al repetirla, el guardián la renueva (`pedirVerificacion` lo hace).
 *
 * Contesta la ejecución guardada, igual que `/api/ejecuciones`, o por qué no se pudo verificar. Escribe, así que es de quien organiza (la guardia de rutas y nexus_back).
 */
import { json, type RequestHandler } from '@sveltejs/kit';

import { tenantDe } from '$lib/server/nexus';
import { esperarVerificacion, verificarAhora } from '$lib/server/verificacion';

export const POST: RequestHandler = async ({ params, cookies, locals, request }) => {
	const entrada = await request.json().catch(() => null);
	const tenant = tenantDe(locals);
	const expedienteId = params.id ?? '';
	const documentoId = params.documentoId ?? '';
	const salida = await (entrada?.esperar === true ? esperarVerificacion : verificarAhora)(cookies, tenant, expedienteId, documentoId);
	if (!salida) return json({ mensaje: 'Ese documento no se está verificando.', codigo: 'sin_verificacion_en_curso' }, { status: 404 });
	if (!salida.ok) {
		const { status, mensaje, codigo, duplicados } = salida;
		return json({ mensaje, codigo, ...(duplicados ? { duplicados } : {}) }, { status });
	}
	return json(salida.ejecucion, { status: 201, headers: { 'Cache-Control': 'no-store' } });
};
