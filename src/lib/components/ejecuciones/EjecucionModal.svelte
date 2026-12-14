<script lang="ts">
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
	 */
	import { tick, untrack } from 'svelte';
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import Flag from '@lucide/svelte/icons/flag';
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
		ETIQUETA_DE_ESTADO,
		ETIQUETA_DE_FALTA,
		TEXTO_DE_FALTA,
		TEXTO_DEL_CASO,
		camposDeFalta,
		cuantosSinRevisar,
		documentosSinRevisar,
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
		const pendientes = documentosSinRevisar(documentos);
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
		const salida = await acciones.ejecutar(ejecucion.proceso.id);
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
		if (!f.documentoId) return null;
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
	const puedeEjecutar = $derived(Boolean(ejecucion && acciones?.puedeEjecutar(ejecucion.proceso.id)));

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
				<p class="min-w-0 flex-1 truncate text-sm text-muted-foreground">Ejecución{ejecucion ? ` / ${ejecucion.proceso.nombre}` : ''}</p>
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
						<DialogPrimitive.Title class="text-lg leading-relaxed font-medium text-foreground">Ejecución del {fechaYHora(ejecucion.ejecutadaEn)}</DialogPrimitive.Title>
						<DialogPrimitive.Description class="text-xs leading-relaxed text-muted-foreground">
							{ejecucion.ejecutadaPor.nombre ?? 'Alguien'} ejecutó «{ejecucion.proceso.nombre}» (revisión {ejecucion.proceso.revision}) sobre {sobreQue}.
						</DialogPrimitive.Description>
					</div>
				</div>

				{#if nuevaId === ejecucion.id}
					<p class="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200" role="status" data-testid="ejecucion-nueva">
						Se ejecutó de nuevo con lo que el expediente tiene ahora. Esta es la ejecución nueva; la anterior sigue en el historial.
					</p>
				{/if}

				<!-- La palabra con la que terminó el proceso. -->
				<section class="rounded-lg border border-border px-4 py-3" data-testid="ejecucion-resultado" data-caso={ejecucion.resultado.caso} data-estado={ejecucion.estado}>
					<p class="text-xs font-medium tracking-wide text-muted-foreground uppercase">Resultado</p>
					<div class="mt-1.5 flex flex-wrap items-center gap-3">
						<span class="rounded-md px-3 py-1 text-base font-semibold {CLASE_DEL_CASO[ejecucion.resultado.caso]}" data-testid="ejecucion-palabra">{ejecucion.resultado.texto}</span>
						<span class="text-sm text-muted-foreground">{TEXTO_DEL_CASO[ejecucion.resultado.caso]}</span>
						<span class="ml-auto rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground" data-testid="ejecucion-estado">{ETIQUETA_DE_ESTADO[ejecucion.estado]}</span>
					</div>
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
							<span class="min-w-0 flex-1 basis-60" data-testid="ejecucion-desactualizada-texto">{textoDeDesactualizada(desactualizada)} El resultado puede ser otro.</span>
							{#if puedeEjecutar}
								<Button size="sm" variant="outline" class="h-7 shrink-0 gap-1.5 px-3" disabled={reejecutando} data-testid="ejecucion-desactualizada-de-nuevo" onclick={() => ejecutarDeNuevo()}>
									<RotateCw class="size-3.5" />
									Ejecutar de nuevo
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
												{f.campos.length ? `Faltó: ${camposDeFalta(f)}. ` : ''}{f.motivo === 'consulta' ? (f.detalle ?? TEXTO_DE_FALTA.consulta) : TEXTO_DE_FALTA[f.motivo]}
											</span>
											{#if hoy}
												<span class="block text-xs {hoy.resuelto ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-800 dark:text-amber-200'}" data-testid="falta-ahora">{hoy.texto}</span>
											{/if}
										</span>
										<span class="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium {CLASE_DE_FALTA[f.motivo]}" data-testid="falta-motivo">{ETIQUETA_DE_FALTA[f.motivo]}</span>
										{#if acciones && f.motivo === 'ausente'}
											<Button size="sm" variant="outline" class="h-7 shrink-0 gap-1.5 px-3" data-testid="falta-cargar" onclick={cargar}>
												<Upload class="size-3.5" />
												Cargar documento
											</Button>
										{:else if acciones && f.documentoId && presente(f.documentoId)}
											<Button size="sm" variant="outline" class="h-7 shrink-0 gap-1.5 px-3" data-testid="falta-revisar" onclick={() => revisar(f.documentoId ?? '')}>
												<ScanSearch class="size-3.5" />
												Revisar
											</Button>
										{/if}
									</li>
								{/each}
							</ul>
							{#if puedeEjecutar}
								<p class="mt-2" data-testid="faltantes-ayuda">Cuando lo resuelvas, «Ejecutar de nuevo» (abajo) corre el proceso con lo que el expediente tenga entonces.</p>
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
					<div><dt class="text-xs text-muted-foreground">Ejecutó</dt><dd class="text-foreground">{ejecucion.ejecutadaPor.nombre ?? '—'}</dd></div>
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

				<!-- «Consultar API» (2026-12-04): qué se le preguntó a cada API, con qué, qué respondió y qué dato se tomó. Solo si el proceso consulta alguna. -->
				{#if ejecucion.detalle.consultas && ejecucion.detalle.consultas.length > 0}
					<section class="pt-3" data-testid="ejecucion-consultas">
						<h3 class="text-sm font-medium text-foreground">Consultas a APIs</h3>
						{#each ejecucion.detalle.consultas as q (q.id)}
							<div class="mt-2 rounded-lg border border-border px-3 py-2" data-testid="consulta-de-corrida" data-consulta={q.id} data-estatus={q.estatus ?? ''}>
								<p class="text-sm font-medium text-foreground">
									{q.conector || 'Conector'}
									<span class="font-normal text-muted-foreground">· {q.operacion || 'operación'}</span>
								</p>
								<table class="mt-1 w-full table-fixed text-left text-xs">
									<tbody>
										{#each Object.entries(q.parametros) as [nombre, valor] (nombre)}
											<tr class="border-t border-border first:border-0">
												<td class="w-1/3 py-1 pr-3 align-top font-mono text-muted-foreground">{nombre}</td>
												<td class="py-1 align-top break-words text-foreground">{valor}</td>
											</tr>
										{/each}
										<tr class="border-t border-border first:border-0">
											<td class="w-1/3 py-1 pr-3 align-top text-muted-foreground">Respondió</td>
											<td class="py-1 align-top text-foreground" data-testid="consulta-estatus">{q.estatus ?? 'no se le preguntó'}</td>
										</tr>
										<tr class="border-t border-border">
											<td class="w-1/3 py-1 pr-3 align-top text-muted-foreground">{q.campo}</td>
											<td class="py-1 align-top break-words {q.valor === null ? 'text-muted-foreground italic' : 'font-medium text-foreground'}" data-testid="consulta-valor">{q.valor ?? q.motivo ?? 'sin dato'}</td>
										</tr>
									</tbody>
								</table>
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
												<td class="w-24 py-1 text-right align-top text-muted-foreground">{[c.confianza !== null ? `${Math.round(c.confianza)}%` : '', c.pagina !== null ? `pág. ${c.pagina}` : ''].filter(Boolean).join(' · ')}</td>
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
					{#if puedeEjecutar}
						<Button variant={conFaltas ? 'default' : 'outline'} class="gap-1.5" disabled={reejecutando} data-testid="ejecutar-de-nuevo" onclick={() => ejecutarDeNuevo()}>
							{#if reejecutando}
								<LoaderCircle class="size-4 animate-spin" />
								Ejecutando…
							{:else}
								<RotateCw class="size-4" />
								Ejecutar de nuevo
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
