/**
 * Las tres pestañas de un expediente abierto (2026-12-04, Moibe: «me gustaría hacer una división en pestañas: en una quiero solo poder ver los
 * expedientes, la otra tendrá las ejecuciones y lo relacionado a eso, y la 3ra será donde podremos hacer preguntas»).
 *
 * - **Documentos**: los archivos del expediente, con «Subir documentos», su buscador y «Ordenar».
 * - **Procesos** (id `ejecuciones`; se llamaba «Ejecuciones» hasta el 2026-12-08): ejecutar un proceso sobre el expediente y su historial.
 * - **Preguntar**: la búsqueda en lenguaje natural acotada a este expediente (NEX-612), que antes abría un panel lateral.
 *
 * La pestaña vive en la dirección (`?pestana=ejecuciones`), así que recargar la página o compartir el enlace la conserva. «Documentos» es la de
 * entrada y no lleva parámetro. El «Abrir» de un renglón de la búsqueda que sale de una ejecución llega con `?ejecucion=<id>`: esa ejecución se abre
 * en su pestaña, diga lo que diga `pestana`.
 *
 * Aquí va solo lo que no depende de la pantalla, para poder probarlo solo.
 */

export type PestanaDeExpediente = 'documentos' | 'ejecuciones' | 'preguntar';

export const PESTANAS_DE_EXPEDIENTE: { id: PestanaDeExpediente; etiqueta: string }[] = [
	{ id: 'documentos', etiqueta: 'Documentos' },
	// Se lee «Procesos» (Moibe, 2026-12-08); el id y `?pestana=ejecuciones` no cambian, así los enlaces que ya existen siguen abriéndola.
	{ id: 'ejecuciones', etiqueta: 'Procesos' },
	{ id: 'preguntar', etiqueta: 'Preguntar' }
];

/** La pestaña que pide una dirección. Lo que no se reconoce (o nada) es «Documentos». */
export function pestanaDeLaDireccion(url: URL): PestanaDeExpediente {
	if (url.searchParams.get('ejecucion')) return 'ejecuciones';
	const pedida = url.searchParams.get('pestana');
	return pedida === 'ejecuciones' || pedida === 'preguntar' ? pedida : 'documentos';
}

/**
 * La dirección de esta misma página con esa pestaña elegida: sin `?ejecucion=` (esa ejecución ya se abrió; dejarla la reabriría al recargar) y sin
 * ancla. Lo demás que traiga la dirección se conserva.
 */
export function direccionDeLaPestana(url: URL, pestana: PestanaDeExpediente): string {
	const destino = new URL(url);
	destino.searchParams.delete('ejecucion');
	if (pestana === 'documentos') destino.searchParams.delete('pestana');
	else destino.searchParams.set('pestana', pestana);
	return `${destino.pathname}${destino.search}`;
}

/**
 * A qué pestaña lleva una tecla estando en `actual`, como pide el patrón de pestañas: las flechas izquierda y derecha dan la vuelta, Inicio va a la
 * primera y Fin a la última. Con cualquier otra tecla, null.
 */
export function pestanaConLaTecla(actual: PestanaDeExpediente, tecla: string): PestanaDeExpediente | null {
	const ids = PESTANAS_DE_EXPEDIENTE.map((p) => p.id);
	const i = ids.indexOf(actual);
	if (tecla === 'ArrowRight') return ids[(i + 1) % ids.length];
	if (tecla === 'ArrowLeft') return ids[(i - 1 + ids.length) % ids.length];
	if (tecla === 'Home') return ids[0];
	if (tecla === 'End') return ids[ids.length - 1];
	return null;
}
