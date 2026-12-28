<script lang="ts">
	/**
	 * El veredicto en el DETALLE de un documento (NEX-678), arriba de sus datos: con qué proceso se verificó y cuándo, por qué faltaron datos si faltaron, si ya no es
	 * de lo que el documento dice hoy, y qué hacer: «Ver el detalle» (para todos: la operación que se consultó, lo que respondió y la regla que se aplicó) y, para quien
	 * organiza, «Reintentar», «Volver a verificar» o «Verificar».
	 */
	import RotateCw from '@lucide/svelte/icons/rotate-cw';

	import { Button } from '$lib/components/ui/button/index.js';
	import { fechaYHora } from '$lib/ejecuciones/ejecuciones';
	import { casoDelVeredicto, ETIQUETA_DEL_VEREDICTO, veredictoParaVer, type VerificacionAlCargar } from '$lib/expedientes/veredicto';
	import VeredictoDeDocumento from './VeredictoDeDocumento.svelte';

	let {
		verificacion,
		verificando = false,
		falla = null,
		puedeVerificar = false,
		alVerificar,
		alVerDetalle
	}: {
		verificacion: VerificacionAlCargar | null | undefined;
		/** Se está verificando ahora (sola, al cargarlo, o porque alguien la pidió). */
		verificando?: boolean;
		/** Por qué no se pudo verificar la última vez que se intentó en esta visita. */
		falla?: string | null;
		/** Quien organiza puede pedirla; los demás solo la ven. */
		puedeVerificar?: boolean;
		alVerificar: () => void;
		/** Abre la verificación completa, que es una ejecución del historial. */
		alVerDetalle: (ejecucionId: string) => void;
	} = $props();

	const veredicto = $derived(veredictoParaVer(verificacion, { verificando, falla }));
	const ultima = $derived(verificacion?.ultima ?? null);
	/** La palabra con que terminó el proceso, solo si no es la del veredicto: cada organización le pone la suya a sus salidas. */
	const palabra = $derived(ultima && !ultima.decision && ultima.texto.trim().toLowerCase() !== ETIQUETA_DEL_VEREDICTO[ultima.caso].toLowerCase() ? ultima.texto : null);
	const accion = $derived.by(() => {
		if (!puedeVerificar || !verificacion?.procesoId || verificando) return null;
		if (!ultima) return falla ? 'Reintentar' : 'Verificar';
		return casoDelVeredicto(ultima) === 'sin' ? 'Reintentar' : 'Volver a verificar';
	});
</script>

{#if veredicto}
	<section class="rounded-lg border border-border bg-muted/30 px-3 py-2.5" aria-label="Veredicto del documento" data-testid="veredicto-en-detalle" data-veredicto={veredicto.estado}>
		<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
			<div class="flex min-w-0 flex-1 basis-64 flex-wrap items-center gap-x-2 gap-y-1">
				<h3 class="text-sm font-medium text-foreground">Veredicto</h3>
				<VeredictoDeDocumento {veredicto} />
				{#if ultima && !verificando}
					<span class="min-w-0 truncate text-xs text-muted-foreground" title="{ultima.proceso.nombre} · {fechaYHora(ultima.ejecutadaEn)}" data-testid="veredicto-proceso">{ultima.proceso.nombre} · {fechaYHora(ultima.ejecutadaEn)}</span>
				{/if}
			</div>
			<div class="flex shrink-0 items-center gap-2">
				{#if ultima && !verificando}
					<Button size="sm" variant="outline" class="h-7 bg-card px-3" onclick={() => ultima && alVerDetalle(ultima.ejecucionId)} data-testid="ver-veredicto">Ver el detalle</Button>
				{/if}
				{#if accion}
					<Button size="sm" variant="outline" class="h-7 gap-1.5 bg-card px-3" onclick={alVerificar} data-testid="verificar-documento">
						<RotateCw class="size-3.5" />
						{accion}
					</Button>
				{/if}
			</div>
		</div>
		{#if verificando}
			<p class="mt-1 text-xs text-muted-foreground" role="status" data-testid="veredicto-en-curso">
				Se está verificando con el proceso de su tipo documental. El veredicto aparece aquí en cuanto termine.
			</p>
		{:else}
			{#if ultima?.decision}
				<p class="mt-1 text-xs text-muted-foreground" data-testid="veredicto-decidido">Lo decidió una persona; el proceso había terminado en «{ultima.texto}».</p>
			{:else if ultima?.porDecidir}
				<p class="mt-1 text-xs text-foreground" data-testid="veredicto-por-decidir">Requiere decisión humana: el resultado final se elige en «Ver el detalle».</p>
			{/if}
			{#if palabra}
				<p class="mt-1 text-xs text-muted-foreground" data-testid="veredicto-palabra">Resultado del proceso: «{palabra}».</p>
			{/if}
			{#if ultima?.causa && casoDelVeredicto(ultima) === 'sin'}
				<p class="mt-1 text-xs break-words text-amber-800 dark:text-amber-200" data-testid="veredicto-causa">{ultima.causa}</p>
			{/if}
			{#if veredicto.desactualizado}
				<p class="mt-1 text-xs text-amber-800 dark:text-amber-200" data-testid="veredicto-desactualizado">{veredicto.desactualizado} El veredicto puede ser otro.</p>
			{/if}
			{#if falla}
				<p class="mt-1 text-xs break-words text-destructive dark:text-red-300" role="alert" data-testid="veredicto-falla">No se pudo verificar: {falla}</p>
			{:else if !ultima}
				<p class="mt-1 text-xs text-muted-foreground" data-testid="veredicto-pendiente">{veredicto.ayuda}</p>
			{/if}
			{#if ultima && !verificacion?.procesoId}
				<p class="mt-1 text-xs text-muted-foreground" data-testid="veredicto-sin-proceso">Su tipo documental ya no se verifica al cargar: este es el veredicto que tenía.</p>
			{/if}
		{/if}
	</section>
{/if}
