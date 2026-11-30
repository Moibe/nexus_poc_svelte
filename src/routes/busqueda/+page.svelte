<script lang="ts">
	/**
	 * Búsqueda · UNA caja y dos pestañas de resultados (Moibe, 2026-11-30: «tu recomendación me parece excelente, házla»). Antes eran dos páginas:
	 * /busqueda (preguntar en lenguaje natural, NEX-607…617) y /busqueda/documentos (dónde aparece algo, épica 14), que ahora manda aquí.
	 *
	 * Se escribe una vez y se lanzan las dos a la vez:
	 *   · «Respuesta»: la pregunta va a la conversación (`ConversacionBusqueda`, sin caja propia): el modelo escribe la consulta, el servidor la revisa y
	 *     la corre con la conexión de solo lectura; llega como tabla (o gráfica) y se puede seguir preguntando. La última respuesta va arriba y las
	 *     anteriores, plegadas, debajo.
	 *   · «En documentos»: el mismo texto va a la búsqueda por significado en el texto de los documentos (`BusquedaEnDocumentos`), con sus filtros,
	 *     su orden y «Cargar más».
	 * Se abre «Respuesta»; si la respuesta no trajo nada útil (sin renglones, «no se puede responder», error, tope) y los documentos sí, la página pasa sola
	 * a «En documentos». Si la persona ya eligió una pestaña para esa búsqueda, no se la cambia. Nada adivina cuál de las dos usar: se enseñan ambas.
	 *
	 * La ven todos los roles que usan el producto, porque solo lee; nexus_back decide. «Preguntar» dentro de un expediente sigue siendo solo la
	 * conversación (acotada a ese expediente).
	 */
	import { tick, untrack } from 'svelte';
	import { goto, invalidate } from '$app/navigation';
	import { page } from '$app/state';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import BadgeCheck from '@lucide/svelte/icons/badge-check';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import MessageSquarePlus from '@lucide/svelte/icons/message-square-plus';
	import Search from '@lucide/svelte/icons/search';

	import BusquedaEnDocumentos from '$lib/components/busqueda/BusquedaEnDocumentos.svelte';
	import ConversacionBusqueda from '$lib/components/busqueda/ConversacionBusqueda.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import {
		MAX_PREGUNTA,
		MOSTRAR_INSTRUCCIONES,
		ejemploDelMarcador,
		limpiarPregunta,
		nuevoEstadoDeConversacion,
		preguntasSugeridas,
		tabEscribeElEjemplo,
		type Resultado
	} from '$lib/busqueda/busqueda';

	let { data } = $props();

	const sugeridas = $derived(preguntasSugeridas(data.tipos ?? []));

	type Pestana = 'respuesta' | 'documentos';

	let conversacion = $state<ConversacionBusqueda | null>(null);
	let documentos = $state<BusquedaEnDocumentos | null>(null);
	let estado = $state(nuevoEstadoDeConversacion());
	let texto = $state('');
	let caja = $state<HTMLTextAreaElement | null>(null);
	/** Si ya se buscó algo (antes de eso, debajo de la caja no hay nada). */
	let buscado = $state(false);
	let pestana = $state<Pestana>('respuesta');
	/** La persona eligió pestaña para esta búsqueda: ya no se le cambia sola. */
	let aMano = false;
	/** De la búsqueda en curso: si la respuesta trajo algo útil (null: todavía no llega) y cuántos documentos (null: todavía no). */
	let respuestaUtil: boolean | null = null;
	let enDocumentos: number | null = null;
	let buscandoDocumentos = $state(false);
	let totalDocumentos = $state(0);

	const pensando = $derived(estado.turnos.length > 0 && estado.turnos[estado.turnos.length - 1].resultado === null);
	const enConversacion = $derived(estado.turnos.length > 0);
	const lista = $derived(limpiarPregunta(texto));
	const marcador = $derived(enConversacion ? 'Sigue preguntando o busca otra cosa…' : 'Por ejemplo: ¿cuántas INE vencen este año?');
	/** Lo que Tab escribe con la caja vacía (null cuando el marcador no trae un ejemplo). */
	const ejemplo = $derived(ejemploDelMarcador(marcador));
	const puedeBuscar = $derived(!pensando && lista.length > 0);

	function decidir() {
		if (aMano) return;
		if (respuestaUtil === false && (enDocumentos ?? 0) > 0) pestana = 'documentos';
	}

	async function buscar() {
		const t = lista;
		if (!t || pensando) return;
		texto = '';
		buscado = true;
		pestana = 'respuesta';
		aMano = false;
		respuestaUtil = null;
		enDocumentos = null;
		await tick();
		void documentos?.buscar(t);
		void conversacion?.preguntar(t);
	}

	function alResponder(resultado: Resultado) {
		respuestaUtil = resultado.tipo === 'tabla' && resultado.respuesta.filas.length > 0;
		decidir();
		// La caja recupera el foco sin mover la vista (en teléfono no: abriría el teclado encima de la respuesta).
		if (!matchMedia('(pointer: coarse)').matches) caja?.focus({ preventScroll: true });
		// La pregunta ya quedó en la bitácora: lo que espera revisión (y las recientes, si se enseñan) se vuelven a pedir. Si falla, no pasa nada.
		void invalidate('busqueda:recientes').catch(() => undefined);
	}

	function alTerminarDocumentos(total: number) {
		enDocumentos = total;
		decidir();
	}

	function elegir(p: Pestana) {
		pestana = p;
		aMano = true;
	}

	function nuevaBusqueda() {
		conversacion?.nuevaConversacion(false);
		documentos?.limpiar();
		buscado = false;
		pestana = 'respuesta';
		caja?.focus();
	}

	function alTeclear(e: KeyboardEvent) {
		// Con la caja vacía, Tab escribe el ejemplo del marcador y el cursor se queda al final (2026-11-30).
		if (tabEscribeElEjemplo(e, texto, ejemplo)) {
			e.preventDefault();
			texto = ejemplo ?? '';
			void tick().then(() => caja?.setSelectionRange(texto.length, texto.length));
			return;
		}
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			void buscar();
		}
	}

	/*
	 * Lo que llega desde el buscador de la barra de arriba (`/busqueda?q=…`, 2026-11-30): es una búsqueda NUEVA (no sigue la conversación que hubiera),
	 * se lanza sola en las dos pestañas y el `?q=` se quita de la dirección, para que recargar la página no la repita.
	 */
	$effect(() => {
		const q = page.url.searchParams.get('q');
		if (q === null) return;
		untrack(() => {
			// Una navegación de verdad (reemplazando la entrada del historial), NO un `replaceState` superficial: con ese, la dirección «real» de
			// SvelteKit seguía trayendo `?q=` y cada vez que la página recargaba sus datos (al terminar una respuesta) la búsqueda se volvía a lanzar
			// sola, en bucle (visto en el navegador el 2026-11-30).
			const url = new URL(page.url);
			url.searchParams.delete('q');
			void goto(`${url.pathname}${url.search}`, { replaceState: true, noScroll: true, keepFocus: true });
			const t = limpiarPregunta(q);
			if (!t) return;
			if (estado.turnos.length || buscado) {
				conversacion?.nuevaConversacion(false);
				documentos?.limpiar();
			}
			texto = t;
			void buscar();
		});
	});

	/** Flechas izquierda y derecha entre las pestañas, como pide el patrón de pestañas. */
	function alTeclearPestana(e: KeyboardEvent) {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		e.preventDefault();
		const otra: Pestana = pestana === 'respuesta' ? 'documentos' : 'respuesta';
		elegir(otra);
		void tick().then(() => document.getElementById(`pestana-${otra}`)?.focus());
	}
