<script lang="ts">
	/**
	 * «Ejecutar un proceso» DENTRO del expediente (2026-11-06, Moibe: «Ejecuciones ahora existirá dentro del Expediente [...] ahora ya no requerimos seleccionar
	 * el Expediente porque efectivamente ya estamos en el Expediente, por lo tanto solo tenemos que escoger el proceso y darle Play. Ubícalo en un lugar que
	 * tú consideres apropiado del Expediente»).
	 *
	 * Es la tarjeta «Ejecutar» de la pantalla de Ejecuciones sin el selector de expediente: un selector con los procesos ACTIVOS de la organización y el
	 * botón Play, que corre el proceso elegido con los datos REALES de los documentos de ESTE expediente (`POST /api/ejecuciones`, el mismo puente de
	 * siempre) y lo guarda en el historial. Lo que sale se enseña ahí mismo: la palabra con la que terminó el proceso, su estado y «Ver el detalle» (la misma
	 * ventana de Ejecuciones); o por qué NO se ejecutó (con tipos documentales repetidos: cuáles son; en este expediente quedan marcados).
	 *
	 * Va debajo del encabezado del expediente y antes de sus avisos y de los documentos: es una acción de TODO el expediente, no de un documento, y ahí queda
	 * siempre en el mismo sitio aunque los avisos aparezcan y desaparezcan. Solo la ve quien organiza (la página la monta con `puedeOrganizar`; Administrador,
	 * Supervisor, Analista y Operador) y nexus_back es quien manda: contesta 403 a cualquier otro rol.
	 *
	 * Desde el 2026-12-04 (Moibe: las tres pestañas del expediente) va en la pestaña «Ejecuciones», arriba del historial. Los documentos quedaron en OTRA
	 * pestaña, así que cuando no se ejecuta por tipos repetidos el aviso ya no dice «marcados abajo»: lleva a «Documentos» (`alVerDocumentos`).
	 *
	 * Desde el 2026-11-07 (Moibe: «quita ejecuciones de la sección aparte») esta tarjeta es lo ÚNICO que queda de Ejecuciones para correr un proceso: la pantalla
	 * aparte ya no existe, y el historial se mudó al final del expediente (`HistorialDeEjecuciones`), adonde lleva «Ver el historial».
	 *
	 * La elección y lo que salió viven aquí y NO se tiran con la recarga periódica del layout (cada 20 s vuelve a pedir `data`, y un `$effect` que lee props
	 * para «arrancar limpio» vació formularios el 2026-11-05): lo que salió se quita solo cuando se elige OTRO proceso o cuando los documentos del expediente
	 * cambian (`huella`, un texto: solo avisa si CAMBIA), porque era el resultado de lo que había. Mientras corre, el selector se apaga: así lo que llega es
	 * siempre de lo que se eligió.
	 *
	 * HU 6 de HITL (NEX-623): si el expediente tiene documentos que piden revisión (los de «Con dudas · N»), «Ejecutar» primero lo avisa, con cuántos y
	 * cuáles, y ofrece «Revisar» (los abre uno tras otro, `alRevisarPendientes`) o «Ejecutar de todos modos». Con el expediente Listo no hay aviso. Lo que
	 * salió dice si se hizo con documentos sin revisar y, si después cambió un documento que usó (según el historial recién leído), que está desactualizada,
	 * con «Ejecutar de nuevo».
	 */
	import { untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Play from '@lucide/svelte/icons/play';
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import ScanSearch from '@lucide/svelte/icons/scan-search';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';

	import EjecucionModal from '$lib/components/ejecuciones/EjecucionModal.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import {
		CLASE_DEL_CASO,
		ETIQUETA_DE_ESTADO,
		TEXTO_DEL_CASO,
		cuantosSinRevisar,
		documentosSinRevisar,
		motivoSinEjecutar,
		textoDeDesactualizada,
		textoDeMotivos,
		textoDelAvisoDeDudas,
		type AccionesDeEjecucion,
		type EjecucionCompleta,
		type EjecucionResumen,
		type NoSeEjecuto,
		type ProcesoOfrecido,
		DECIDIDO_MANUALMENTE,
		resultadoFinal
	} from '$lib/ejecuciones/ejecuciones';
	import type { DocumentoDeExpediente } from '$lib/expedientes/expedientes';

	let {
		expedienteId,
		expedienteNombre,
		procesos,
		procesosFallo = false,
		huella = '',
		alVerDocumentos,
		documentos,
		acciones,
		historial,
		alRevisarPendientes
	}: {
		expedienteId: string;
		expedienteNombre: string;
		/** Los procesos activos de la organización que se ofrecen (`leerProcesosOfrecidos`). */
		procesos: ProcesoOfrecido[];
		/** No se pudieron leer: no se afirma que «no hay procesos». */
		procesosFallo?: boolean;
		/** Qué documentos tiene el expediente ahora (sus ids juntos): si cambia, lo que salió de la última ejecución ya no es de lo que hay. */
		huella?: string;
		/** Lleva a la pestaña «Documentos» del expediente (2026-12-04): ahí están marcados los que tienen el tipo repetido. */
		alVerDocumentos?: () => void;
		/** HU 5 de HITL: los documentos de ahora, para que el detalle diga cómo está cada falta. */
		documentos?: DocumentoDeExpediente[];
		/** HU 5 de HITL: cargar, revisar y ejecutar de nuevo desde el detalle. */
		acciones?: AccionesDeEjecucion;
		/** HU 6 de HITL: el historial recién leído, para saber si lo que acaba de salir ya está desactualizado. */
		historial?: EjecucionResumen[];
		/** HU 6 de HITL: abre los documentos que piden revisión, uno tras otro. */
		alRevisarPendientes?: () => void;
	} = $props();

	let procesoId = $state('');
	const elegido = $derived(procesos.find((p) => p.id === procesoId) ?? null);
	/** Había uno elegido y ya no se ofrece (se desactivó o se borró mientras tanto). Con los procesos sin poder leerse no se sabe: no se dice. */
	const procesoAusente = $derived(procesoId !== '' && !elegido && !procesosFallo);
	const motivoApagado = $derived(motivoSinEjecutar(elegido));

	let ejecutando = $state(false);
	/** Lo que acaba de salir de ejecutar (con su detalle), para enseñarlo enseguida. */
	let ultima = $state<EjecucionCompleta | null>(null);
	/** Por qué NO se ejecutó, con sus palabras (y, con tipos repetidos, cuáles). */
	let noSeEjecuto = $state<NoSeEjecuto | null>(null);
	/** HU 6 de HITL: se pidió ejecutar con documentos que piden revisión; se espera «Revisar» o «Ejecutar de todos modos». */
	let dudas = $state<{ id: string; nombre: string }[] | null>(null);

	// Lo que salió (o por qué no) es de ESA elección y de ESOS documentos: al cambiar alguno se quita. Las dos llaves son texto: la recarga del layout trae `data`
	// entero con lo mismo y eso no debe borrar lo que acaba de salir.
	$effect(() => {
		void procesoId;
		void huella;
		untrack(() => {
			ultima = null;
			noSeEjecuto = null;
			dudas = null;
		});
	});

	/** Se picó Play sin haber elegido proceso: se dice qué falta en vez de no hacer nada (se quita en cuanto se elige uno). */
	let faltaElegir = $state(false);
	$effect(() => {
		if (procesoId) untrack(() => (faltaElegir = false));
	});

	async function ejecutar(deTodosModos = false) {
		if (ejecutando) return;
		if (!elegido) {
			if (procesos.length > 0) faltaElegir = true;
			return;
		}
		if (motivoApagado) return;
		// HU 6 de HITL: con documentos que piden revisión, primero se avisa (con el expediente Listo, nada).
		const pendientes = documentosSinRevisar(documentos);
		if (!deTodosModos && pendientes.length > 0) {
			dudas = pendientes;
			noSeEjecuto = null;
			return;
		}
		dudas = null;
		ejecutando = true;
		ultima = null;
		noSeEjecuto = null;
		try {
			const respuesta = await fetch('/api/ejecuciones', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ expedienteId, procesoId: elegido.id })
			});
			const cuerpo = await respuesta.json().catch(() => null);
			if (respuesta.ok) {
				ultima = cuerpo as EjecucionCompleta;
				// Ya quedó en el historial del expediente (`HistorialDeEjecuciones`, más abajo): se vuelve a leer para que aparezca enseguida. Lo que salió no se
				// pierde con esto: vive aquí y solo se quita al cambiar de proceso o de documentos.
				await invalidateAll().catch(() => {});
			} else {
				noSeEjecuto = { mensaje: cuerpo?.mensaje ?? 'No se pudo ejecutar el proceso.', codigo: cuerpo?.codigo, duplicados: cuerpo?.duplicados };
			}
		} catch {
			noSeEjecuto = { mensaje: 'No se pudo contactar al servidor. Intenta de nuevo.' };
		} finally {
			ejecutando = false;
		}
	}

	let modalAbierto = $state(false);
	/** El resultado que la ventana enseña: una COPIA del de la última ejecución al abrirla, para que la ventana no se quede «leyendo» si ese resultado se quita con ella abierta. */
	let enLaVentana = $state<EjecucionCompleta | null>(null);
	function verElDetalle() {
		if (!ultima) return;
		enLaVentana = ultima;
		modalAbierto = true;
	}

	function revisarDudas() {
		dudas = null;
		alRevisarPendientes?.();
	}
	/** Lo que acaba de salir, según el historial recién leído: si después cambió un documento que usó, ya no refleja el expediente. */
	const desactualizada = $derived(ultima ? (historial?.find((e) => e.id === ultima?.id)?.desactualizada ?? null) : null);
	/** HU 7 de HITL: la decisión que se tomó sobre lo que acaba de salir (desde «Ver el detalle»), según el historial recién leído. */
	const decisionDeUltima = $derived(ultima ? (historial?.find((e) => e.id === ultima?.id)?.decision ?? ultima.decision ?? null) : null);
	const finalDeUltima = $derived(ultima ? resultadoFinal({ resultado: ultima.resultado, decision: decisionDeUltima }) : null);

	/** Lo que dice el selector cerrado. */
	const textoDelSelector = $derived(elegido?.nombre ?? (procesosFallo ? 'No se pudieron leer los procesos' : procesos.length === 0 ? 'Sin procesos que ofrecer' : 'Elige un proceso'));
