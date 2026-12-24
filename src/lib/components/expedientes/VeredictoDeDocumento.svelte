<script lang="ts">
	/**
	 * El VEREDICTO de un documento, como insignia (NEX-678): «Cumple», «Cumple con alerta», «No cumple» o «Faltan datos»; mientras se verifica, «Verificando…», y
	 * «Sin verificar» si todavía no lo tiene. Sale igual en la lista, en la tarjeta, en el detalle del documento y en la ventana de subir. Al pasar el cursor dice con
	 * qué proceso, cuándo y, si faltaron datos, por qué. Un veredicto que ya no es de lo que el documento dice hoy lleva un relojito.
	 *
	 * Los colores son los de la palabra del Resultado (`CLASE_DEL_CASO`): verde, naranja con alerta, rojo y ámbar.
	 */
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleDashed from '@lucide/svelte/icons/circle-dashed';
	import CircleQuestionMark from '@lucide/svelte/icons/circle-question-mark';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import History from '@lucide/svelte/icons/history';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';

	import type { VeredictoParaVer } from '$lib/expedientes/veredicto';

	let {
		veredicto,
		conRotulo = false,
		recortar = false
	}: {
		/** Lo que se enseña (`veredictoParaVer`). */
		veredicto: VeredictoParaVer;
		/** «Veredicto: Cumple», para donde no hay una columna que lo diga (la tarjeta, como «Tipo: INE»). Sin icono: no cabrían los dos. */
		conRotulo?: boolean;
		/** Solo en la tarjeta, de ancho fijo: lo que no quepa se corta con «…». */
		recortar?: boolean;
	} = $props();

	const TONOS = {
		si: 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200',
		alerta: 'border-orange-300 bg-orange-50 text-orange-800 dark:border-orange-800 dark:bg-orange-950/50 dark:text-orange-200',
		no: 'border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200',
		sin: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200',
		verificando: 'border-border bg-muted text-muted-foreground',
		sin_verificar: 'border-border bg-muted text-muted-foreground'
	} as const;
	const ICONOS = { si: CircleCheck, alerta: TriangleAlert, no: CircleX, sin: CircleQuestionMark, verificando: LoaderCircle, sin_verificar: CircleDashed } as const;
	const Icono = $derived(ICONOS[veredicto.estado]);
	/** «Sin verificar» porque se intentó y no se pudo: el mismo chip, con el borde punteado en ámbar para que se note que pide algo. */
	const tono = $derived(veredicto.falla ? 'border-dashed border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-600 dark:bg-amber-950/50 dark:text-amber-200' : TONOS[veredicto.estado]);
</script>

<span
	class="inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-[11px] font-medium {recortar ? 'max-w-full' : 'whitespace-nowrap'} {tono}"
	title={veredicto.ayuda}
	data-testid="documento-veredicto"
	data-veredicto={veredicto.estado}
	data-desactualizado={veredicto.desactualizado !== null}
	data-falla={veredicto.falla !== null}
>
	{#if !conRotulo || veredicto.estado === 'verificando'}<Icono class="size-3 shrink-0 {veredicto.estado === 'verificando' ? 'animate-spin' : ''}" aria-hidden="true" />{/if}
	<span class={recortar ? 'truncate' : undefined}>{#if conRotulo}<span class="font-normal">Veredicto:</span>{' '}{/if}{veredicto.etiqueta}</span>
	{#if veredicto.desactualizado}<History class="size-3 shrink-0" aria-hidden="true" /><span class="sr-only">, desactualizado</span>{/if}
</span>
