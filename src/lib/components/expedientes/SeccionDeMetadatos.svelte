<script lang="ts">
	/**
	 * «Metadatos del archivo» en pantalla (NEX-681): el Detalle de un expediente y las ventanas «Detalle» y «Registro de OT» de las bandejas.
	 *
	 * Plegada de entrada (Moibe, 2026-12-26: «visualmente quizá podrían aparecer replegados»): son un dato de consulta, no algo que se mire en cada documento.
	 * Cuando no hay más que un renglón que decir («Sin metadatos», «No se pudieron leer») no se pliega: esconder una frase detrás de un clic no ahorra nada.
	 * El informe en PDF los lleva siempre completos: en papel no hay dónde picar.
	 *
	 * Los renglones los pinta quien la usa, para que se vean como los demás de su ventana.
	 */
	import { tick, type Snippet } from 'svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import type { SeccionInforme } from '$lib/documentos/descargar';

	let { seccion, clase = '', claseTitulo, children }: { seccion: SeccionInforme; clase?: string; claseTitulo: string; children: Snippet } = $props();

	const id = $props.id();
	const plegable = $derived(seccion.filas.length > 1);
	let abierta = $state(false);
	let caja = $state<HTMLElement>();

	async function alternar() {
		abierta = !abierta;
		if (!abierta) return;
		// Es lo último de la ventana: sin esto, lo que se abre queda debajo de lo que se alcanza a ver.
		await tick();
		caja?.scrollIntoView({ block: 'nearest' });
	}
</script>

<section class={clase} bind:this={caja} data-testid="metadatos-del-archivo">
	<h3 class={claseTitulo}>
		{#if plegable}
			<button
				type="button"
				class="flex w-full items-center gap-2 rounded-md py-1 text-left hover:text-primary dark:hover:text-blue-300 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
				aria-expanded={abierta}
				aria-controls="{id}-renglones"
				data-testid="desplegar-metadatos"
				onclick={alternar}
			>
				<ChevronDown class="size-4 shrink-0 transition-transform {abierta ? '' : '-rotate-90'}" aria-hidden="true" />
				{seccion.titulo}
			</button>
		{:else}
			{seccion.titulo}
		{/if}
	</h3>
	<div id="{id}-renglones" hidden={plegable && !abierta}>{@render children()}</div>
</section>