</script>

<svelte:head><title>Biblioratum — Búsqueda</title></svelte:head>

<p class="text-xs text-muted-foreground">Uso / Búsqueda</p>
<div class="mt-2 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
	<div>
		<h1 class="text-2xl font-semibold text-foreground">Búsqueda</h1>
		{#if MOSTRAR_INSTRUCCIONES}
			<p class="mt-1.5 max-w-3xl text-sm text-muted-foreground">
				Pregunta con tus palabras: la respuesta llega como tabla (o gráfica) con los datos extraídos, y en «En documentos» ves en qué documento y en qué
				página aparece.
			</p>
		{/if}
	</div>
	{#if data.administra}
		<!-- Solo quien administra la organización aprueba ejemplos: el enlace dice cuántas respuestas útiles esperan revisión. -->
		<a
			href="/busqueda/ejemplos"
			data-testid="ir-a-ejemplos"
			class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
		>
			<BadgeCheck class="size-4 text-primary" aria-hidden="true" />
			Ejemplos de tu organización
			{#if data.porRevisar > 0}
				<span class="rounded-full bg-primary px-1.5 py-0.5 text-xs font-medium text-primary-foreground tabular-nums" data-testid="cuantas-por-revisar">
					{data.porRevisar} por revisar
				</span>
			{/if}
			<ArrowRight class="size-3.5 text-muted-foreground" aria-hidden="true" />
		</a>
	{/if}
</div>

<form
	class="mt-6 max-w-3xl"
	role="search"
	data-testid="formulario-busqueda"
	onsubmit={(e) => {
		e.preventDefault();
		void buscar();
	}}
>
	<label for="busqueda" class="sr-only">{enConversacion ? 'Tu siguiente pregunta o búsqueda' : 'Qué buscas'}</label>
	<span id="busqueda-pista-tab" class="sr-only">Con la caja vacía, Tab escribe el ejemplo: {ejemplo}</span>
	<div class="flex items-end gap-2">
		<Textarea
			id="busqueda"
			name="pregunta"
			data-testid="pregunta"
			bind:ref={caja}
			bind:value={texto}
			onkeydown={alTeclear}
			disabled={pensando}
			maxlength={MAX_PREGUNTA}
			rows={1}
			placeholder={marcador}
			aria-describedby={ejemplo ? 'busqueda-pista-tab' : undefined}
			class="min-h-10 flex-1 bg-card"
		/>
		<Button type="submit" data-testid="preguntar" disabled={!puedeBuscar} class="h-10 gap-2">
			{#if pensando}
				<LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
				Buscando…
			{:else}
				<Search class="size-4" aria-hidden="true" />
				Buscar
			{/if}
		</Button>
	</div>
	{#if texto.length >= MAX_PREGUNTA - 20}
		<p class="mt-1.5 text-xs text-muted-foreground" data-testid="largo-pregunta">{texto.length} de {MAX_PREGUNTA} caracteres</p>
	{/if}
	{#if enConversacion}
		<div class="mt-2 flex flex-wrap items-center justify-between gap-2">
			<p class="text-xs text-muted-foreground" data-testid="pista-conversacion">
				La respuesta se entiende con tus preguntas anteriores: puedes decir «¿y de esas?» o «ahora por mes».
			</p>
			<Button variant="outline" size="sm" class="gap-1.5" data-testid="nueva-conversacion" disabled={pensando} onclick={nuevaBusqueda}>
				<MessageSquarePlus class="size-3.5" aria-hidden="true" />
				Nueva búsqueda
			</Button>
		</div>
	{/if}
</form>

<!-- Las dos pestañas existen desde que se buscó algo; los dos paneles quedan montados (cambiar de pestaña no pierde nada) y solo se oculta el otro. -->
<div class="mt-6 max-w-5xl" hidden={!buscado} data-testid="resultados-busqueda">
	<div role="tablist" aria-label="Resultados" class="flex gap-6 border-b border-border">
		<button
			type="button"
			role="tab"
			id="pestana-respuesta"
			aria-selected={pestana === 'respuesta'}
			aria-controls="panel-respuesta"
			tabindex={pestana === 'respuesta' ? 0 : -1}
			data-testid="pestana-respuesta"
			onclick={() => elegir('respuesta')}
			onkeydown={alTeclearPestana}
			class="-mb-px inline-flex items-center gap-2 border-b-2 pb-2.5 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 {pestana ===
			'respuesta'
				? 'border-primary text-foreground dark:border-blue-300'
				: 'border-transparent text-muted-foreground hover:text-foreground'}"
		>
			Respuesta
			{#if pensando}<LoaderCircle class="size-3.5 animate-spin text-muted-foreground" aria-hidden="true" />{/if}
		</button>
		<button
			type="button"
			role="tab"
			id="pestana-documentos"
			aria-selected={pestana === 'documentos'}
			aria-controls="panel-documentos"
			tabindex={pestana === 'documentos' ? 0 : -1}
			data-testid="pestana-documentos"
			onclick={() => elegir('documentos')}
			onkeydown={alTeclearPestana}
			class="-mb-px inline-flex items-center gap-2 border-b-2 pb-2.5 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 {pestana ===
			'documentos'
				? 'border-primary text-foreground dark:border-blue-300'
				: 'border-transparent text-muted-foreground hover:text-foreground'}"
		>
			En documentos
			{#if buscandoDocumentos}
				<LoaderCircle class="size-3.5 animate-spin text-muted-foreground" aria-hidden="true" />
			{:else}
				<span class="rounded-md bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary tabular-nums dark:text-blue-300" data-testid="cuantos-documentos"
					>{totalDocumentos}</span
				>
			{/if}
		</button>
	</div>

	<div role="tabpanel" id="panel-respuesta" aria-labelledby="pestana-respuesta" class="pt-5" hidden={pestana !== 'respuesta'}>
		<ConversacionBusqueda
			bind:this={conversacion}
			bind:estado
			organizacion={data.organizacion ?? null}
			{sugeridas}
			recientes={data.recientes ?? []}
			conCaja={false}
			recientesPrimero
			alPreguntar={alResponder}
		/>
	</div>
	<div role="tabpanel" id="panel-documentos" aria-labelledby="pestana-documentos" class="pt-5" hidden={pestana !== 'documentos'}>
		<BusquedaEnDocumentos
			bind:this={documentos}
			bind:buscando={buscandoDocumentos}
			bind:total={totalDocumentos}
			tipos={data.opcionesTipos ?? []}
			estado={data.estadoIndice ?? null}
			alTerminar={alTerminarDocumentos}
		/>
	</div>
</div>
