<script lang="ts">
	/**
	 * Qué operaciones de un conector puede usar la Búsqueda para contestar (NEX-659, 2026-12-16). Quien administra marca cuáles, y desde la siguiente
	 * pregunta se usan.
	 *
	 * De cada una se enseña qué datos trae: sin saberlo, la Búsqueda no tiene cómo usarla. Si la especificación no lo dice, se sabe al probarla una vez:
	 * «Probarla» abre la prueba ENCIMA de esta ventana y, al volver, `recargar` lee otra vez los datos sin perder lo que ya se había marcado.
	 */
	import { untrack } from 'svelte';
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Search from '@lucide/svelte/icons/search';

	import CancelSquareIcon from '$lib/components/icons/CancelSquareIcon.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import { esPost, type Conector, type PanelDeBusqueda } from '$lib/conectores/conectores';

	let {
		open = $bindable(false),
		conector = null,
		alProbar,
		alGuardar
	}: {
		open?: boolean;
		conector?: Conector | null;
		/** Abrir la prueba de esa operación. */
		alProbar: (operacionId: string) => void;
		/** Ya se guardó y la ventana ya se cerró; `cuantas` operaciones puede usar. */
		alGuardar: (conector: Conector, cuantas: number) => Promise<void> | void;
	} = $props();

	/** Cuántos datos de cada operación se enseñan por nombre, y cuántos al pasar el ratón: hay APIs que declaran cientos (la del clima, 852). */
	const DATOS_A_LA_VISTA = 8;
	const DATOS_AL_PASAR = 40;

	function nombres(datos: { campo: string }[], cuantos: number) {
		const faltan = datos.length - cuantos;
		return datos.slice(0, cuantos).map((d) => d.campo).join(', ') + (faltan > 0 ? ` y ${faltan.toLocaleString('es-MX')} más` : '');
	}

	let panel = $state<PanelDeBusqueda | null>(null);
	let elegidas = $state<Set<string>>(new Set());
	let guardando = $state(false);
	let error = $state('');

	/** Las POST del conector (NEX-680): no se ofrecen aquí, y se dice por qué. */
	const cuantasPost = $derived((conector?.operaciones ?? []).filter(esPost).length);
	const permitidas = $derived((panel?.operaciones ?? []).filter((o) => o.permitida).map((o) => o.id));
	const cambio = $derived(permitidas.length !== elegidas.size || permitidas.some((id) => !elegidas.has(id)));

	// Cada vez que se abre se lee de nuevo. Solo depende de `open` y del conector (la página recarga sus datos cada 20 s).
	$effect(() => {
		if (!open) return;
		const c = conector;
		untrack(() => {
			panel = null;
			error = '';
			elegidas = new Set();
			if (c) void leer(c).then((leido) => leido && (elegidas = new Set(permitidas)));
		});
	});

	async function leer(c: Conector): Promise<boolean> {
		let mensaje = '';
		let datos: (PanelDeBusqueda & { mensaje?: string }) | null = null;
		try {
			const r = await fetch(`/api/conectores/${encodeURIComponent(c.id)}/busqueda`);
			datos = await r.json().catch(() => null);
			if (!r.ok || !Array.isArray(datos?.operaciones)) mensaje = datos?.mensaje ?? 'No se pudo leer el conector.';
		} catch {
			mensaje = 'No se pudo contactar al servidor. Revisa tu conexión e intenta de nuevo.';
		}
		if (!open || conector?.id !== c.id) return false; // se cerró, o ya se está viendo otro
		error = mensaje;
		if (!mensaje) panel = datos;
		return !mensaje;
	}

	/** Después de probar una operación: ya se sabe qué trae. */
	export function recargar() {
		if (open && conector) void leer(conector);
	}

	function alternar(id: string, marcada: boolean) {
		elegidas = new Set(marcada ? [...elegidas, id] : [...elegidas].filter((x) => x !== id));
	}

	async function guardar() {
		if (!conector || guardando) return;
		guardando = true;
		error = '';
		try {
			const r = await fetch(`/api/conectores/${encodeURIComponent(conector.id)}/busqueda`, {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ operaciones: [...elegidas] })
			});
			const datos = await r.json().catch(() => null);
			if (!r.ok) {
				error = datos?.mensaje ?? 'No se pudo guardar.';
				return;
			}
			open = false;
			await alGuardar(conector, elegidas.size);
		} catch {
			error = 'No se pudo contactar al servidor. Revisa tu conexión e intenta de nuevo.';
		} finally {
			guardando = false;
		}
	}
</script>

