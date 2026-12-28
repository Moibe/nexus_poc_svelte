<script lang="ts">
	/**
	 * «Verificación de formato» de un tipo documental (NEX-677): cuánto se tiene que parecer un documento a los ejemplos de referencia del tipo para darlo por
	 * bueno. Dice si hoy se está comparando (y si no, por qué), deja cambiar la coincidencia mínima y enseña el registro de cambios: quién, cuándo y de cuánto a
	 * cuánto (también cuándo se encendió o se apagó «Ejemplo documental», que es lo que activa la comparación).
	 *
	 * Los cortes que explica la ayuda salen de cómo se calcula la coincidencia en nexus_back (`servicios/verificar_formato.py`): un documento de OTRA plantilla llega a
	 * lo más a 50, y OTRA VERSIÓN de la misma (una edición anterior), a 80.
	 *
	 * Se abre desde el menú ⋮ de la tarjeta del tipo. El molde es el de los demás modales centrados (z-60, bajo un `ConfirmarAccion`).
	 */
	import { untrack } from 'svelte';
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import FileCheck from '@lucide/svelte/icons/file-check';

	import CancelSquareIcon from '$lib/components/icons/CancelSquareIcon.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { fechaHoraDe } from '$lib/expedientes/datosExtraidos';
	import { avisarExito } from '$lib/state/avisos.svelte';
	import { ponerUmbralFormato, UMBRAL_FORMATO, type TipoDocumentalGuardado } from '$lib/state/configuracion.svelte';

	let {
		tipo,
		onCerrar,
		onVerEjemplos
	}: {
		/** El tipo que se está viendo; `null` = cerrada. */
		tipo: TipoDocumentalGuardado | null;
		onCerrar: () => void;
		/** Lleva a los ejemplos de referencia del tipo. */
		onVerEjemplos: (idTipo: string) => void;
	} = $props();

	type Cambio = { que: 'umbral' | 'activos'; de: number | boolean | null; a: number | boolean | null; en: string | null; porNombre: string | null };
	type Registro = { umbral: number; umbralDeFabrica: number; activos: boolean; ejemplos: number; comparables: number; cambios: Cambio[] };

	/** Lo escrito: `null` con la casilla vacía. */
	let umbral = $state<number | null>(UMBRAL_FORMATO);
	let registro = $state<Registro | null>(null);
	let error = $state('');
	const tipoId = $derived(tipo?.id ?? null);

	async function leer(id: string) {
		error = '';
		try {
			const r = await fetch(`/api/tipos-documentales/${encodeURIComponent(id)}/formato`);
			const cuerpo = await r.json().catch(() => null);
			if (id !== tipoId) return;
			if (!r.ok || !cuerpo) {
				error = cuerpo?.mensaje ?? 'No se pudo leer el registro de cambios.';
				return;
			}
			registro = cuerpo as Registro;
		} catch {
			if (id === tipoId) error = 'No se pudo contactar al servidor. Revisa tu conexión.';
		}
	}

	// Depende solo de QUÉ tipo es: la biblioteca se vuelve a leer sola y no debe deshacer lo que se está escribiendo.
	$effect(() => {
		const id = tipoId;
		registro = null;
		error = '';
		if (!id) return;
		untrack(() => {
			umbral = tipo?.umbralFormato ?? UMBRAL_FORMATO;
			void leer(id);
		});
	});

	const actual = $derived(tipo?.umbralFormato ?? UMBRAL_FORMATO);
	const valido = $derived(typeof umbral === 'number' && Number.isInteger(umbral) && umbral >= 1 && umbral <= 100);
	const ejemplos = $derived(tipo?.documentosEjemplo.length ?? 0);
	const cuantos = (n: number) => (n === 1 ? 'su ejemplo de referencia' : `sus ${n} ejemplos de referencia`);

	/** Si hoy se compara, y si no, qué falta. Lo que sabe el servidor (cuáles se pueden comparar) manda en cuanto llega. */
	const estado = $derived.by((): { activo: boolean; texto: string } => {
		if (ejemplos === 0) return { activo: false, texto: 'No se está comparando: este tipo todavía no tiene ejemplos de referencia. Sus documentos dicen «Formato sin verificar».' };
		if (!tipo?.ejemploDocumental)
			return { activo: false, texto: `No se está comparando: tiene ${ejemplos === 1 ? '1 ejemplo' : `${ejemplos} ejemplos`}, pero «Ejemplo documental» está apagado en el menú de la tarjeta. Sus documentos dicen «Formato sin verificar».` };
		if (registro && registro.comparables === 0) return { activo: false, texto: 'No se está comparando: ninguno de sus ejemplos es PDF, JPG o PNG. Sus documentos dicen «Formato sin verificar».' };
		return { activo: true, texto: `Cada documento que se lee con este tipo se compara con ${cuantos(registro?.comparables ?? ejemplos)}.${(registro?.comparables ?? ejemplos) > 1 ? ' Basta que se parezca a uno.' : ''}` };
	});

	/** Qué deja pasar la mínima escrita. */
	const efecto = $derived.by((): { texto: string; cuidado: boolean } | null => {
		if (!valido || umbral === null) return null;
		if (umbral <= 50) return { cuidado: true, texto: 'Con 50 % o menos se puede dar por bueno un documento de otro formato que solo se parezca un poco.' };
		if (umbral <= 80) return { cuidado: false, texto: 'Acepta el mismo formato y también otra versión del mismo documento (una edición anterior, por ejemplo) si se parece lo suficiente.' };
		return { cuidado: false, texto: 'Solo acepta el mismo formato: otra versión del mismo documento, como una edición anterior, queda «En duda».' };
	});

	function textoDeCambio(c: Cambio): string {
		const quien = c.porNombre ?? 'Una persona';
		if (c.que === 'activos') return `${quien} ${c.a === true ? 'activó' : 'desactivó'} «Ejemplo documental»`;
		return `${quien} cambió la coincidencia mínima de ${c.de} % a ${c.a} %`;
	}

	function guardar() {
		if (!tipo || !valido || umbral === null || umbral === actual) return;
		ponerUmbralFormato(tipo.id, umbral);
		avisarExito('Coincidencia mínima cambiada', `El formato de los documentos de «${tipo.nombre}» que se lean desde ahora tiene que coincidir al menos ${umbral} %.`);
		onCerrar();
	}
