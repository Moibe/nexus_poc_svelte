<script lang="ts">
	/**
	 * «Listo» o «Con dudas · N» de un expediente en el LISTADO (NEX-668), con los colores del encabezado del expediente abierto. Lo dice nexus_back
	 * (`revision`), con la misma regla que pinta el detalle. Sin estado (nada procesado todavía, o un servidor que no lo manda) no pinta nada.
	 */
	import type { Expediente } from '$lib/expedientes/expedientes';

	let { revision }: { revision: Expediente['revision'] } = $props();

	const conDudas = $derived(revision?.estado === 'con_dudas');
	const ayuda = $derived(
		conDudas
			? revision!.porRevisar === 1
				? 'Un documento necesita revisión'
				: `${revision!.porRevisar} documentos necesitan revisión`
			: 'Ningún documento está en duda, quedó sin leer ni falta por procesar'
	);
</script>

{#if revision?.estado}
	<span
		class="inline-flex shrink-0 items-center gap-1 rounded-sm border px-1.5 py-px text-[11px] font-medium whitespace-nowrap {conDudas
			? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200'
			: 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'}"
		title={ayuda}
		data-testid="expediente-revision"
		data-estado={revision.estado}>{conDudas ? 'Con dudas' : 'Listo'}{#if conDudas}<span class="tabular-nums">{' · '}{revision.porRevisar}</span>{/if}</span
	>
{/if}