{#snippet operacion(op: PanelDeBusqueda['operaciones'][number], sinSaber: boolean)}
	<Checkbox
		class="mt-0.5"
		checked={elegidas.has(op.id)}
		disabled={sinSaber && !elegidas.has(op.id)}
		onCheckedChange={(v) => alternar(op.id, v === true)}
		aria-label="Usar {op.resumen || op.id} en la Búsqueda"
	/>
	<span class="min-w-0 flex-1">
		<span class="block text-sm text-foreground">{op.resumen || op.id}</span>
		<span class="block font-mono text-xs break-all text-muted-foreground">GET {op.ruta}</span>
		{#if !sinSaber}
			<span class="mt-1 block text-xs wrap-break-word text-muted-foreground" title={nombres(op.datos, DATOS_AL_PASAR)} data-testid="datos-que-trae">
				Trae: {nombres(op.datos, DATOS_A_LA_VISTA)}
			</span>
		{/if}
	</span>
{/snippet}

<DialogPrimitive.Root bind:open>
	<DialogPrimitive.Portal>
		<DialogPrimitive.Overlay class="supports-backdrop-filter:backdrop-blur-xs fixed inset-0 z-60 bg-black/10" />
		<DialogPrimitive.Content
			data-testid="modal-busqueda"
			class="fixed top-1/2 left-1/2 z-60 flex max-h-[92vh] w-[94vw] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col gap-2 overflow-hidden rounded-xl border border-border bg-card shadow-lg"
		>
			<div class="flex h-12 shrink-0 items-center gap-3 border-b border-border px-6">
				<p class="flex-1 text-sm text-muted-foreground">Configuración / Conectores</p>
				<button
					type="button"
					class="flex size-6 shrink-0 items-center justify-center text-[#475569] transition-colors hover:text-foreground dark:text-slate-300"
					data-testid="cerrar-busqueda"
					onclick={() => (open = false)}
				>
					<CancelSquareIcon />
					<span class="sr-only">Cerrar</span>
				</button>
			</div>

			<div class="flex shrink-0 items-center gap-3 px-6 pt-2">
				<span class="flex size-10 shrink-0 items-center justify-center rounded-full border border-border bg-card text-primary dark:text-blue-300">
					<Search class="size-4" aria-hidden="true" />
				</span>
				<div class="min-w-0">
					<DialogPrimitive.Title class="truncate text-lg leading-relaxed font-medium text-foreground">Usar «{conector?.nombre}» en la Búsqueda</DialogPrimitive.Title>
					<DialogPrimitive.Description class="text-xs leading-relaxed text-muted-foreground">
						Elige qué operaciones puede consultar la Búsqueda cuando una pregunta pida algo que no está en tus documentos.
					</DialogPrimitive.Description>
				</div>
			</div>

			<div class="min-h-0 flex-1 overflow-y-auto px-6 pt-3 pb-4">
				{#if panel}
					{#if cuantasPost > 0}
						<!-- NEX-680: la Búsqueda pregunta por su cuenta, sin nadie que revise cada llamada, así que se queda con las de lectura. -->
						<p class="mb-3 text-xs text-muted-foreground" data-testid="post-fuera-de-la-busqueda">
							{panel.operaciones.length === 0
								? 'Este conector solo expone operaciones POST, y la Búsqueda usa solo operaciones de lectura (GET): sirven en los procesos del Motor de reglas.'
								: `La Búsqueda usa solo operaciones de lectura (GET): ${cuantasPost === 1 ? 'la operación POST de este conector sirve' : `las ${cuantasPost} operaciones POST de este conector sirven`} en los procesos del Motor de reglas.`}
						</p>
					{/if}
					{#if panel.operaciones.length > 0}
					<ul class="divide-y divide-border rounded-lg border border-border">
						{#each panel.operaciones as op (op.id)}
							{@const sinSaber = op.datos.length === 0}
							<li data-testid="operacion-busqueda" data-operacion={op.id}>
								{#if sinSaber}
									<div class="flex items-start gap-3 px-3 pt-2.5">{@render operacion(op, true)}</div>
									<p class="px-3 pt-1 pb-2.5 pl-10 text-xs text-amber-700 dark:text-amber-400" data-testid="sin-saber">
										La especificación no dice qué datos trae: pruébala una vez para poder usarla.
										<button
											type="button"
											class="rounded-sm font-medium text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 dark:text-blue-300"
											data-testid="probarla"
											onclick={() => alProbar(op.id)}>Probarla</button
										>
									</p>
								{:else}
									<label class="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-muted/50">{@render operacion(op, false)}</label>
								{/if}
							</li>
						{/each}
					</ul>
					{/if}
					<div class="mt-4 space-y-1.5 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground" data-testid="nota-busqueda">
						<p>
							Para preguntarle, Biblioratum le manda a esta API el dato que haga falta de tus documentos, como un RFC. Lo que conteste lo ve cualquiera que
							pregunte en tu organización.
						</p>
						<p>
							Hasta {panel.topes.porPregunta === 1 ? '1 llamada' : `${panel.topes.porPregunta} llamadas`} por pregunta y {panel.topes.porMinuto} por minuto en toda
							la organización. Se guarda qué se consultó, no lo que contestó.
						</p>
					</div>
				{:else if !error}
					<p class="flex items-center gap-2 py-12 text-sm text-muted-foreground" data-testid="busqueda-cargando">
						<LoaderCircle class="size-4 animate-spin" aria-hidden="true" /> Leyendo el conector…
					</p>
				{/if}
				{#if error}
					<p class="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200" role="alert" data-testid="error-busqueda">
						{error}
					</p>
				{/if}
			</div>

			<div class="flex shrink-0 items-center justify-end gap-2 border-t border-border px-6 py-3">
				<Button variant="outline" onclick={() => (open = false)}>Cancelar</Button>
				<Button class="gap-2" disabled={!panel || !cambio || guardando} onclick={guardar} data-testid="guardar-busqueda">
					{#if guardando}<LoaderCircle class="size-4 animate-spin" aria-hidden="true" />{/if}
					Guardar
				</Button>
			</div>
		</DialogPrimitive.Content>
	</DialogPrimitive.Portal>
</DialogPrimitive.Root>
