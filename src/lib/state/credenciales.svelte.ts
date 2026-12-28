/**
 * Las credenciales de conectores por vencer (NEX-679, 2026-12-24): lo que enseña el aviso de debajo de la barra a quien administra.
 *
 * Es un estado compartido porque lo pinta `AvisoDeCredenciales` (montado una vez en el layout) y lo cambia la página de Conectores: al guardar una
 * credencial nueva con su fecha, el aviso se vuelve a leer y se quita en ese momento, sin esperar a la siguiente revisión.
 *
 * Se lee desde el navegador, no en el `load` del layout: ese vuelve a correr cada 20 s (`invalidateAll`) y una fecha de vencimiento cambia de un día a
 * otro, no de un segundo a otro.
 */
import type { AvisoDeCredencial } from '$lib/conectores/conectores';

export const credenciales = $state<{ porVencer: AvisoDeCredencial[]; cerrado: string }>({ porVencer: [], cerrado: '' });

/** Qué se está avisando, en un texto: cerrar el aviso lo calla mientras no cambie (otro conector, otra fecha, o uno que pasó de «por vencer» a «vencida»). */
export const firmaDeAvisos = (lista: AvisoDeCredencial[]): string => lista.map((a) => `${a.id}|${a.fecha}|${a.estado}`).join('\n');

/** Vuelve a leer los avisos. Si el servidor no contesta se queda lo que había: el siguiente intento lo pondrá al día. */
export async function revisarCredenciales(): Promise<void> {
	try {
		const r = await fetch('/api/conectores/avisos');
		// Se lee también cuando viene con error: una respuesta sin leer deja ocupada la conexión del navegador.
		const datos = await r.json().catch(() => null);
		if (r.ok && Array.isArray(datos?.porVencer)) credenciales.porVencer = datos.porVencer;
	} catch {
		// sin red: se reintenta en la siguiente revisión
	}
}

export function olvidarCredenciales(): void {
	credenciales.porVencer = [];
}

export function cerrarAvisoDeCredenciales(): void {
	credenciales.cerrado = firmaDeAvisos(credenciales.porVencer);
}