</script>

<section class="mt-3 rounded-lg border border-border bg-background px-4 py-3" data-testid="ejecutar-seccion" aria-labelledby="titulo-ejecutar-proceso">
	<div class="flex flex-wrap items-center gap-3">
		<span class="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-primary" aria-hidden="true">
			<Play class="size-4" />
		</span>
		<div class="min-w-0 flex-1 basis-56">
			<h3 id="titulo-ejecutar-proceso" class="text-sm font-medium text-foreground">Ejecutar un proceso</h3>
			<p class="text-xs text-muted-foreground">Elige un proceso y córrelo con los documentos de este expediente.</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			<Select.Root type="single" value={procesoId} onValueChange={(v) => (procesoId = v)} disabled={procesos.length === 0 || ejecutando}>
				<Select.Trigger class="h-9.5 w-64 max-w-full" data-testid="ejecutar-selector-proceso" aria-label="Proceso que se va a ejecutar" title={textoDelSelector}>
					<!-- Un nombre largo se corta con «…» dentro del selector, en vez de salirse y encimarse con «Ejecutar» (el nombre completo, al pasar el ratón). -->
					<span class="min-w-0 truncate">{textoDelSelector}</span>
				</Select.Trigger>
				<Select.Content>
					{#each procesos as pr (pr.id)}
						<Select.Item value={pr.id} label={pr.ejecutable ? pr.nombre : `${pr.nombre} (sin Resultado)`} data-testid="ejecutar-opcion-proceso" />
					{/each}
				</Select.Content>
			</Select.Root>
			<Button
				size="sm"
				class="h-9.5 shrink-0 gap-2 px-4 {!elegido || motivoApagado ? 'cursor-not-allowed opacity-50' : ''}"
				disabled={ejecutando}
				aria-disabled={!elegido || Boolean(motivoApagado) || ejecutando}
				data-testid="ejecutar-proceso"
				title={!elegido ? 'Elige primero el proceso que quieres ejecutar' : (motivoApagado ?? 'Ejecutar el proceso con los datos de los documentos de este expediente')}
				onclick={() => ejecutar()}
			>
				{#if ejecutando}
					<LoaderCircle class="size-4 animate-spin" />
					Ejecutando…
				{:else}
					<Play class="size-4" />
					Ejecutar
				{/if}
			</Button>
		</div>
	</div>

	<div aria-live="polite">
		{#if procesosFallo}
			<p class="mt-3 text-sm text-destructive" data-testid="ejecutar-sin-leer">No se pudieron leer los procesos. Recarga la página para intentarlo otra vez.</p>
		{:else if procesos.length === 0}
			<p class="mt-3 text-sm text-muted-foreground" data-testid="ejecutar-aviso">No hay procesos activos para ejecutar. Quien administra los crea en Configuración › Procesos.</p>
		{:else if procesoAusente}
			<p class="mt-3 text-sm text-muted-foreground" data-testid="ejecutar-aviso">Ese proceso ya no se ofrece. Elige otro de la lista.</p>
		{:else if faltaElegir}
			<p class="mt-3 text-sm text-muted-foreground" data-testid="ejecutar-aviso">Elige primero el proceso que quieres ejecutar en «{expedienteNombre}».</p>
		{/if}

		{#if motivoApagado}
			<p class="mt-3 flex items-start gap-2 text-sm text-amber-700 dark:text-amber-400" data-testid="ejecutar-no-se-puede" data-motivo="sin_resultado">
				<TriangleAlert class="mt-0.5 size-4 shrink-0" />
				<span>{motivoApagado}</span>
			</p>
		{/if}

		<!-- HU 6 de HITL: hay documentos sin revisar; se decide antes de ejecutar. -->
		{#if dudas}
			<div class="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200" role="alert" data-testid="ejecutar-aviso-dudas" data-cuantos={dudas.length}>
				<p class="flex items-center gap-2 font-medium"><TriangleAlert class="size-4 shrink-0" />{`${cuantosSinRevisar(dudas.length).replace(/^./, (c) => c.toUpperCase())} en «${expedienteNombre}»`}</p>
				<p class="mt-1" data-testid="ejecutar-aviso-dudas-texto">{textoDelAvisoDeDudas(dudas)}</p>
				<div class="mt-3 flex flex-wrap items-center gap-2">
					{#if alRevisarPendientes}
						<Button size="sm" class="h-8 gap-1.5 px-3" data-testid="ejecutar-dudas-revisar" onclick={revisarDudas}>
							<ScanSearch class="size-4" />
							Revisar
						</Button>
					{/if}
					<Button size="sm" variant="outline" class="h-8 px-3" data-testid="ejecutar-de-todos-modos" onclick={() => ejecutar(true)}>Ejecutar de todos modos</Button>
					<Button size="sm" variant="link" class="h-8 px-2 text-muted-foreground" data-testid="ejecutar-dudas-cancelar" onclick={() => (dudas = null)}>Cancelar</Button>
				</div>
			</div>
		{/if}

		<!-- Por qué NO se ejecutó. Con tipos repetidos, cuáles son: el expediente ya los trae marcados. -->
		{#if noSeEjecuto}
			<div
				class="mt-3 rounded-lg border px-4 py-3 text-sm {noSeEjecuto.codigo === 'duplicados' ? 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200' : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200'}"
				role="alert"
				data-testid={noSeEjecuto.codigo === 'duplicados' ? 'ejecutar-aviso-duplicados' : 'ejecutar-no-se-ejecuto'}
				data-codigo={noSeEjecuto.codigo ?? ''}
			>
				<p class="font-medium">{noSeEjecuto.codigo === 'duplicados' ? 'No se ejecutó: hay tipos documentales repetidos' : 'No se pudo ejecutar'}</p>
				<p class="mt-1">{noSeEjecuto.mensaje}</p>
				{#if noSeEjecuto.duplicados?.length}
					<ul class="mt-2 list-disc pl-5">
						{#each noSeEjecuto.duplicados as d (d.tipoId)}
							<li data-testid="ejecutar-duplicado" data-tipo={d.tipoId}>
								<span class="font-medium">{d.tipoNombre}</span>: {d.documentos.map((x) => x.nombre ?? 'sin nombre').join(', ')}
							</li>
						{/each}
					</ul>
					<p class="mt-2">
						Quita de «{expedienteNombre}» los documentos que sobren y vuelve a ejecutar. Los que tienen el tipo repetido están marcados en la pestaña
						{#if alVerDocumentos}<button
								type="button"
								class="rounded-sm font-medium underline underline-offset-2 outline-none hover:no-underline focus-visible:ring-3 focus-visible:ring-ring/50"
								data-testid="ejecutar-ver-documentos"
								onclick={alVerDocumentos}>Documentos</button
							>{:else}«Documentos»{/if}.
					</p>
				{/if}
			</div>
		{/if}

		<!-- Lo que acaba de salir. -->
		{#if ultima}
			{@const final = finalDeUltima ?? ultima.resultado}
			<div class="mt-3 rounded-lg border border-border bg-card px-4 py-3" data-testid="ejecutar-resultado" data-caso={final.caso} data-original={ultima.resultado.caso} data-estado={ultima.estado} data-decidida={Boolean(decisionDeUltima)} data-por-decidir={Boolean(ultima.porDecidir && !decisionDeUltima)} role="status">
				<p class="text-xs font-medium tracking-wide text-muted-foreground uppercase">{decisionDeUltima ? 'Resultado final de esta ejecución' : 'Resultado de esta ejecución'}</p>
				<div class="mt-1.5 flex flex-wrap items-center gap-3">
					<span class="rounded-md px-3 py-1 text-base font-semibold {CLASE_DEL_CASO[final.caso]}" data-testid="ejecutar-resultado-palabra">{final.texto}</span>
					{#if decisionDeUltima}
						<!-- HU 7 de HITL: lo decidió una persona; el original se conserva. -->
						<span class="rounded border border-primary/30 bg-primary/5 px-1.5 py-0.5 text-[11px] font-medium text-primary dark:border-primary/50 dark:bg-primary/15" data-testid="ejecutar-resultado-decidido">{DECIDIDO_MANUALMENTE}</span>
						<span class="text-sm text-muted-foreground">Original: <span class="line-through">{decisionDeUltima.original.texto}</span></span>
					{:else}
						{#if ultima.porDecidir}
							<span class="rounded border border-primary/30 bg-primary/5 px-1.5 py-0.5 text-[11px] font-medium text-primary dark:border-primary/50 dark:bg-primary/15" data-testid="ejecutar-resultado-por-decidir">Por decidir</span>
						{/if}
						<span class="text-sm text-muted-foreground">{ultima.porDecidir ? 'Requiere decisión humana: en «Ver el detalle» se elige el resultado final.' : TEXTO_DEL_CASO[ultima.resultado.caso]}</span>
					{/if}
					<span class="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">{ETIQUETA_DE_ESTADO[ultima.estado]}</span>
					<span class="ml-auto flex items-center gap-3">
						<a href="#historial-ejecuciones" class="text-sm text-primary underline-offset-2 hover:underline dark:text-blue-300" data-testid="ejecutar-ver-historial">Ver el historial</a>
						<Button variant="outline" size="sm" data-testid="ejecutar-ver-detalle" onclick={verElDetalle}>Ver el detalle</Button>
					</span>
				</div>
				<!-- NEX-650: qué reglas lo causaron, cuando no se cumplió, faltaron datos o terminó con alerta. -->
				{#if textoDeMotivos(ultima.detalle?.motivos)}
					<p class="mt-2 text-sm text-muted-foreground" data-testid="ejecutar-resultado-motivos">{textoDeMotivos(ultima.detalle?.motivos)}</p>
				{/if}
				<!-- HU 6 de HITL: con qué confianza salió, y si ya no refleja el expediente. -->
				{#if ultima.sinRevisar}
					<p class="mt-2 flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200" data-testid="ejecutar-resultado-sin-revisar">
						<TriangleAlert class="size-3.5 shrink-0" />{`Se ejecutó con ${cuantosSinRevisar(ultima.sinRevisar)}.`}
					</p>
				{/if}
				{#if desactualizada}
					<div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200" data-testid="ejecutar-resultado-desactualizada">
						<span class="rounded bg-amber-100 px-1.5 py-0.5 font-medium dark:bg-amber-900/60">Desactualizada</span>
						<span class="min-w-0 flex-1 basis-60">{textoDeDesactualizada(desactualizada)}</span>
						<Button size="sm" variant="outline" class="h-7 shrink-0 gap-1.5 px-3" data-testid="ejecutar-resultado-de-nuevo" disabled={ejecutando} onclick={() => ejecutar()}>
							<RotateCw class="size-3.5" />
							Ejecutar de nuevo
						</Button>
					</div>
				{/if}
			</div>
		{/if}
	</div>
</section>

<EjecucionModal
	bind:abierto={modalAbierto}
	ejecucion={enLaVentana}
	{documentos}
	{acciones}
	alEjecutarDeNuevo={(nueva) => {
		enLaVentana = nueva;
		if (nueva.proceso.id === procesoId) ultima = nueva;
	}}
/>
