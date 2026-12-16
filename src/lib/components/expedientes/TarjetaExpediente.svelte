<script lang="ts">
	/**
	 * La tarjeta de un expediente en el listado (Figma, Sprint 5, HUN2, `.Folder_preview`): la carpeta amarilla arriba y abajo, su
	 * nombre y «N Archivos · X MB». Mide 210 px de ancho y es TODA un enlace a su detalle.
	 *
	 * Se aparta del diseño en que la tarjeta lleva el NOMBRE del expediente y no un folio (`EXP-2026-00011`). (Hasta el 2026-10-29
	 * llevaba también el tipo del expediente; ese día dejó de tenerlo. Del 2026-11-03 al 2026-11-06 llevó su grupo; los grupos se quitaron.)
	 * El menú de tres puntos del diseño no está. Con `alBorrar` (solo quien organiza, 2026-11-10) lleva un bote de basura en la esquina de arriba,
	 * hermano del enlace (un botón no puede ir dentro de un `<a>`), que pide borrar el expediente.
	 */
	import RevisionDeExpediente from '$lib/components/expedientes/RevisionDeExpediente.svelte';
	import CarpetaIlustracion from '$lib/components/icons/CarpetaIlustracion.svelte';
	import Trash2 from '@lucide/svelte/icons/trash-2';

	import { etiquetaDeArchivos, formatearTamano, type Expediente } from '$lib/expedientes/expedientes';

	let { expediente, alBorrar }: { expediente: Expediente; alBorrar?: (expediente: Expediente) => void } = $props();

	// Un servidor anterior al peso no lo manda: sin dato se calla, en vez de decir «0 MB» de algo que sí tiene documentos.
	const resumen = $derived(
		expediente.tamanoBytes === undefined
			? etiquetaDeArchivos(expediente.totalDocumentos)
			: `${etiquetaDeArchivos(expediente.totalDocumentos)} · ${formatearTamano(expediente.tamanoBytes)}`
	);
</script>

<div class="relative">
<a
	href={`/expediente/${expediente.id}`}
	data-testid="tarjeta-expediente"
	class="block w-52.5 overflow-hidden rounded-xl border-2 border-border bg-card transition-colors outline-none hover:border-primary/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
>
	<div class="p-3">
		<div class="flex items-center justify-center rounded-md border border-border bg-background p-6">
			<CarpetaIlustracion />
		</div>
	</div>
	<div class="flex flex-col gap-1.5 px-3 pb-4">
		<p class="truncate text-xs font-medium text-foreground" data-testid="expediente-nombre" title={expediente.nombre}>{expediente.nombre}</p>
		<p class="text-xs font-medium text-muted-foreground" data-testid="expediente-resumen">{resumen}</p>
		<!-- «Listo» o «Con dudas · N» (NEX-668) y, por la HU 7 de HITL, «Por decidir»: alguna ejecución espera que una persona decida el resultado. Mide siempre
		     un renglón, aunque no diga nada, para que las carpetas sigan alineadas. -->
		<p class="flex min-h-5 flex-wrap items-center gap-1">
			<RevisionDeExpediente revision={expediente.revision} />
			{#if expediente.porDecidir}<span class="inline-flex shrink-0 items-center rounded-sm border border-primary/30 bg-primary/5 px-1.5 py-px text-[11px] font-medium text-primary dark:border-primary/50 dark:bg-primary/15" title="Una ejecución terminó en una salida que requiere decisión humana" data-testid="expediente-por-decidir">Por decidir{#if expediente.porDecidir > 1}<span class="tabular-nums">{` · ${expediente.porDecidir}`}</span>{/if}</span>{/if}
		</p>
	</div>
</a>
{#if alBorrar}
<button
	type="button"
	data-testid="borrar-expediente"
	aria-label="Borrar «{expediente.nombre}»"
	title="Borrar expediente"
	class="absolute top-4 right-4 bg-card/90 flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-destructive/10 hover:text-destructive focus-visible:ring-3 focus-visible:ring-ring/50"
	onclick={() => alBorrar?.(expediente)}
>
	<Trash2 class="size-4" />
</button>
{/if}
</div>
