<script lang="ts">
	import { confianzaCorta } from '$lib/expedientes/clasificador';
	/**
	 * UNA EJECUCIÓN abierta (2026-11-03, Moibe: «el listado de valores finales de la corrida»): con qué palabra terminó el proceso, la lista de valores
	 * finales, cómo salió cada regla y de qué documento y campo se tomó cada dato. Es la foto de cuando se corrió: aunque después se renombre o se
	 * edite el proceso, o se borre el expediente, aquí sigue diciendo lo que se corrió (HU-59: «el historial es inmutable»). Solo lee.
	 *
	 * Las ejecuciones NUEVAS se corren sobre el expediente completo y no traen expediente virtual (2026-11-05, Moibe: quitar los expedientes virtuales).
	 * Las VIEJAS sí: su virtual se nombra (en la descripción y en «Quién, sobre qué»), sin enlace, porque la pantalla del virtual ya no existe.
	 *
	 * Los renglones del historial no traen esta foto: se pide al abrirla (`/api/ejecuciones/<id>`), y quien lo abre le pasa `ejecucion` (o `null` mientras
	 * carga, o `error` si no se pudo).
	 *
	 * HU 5 de HITL (NEX-622): «Lo que faltó» dice el motivo de cada falta (Ausente, Ilegible, Sin leer, En duda o «No lo trae») y, a quien organiza
	 * (`acciones`), le ofrece resolverla desde aquí: «Cargar documento» abre la subida del expediente y «Revisar», el documento en «Revisar campos»; al
	 * terminar, este detalle vuelve a abrirse y cada falta dice cómo está AHORA (la foto no cambia). «Ejecutar de nuevo» corre el mismo proceso con lo que
	 * el expediente tenga entonces, y el detalle pasa a enseñar la ejecución nueva (`alEjecutarDeNuevo`).
	 *
	 * HU 6 de HITL (NEX-623): dice si se ejecutó con documentos sin revisar y si está «Desactualizada» (un documento que usó cambió después). Eso último se
	 * vuelve a leer cada vez que se abre, así al volver de «Revisar» ya lo dice. «Ejecutar de nuevo» con documentos que piden revisión primero lo avisa,
	 * con «Revisar» y «Ejecutar de todos modos», igual que «Ejecutar» en el expediente.
	 *
	 * HU 7 de HITL (NEX-624): si terminó en una salida que «Requiere decisión humana», dice «Por decidir» y, a quien puede decidir (`acciones.puedeDecidir`),
	 * le ofrece elegir el resultado final entre las salidas del proceso, con una justificación. A un resultado que no la pedía se le puede «Cuestionar
	 * resultado» igual. Ya decidida, el resultado que se enseña es el final, con «Decidido manualmente», el original, quién, cuándo y por qué.
	 *
	 * NEX-678: la VERIFICACIÓN de un documento (la que corre sola al cargarlo) es una ejecución más y se abre aquí, desde su veredicto o desde el historial. Dice
	 * de qué documento es y su veredicto, si el proceso le puso otra palabra; y «Consultas a APIs» trae la operación tal como se llamó y lo que respondió. En vez
	 * de «Ejecutar de nuevo» ofrece «Volver a verificar» («Reintentar» si faltaron datos), que corre sobre ese mismo documento.
	 */
	import { tick, untrack } from 'svelte';
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import Flag from '@lucide/svelte/icons/flag';
	import Gavel from '@lucide/svelte/icons/gavel';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import ScanSearch from '@lucide/svelte/icons/scan-search';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import Upload from '@lucide/svelte/icons/upload';

	import CancelSquareIcon from '$lib/components/icons/CancelSquareIcon.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import {
		CLASE_DE_FALTA,
		CLASE_DEL_CASO,
		DECIDIDO_MANUALMENTE,
		MAX_JUSTIFICACION,
		decidirResultado,
		opcionesDeDecision,
		resultadoFinal,
		ETIQUETA_DE_ESTADO,
		TEXTO_DE_FALTA,
		TEXTO_DEL_CASO,
		camposDeFalta,
		cuantosSinRevisar,
		documentosSinRevisar,
		etiquetaDeFalta,
		llamadasDeCorrida,
		respuestaDeConsulta,
		textoDeDesactualizada,
		textoDeEjecutadaSinRevisar,
		textoDelAvisoDeDudas,
		type Desactualizacion,
		fechaYHora,
		textoDeMotivos,
		valorParaVer,
		type AccionesDeEjecucion,
		type EjecucionCompleta
	} from '$lib/ejecuciones/ejecuciones';
	import { requiereRevisionEnExpediente, textoDeVerificacion, type DocumentoDeExpediente } from '$lib/expedientes/expedientes';
	import { ETIQUETA_DEL_VEREDICTO } from '$lib/expedientes/veredicto';
	import type { FaltaDeCorrida } from '$lib/reglas/ejecutar';

	let {
		abierto = $bindable(false),
		ejecucion,
		error = '',
		documentos,
		acciones,
		alEjecutarDeNuevo
	}: {
		abierto: boolean;
		/** La ejecución, o `null` mientras se lee. */
		ejecucion: EjecucionCompleta | null;
		/** Por qué no se pudo abrir; vacío si no hubo problema. */
		error?: string;
		/** Los documentos que el expediente tiene AHORA, para decir cómo está cada falta (HU 5 de HITL). Sin ellos no se dice. */
		documentos?: DocumentoDeExpediente[];
		/** Solo quien organiza: cargar, revisar y ejecutar de nuevo desde aquí. */
		acciones?: AccionesDeEjecucion;
		/** Se ejecutó de nuevo: quien abrió el detalle pasa a enseñar la ejecución nueva. */
		alEjecutarDeNuevo?: (nueva: EjecucionCompleta) => void;
	} = $props();

	// ── HU 5 de HITL: completar el expediente desde aquí ──
	let reejecutando = $state(false);
	let errorAlEjecutar = $state('');
	/** La ejecución que salió de «Ejecutar de nuevo», para decirlo arriba mientras se ve. */
	let nuevaId = $state<string | null>(null);
	/** La caja del detalle, para subir al principio tras «Ejecutar de nuevo». */
	let contenido = $state<HTMLElement | null>(null);

	function cargar() {
		if (!acciones) return;
		abierto = false;
		acciones.cargar(() => (abierto = true));
	}
	function revisar(documentoId: string) {
		if (!acciones) return;
		abierto = false;
		acciones.revisar(documentoId, () => (abierto = true));
	}
	/** HU 6 de HITL: se pidió ejecutar de nuevo con documentos que piden revisión; se espera «Revisar» o «Ejecutar de todos modos». */
	let dudas = $state<{ id: string; nombre: string }[] | null>(null);
	function revisarDudas() {
		if (!acciones?.revisarPendientes) return;
		dudas = null;
		abierto = false;
		acciones.revisarPendientes(() => (abierto = true));
	}
	async function ejecutarDeNuevo(deTodosModos = false) {
		if (!acciones || !ejecucion || reejecutando) return;
		// Volver a verificar un documento no avisa de los que piden revisión: la primera vez corrió sola, y los demás del expediente no cuentan.
		const pendientes = ejecucion.documento ? [] : documentosSinRevisar(documentos);
		if (!deTodosModos && pendientes.length > 0) {
			dudas = pendientes;
			// Se pudo pedir desde el aviso de «Desactualizada», arriba: el aviso va al pie, a la vista.
			await tick();
			contenido?.querySelector('[data-testid="ejecucion-aviso-dudas"]')?.scrollIntoView({ block: 'nearest' });
			return;
		}
		dudas = null;
		reejecutando = true;
		errorAlEjecutar = '';
		const salida = await acciones.ejecutar(ejecucion.proceso.id, ejecucion.documento?.id);
		reejecutando = false;
		if (!salida.ok) {
			errorAlEjecutar = salida.error.mensaje;
			return;
		}
		nuevaId = salida.ejecucion.id;
		alEjecutarDeNuevo?.(salida.ejecucion);
		// Se ejecutó desde el pie del detalle: se sube al principio, donde se dice que esta es la nueva y con qué terminó.
		await tick();
		contenido?.scrollTo({ top: 0 });
	}
	const presente = (id: string | null) => Boolean(id && documentos?.some((d) => d.id === id));
	/** Cómo está AHORA lo que faltó: el documento ya se cargó, ya se revisó, sigue en duda o salió del expediente. `null` si no se sabe. */
	function ahora(f: FaltaDeCorrida): { texto: string; resuelto: boolean } | null {
		if (!documentos) return null;
		if (f.motivo === 'ausente') {
			const ya = documentos.filter((d) => d.tipoDocumental?.id === f.tipoId);
			return ya.length ? { texto: `Ya está en el expediente: ${ya.map((d) => `«${d.nombreOriginal}»`).join(', ')}.`, resuelto: true } : null;
		}
		// Unos metadatos que el archivo no trae no se arreglan revisando el documento: cómo está ahora no dice nada de ellos (NEX-694).
		if (!f.documentoId || f.motivo === 'sin_metadatos') return null;
		const d = documentos.find((x) => x.id === f.documentoId);
		if (!d) return { texto: 'Ese documento ya no está en el expediente.', resuelto: false };
		const estado = textoDeVerificacion(d.verificacion);
		if (!estado) return null;
		const resuelto = !requiereRevisionEnExpediente(d);
		return { texto: `Ahora: ${estado.etiqueta}.`, resuelto };
	}
	const conFaltas = $derived(Boolean(ejecucion?.detalle.faltas?.length || ejecucion?.detalle.faltantes.length));

	// HU 6 de HITL: «Desactualizada» se calcula al leer; al abrir (también al volver de «Revisar» o de la subida) se vuelve a pedir.
	let fresca = $state<{ id: string; desactualizada: Desactualizacion | null } | null>(null);
	async function refrescar(id: string) {
		try {
			const r = await fetch(`/api/ejecuciones/${encodeURIComponent(id)}`);
			if (!r.ok) return;
			const cuerpo = (await r.json().catch(() => null)) as { desactualizada?: Desactualizacion | null } | null;
			if (cuerpo && ejecucion?.id === id) fresca = { id, desactualizada: cuerpo.desactualizada ?? null };
		} catch {
			// Sin red se queda lo que ya traía.
		}
	}
	$effect(() => {
		if (!abierto || !ejecucion) return;
		const id = ejecucion.id;
		untrack(() => {
			dudas = null;
			void refrescar(id);
		});
	});
	const desactualizada = $derived(ejecucion ? (fresca?.id === ejecucion.id ? fresca.desactualizada : (ejecucion.desactualizada ?? null)) : null);
	/** El documento que verificó, si es la verificación de uno (NEX-678). */
	const verificado = $derived(ejecucion?.documento ?? null);
	const nombreDelVerificado = $derived(verificado?.nombre ?? 'un documento');
	/** Volver a correrla se puede si el proceso se ofrece hoy y, si es la verificación de un documento, si ese documento sigue en el expediente. */
	const puedeEjecutar = $derived(Boolean(ejecucion && acciones?.puedeEjecutar(ejecucion.proceso.id) && (!verificado || !documentos || presente(verificado.id))));

	// ── HU 7 de HITL: decidir sobre el resultado ──
	/** La ejecución con la decisión que se acaba de tomar aquí (la que llegó de quien abrió el detalle todavía no la trae). */
	let decidida = $state<EjecucionCompleta | null>(null);
	const vista = $derived(ejecucion && decidida?.id === ejecucion.id ? decidida : ejecucion);
	const resultadoQueVale = $derived(vista ? resultadoFinal(vista) : null);
	/** Cómo se llama volver a correrla: la de un documento se «verifica», y si faltaron datos (la API no contestó, por ejemplo) se «reintenta». */
	const deNuevo = $derived(!verificado ? 'Ejecutar de nuevo' : resultadoQueVale?.caso === 'sin' ? 'Reintentar' : 'Volver a verificar');
	const opciones = $derived(vista ? opcionesDeDecision(vista.salidas, vista.resultado.caso) : []);
	const puedeDecidir = $derived(Boolean(acciones?.puedeDecidir && vista && !vista.decision && opciones.length > 0));
	/** El formulario abierto: para la decisión que pedía, o para cuestionar un resultado que no la pedía. */
	let decidiendo = $state(false);
	let elegido = $state<string>('');
	let justificacion = $state('');
	let guardandoDecision = $state(false);
	let errorDecision = $state('');
	$effect(() => {
		if (!abierto || !ejecucion) return;
		const id = ejecucion.id;
		untrack(() => {
			if (decidida && decidida.id !== id) decidida = null;
			decidiendo = false;
			elegido = '';
			justificacion = '';
			errorDecision = '';
		});
	});
	async function abrirDecision() {
		decidiendo = true;
		elegido = opciones.length === 1 ? opciones[0].caso : '';
		errorDecision = '';
		await tick();
		contenido?.querySelector('[data-testid="ejecucion-decidir"]')?.scrollIntoView({ block: 'nearest' });
	}
	async function guardarDecision() {
		if (!vista || guardandoDecision) return;
		const caso = opciones.find((o) => o.caso === elegido)?.caso;
		if (!caso) {
			errorDecision = 'Elige el resultado final.';
			return;
		}
		if (!justificacion.trim()) {
			errorDecision = 'Escribe por qué eliges ese resultado.';
			return;
		}
		guardandoDecision = true;
		errorDecision = '';
		const salida = await decidirResultado(vista.id, caso, justificacion.trim());
		guardandoDecision = false;
		if (!salida.ok) {
			errorDecision = salida.mensaje;
			return;
		}
		decidida = salida.ejecucion;
		decidiendo = false;
		acciones?.alDecidir?.(salida.ejecucion);
	}

	/** Sobre qué se corrió, para la descripción: el expediente y, solo en una ejecución VIEJA, su expediente virtual. En un texto, y no con un bloque `{#if}`, para no depender de cómo se recortan los espacios de ese bloque. */
	const sobreQue = $derived(
		ejecucion ? `el expediente «${ejecucion.expediente.nombre}»${ejecucion.virtual ? ` (expediente virtual «${ejecucion.virtual.nombre}»)` : ''}` : ''
	);

	const ESTADO_DE_REGLA: Record<string, { texto: string; clase: string }> = {
		pasa: { texto: 'Pasa', clase: 'bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-400' },
		no_pasa: { texto: 'No pasa', clase: 'bg-destructive/10 text-destructive' },
		listo: { texto: 'Listo', clase: 'bg-muted text-foreground' },
		sin_valores: { texto: 'Sin valores', clase: 'bg-muted text-muted-foreground' },
		sin_conexion: { texto: 'Incompleta', clase: 'bg-muted text-muted-foreground' }
	};
