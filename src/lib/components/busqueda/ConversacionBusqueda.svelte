<script lang="ts">
	/**
	 * Búsqueda · la CONVERSACIÓN: las preguntas en orden, cada una con su respuesta, y la caja para la siguiente (NEX-611). Salió de /busqueda con NEX-612
	 * para usarse en dos lugares: la página del Módulo de uso (toda la organización) y el «Preguntar» de un expediente (`expediente`: el back fija ese
	 * expediente en la conexión y todas las vistas solo traen lo suyo).
	 *
	 * Cada pregunta nueva se entiende con las anteriores de la conversación: se manda el id que devolvió la anterior y el back le cuenta al modelo las
	 * preguntas y sus consultas, nunca los datos. Las anteriores se pliegan a una línea (el dato si la respuesta es uno, o cuántos renglones, y cómo se
	 * entendió) y se pueden desplegar; la última va completa (`RespuestaBusqueda`) con hasta tres preguntas para seguir. «Nueva conversación» empieza de
	 * cero (vuelven las sugeridas y las recientes, que siempre empiezan una). Si cambia la organización o el expediente con la conversación abierta,
	 * también: nunca se mezclan (el back tampoco lo permite).
	 *
	 * Enter manda la pregunta; Shift+Enter hace un salto de línea. Mientras se piensa, la caja y el botón se apagan: una pregunta a la vez.
	 *
	 * NEX-636 (Moibe, 2026-12-07): la conversación se guarda en la pestaña (`sessionStorage`, por persona y ámbito) y vuelve al recargar la página; se
	 * pierde al cerrar la pestaña o la sesión, o con «Nueva conversación». Tras «No me sirvió» se puede decir por qué (opcional).
	 */
	import { tick, untrack } from 'svelte';
	import { page } from '$app/state';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import Clock from '@lucide/svelte/icons/clock';
	import Info from '@lucide/svelte/icons/info';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import MessageSquarePlus from '@lucide/svelte/icons/message-square-plus';
	import Search from '@lucide/svelte/icons/search';

	import RespuestaBusqueda from '$lib/components/busqueda/RespuestaBusqueda.svelte';
	import AvisoRojo from '$lib/components/config/AvisoRojo.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import {
		AVISO_RECORTE,
		MAX_PREGUNTA,
		seRecortaAlPegar,
		MOSTRAR_INSTRUCCIONES,
		MOSTRAR_RECIENTES,
		MOSTRAR_SUGERENCIAS,
		claveDeConversacionGuardada,
		conversacionDe,
		ejemploDelMarcador,
		guardarConversacion,
		leerConversacion,
		limpiarPregunta,
		nuevoEstadoDeConversacion,
		resultadoDe,
		resumenDeTurno,
		sugerenciasDe,
		tabEscribeElEjemplo,
		type EstadoDeConversacion,
		type MotivoNo,
		type Reciente,
		type Resultado
	} from '$lib/busqueda/busqueda';

	let {
		organizacion,
		expediente = null,
		sugeridas,
		recientes = [],
		idCaja = 'pregunta',
		placeholder = 'Por ejemplo: ¿cuántos documentos hay por tipo documental?',
		aviso = 'Biblioratum busca solo en los datos ya extraídos de los documentos de tu organización. Lo que no está extraído no se puede responder. Puedes seguir preguntando sobre cada respuesta.',
		alPreguntar,
		conCaja = true,
		recientesPrimero = false,
		alRecuperar,
		estado = $bindable()
	}: {
		/** La organización de la sesión: si cambia, la conversación empieza de cero. */
		organizacion: string | null;
		/** NEX-612: el expediente desde el que se pregunta (null: toda la organización). Si cambia, la conversación también empieza de cero. */
		expediente?: string | null;
		/** Las preguntas para empezar («Prueba con:»), que se preguntan al picarlas. */
		sugeridas: string[];
		/** «Tus preguntas recientes» (NEX-609), para repetir una con un clic. */
		recientes?: Reciente[];
		/** El id de la caja (y de su etiqueta): uno distinto si hay más de una conversación en la página. */
		idCaja?: string;
		placeholder?: string;
		/** El texto del recuadro de antes de preguntar. */
		aviso?: string;
		/** Después de cada respuesta, con lo que se respondió (para volver a pedir las recientes, o para que /busqueda elija la pestaña). */
		alPreguntar?: (resultado: Resultado) => void;
		/**
		 * 2026-11-30 (las dos búsquedas en una página): sin caja propia, la página pregunta con `preguntar(texto)` desde la suya y pinta la pista y
		 * «Nueva conversación» junto a ella.
		 */
		conCaja?: boolean;
		/** La última pregunta arriba y las anteriores debajo (con la caja arriba de todo, la respuesta nueva queda a la vista). */
		recientesPrimero?: boolean;
		/** NEX-636: la conversación volvió de la pestaña al recargar la página (/busqueda enseña entonces sus pestañas de resultados). */
		alRecuperar?: (estado: EstadoDeConversacion) => void;
		/**
		 * La conversación (preguntas, respuestas, su id, la vista y lo valorado). Si la página la da con `bind:estado`, sobrevive a que este componente se
		 * desmonte (el panel de «Preguntar» del expediente lo desmonta al cerrarse); si no, es suya.
		 */
		estado?: EstadoDeConversacion;
	} = $props();

	const propio = $state(nuevoEstadoDeConversacion());
	const e = $derived(estado ?? propio);

	let valorando = $state(false);
	let errorValoracion = $state('');

	let pregunta = $state('');
	/** Lo último que se pegó no cupo y se recortó (NEX-635): se dice mientras la caja siga llena. */
	let recortado = $state(false);
	function alPegar(e: ClipboardEvent & { currentTarget: HTMLTextAreaElement }) {
		const caja = e.currentTarget;
		recortado = seRecortaAlPegar(pregunta, caja.selectionEnd - caja.selectionStart, e.clipboardData?.getData('text') ?? '');
	}
	$effect(() => {
		if (pregunta.length < MAX_PREGUNTA) recortado = false;
	});
	let caja = $state<HTMLTextAreaElement | null>(null);
	let raiz = $state<HTMLElement | null>(null);
	const enConversacion = $derived(e.turnos.length > 0);
	const pensando = $derived(e.turnos.length > 0 && e.turnos[e.turnos.length - 1].resultado === null);
	const lista = $derived(limpiarPregunta(pregunta));
	const marcador = $derived(enConversacion ? 'Sigue preguntando…' : placeholder);
	/** Lo que Tab escribe con la caja vacía (null cuando el marcador no trae un ejemplo). */
	const ejemplo = $derived(ejemploDelMarcador(marcador));
	const puedePreguntar = $derived(!pensando && lista.length > 0);

	// NEX-636: dónde se guarda la conversación de esta persona en este ámbito (sin sesión, no se guarda).
	const persona = $derived((page.data as { usuario?: { guid?: string } | null }).usuario?.guid ?? null);
	const claveGuardada = $derived(persona ? claveDeConversacionGuardada(persona, `${organizacion ?? ''}|${expediente ?? ''}`) : null);
	function almacen(): Storage | null {
		try {
			return window.sessionStorage;
		} catch {
			return null;
		}
	}

	/** Si no hay conversación en pantalla y la pestaña guardó una de este ámbito (se recargó la página), vuelve. */
	function recuperar() {
		if (!claveGuardada || e.turnos.length > 0) return;
		const guardada = leerConversacion(almacen(), claveGuardada);
		if (!guardada) return;
		Object.assign(e, guardada);
		alRecuperar?.(e);
	}

	// Si cambia la organización de la sesión o el expediente con la conversación abierta, empieza de cero: nunca se mezclan. El ámbito se guarda en el
	// estado, así que también se nota si cambió mientras este componente no estaba montado.
	$effect.pre(() => {
		const ambito = `${organizacion ?? ''}|${expediente ?? ''}`;
		untrack(() => {
			if (e.ambito !== null && ambito !== e.ambito) nuevaConversacion(false);
			e.ambito = ambito;
			recuperar();
		});
	});

	// Cada cambio de la conversación (una respuesta, una valoración, el orden o la vista) se guarda; sin nada contestado, se quita.
	$effect(() => {
		if (claveGuardada) guardarConversacion(almacen(), claveGuardada, e);
	});

	export function nuevaConversacion(enfocar = true) {
		e.turnos = [];
		e.conversacion = null;
		errorValoracion = '';
		if (enfocar) caja?.focus();
	}

	/** Que la pregunta se vea: si quedó fuera de la vista (o bajo la barra de arriba), se desplaza hasta su inicio (en la página o en el panel). */
	function mostrar(id: number) {
		const el = raiz?.querySelector<HTMLElement>(`[data-turno-id="${id}"]`);
		if (!el) return;
		const { top } = el.getBoundingClientRect();
		if (top >= 72 && top <= window.innerHeight - 200) return;
		el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
	}

	/**
	 * Pregunta dentro de la conversación (o empieza una). `desdeLaCaja`: se escribió en la caja, que entonces se vacía (la pregunta ya se ve arriba) y,
	 * con la respuesta, recupera el foco sin mover la vista (en teléfono no: abriría el teclado encima de la respuesta).
	 */
	export async function preguntar(texto = lista, desdeLaCaja = false) {
		if (pensando || !texto) return;
		const id = ++e.siguienteId;
		const enviada = e.conversacion;
		e.turnos.push({ id, pregunta: texto, resultado: null, orden: null, medida: null, abierto: false, reinicio: false });
		if (desdeLaCaja) pregunta = '';
		errorValoracion = '';
		await tick();
		mostrar(id);
		let resultado: Resultado;
		let enLaConversacion: string | null = null;
		try {
			const r = await fetch('/api/busqueda/preguntar', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ pregunta: texto, conversacion: enviada, ...(expediente ? { expediente } : {}) })
			});
			const cuerpo = await r.json().catch(() => null);
			resultado = resultadoDe(r.status, cuerpo);
			enLaConversacion = conversacionDe(cuerpo);
		} catch {
			resultado = { tipo: 'error', mensaje: 'No se pudo contactar al servidor. Revisa tu conexión e intenta de nuevo.' };
		}
		const turno = e.turnos.find((t) => t.id === id);
		if (!turno) return; // la conversación empezó de cero mientras se pensaba: esta respuesta ya no va
		turno.resultado = resultado;
		if (enLaConversacion) {
			// El servidor no encontró las preguntas anteriores (no se pudieron anotar): esta empezó otra conversación, y se dice.
			turno.reinicio = enviada !== null && enLaConversacion !== enviada;
			e.conversacion = enLaConversacion;
		}
		await tick();
		mostrar(id);
		if (desdeLaCaja && !matchMedia('(pointer: coarse)').matches) caja?.focus({ preventScroll: true });
		alPreguntar?.(resultado);
	}

	async function valorar(id: string, util: boolean, motivo?: MotivoNo) {
		if (valorando) return;
		valorando = true;
		errorValoracion = '';
		try {
			const r = await fetch(`/api/busqueda/preguntas/${encodeURIComponent(id)}/valoracion`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ util, ...(motivo ? { motivo } : {}) })
			});
			if (r.ok) {
				e.valoraciones[id] = util;
				// NEX-636: cada valoración reemplaza el motivo (el back también): «Sí», o «No» sin motivo, lo quitan.
				if (motivo) e.motivos[id] = motivo;
				else delete e.motivos[id];
			} else {
				const cuerpo = await r.json().catch(() => null);
				errorValoracion = typeof cuerpo?.mensaje === 'string' && cuerpo.mensaje ? cuerpo.mensaje : 'No se pudo guardar tu respuesta. Intenta de nuevo.';
			}
		} catch {
			errorValoracion = 'No se pudo contactar al servidor. Intenta de nuevo.';
		} finally {
			valorando = false;
		}
	}

	function alTeclear(e: KeyboardEvent) {
		// Con la caja vacía, Tab escribe el ejemplo del marcador y el cursor se queda al final (2026-11-30).
		if (tabEscribeElEjemplo(e, pregunta, ejemplo)) {
			e.preventDefault();
			pregunta = ejemplo ?? '';
			void tick().then(() => caja?.setSelectionRange(pregunta.length, pregunta.length));
			return;
		}
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			void preguntar(lista, true);
		}
	}
