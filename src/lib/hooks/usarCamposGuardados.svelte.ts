/**
 * Los datos guardados de un documento del Pipeline, mientras su ventana está abierta (NEX-689). Con ellos se marca el campo cuyo dato no puede ser
 * (`$lib/documentos/datosNoValidos`). Lo usan «Registro de OT» y «Detalle».
 *
 * Se vuelven a pedir cuando cambia lo que el servidor dice del documento (`enElServidor`, que se refresca al volver a la ventana del navegador): alguien pudo
 * corregirlo en otra pantalla. Mientras llega la respuesta nueva se queda la anterior, para que las marcas no parpadeen.
 */
import { pedirCampos } from '$lib/documentos/datosNoValidos';
import type { DocumentoEnPipeline } from '$lib/state/pipeline.svelte';
import type { Campo } from '$lib/expedientes/datosExtraidos';

export function usarCamposGuardados(obtener: () => DocumentoEnPipeline | null, abierta: () => boolean) {
	/** De qué documento son: al cambiar de documento, lo del anterior deja de contar en ese mismo instante. */
	let leidos = $state.raw<{ de: string; campos: Campo[] | null } | null>(null);
	let enCamino: Promise<void> = Promise.resolve();

	$effect(() => {
		const documento = obtener();
		const id = documento?.documentoId;
		void documento?.enElServidor;
		if (!abierta() || !id || !documento.resultado) return;
		const control = new AbortController();
		enCamino = pedirCampos(id, control.signal).then((campos) => {
			if (!control.signal.aborted) leidos = { de: id, campos };
		});
		return () => control.abort();
	});

	const vigentes = $derived.by(() => {
		const id = obtener()?.documentoId;
		return leidos && id && leidos.de === id ? leidos : null;
	});

	return {
		/** `null`: todavía no llegan, no se pudieron leer o el documento no está registrado. */
		get campos(): Campo[] | null {
			return vigentes?.campos ?? null;
		},
		/** Cuántos datos no válidos anuncia el estado, si ya se pidieron los datos y no se pudieron leer; 0 en cualquier otro caso. */
		get sinPoderDecirCuales(): number {
			return vigentes && vigentes.campos === null ? (obtener()?.enElServidor?.verificacion?.datoInvalido ?? 0) : 0;
		},
		/** Espera a que lleguen: el PDF tiene que decir lo mismo que la pantalla aunque se pida enseguida de abrir la ventana. */
		listos: () => enCamino
	};
}