</script>

<DialogPrimitive.Root bind:open={abierto}>
	<DialogPrimitive.Portal>
		<DialogPrimitive.Overlay class="supports-backdrop-filter:backdrop-blur-xs fixed inset-0 z-60 bg-black/10" />
		<DialogPrimitive.Content
			bind:ref={contenido}
			data-testid="modal-ejecucion"
			class="fixed top-1/2 left-1/2 z-60 flex max-h-[92vh] w-[92vw] max-w-171 -translate-x-1/2 -translate-y-1/2 flex-col gap-2 overflow-y-auto rounded-xl border border-border bg-card p-6 shadow-lg"
		>
			<div class="flex h-10 shrink-0 items-center gap-3 border-b border-border">
				<p class="min-w-0 flex-1 truncate text-sm text-muted-foreground">{verificado ? 'Verificación' : 'Ejecución'}{ejecucion ? ` / ${ejecucion.proceso.nombre}` : ''}</p>
				<DialogPrimitive.Close class="flex size-6 shrink-0 items-center justify-center text-[#475569] transition-colors hover:text-foreground dark:text-slate-300">
					<CancelSquareIcon />
					<span class="sr-only">Cerrar</span>
				</DialogPrimitive.Close>
			</div>

			{#if error}
				<DialogPrimitive.Title class="sr-only">Ejecución</DialogPrimitive.Title>
				<p class="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200" role="alert" data-testid="ejecucion-error">{error}</p>
			{:else if !ejecucion}
				<DialogPrimitive.Title class="sr-only">Ejecución</DialogPrimitive.Title>
				<p class="py-10 text-center text-sm text-muted-foreground" data-testid="ejecucion-cargando">Cargando…</p>
			{:else}
				<div class="flex shrink-0 items-center gap-3 py-2">
					<span class="flex size-10 shrink-0 items-center justify-center rounded-full border border-border bg-card text-primary">
						<Flag class="size-4" />
					</span>
					<div class="min-w-0">
						<DialogPrimitive.Title class="text-lg leading-relaxed font-medium text-foreground">{verificado ? 'Verificación' : 'Ejecución'} del {fechaYHora(ejecucion.ejecutadaEn)}</DialogPrimitive.Title>
						<DialogPrimitive.Description class="text-xs leading-relaxed text-muted-foreground">
							{#if verificado}
								Verificación de «{nombreDelVerificado}» con «{ejecucion.proceso.nombre}» (revisión {ejecucion.proceso.revision}) en {sobreQue}.
							{:else}
								{ejecucion.ejecutadaPor.nombre ?? 'Alguien'} ejecutó «{ejecucion.proceso.nombre}» (revisión {ejecucion.proceso.revision}) sobre {sobreQue}.
							{/if}
						</DialogPrimitive.Description>
					</div>
				</div>

				{#if nuevaId === ejecucion.id}
					<p class="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200" role="status" data-testid="ejecucion-nueva">
						{verificado
							? 'Se volvió a verificar con lo que el documento dice ahora. Esta es la verificación nueva; la anterior sigue en el historial.'
							: 'Se ejecutó de nuevo con lo que el expediente tiene ahora. Esta es la ejecución nueva; la anterior sigue en el historial.'}
					</p>
				{/if}

				<!-- La palabra con la que terminó el proceso. -->
				{@const final = resultadoQueVale ?? ejecucion.resultado}
				<section class="rounded-lg border border-border px-4 py-3" data-testid="ejecucion-resultado" data-caso={final.caso} data-original={ejecucion.resultado.caso} data-estado={ejecucion.estado} data-decidida={Boolean(vista?.decision)} data-por-decidir={Boolean(vista?.porDecidir)}>
					<p class="text-xs font-medium tracking-wide text-muted-foreground uppercase">{vista?.decision ? 'Resultado final' : 'Resultado'}</p>
					<div class="mt-1.5 flex flex-wrap items-center gap-3">
						<span class="rounded-md px-3 py-1 text-base font-semibold {CLASE_DEL_CASO[final.caso]}" data-testid="ejecucion-palabra">{final.texto}</span>
						{#if vista?.decision}
							<span class="rounded border border-primary/30 bg-primary/5 px-1.5 py-0.5 text-[11px] font-medium text-primary dark:border-primary/50 dark:bg-primary/15" data-testid="ejecucion-decidido-manualmente">{DECIDIDO_MANUALMENTE}</span>
						{:else if vista?.porDecidir}
							<span class="rounded border border-primary/30 bg-primary/5 px-1.5 py-0.5 text-[11px] font-medium text-primary dark:border-primary/50 dark:bg-primary/15" data-testid="ejecucion-por-decidir">Por decidir</span>
						{/if}
						<span class="text-sm text-muted-foreground">{vista?.decision ? '' : TEXTO_DEL_CASO[final.caso]}</span>
						<span class="ml-auto rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground" data-testid="ejecucion-estado">{ETIQUETA_DE_ESTADO[ejecucion.estado]}</span>
					</div>
					<!-- NEX-678: el veredicto son cuatro palabras fijas; si el proceso le puso otra a su salida, se dice cuál le toca al documento. -->
					{#if verificado && final.texto.trim().toLowerCase() !== ETIQUETA_DEL_VEREDICTO[final.caso].toLowerCase()}
						<p class="mt-2 text-sm text-foreground" data-testid="ejecucion-veredicto">Veredicto del documento: <span class="font-medium">{ETIQUETA_DEL_VEREDICTO[final.caso]}</span></p>
					{/if}
					<!-- HU 7 de HITL: la decisión ya tomada (o el cuestionamiento): el original, el final, quién, cuándo y por qué. -->
					{#if vista?.decision}
						{@const d = vista.decision}
						<dl class="mt-3 grid gap-x-6 gap-y-1.5 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs sm:grid-cols-2 dark:border-primary/40 dark:bg-primary/10" data-testid="ejecucion-decision" data-tipo={d.tipo}>
							<div>
								<dt class="text-muted-foreground">Resultado original</dt>
								<dd class="mt-0.5"><span class="rounded px-1.5 py-0.5 font-medium {CLASE_DEL_CASO[d.original.caso]}" data-testid="decision-original">{d.original.texto}</span></dd>
							</div>
							<div>
								<dt class="text-muted-foreground">{d.tipo === 'cuestionamiento' ? 'Resultado final (cuestionado)' : 'Resultado final (decidido)'}</dt>
								<dd class="mt-0.5"><span class="rounded px-1.5 py-0.5 font-medium {CLASE_DEL_CASO[d.final.caso]}" data-testid="decision-final">{d.final.texto}</span></dd>
							</div>
							<div>
								<dt class="text-muted-foreground">Decidió</dt>
								<dd class="mt-0.5 text-foreground" data-testid="decision-quien">{d.por.nombre ?? '—'} · {fechaYHora(d.en)}</dd>
							</div>
							<div class="sm:col-span-2">
								<dt class="text-muted-foreground">Justificación</dt>
								<dd class="mt-0.5 break-words whitespace-pre-line text-foreground" data-testid="decision-justificacion">{d.justificacion}</dd>
							</div>
						</dl>
					{:else if vista?.porDecidir}
						<div class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs text-foreground dark:border-primary/40 dark:bg-primary/10" data-testid="ejecucion-pide-decision">
							<Gavel class="size-3.5 shrink-0 text-primary" />
							<span class="min-w-0 flex-1 basis-60">
								{`El proceso terminó en «${ejecucion.resultado.texto}», que requiere decisión humana. `}{puedeDecidir ? 'Elige el resultado final y escribe por qué.' : 'Lo decide alguien con permiso para decidir (Administrador, Supervisor o Analista).'}
							</span>
							{#if puedeDecidir && !decidiendo}
								<Button size="sm" class="h-7 shrink-0 gap-1.5 px-3" data-testid="ejecucion-abrir-decision" onclick={abrirDecision}>
									<Gavel class="size-3.5" />
									Decidir
								</Button>
							{/if}
						</div>
					{/if}
					{#if decidiendo && vista && !vista.decision}
						<div class="mt-3 rounded-lg border border-border bg-card px-3 py-3" data-testid="ejecucion-decidir" data-tipo={vista.requiereDecision ? 'decision' : 'cuestionamiento'}>
							<p class="text-sm font-medium text-foreground">{vista.requiereDecision ? 'Decidir el resultado final' : 'Cuestionar el resultado'}</p>
							<p class="mt-0.5 text-xs text-muted-foreground">
								{vista.requiereDecision ? 'Elige con qué resultado se queda esta ejecución.' : `Terminó en «${vista.resultado.texto}». Elige el resultado que debió tener.`} El original se conserva en el historial.
							</p>
							<div class="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Resultado final">
								{#each opciones as o (o.caso)}
									<label
										class="flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm transition-colors {elegido === o.caso ? 'border-primary ring-2 ring-primary/30' : 'border-border hover:bg-muted/50'}"
										data-testid="decision-opcion"
										data-caso={o.caso}
									>
										<input type="radio" name="resultado-final-{vista.id}" class="size-3.5 accent-primary" value={o.caso} bind:group={elegido} />
										<span class="rounded px-1.5 py-0.5 font-medium {CLASE_DEL_CASO[o.caso]}">{o.texto}</span>
									</label>
								{/each}
							</div>
							<label class="mt-3 block text-xs font-medium text-muted-foreground" for="justificacion-{vista.id}">Justificación</label>
							<textarea
								id="justificacion-{vista.id}"
								data-testid="decision-justificacion-campo"
								rows="3"
								maxlength={MAX_JUSTIFICACION}
								bind:value={justificacion}
								placeholder="Por qué eliges ese resultado"
								class="mt-1 w-full resize-y rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary"
							></textarea>
							{#if errorDecision}
								<p class="mt-1.5 text-xs text-destructive" role="alert" data-testid="decision-error">{errorDecision}</p>
							{/if}
							<div class="mt-2 flex flex-wrap items-center justify-end gap-2">
								<Button size="sm" variant="link" class="h-8 px-2 text-muted-foreground" data-testid="decision-cancelar" onclick={() => (decidiendo = false)}>Cancelar</Button>
								<Button size="sm" class="h-8 gap-1.5 px-3" disabled={guardandoDecision} data-testid="decision-guardar" onclick={guardarDecision}>
									{#if guardandoDecision}<LoaderCircle class="size-3.5 animate-spin" />{:else}<Gavel class="size-3.5" />{/if}
									Guardar decisión
								</Button>
							</div>
						</div>
					{/if}
					<!-- NEX-650: qué reglas lo causaron (las corridas de antes no lo traen). -->
					{#if textoDeMotivos(ejecucion.detalle.motivos)}
						<p class="mt-2 text-sm text-muted-foreground" data-testid="ejecucion-motivos">{textoDeMotivos(ejecucion.detalle.motivos)}</p>
					{/if}
					<!-- HU 6 de HITL: con qué confianza salió y si todavía refleja el expediente. -->
					{#if ejecucion.sinRevisar}
						<p class="mt-2 flex items-start gap-2 text-xs text-amber-800 dark:text-amber-200" data-testid="ejecucion-sin-revisar">
							<TriangleAlert class="mt-px size-3.5 shrink-0" />{textoDeEjecutadaSinRevisar(ejecucion.sinRevisar, ejecucion.detalle.sinRevisar)}
						</p>
					{/if}
					{#if desactualizada}
						<div class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200" data-testid="ejecucion-desactualizada">
							<span class="rounded bg-amber-100 px-1.5 py-0.5 font-medium dark:bg-amber-900/60">Desactualizada</span>
							<span class="min-w-0 flex-1 basis-60" data-testid="ejecucion-desactualizada-texto">{textoDeDesactualizada(desactualizada, verificado ? 'verificarse' : 'ejecutarse')} El resultado puede ser otro.</span>
							{#if puedeEjecutar}
								<Button size="sm" variant="outline" class="h-7 shrink-0 gap-1.5 px-3" disabled={reejecutando} data-testid="ejecucion-desactualizada-de-nuevo" onclick={() => ejecutarDeNuevo()}>
									<RotateCw class="size-3.5" />
									{deNuevo}
								</Button>
							{/if}
						</div>
					{/if}
					{#if ejecucion.detalle.faltas?.length}
						<!-- HU 5 de HITL: cada falta con su motivo, cómo está ahora y qué hacer. -->
						<div class="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200" data-testid="ejecucion-faltantes">
							<p class="font-medium">Lo que faltó</p>
							<ul class="mt-1.5 flex flex-col gap-1.5">
								{#each ejecucion.detalle.faltas as f, i (i)}
									{@const hoy = ahora(f)}
									<li class="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md border border-amber-200 bg-card px-2.5 py-2 dark:border-amber-900" data-testid="falta" data-motivo={f.motivo} data-documento-id={f.documentoId ?? ''}>
										<span class="min-w-0 flex-1 basis-60">
											<span class="block text-sm font-medium text-foreground" data-testid="falta-que">
												{f.tipoNombre ?? f.etiqueta ?? 'Dato'}{#if f.documentoNombre}<span class="font-normal text-muted-foreground">{` · ${f.documentoNombre}`}</span>{/if}
											</span>
											<span class="block text-xs text-muted-foreground" data-testid="falta-por-que">
												{f.campos.length ? `Faltó: ${camposDeFalta(f)}. ` : ''}{f.detalle ?? TEXTO_DE_FALTA[f.motivo]}
											</span>
											{#if hoy}
												<span class="block text-xs {hoy.resuelto ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-800 dark:text-amber-200'}" data-testid="falta-ahora">{hoy.texto}</span>
											{/if}
										</span>
										<span class="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium {CLASE_DE_FALTA[f.motivo]}" data-testid="falta-motivo">{etiquetaDeFalta(f)}</span>
										{#if acciones && f.motivo === 'ausente'}
											<Button size="sm" variant="outline" class="h-7 shrink-0 gap-1.5 px-3" data-testid="falta-cargar" onclick={cargar}>
												<Upload class="size-3.5" />
												Cargar documento
											</Button>
										{:else if acciones && f.documentoId && f.motivo !== 'sin_metadatos' && presente(f.documentoId)}
											<Button size="sm" variant="outline" class="h-7 shrink-0 gap-1.5 px-3" data-testid="falta-revisar" onclick={() => revisar(f.documentoId ?? '')}>
												<ScanSearch class="size-3.5" />
												Revisar
											</Button>
										{/if}
									</li>
								{/each}
							</ul>
							{#if puedeEjecutar && ejecucion.detalle.faltas.some((f) => f.motivo !== 'sin_metadatos')}
								<p class="mt-2" data-testid="faltantes-ayuda">
									{verificado
										? `Cuando lo resuelvas, «${deNuevo}» (abajo) verifica el documento otra vez con lo que diga entonces.`
										: 'Cuando lo resuelvas, «Ejecutar de nuevo» (abajo) corre el proceso con lo que el expediente tenga entonces.'}
								</p>
							{/if}
						</div>
					{:else if ejecucion.detalle.faltantes.length > 0}
						<!-- Las ejecuciones de antes de la HU 5 solo traen las faltas en palabras. -->
						<div class="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200" data-testid="ejecucion-faltantes">
							<p class="font-medium">Lo que faltó</p>
							<ul class="mt-1 list-disc pl-4">
								{#each ejecucion.detalle.faltantes as f (f)}
									<li>{f}</li>
								{/each}
							</ul>
						</div>
					{/if}
				</section>

				<!-- Quién, sobre qué. -->
				<dl class="grid gap-x-6 gap-y-1.5 py-2 text-sm sm:grid-cols-2" data-testid="ejecucion-datos">
					<div><dt class="text-xs text-muted-foreground">Proceso</dt><dd class="text-foreground">{ejecucion.proceso.nombre}</dd></div>
					<div><dt class="text-xs text-muted-foreground">Expediente</dt><dd class="text-foreground">{ejecucion.expediente.nombre}</dd></div>
					{#if verificado}
						<div class="min-w-0"><dt class="text-xs text-muted-foreground">Documento verificado</dt><dd class="break-words text-foreground" data-testid="ejecucion-documento">{verificado.nombre ?? '—'}</dd></div>
					{/if}
					<!-- Solo en una ejecución VIEJA: las nuevas no se corren sobre un expediente virtual. -->
					{#if ejecucion.virtual}
						<div>
							<dt class="text-xs text-muted-foreground">Expediente virtual</dt>
							<dd class="text-foreground" data-testid="ejecucion-virtual">
								{ejecucion.virtual.nombre}
								{#if ejecucion.virtual.tipoNombre}<span class="text-muted-foreground"> · {ejecucion.virtual.tipoNombre}</span>{/if}
							</dd>
						</div>
					{/if}
					<!-- Una verificación corre sola: a nombre de quien subió el documento, o de quien pidió repetirla. -->
					<div><dt class="text-xs text-muted-foreground">{verificado ? 'A nombre de' : 'Ejecutó'}</dt><dd class="text-foreground">{ejecucion.ejecutadaPor.nombre ?? '—'}</dd></div>
				</dl>

				<!-- La lista de valores finales de la corrida. -->
				<section class="pt-2" data-testid="ejecucion-valores-finales">
					<h3 class="text-sm font-medium text-foreground">Valores finales</h3>
					{#if ejecucion.valoresFinales.length === 0}
						<p class="mt-1 text-sm text-muted-foreground" data-testid="sin-valores-finales">Este proceso no entrega valores finales: solo termina con su palabra.</p>
					{:else}
						<table class="mt-1.5 w-full table-fixed text-left text-sm">
							<thead>
								<tr class="border-y border-border text-xs text-muted-foreground">
									<th scope="col" class="w-1/3 py-2 pr-3 font-normal">Nombre</th>
									<th scope="col" class="py-2 pr-3 font-normal">Valor</th>
									<th scope="col" class="w-1/4 py-2 font-normal">De dónde sale</th>
								</tr>
							</thead>
							<tbody>
								{#each ejecucion.valoresFinales as f (f.nodoId)}
									<tr class="border-b border-border last:border-0" data-testid="valor-final-de-corrida" data-nodo={f.nodoId} data-estado={f.estado}>
										<td class="py-2 pr-3 align-top font-medium break-words text-foreground">{f.nombre}</td>
										<td class="py-2 pr-3 align-top break-words {f.estado === 'listo' ? 'text-foreground' : 'text-muted-foreground italic'}" data-testid="valor-final-valor">{valorParaVer(f)}</td>
										<td class="py-2 align-top text-xs break-words text-muted-foreground">{f.origen ?? '—'}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					{/if}
				</section>

				<!-- Cómo salió cada regla. -->
				<section class="pt-3" data-testid="ejecucion-reglas">
					<h3 class="text-sm font-medium text-foreground">Cómo salió cada regla</h3>
					{#if ejecucion.detalle.reglas.length === 0}
						<p class="mt-1 text-sm text-muted-foreground">El proceso no tiene reglas.</p>
					{:else}
						<ul class="mt-1.5 divide-y divide-border rounded-lg border border-border">
							{#each ejecucion.detalle.reglas as r (r.id)}
								<li class="px-3 py-2 text-sm" data-testid="regla-de-corrida" data-regla={r.id} data-estado={r.estado}>
									<div class="flex items-center gap-3">
										<span class="min-w-0 flex-1">
											<span class="block font-medium text-foreground">
												{r.etiqueta}
												<!-- NEX-613: con nombre propio, también qué regla es («Igual a #2»). Las ejecuciones de antes no lo traen. -->
												{#if r.tipo}<span class="ml-1 text-xs font-normal text-muted-foreground" data-testid="regla-tipo">{r.tipo}</span>{/if}
											</span>
											<span class="block text-xs text-muted-foreground">{r.texto}</span>
											<!-- «Parecido a»: por qué lo decidió la IA (ya se guardaba; el detalle no lo enseñaba). -->
											{#if r.parecido?.razon}
												<span class="block text-xs text-muted-foreground" data-testid="regla-razon-ia">{r.parecido.sinIA ? '' : 'IA: '}{r.parecido.razon}</span>
											{/if}
										</span>
										<span class="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium {ESTADO_DE_REGLA[r.estado]?.clase ?? 'bg-muted text-muted-foreground'}">{ESTADO_DE_REGLA[r.estado]?.texto ?? r.estado}</span>
									</div>
									<!-- Qué se comparó (2026-11-10, Moibe: incluir el valor fijo): lo que llegó a cada entrada y de dónde. Las ejecuciones de antes no lo traen. -->
									{#if r.entradas && r.entradas.length > 0}
										<table class="mt-1.5 w-full table-fixed text-left text-xs" data-testid="entradas-de-regla">
											<tbody>
												{#each r.entradas as e, i (i)}
													<tr class="border-t border-border" data-testid="entrada-de-regla">
														<td class="w-1/4 py-1 pr-3 align-top text-muted-foreground">{e.etiqueta}</td>
														<td class="py-1 pr-3 align-top break-words {e.valor === null ? 'text-muted-foreground italic' : 'font-medium text-foreground'}" data-testid="entrada-valor">{e.valor ?? 'sin dato'}</td>
														<td class="w-1/3 py-1 align-top break-words text-muted-foreground" data-testid="entrada-origen">{e.origen ?? 'sin conectar'}</td>
													</tr>
												{/each}
											</tbody>
										</table>
									{/if}
								</li>
							{/each}
						</ul>
					{/if}
				</section>

				<!-- «Consultar API» (2026-12-04): qué se le preguntó a cada API, con qué, qué respondió y qué datos se tomaron. Solo si el proceso consulta alguna. -->
				{#if ejecucion.detalle.consultas && ejecucion.detalle.consultas.length > 0}
					<section class="pt-3" data-testid="ejecucion-consultas">
						<h3 class="text-sm font-medium text-foreground">Consultas a APIs</h3>
						{#each llamadasDeCorrida(ejecucion.detalle.consultas) as q (q.id)}
							<div class="mt-2 rounded-lg border border-border px-3 py-2" data-testid="consulta-de-corrida" data-consulta={q.id} data-estatus={q.estatus ?? ''}>
								<p class="text-sm font-medium text-foreground">
									{q.conector || 'Conector'}
									<span class="font-normal text-muted-foreground">· {q.operacion || 'operación'}</span>
								</p>
								<table class="mt-1 w-full table-fixed text-left text-xs">
									<tbody>
										{#if q.metodo && q.ruta}
											<tr class="border-t border-border first:border-0">
												<td class="w-1/3 py-1 pr-3 align-top text-muted-foreground">Operación</td>
												<td class="py-1 align-top font-mono break-words text-foreground" data-testid="consulta-operacion">{q.metodo} {q.ruta}</td>
											</tr>
										{/if}
										{#each Object.entries(q.parametros) as [nombre, valor] (nombre)}
											<tr class="border-t border-border first:border-0">
												<td class="w-1/3 py-1 pr-3 align-top font-mono text-muted-foreground">{nombre}</td>
												<td class="py-1 align-top break-words text-foreground">{valor}</td>
											</tr>
										{/each}
										<tr class="border-t border-border first:border-0">
											<td class="w-1/3 py-1 pr-3 align-top text-muted-foreground">Respondió</td>
											<td class="py-1 align-top text-foreground" data-testid="consulta-estatus">{respuestaDeConsulta(q)}</td>
										</tr>
										{#each q.datos as d (d.id)}
											<tr class="border-t border-border">
												<td class="w-1/3 py-1 pr-3 align-top break-words text-muted-foreground">{d.campo}</td>
												<td class="py-1 align-top break-words {d.valor === null ? 'text-muted-foreground italic' : 'font-medium text-foreground'}" data-testid="consulta-valor">{d.valor ?? d.motivo ?? 'sin dato'}</td>
											</tr>
										{/each}
									</tbody>
								</table>
								{#if q.respuesta}
									<!-- NEX-678: «veo […] la respuesta recibida». La credencial ya viene tapada desde nexus_back. -->
									<p class="mt-2 text-xs text-muted-foreground">Respuesta recibida</p>
									<!-- Con foco propio: es una caja con desplazamiento y con el teclado también se tiene que poder leer entera. -->
									<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
									<pre tabindex="0" aria-label="Respuesta recibida de {q.conector || 'la API'}" class="mt-1 max-h-56 overflow-auto rounded-md border border-border bg-muted/40 p-2 text-[11px] leading-relaxed whitespace-pre-wrap break-words text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid="consulta-respuesta">{q.respuesta}</pre>
									{#if q.recortada}<p class="mt-1 text-[11px] text-muted-foreground" data-testid="consulta-recortada">Era más larga: se guardó solo el principio.</p>{/if}
								{/if}
							</div>
						{/each}
					</section>
				{/if}

				<!-- De qué documento y campo se tomó cada dato. -->
				<section class="pt-3 pb-1" data-testid="ejecucion-evidencia">
					<h3 class="text-sm font-medium text-foreground">De dónde salieron los datos</h3>
					{#each ejecucion.detalle.evidencia as e (e.tipoId)}
						<div class="mt-2 rounded-lg border border-border px-3 py-2" data-testid="evidencia-de-corrida" data-tipo={e.tipoId}>
							<p class="text-sm font-medium text-foreground">
								{e.tipoNombre}
								<span class="font-normal text-muted-foreground">
									·
									{#if e.documentoNombre}{e.documentoNombre}{:else}el expediente no traía este documento{/if}
									{#if e.origenTipo === 'clasificacion'}(solo clasificado: sin datos extraídos){/if}
								</span>
							</p>
							{#if e.campos.length > 0}
								<table class="mt-1 w-full table-fixed text-left text-xs">
									<tbody>
										{#each e.campos as c (c.campo)}
											<tr class="border-t border-border first:border-0">
												<td class="w-1/3 py-1 pr-3 align-top text-muted-foreground">{c.campo}</td>
												<td class="py-1 pr-3 align-top break-words text-foreground">{c.valores.length > 0 ? (c.forma === 'filas' ? `${c.valores.length} fila${c.valores.length === 1 ? '' : 's'}` : c.valores.join(', ')) : '—'}</td>
												<td class="w-24 py-1 text-right align-top text-muted-foreground">{[c.confianza !== null ? `${confianzaCorta(c.confianza)}%` : '', c.pagina !== null ? `pág. ${c.pagina}` : ''].filter(Boolean).join(' · ')}</td>
											</tr>
										{/each}
									</tbody>
								</table>
							{/if}
						</div>
					{/each}
					{#if ejecucion.detalle.evidencia.length === 0}
						<p class="mt-1 text-sm text-muted-foreground">El proceso no lee ningún documento.</p>
					{/if}
				</section>

				{#if dudas}
					<div class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200" role="alert" data-testid="ejecucion-aviso-dudas" data-cuantos={dudas.length}>
						<p class="font-medium">{`${cuantosSinRevisar(dudas.length).replace(/^./, (c) => c.toUpperCase())}`}</p>
						<p class="mt-0.5">{textoDelAvisoDeDudas(dudas)}</p>
						<div class="mt-2 flex flex-wrap items-center gap-2">
							{#if acciones?.revisarPendientes}
								<Button size="sm" class="h-7 gap-1.5 px-3" data-testid="ejecucion-dudas-revisar" onclick={revisarDudas}>
									<ScanSearch class="size-3.5" />
									Revisar
								</Button>
							{/if}
							<Button size="sm" variant="outline" class="h-7 px-3" data-testid="ejecucion-de-todos-modos" onclick={() => ejecutarDeNuevo(true)}>Ejecutar de todos modos</Button>
							<Button size="sm" variant="link" class="h-7 px-2 text-muted-foreground" data-testid="ejecucion-dudas-cancelar" onclick={() => (dudas = null)}>Cancelar</Button>
						</div>
					</div>
				{/if}
				<div class="flex shrink-0 flex-wrap items-center justify-end gap-2 pt-2">
					{#if errorAlEjecutar}
						<p class="mr-auto min-w-0 flex-1 basis-60 text-xs text-destructive" role="alert" data-testid="ejecutar-de-nuevo-error">{errorAlEjecutar}</p>
					{/if}
					<!-- HU 7 de HITL: un resultado que no pedía decisión también se puede cuestionar, y queda registrado igual. -->
					{#if puedeDecidir && !vista?.requiereDecision && !decidiendo}
						<Button variant="outline" class="mr-auto gap-1.5" data-testid="ejecucion-cuestionar" onclick={abrirDecision}>
							<Gavel class="size-4" />
							Cuestionar resultado
						</Button>
					{/if}
					{#if puedeEjecutar}
						<Button variant={conFaltas ? 'default' : 'outline'} class="gap-1.5" disabled={reejecutando} data-testid="ejecutar-de-nuevo" onclick={() => ejecutarDeNuevo()}>
							{#if reejecutando}
								<LoaderCircle class="size-4 animate-spin" />
								{verificado ? 'Verificando…' : 'Ejecutando…'}
							{:else}
								<RotateCw class="size-4" />
								{deNuevo}
							{/if}
						</Button>
					{/if}
					<DialogPrimitive.Close>
						{#snippet child({ props })}
							<Button {...props} variant="outline">Cerrar</Button>
						{/snippet}
					</DialogPrimitive.Close>
				</div>
			{/if}
		</DialogPrimitive.Content>
	</DialogPrimitive.Portal>
</DialogPrimitive.Root>
