/**
 * /busqueda/documentos ya no es una página propia (2026-11-30): las dos búsquedas se juntaron en /busqueda, con la pestaña «En documentos». Este
 * enlace viejo (marcadores, el historial del navegador) manda allá.
 */
import { redirect } from '@sveltejs/kit';

import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
	redirect(308, '/busqueda');
};
