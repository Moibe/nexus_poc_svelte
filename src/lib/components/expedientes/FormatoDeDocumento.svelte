<script lang="ts">
	/**
	 * Si el FORMATO de un documento coincide con los ejemplos de referencia de su tipo documental (NEX-677): «Formato verificado», «Formato distinto» o «Formato sin
	 * verificar», en letra chica bajo su estado, con la explicación al pasar el cursor. Uno leído antes de que se comparara no dice nada.
	 */
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import CircleDashed from '@lucide/svelte/icons/circle-dashed';
	import FileCheck from '@lucide/svelte/icons/file-check';

	import { etiquetaDeFormato, textoDeFormato, type FormatoLeido } from '$lib/documentos/formatoDelDocumento';

	let {
		formato,
		tipo = null,
		confirmado = false
	}: {
		formato: FormatoLeido;
		/** El nombre de su tipo documental, para la explicación. */
		tipo?: string | null;
		/** Alguien ya dijo que sí es de ese tipo (o marcó el documento como verificado): deja de pintarse como pendiente. */
		confirmado?: boolean;
	} = $props();

	const porAtender = $derived(formato.estado === 'distinto' && !confirmado);
</script>

<span
	class="inline-flex max-w-full items-center gap-1 text-[11px] leading-4 {porAtender ? 'font-medium text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}"
	title={textoDeFormato(formato, tipo)}
	data-testid="documento-formato-verificado"
	data-formato={formato.estado}
>
	{#if formato.estado === 'verificado'}<FileCheck class="size-3 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
	{:else if formato.estado === 'distinto'}<CircleAlert class="size-3 shrink-0" aria-hidden="true" />
	{:else}<CircleDashed class="size-3 shrink-0" aria-hidden="true" />{/if}
	<span class="truncate">{etiquetaDeFormato(formato)}</span>
</span>