</script>

<DialogPrimitive.Root
	open={tipo !== null}
	onOpenChange={(v) => {
		if (!v) onCerrar();
	}}
>
	<DialogPrimitive.Portal>
		<DialogPrimitive.Overlay class="supports-backdrop-filter:backdrop-blur-xs fixed inset-0 z-60 bg-black/10" />
		<DialogPrimitive.Content
			data-testid="modal-verificacion-de-formato"
			class="fixed top-1/2 left-1/2 z-60 flex max-h-[92vh] w-[92vw] max-w-171 -translate-x-1/2 -translate-y-1/2 flex-col gap-2 overflow-y-auto rounded-xl border border-border bg-card p-6 shadow-lg"
		>
			<div class="flex h-10 shrink-0 items-center gap-3 border-b border-border">
				<p class="min-w-0 flex-1 truncate text-sm text-muted-foreground" title={tipo?.nombre}>Tipo documental / {tipo?.nombre}</p>
				<button
					type="button"
					class="flex size-6 shrink-0 items-center justify-center text-[#475569] transition-colors hover:text-foreground dark:text-slate-300"
					data-testid="cerrar-verificacion-de-formato"
					onclick={onCerrar}
				>
					<CancelSquareIcon />
					<span class="sr-only">Cerrar</span>
				</button>
			</div>

			<div class="flex shrink-0 items-start gap-3 py-2">
				<span class="flex size-10 shrink-0 items-center justify-center rounded-full border border-border bg-card text-primary">
					<FileCheck class="size-4" />
				</span>
				<div class="min-w-0">
					<DialogPrimitive.Title class="text-lg leading-relaxed font-medium text-foreground">Verificación de formato</DialogPrimitive.Title>
					<DialogPrimitive.Description class="text-xs leading-relaxed text-muted-foreground">
						Compara la forma de cada documento con los ejemplos de referencia del tipo. El que trae los mismos datos en otro formato queda «En duda» hasta que alguien confirme que sí es.
					</DialogPrimitive.Description>
				</div>
			</div>

			<div class="flex flex-col gap-4 px-4 py-2">
				<div
					class="rounded-lg border px-3 py-2 text-xs {estado.activo
						? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100'
						: 'border-border bg-muted/40 text-foreground'}"
					data-testid="formato-estado"
					data-activo={estado.activo}
				>
					{estado.texto}
					<button
						type="button"
						class="font-medium text-primary underline-offset-2 hover:underline dark:text-blue-300"
						data-testid="formato-ver-ejemplos"
						onclick={() => {
							if (tipo) onVerEjemplos(tipo.id);
						}}>{ejemplos === 0 ? 'Agregar ejemplos' : 'Ver los ejemplos'}</button
					>
				</div>

				<form
					onsubmit={(e) => {
						e.preventDefault();
						guardar();
					}}
				>
					<label class="block text-sm font-medium text-foreground" for="umbral-formato">Coincidencia mínima</label>
					<div class="mt-1.5 flex items-center gap-2">
						<input
							id="umbral-formato"
							type="number"
							min="1"
							max="100"
							step="1"
							inputmode="numeric"
							bind:value={umbral}
							aria-invalid={!valido}
							aria-describedby="umbral-formato-ayuda"
							class="h-9 w-24 rounded-md border bg-background px-3 text-sm text-foreground tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring/50 {valido ? 'border-border' : 'border-destructive'}"
							data-testid="umbral-formato"
						/>
						<span class="text-sm text-muted-foreground">%</span>
						{#if umbral !== UMBRAL_FORMATO}
							<button type="button" class="ml-1 text-xs text-primary underline-offset-2 hover:underline dark:text-blue-300" data-testid="umbral-de-fabrica" onclick={() => (umbral = UMBRAL_FORMATO)}
								>Volver a {UMBRAL_FORMATO} %, la recomendada</button
							>
						{/if}
					</div>
					<p
						id="umbral-formato-ayuda"
						class="mt-1.5 flex items-start gap-1 text-xs {!valido ? 'text-destructive dark:text-red-300' : efecto?.cuidado ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}"
						data-testid="umbral-efecto"
					>
						{#if efecto?.cuidado}<CircleAlert class="mt-0.5 size-3 shrink-0" aria-hidden="true" />{/if}
						<span>{valido ? efecto?.texto : 'Escribe un número entero de 1 a 100.'}</span>
					</p>
					<p class="mt-1.5 text-xs text-muted-foreground">Se aplica a los documentos que se lean desde que la guardes. Los que ya se leyeron conservan su resultado.</p>
				</form>

				<section aria-labelledby="formato-cambios-titulo">
					<h3 id="formato-cambios-titulo" class="text-sm font-medium text-foreground">Registro de cambios</h3>
					{#if error}
						<p class="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-destructive dark:text-red-300" role="alert" data-testid="formato-error">
							{error}
							<button type="button" class="font-medium underline underline-offset-2" onclick={() => tipoId && void leer(tipoId)}>Reintentar</button>
						</p>
					{:else if !registro}
						<p class="mt-1 text-xs text-muted-foreground" role="status">Cargando…</p>
					{:else if registro.cambios.length === 0}
						<p class="mt-1 text-xs text-muted-foreground" data-testid="formato-sin-cambios">Nadie la ha cambiado: es la de fábrica.</p>
					{:else}
						<ol class="mt-1 flex max-h-48 flex-col overflow-y-auto border-l border-border pl-3" data-testid="formato-cambios">
							{#each registro.cambios as c, i (i)}
								<li class="py-1.5 text-xs" data-testid="formato-cambio" data-que={c.que}>
									<p class="text-foreground">{textoDeCambio(c)}</p>
									{#if c.en}<p class="text-muted-foreground tabular-nums">{fechaHoraDe(c.en)}</p>{/if}
								</li>
							{/each}
						</ol>
					{/if}
				</section>
			</div>

			<div class="flex shrink-0 items-center justify-end gap-4 border-t border-border p-2.5">
				<Button type="button" variant="link" class="h-9.5 px-4 text-destructive dark:text-red-300" data-testid="cancelar-verificacion-de-formato" onclick={onCerrar}>Cancelar</Button>
				<Button type="button" class="h-9.5 px-4" data-testid="guardar-verificacion-de-formato" disabled={!valido || umbral === actual} onclick={guardar}>Guardar</Button>
			</div>
		</DialogPrimitive.Content>
	</DialogPrimitive.Portal>
</DialogPrimitive.Root>
