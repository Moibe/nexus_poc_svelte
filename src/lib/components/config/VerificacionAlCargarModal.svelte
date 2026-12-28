<script lang="ts">
	/**
	 * «Verificación al cargar» de un tipo documental (NEX-678): con qué proceso del Motor de Reglas se verifica solo un documento de este tipo cuando termina de
	 * extraerse dentro de un expediente. Cómo termine el proceso es el veredicto del documento.
	 *
	 * Se elige entre los procesos que YA usan este tipo: la API que se consulta, los datos que se le mandan y las reglas viven en el proceso, y aquí no se repiten.
	 * De cada uno se dice qué conector consulta, qué otros documentos necesita y, si no se puede ejecutar, por qué: lo mismo que dice la lista de procesos.
	 *
	 * Se abre desde el menú ⋮ de la tarjeta del tipo. El molde es el de los demás modales centrados (z-60, bajo un `ConfirmarAccion`).
	 */
	import { untrack } from 'svelte';
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';

	import CancelSquareIcon from '$lib/components/icons/CancelSquareIcon.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as RadioGroup from '$lib/components/ui/radio-group/index.js';
	import { motivosDeInactividad, textoDeMotivo } from '$lib/reglas/reglas';
	import { avisarExito } from '$lib/state/avisos.svelte';
	import { ponerVerificacionAlCargar, tiposDocumentales, type TipoDocumentalGuardado } from '$lib/state/configuracion.svelte';
	import {
		cargarProcesos,
		conectoresDelProceso,
		estadoProcesos,
		otrosTiposDelProceso,
		procesoActivo,
		procesosConElTipo,
		type ProcesoGuardado
	} from '$lib/state/procesos.svelte';

	let {
		tipo,
		onCerrar
	}: {
		/** El tipo al que se le elige; `null` = cerrada. */
		tipo: TipoDocumentalGuardado | null;
		onCerrar: () => void;
	} = $props();

	const NINGUNO = 'ninguno';

	let elegido = $state(NINGUNO);
	const tipoId = $derived(tipo?.id ?? null);

	// Al abrirla se leen los procesos (otra persona pudo cambiar alguno) y la elección arranca en la que el tipo tiene puesta. Depende solo de QUÉ tipo es: la
	// biblioteca se vuelve a leer sola y no debe deshacer lo que se está eligiendo.
	$effect(() => {
		if (!tipoId) return;
		untrack(() => {
			elegido = tipo?.verificacionAlCargar?.procesoId ?? NINGUNO;
			void cargarProcesos();
		});
	});

	const actual = $derived(tipo?.verificacionAlCargar?.procesoId ?? NINGUNO);
	const procesos = $derived(tipoId ? procesosConElTipo(tipoId) : []);
	const lista = (nombres: string[]) => nombres.map((n) => `«${n}»`).join(', ');

	/** Por qué ese proceso no se puede ejecutar hoy, o `null` si se puede. */
	function porQueNo(p: ProcesoGuardado): string | null {
		const faltan = motivosDeInactividad(p.datos, tiposDocumentales).map(textoDeMotivo);
		if (faltan.length > 0) return `Inactivo. ${faltan.join('; ')}.`;
		return procesoActivo(p) ? null : 'Inactivo. Se desactivó desde el Motor de Reglas.';
	}

	/** Con qué verifica: los conectores que consulta, o solo los datos que se leyeron. */
	function conQue(p: ProcesoGuardado): string {
		const conectores = conectoresDelProceso(p);
		return conectores.length > 0 ? `Consulta ${lista(conectores)}.` : 'No consulta ninguna API: verifica solo con los datos leídos.';
	}

	/** Los otros documentos que necesita: al cargar el primero pueden no estar todavía. */
	function tambienUsa(p: ProcesoGuardado): string | null {
		const otros = otrosTiposDelProceso(p, tipoId ?? '').map((id) => tiposDocumentales.find((t) => t.id === id)?.nombre ?? 'un tipo documental que ya no existe');
		return otros.length > 0 ? `También usa ${lista(otros)}: si el expediente todavía no lo trae, pueden faltar datos.` : null;
	}

	/** El proceso que el tipo tiene puesto ya no sirve para él: se borró, o alguien le quitó el nodo de este tipo. */
	const perdido = $derived.by(() => {
		if (!estadoProcesos.cargada || actual === NINGUNO || procesos.some((p) => p.id === actual)) return null;
		const p = estadoProcesos.lista.find((x) => x.id === actual);
		return p ? `El proceso «${p.datos.nombre}», con el que se verificaban estos documentos, ya no usa este tipo documental.` : 'El proceso con el que se verificaban estos documentos ya no existe.';
	});

	function guardar() {
		if (!tipo || elegido === actual) return;
		const proceso = procesos.find((p) => p.id === elegido);
		ponerVerificacionAlCargar(tipo.id, proceso?.id ?? null);
		if (proceso) avisarExito('Verificación al cargar activada', `Los documentos de «${tipo.nombre}» se verifican con «${proceso.datos.nombre}» al terminar de leerse.`);
		else avisarExito('Verificación al cargar quitada', `Los documentos de «${tipo.nombre}» ya no se verifican al cargarse.`);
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
			data-testid="modal-verificacion-al-cargar"
			class="fixed top-1/2 left-1/2 z-60 flex max-h-[92vh] w-[92vw] max-w-171 -translate-x-1/2 -translate-y-1/2 flex-col gap-2 overflow-y-auto rounded-xl border border-border bg-card p-6 shadow-lg"
		>
			<div class="flex h-10 shrink-0 items-center gap-3 border-b border-border">
				<p class="min-w-0 flex-1 truncate text-sm text-muted-foreground" title={tipo?.nombre}>Tipo documental / {tipo?.nombre}</p>
				<button
					type="button"
					class="flex size-6 shrink-0 items-center justify-center text-[#475569] transition-colors hover:text-foreground dark:text-slate-300"
					data-testid="cerrar-verificacion-al-cargar"
					onclick={onCerrar}
				>
					<CancelSquareIcon />
					<span class="sr-only">Cerrar</span>
				</button>
			</div>

			<div class="flex shrink-0 items-start gap-3 py-2">
				<span class="flex size-10 shrink-0 items-center justify-center rounded-full border border-border bg-card text-primary">
					<ShieldCheck class="size-4" />
				</span>
				<div class="min-w-0">
					<DialogPrimitive.Title class="text-lg leading-relaxed font-medium text-foreground">Verificación al cargar</DialogPrimitive.Title>
					<DialogPrimitive.Description class="text-xs leading-relaxed text-muted-foreground">
						Al terminar de leerse un documento de este tipo en un expediente, se ejecuta solo el proceso que elijas y el documento muestra su veredicto: Cumple, Cumple con alerta, No
						cumple o Faltan datos.
					</DialogPrimitive.Description>
				</div>
			</div>

			<div class="flex flex-col gap-3 px-4 py-2">
				{#if perdido}
					<p
						class="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200"
						role="alert"
						data-testid="verificacion-perdida"
					>
						{perdido} Mientras no elijas otra opción, se quedan «Sin verificar».
					</p>
				{/if}

				<RadioGroup.Root bind:value={elegido} class="gap-2" aria-label="Con qué proceso se verifican">
					<label class="flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors {elegido === NINGUNO ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50'}">
						<RadioGroup.Item value={NINGUNO} class="mt-0.5" data-testid="verificacion-ninguna" />
						<span class="min-w-0">
							<span class="block text-sm font-medium text-foreground">Sin verificación</span>
							<span class="mt-0.5 block text-xs text-muted-foreground">Los documentos solo se leen. Los procesos se ejecutan a mano desde el expediente.</span>
						</span>
					</label>

					{#each procesos as p (p.id)}
						{@const motivo = porQueNo(p)}
						{@const otros = tambienUsa(p)}
						<label
							class="flex items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors {motivo ? 'cursor-not-allowed' : 'cursor-pointer'} {elegido === p.id
								? 'border-primary bg-primary/5'
								: motivo
									? 'border-border'
									: 'border-border hover:bg-muted/50'}"
							data-testid="opcion-de-verificacion"
							data-proceso-id={p.id}
						>
							<RadioGroup.Item value={p.id} class="mt-0.5" disabled={motivo !== null} />
							<span class="min-w-0">
								<span class="block text-sm font-medium break-words {motivo ? 'text-muted-foreground' : 'text-foreground'}">{p.datos.nombre}</span>
								<span class="mt-0.5 block text-xs text-muted-foreground" data-testid="verificacion-con-que">{conQue(p)}</span>
								{#if otros}<span class="mt-0.5 block text-xs text-muted-foreground" data-testid="verificacion-tambien-usa">{otros}</span>{/if}
								{#if motivo}<span class="mt-0.5 block text-xs text-amber-700 dark:text-amber-400" data-testid="verificacion-motivo">{motivo}</span>{/if}
							</span>
						</label>
					{/each}
				</RadioGroup.Root>

				{#if !estadoProcesos.cargada && !estadoProcesos.error}
					<p class="text-xs text-muted-foreground" role="status">Cargando los procesos de tu organización…</p>
				{:else if estadoProcesos.error}
					<p class="flex flex-wrap items-center gap-x-2 text-xs text-destructive dark:text-red-300" role="alert" data-testid="verificacion-error">
						No se pudieron leer los procesos: {estadoProcesos.error}
						<button type="button" class="font-medium underline underline-offset-2" onclick={() => void cargarProcesos()}>Reintentar</button>
					</p>
				{:else if procesos.length === 0}
					<p class="text-xs text-muted-foreground" data-testid="verificacion-sin-procesos">
						Ningún proceso usa este tipo documental todavía. Arma uno en <a href="/motor-de-reglas" class="font-medium text-primary underline-offset-2 hover:underline"
							>Configuración › Motor de Reglas</a
						>: agrega este tipo documental, conéctalo a «Consultar API» si lo valida un servicio externo y termina en su Resultado.
					</p>
				{/if}

				<p class="text-xs text-muted-foreground">Se aplica a los documentos que se carguen desde ahora. Los que ya están en un expediente se verifican con «Verificar», en su detalle.</p>
			</div>

			<div class="flex shrink-0 items-center justify-end gap-4 border-t border-border p-2.5">
				<Button type="button" variant="link" class="h-9.5 px-4 text-destructive dark:text-red-300" data-testid="cancelar-verificacion-al-cargar" onclick={onCerrar}>Cancelar</Button>
				<Button type="button" class="h-9.5 px-4" data-testid="guardar-verificacion-al-cargar" disabled={elegido === actual} onclick={guardar}>Guardar</Button>
			</div>
		</DialogPrimitive.Content>
	</DialogPrimitive.Portal>
</DialogPrimitive.Root>