</script>

<div bind:this={raiz} data-testid="conversacion-busqueda" data-expediente={expediente ?? ''}>
	{#if enConversacion}
		<!-- NEX-611: la conversación, de la primera pregunta a la última. Las anteriores, plegadas; la última, completa. -->
		<ol class="{conCaja ? 'mt-6' : ''} max-w-5xl" data-testid="conversacion" aria-label="Conversación">
			{#each recientesPrimero ? [...e.turnos].reverse() : e.turnos as turno, i (turno.id)}
				{@const esUltimo = turno.id === e.turnos[e.turnos.length - 1].id}
				<li
					class="scroll-mt-24 {i > 0 ? 'mt-6 border-t border-border pt-6' : ''}"
					data-testid="turno"
					data-turno-id={turno.id}
					data-ultimo={esUltimo ? 'si' : 'no'}
				>
					{#if esUltimo}
						<p class="text-sm text-muted-foreground" data-testid="pregunta-hecha">Pregunta: <span class="text-foreground">«{turno.pregunta}»</span></p>
						{#if turno.reinicio}
							<p class="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="conversacion-nueva">
								<Info class="size-3.5 shrink-0" aria-hidden="true" />
								No encontré tus preguntas anteriores, así que esta empezó una conversación nueva.
							</p>
						{/if}
						<div role="status" aria-live="polite" data-testid="respuesta">
							{#if turno.resultado === null}
								<p class="mt-2 flex items-center gap-2 text-sm text-muted-foreground" data-testid="pensando">
									<LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
									Pensando la respuesta…
								</p>
							{:else if turno.resultado.tipo === 'tabla'}
								{@const r = turno.resultado.respuesta}
								<RespuestaBusqueda
									respuesta={r}
									pregunta={turno.pregunta}
									bind:vista={e.vista}
									bind:orden={turno.orden}
									bind:medida={turno.medida}
									valoracion={r.preguntaId ? e.valoraciones[r.preguntaId] : undefined}
									motivo={r.preguntaId ? e.motivos[r.preguntaId] : undefined}
									{valorando}
									{errorValoracion}
									onValorar={valorar}
									sugerencias={sugerenciasDe(r.sugerencias, turno.pregunta)}
									onSeguir={(s) => preguntar(s)}
									deshabilitado={pensando}
								/>
							{:else if turno.resultado.tipo === 'tope'}
								<div
									class="mt-3 flex max-w-2xl items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
									data-testid="tope"
								>
									<Clock class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
									<div>
										<p class="font-medium">Por ahora no se puede preguntar más.</p>
										<p class="mt-0.5">{turno.resultado.mensaje}</p>
									</div>
								</div>
							{:else if turno.resultado.tipo === 'no_se_puede'}
								<div
									class="mt-3 flex max-w-2xl items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
									data-testid="no-se-puede"
								>
									<Info class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
									<div>
										<p class="font-medium">No se puede responder con los datos extraídos.</p>
										<p class="mt-0.5">{turno.resultado.mensaje}</p>
									</div>
								</div>
							{:else if turno.resultado.tipo === 'tardo'}
								<div
									class="mt-3 flex max-w-2xl items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
									data-testid="tardo"
								>
									<CircleAlert class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
									<div>
										<p class="font-medium">Tardó demasiado.</p>
										<p class="mt-0.5">{turno.resultado.mensaje}</p>
									</div>
								</div>
							{:else}
								<div class="mt-3 max-w-2xl">
									<AvisoRojo testid="error-busqueda" titulo="No se pudo responder">
										{turno.resultado.mensaje}
									</AvisoRojo>
								</div>
							{/if}
						</div>
					{:else}
						{@const resumen = resumenDeTurno(turno.resultado)}
						{@const desplegable = turno.resultado?.tipo === 'tabla' && turno.resultado.respuesta.filas.length > 0}
						<p class="text-sm text-muted-foreground" data-testid="pregunta-turno">Pregunta: <span class="text-foreground">«{turno.pregunta}»</span></p>
						<div class="mt-1 flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
							<p class="flex min-w-0 items-start gap-1.5 text-sm" data-testid="resumen-turno">
								{#if resumen.tono === 'aviso'}
									<Info class="mt-0.5 size-3.5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
								{:else if resumen.tono === 'error'}
									<CircleAlert class="mt-0.5 size-3.5 shrink-0 text-red-700 dark:text-red-400" aria-hidden="true" />
								{/if}
								<span>
									<span class="font-medium text-foreground tabular-nums">{resumen.destacado}</span>
									{#if resumen.texto}<span class="text-muted-foreground"> · {resumen.texto}</span>{/if}
								</span>
							</p>
							{#if desplegable}
								<button
									type="button"
									aria-expanded={turno.abierto}
									data-testid="ver-respuesta-turno"
									onclick={() => (turno.abierto = !turno.abierto)}
									class="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
								>
									{turno.abierto ? 'Ocultar la respuesta' : 'Ver la respuesta'}
									<ChevronDown class="size-3.5 transition-transform {turno.abierto ? 'rotate-180' : ''}" aria-hidden="true" />
								</button>
							{/if}
						</div>
						{#if turno.abierto && turno.resultado?.tipo === 'tabla'}
							{@const r = turno.resultado.respuesta}
							<div class="mt-2" data-testid="respuesta-anterior">
								<RespuestaBusqueda
									respuesta={r}
									pregunta={turno.pregunta}
									bind:vista={e.vista}
									bind:orden={turno.orden}
									bind:medida={turno.medida}
									valoracion={r.preguntaId ? e.valoraciones[r.preguntaId] : undefined}
									motivo={r.preguntaId ? e.motivos[r.preguntaId] : undefined}
									{valorando}
									onValorar={valorar}
								/>
							</div>
						{/if}
					{/if}
				</li>
			{/each}
		</ol>
	{/if}

	{#if conCaja}
	<form
		class="mt-6 max-w-5xl {enConversacion ? 'border-t border-border pt-6' : ''}"
		data-testid="formulario-busqueda"
		onsubmit={(e) => {
			e.preventDefault();
			void preguntar(lista, true);
		}}
	>
		<div class="max-w-3xl">
			<label for={idCaja} class="sr-only">{enConversacion ? 'Tu siguiente pregunta' : 'Tu pregunta'}</label>
			<span id="{idCaja}-pista-tab" class="sr-only">Con la caja vacía, Tab escribe el ejemplo: {ejemplo}</span>
			<div class="flex items-end gap-2">
				<Textarea
					id={idCaja}
					name="pregunta"
					data-testid="pregunta"
					bind:ref={caja}
					bind:value={pregunta}
					onkeydown={alTeclear}
					onpaste={alPegar}
					disabled={pensando}
					maxlength={MAX_PREGUNTA}
					rows={1}
					placeholder={marcador}
					aria-describedby={ejemplo ? `${idCaja}-pista-tab` : undefined}
					class="min-h-10 flex-1 bg-card"
				/>
				<Button type="submit" data-testid="preguntar" disabled={!puedePreguntar} class="h-10 gap-2">
					{#if pensando}
						<LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
						Pensando…
					{:else}
						<Search class="size-4" aria-hidden="true" />
						Preguntar
					{/if}
				</Button>
			</div>
			{#if pregunta.length >= MAX_PREGUNTA - 20}
				<p class="mt-1.5 text-xs text-muted-foreground" data-testid="largo-pregunta">{pregunta.length} de {MAX_PREGUNTA} caracteres</p>
			{/if}
			{#if recortado && pregunta.length >= MAX_PREGUNTA}
				<p class="mt-1 text-xs font-medium text-amber-800 dark:text-amber-300" role="status" data-testid="aviso-recorte">{AVISO_RECORTE}</p>
			{/if}
			{#if enConversacion}
				<div class="mt-2 flex flex-wrap items-center justify-between gap-2">
					<p class="text-xs text-muted-foreground" data-testid="pista-conversacion">
						Se entiende con tus preguntas anteriores: puedes decir «¿y de esas?» o «ahora por mes».
					</p>
					<Button variant="outline" size="sm" class="gap-1.5" data-testid="nueva-conversacion" disabled={pensando} onclick={() => nuevaConversacion()}>
						<MessageSquarePlus class="size-3.5" aria-hidden="true" />
						Nueva conversación
					</Button>
				</div>
			{/if}
		</div>
	</form>
	{/if}

	{#if !enConversacion && conCaja}
		<!-- Las preguntas sugeridas: picar una la pregunta (y empieza la conversación). Ocultas por ahora: `MOSTRAR_SUGERENCIAS`. -->
		{#if MOSTRAR_SUGERENCIAS}
		<div class="mt-3 flex max-w-3xl flex-wrap items-center gap-1.5" data-testid="sugeridas">
			<span class="text-xs text-muted-foreground">Prueba con:</span>
			{#each sugeridas as s (s)}
				<button
					type="button"
					data-testid="sugerida"
					onclick={() => preguntar(limpiarPregunta(s))}
					class="rounded-full border border-border bg-card px-2.5 py-1 text-xs text-foreground transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
				>
					{s}
				</button>
			{/each}
		</div>
		{/if}

		<!-- NEX-609: las últimas preguntas distintas de quien mira, para repetir una con un clic. Ocultas por ahora: `MOSTRAR_RECIENTES`. -->
		{#if MOSTRAR_RECIENTES && recientes.length > 0}
			<div class="mt-2 flex max-w-3xl flex-wrap items-center gap-1.5" data-testid="recientes">
				<span class="inline-flex items-center gap-1 text-xs text-muted-foreground">
					<Clock class="size-3.5" aria-hidden="true" />
					Tus preguntas recientes:
				</span>
				{#each recientes as reciente (reciente.id)}
					<button
						type="button"
						data-testid="reciente"
						title={reciente.pregunta}
						onclick={() => preguntar(limpiarPregunta(reciente.pregunta))}
						class="max-w-72 truncate rounded-full border border-dashed border-border bg-background px-2.5 py-1 text-xs text-foreground transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
					>
						{reciente.pregunta}
					</button>
				{/each}
			</div>
		{/if}

		<!-- El recuadro de inicio, oculto por ahora: `MOSTRAR_INSTRUCCIONES`. -->
		{#if MOSTRAR_INSTRUCCIONES}
			<div class="mt-6 max-w-5xl rounded-2xl border-2 border-dashed border-border px-6 py-8" data-testid="sin-pregunta">
				<p class="text-sm font-medium text-foreground">{MOSTRAR_SUGERENCIAS ? 'Escribe una pregunta o elige una de las sugeridas.' : 'Escribe una pregunta sobre los datos de tus documentos.'}</p>
				<p class="mt-2 text-xs text-muted-foreground">{aviso}</p>
			</div>
		{/if}
	{/if}
</div>
