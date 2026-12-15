<script lang="ts">
	/**
	 * Lo que se puede poner en el lienzo (motor de reglas, 2026-10-20): los tipos documentales, que son las entradas del proceso, los
	 * operadores, que son las reglas, los valores fijos, las consultas a APIs de los conectores (2026-12-04) y las salidas del proceso (valores finales y
	 * resultado).
	 *
	 * Va en MENÚS RETRAÍBLES, uno por grupo (2026-10-21): con quince operadores la lista era tan larga que la paleta pedía desplazarse
	 * un buen rato. Son ocho menús independientes —los tipos, los cinco grupos de operadores (desde el 2026-11-10 también «Fechas»), los valores y,
	 * desde el 2026-11-03, las salidas del proceso (el «Valor final» y el «Resultado»)—, abrir uno no cierra los demás, y TODOS arrancan retraídos: hay que abrir un grupo para ver lo que trae. Cada encabezado dice cuántos elementos tiene,
	 * para que se sepa qué hay detrás sin abrirlo. Lo abierto no se recuerda al salir de la página.
	 *
	 * Los tipos que se ofrecen son TODOS los tipos documentales ACTIVOS de la organización (2026-11-05, Moibe: «en el canvas desplegaremos todos los
	 * tipos documentales, y lo que se vierta dentro del canvas ahora básicamente será el delineador de cuáles son las entradas de un proceso»). Del
	 * 2026-11-03 al 2026-11-05 se filtraban por el esquema del tipo de expediente virtual elegido (y sin tipo elegido no se ofrecía ninguno); los
	 * expedientes virtuales ya no existen y el proceso corre sobre cualquier expediente, así que la paleta no filtra ni espera elección alguna.
	 *
	 * De los tipos, solo los ACTIVOS: un borrador todavía no se puede procesar y uno archivado ya no está en la biblioteca, así que
	 * una regla sobre ellos no tendría de dónde sacar datos. Cada uno se arrastra al lienzo o se agrega con un clic (el clic es
	 * también el camino de quien no puede arrastrar). Un tipo que ya está en el lienzo no se duplica: su fila lo dice y al pulsarla
	 * lleva a él. Un operador sí se puede poner las veces que haga falta.
	 *
	 * Si la biblioteca no se pudo leer, o todavía está cargando, el encabezado de los tipos lo dice aunque el menú esté retraído
	 * («Error», «…»): un fallo escondido detrás de un menú cerrado se confundiría con «no hay tipos».
	 */
	import BadgeCheck from '@lucide/svelte/icons/badge-check';
	import FileText from '@lucide/svelte/icons/file-text';
	import Globe from '@lucide/svelte/icons/globe';
	import Flag from '@lucide/svelte/icons/flag';
	import GripVertical from '@lucide/svelte/icons/grip-vertical';
	import { tick } from 'svelte';
	import { page } from '$app/state';

	import * as Accordion from '$lib/components/ui/accordion/index.js';
	import SimboloDeOperador from '$lib/components/reglas/SimboloDeOperador.svelte';
	import {
		GRUPOS_DE_OPERADORES,
		MIME_CONSTANTE,
		MIME_CONSULTA,
		MIME_OPERADOR,
		MIME_RESULTADO,
		MIME_TIPO_DOCUMENTAL,
		MIME_VALOR_FINAL,
		OPERADORES
	} from '$lib/reglas/reglas';
	import { estadoBiblioteca, etiquetaVersion, tiposDocumentales } from '$lib/state/configuracion.svelte';

	let {
		enLienzo,
		hayResultado,
		alAgregar,
		alAgregarOperador,
		alAgregarConstante,
		alAgregarConsulta,
		alAgregarValorFinal,
		alAgregarResultado
	}: {
		/** Ids de los tipos que ya tienen su nodo. */
		enLienzo: ReadonlySet<string>;
		/** Un clic en un tipo: lo agrega o, si ya está, lo enfoca. */
		alAgregar: (tipoId: string) => void;
		/** Un clic en un operador: agrega uno nuevo. */
		alAgregarOperador: (clave: string) => void;
		/** Un clic en «Valor fijo»: agrega uno nuevo. */
		alAgregarConstante: () => void;
		/** Un clic en «Consultar API»: agrega una consulta nueva (2026-12-04). */
		alAgregarConsulta: () => void;
		/** El proceso ya tiene su nodo de resultado (es uno solo): su fila lo dice y al pulsarla lleva a él. */
		hayResultado: boolean;
		/** Un clic en «Valor final»: agrega uno nuevo. */
		alAgregarValorFinal: () => void;
		/** Un clic en «Resultado»: lo agrega o, si ya está, lo enfoca. */
		alAgregarResultado: () => void;
	} = $props();

	const activos = $derived(tiposDocumentales.filter((t) => t.estado === 'activo'));

	/** Los menús que están abiertos (por su `value`). Vacío = todos retraídos, que es como arranca la paleta. */
	let abiertos = $state<string[]>([]);

	/** El botón del Resultado y si se está señalando (2026-11-03: «Guardar» sin Resultado manda a la persona aquí). */
	let botonResultado = $state<HTMLButtonElement>();
	let resaltado = $state(false);
	let relojResalte: ReturnType<typeof setTimeout> | undefined;

	/**
	 * Abre «Salidas del proceso» y señala el botón del Resultado (le da el foco y lo resalta unos segundos). Lo pide el lienzo cuando se pulsa
	 * «Guardar» y al proceso le falta su Resultado, que es obligatorio: decirlo no basta si la persona tiene que buscar dónde está.
	 */
	export async function mostrarResultado() {
		if (!abiertos.includes('salidas')) abiertos = [...abiertos, 'salidas'];
		await tick();
		await new Promise((resolver) => requestAnimationFrame(() => resolver(null)));
		botonResultado?.scrollIntoView({ block: 'nearest' });
		botonResultado?.focus();
		resaltado = true;
		clearTimeout(relojResalte);
		relojResalte = setTimeout(() => (resaltado = false), 3000);
	}

	/** La lista de tipos y si se está señalando (2026-11-04: «Guardar» sin ningún tipo documental manda a la persona aquí). */
	let listaDeTipos = $state<HTMLDivElement>();
	let resaltadoTipos = $state(false);
	let relojResalteTipos: ReturnType<typeof setTimeout> | undefined;

	/** Abre «Tipos documentales» y los señala unos segundos: sin al menos uno en el lienzo, el proceso no se guarda. */
	export async function mostrarTipos() {
		if (!abiertos.includes('tipos')) abiertos = [...abiertos, 'tipos'];
		await tick();
		await new Promise((resolver) => requestAnimationFrame(() => resolver(null)));
		listaDeTipos?.scrollIntoView({ block: 'nearest' });
		listaDeTipos?.querySelector<HTMLButtonElement>('[data-testid="tipo-de-paleta"]')?.focus();
		resaltadoTipos = true;
		clearTimeout(relojResalteTipos);
		relojResalteTipos = setTimeout(() => (resaltadoTipos = false), 3000);
	}

	/** Lo que dice el encabezado de los tipos a la derecha: cuántos hay, o por qué todavía no se sabe. */
	const cuentaDeTipos = $derived(
		estadoBiblioteca.errorCarga ? { texto: 'Error', malo: true } : !estadoBiblioteca.cargada ? { texto: '…', malo: false } : { texto: String(activos.length), malo: false }
	);

	function alArrastrar(e: DragEvent, mime: string, valor: string) {
		if (!e.dataTransfer) return;
		e.dataTransfer.setData(mime, valor);
		e.dataTransfer.effectAllowed = 'copy';
	}
</script>

<!-- El botón de cada menú: el título y, a la derecha, cuántos trae (la flechita la pone el acordeón). -->
{#snippet disparador(grupo: string, titulo: string, texto: string, malo: boolean, nivel: 2 | 3)}
	<Accordion.Trigger
		level={nivel}
		data-testid="grupo-paleta-boton"
		data-grupo={grupo}
		class="items-center gap-2 rounded-none px-4 py-3 text-sm font-semibold hover:bg-muted/50 hover:no-underline"
	>
		<span class="min-w-0 flex-1 truncate">{titulo}</span>
		<span
			data-testid="grupo-paleta-cuenta"
			class="shrink-0 rounded-full px-1.5 py-0.5 text-[11px] leading-none font-medium {malo ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground'}"
			>{texto}</span
		>
	</Accordion.Trigger>
{/snippet}

<aside class="flex w-64 shrink-0 flex-col border-r border-border bg-card" data-testid="paleta-tipos">
	<div class="flex-1 overflow-y-auto">
		<Accordion.Root type="multiple" bind:value={abiertos}>
			<!-- Los tipos documentales: las entradas del proceso -->
			<Accordion.Item value="tipos" class="border-border" data-testid="grupo-paleta" data-grupo="tipos">
				{@render disparador('tipos', 'Tipos documentales', cuentaDeTipos.texto, cuentaDeTipos.malo, 2)}
				<Accordion.Content class="px-0 pb-1 [&_p:not(:last-child)]:mb-0">
					<p class="px-4 pb-2 text-xs text-muted-foreground">
						Las entradas del proceso: los documentos que necesita del expediente. Arrástralos al lienzo o pulsa para agregarlos.
					</p>
					<div
						bind:this={listaDeTipos}
						data-testid="lista-de-tipos"
						data-resaltado={resaltadoTipos}
						class="mx-2 rounded-lg px-0 transition-shadow {resaltadoTipos ? 'ring-2 ring-primary/60' : ''}"
					>
						{#if estadoBiblioteca.errorCarga}
							<p class="px-2 py-3 text-xs text-destructive" data-testid="paleta-error">
								No se pudo leer la biblioteca: {estadoBiblioteca.errorCarga}
							</p>
						{:else if !estadoBiblioteca.cargada}
							<p class="px-2 py-3 text-xs text-muted-foreground" data-testid="paleta-cargando">Cargando…</p>
						{:else if activos.length === 0}
							<p class="px-2 py-3 text-xs text-muted-foreground" data-testid="paleta-vacia">
								No hay tipos documentales activos. Se activan en el Módulo de configuración.
							</p>
						{:else}
							<ul class="flex flex-col gap-1.5">
								{#each activos as tipo (tipo.id)}
									{@const puesto = enLienzo.has(tipo.id)}
									<li>
										<button
											type="button"
											draggable="true"
											data-testid="tipo-de-paleta"
											data-tipo-id={tipo.id}
											data-en-lienzo={puesto}
											title={puesto ? 'Ya está en el lienzo: pulsa para ir a él' : 'Arrástralo al lienzo o pulsa para agregarlo'}
											class="flex w-full cursor-grab items-center gap-2 rounded-lg border px-2 py-2 text-left transition-colors active:cursor-grabbing {puesto
												? 'border-primary/40 bg-primary/5'
												: 'border-border bg-card hover:bg-muted'}"
											ondragstart={(e) => alArrastrar(e, MIME_TIPO_DOCUMENTAL, tipo.id)}
											onclick={() => alAgregar(tipo.id)}
										>
											<GripVertical class="size-4 shrink-0 text-muted-foreground/60" />
											<FileText class="size-4 shrink-0 text-primary" />
											<span class="min-w-0 flex-1">
												<span class="block truncate text-sm font-medium text-foreground">{tipo.nombre}</span>
												<span class="block text-xs text-muted-foreground">
													{#if puesto}En el lienzo · {/if}{tipo.campos.length}
													{tipo.campos.length === 1 ? 'campo' : 'campos'}{etiquetaVersion(tipo.version) ? ` · v${etiquetaVersion(tipo.version)}` : ''}
												</span>
											</span>
										</button>
									</li>
								{/each}
							</ul>
						{/if}
					</div>
				</Accordion.Content>
			</Accordion.Item>

			<!-- Los operadores: las reglas. Esto NO es un menú: solo presenta a los grupos de abajo, y por eso se ve como una
			     etiqueta de sección (chica, en mayúsculas y sobre una franja) y no como los encabezados que se pulsan. -->
			<div class="border-b border-border bg-muted/40 px-4 py-2.5">
				<h2 class="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Operadores</h2>
				<p class="mt-0.5 text-xs text-muted-foreground">Las reglas. Conecta campos, valores o resultados a sus entradas.</p>
			</div>
			{#each GRUPOS_DE_OPERADORES as grupo (grupo.clave)}
				{@const delGrupo = OPERADORES.filter((o) => o.grupo === grupo.clave)}
				<Accordion.Item value={`operadores-${grupo.clave}`} class="border-border" data-testid="grupo-paleta" data-grupo={grupo.clave}>
					{@render disparador(grupo.clave, grupo.titulo, String(delGrupo.length), false, 3)}
					<Accordion.Content class="px-2 pb-1">
						<ul class="flex flex-col gap-1.5">
							{#each delGrupo as operador (operador.clave)}
								<li>
									<button
										type="button"
										draggable="true"
										data-testid="operador-de-paleta"
										data-operador={operador.clave}
										title="Arrástralo al lienzo o pulsa para agregarlo"
										class="flex w-full cursor-grab items-center gap-2 rounded-lg border border-border bg-card px-2 py-2 text-left transition-colors hover:bg-muted active:cursor-grabbing"
										ondragstart={(e) => alArrastrar(e, MIME_OPERADOR, operador.clave)}
										onclick={() => alAgregarOperador(operador.clave)}
									>
										<GripVertical class="size-4 shrink-0 text-muted-foreground/60" />
										<SimboloDeOperador {operador} />
										<span class="min-w-0 flex-1">
											<span class="block truncate text-sm font-medium text-foreground">{operador.etiqueta}</span>
											<span class="block text-xs text-muted-foreground">{operador.descripcion}</span>
										</span>
									</button>
								</li>
							{/each}
						</ul>
					</Accordion.Content>
				</Accordion.Item>
			{/each}

			<!-- Los valores fijos -->
			<Accordion.Item value="valores" class="border-border" data-testid="grupo-paleta" data-grupo="valores">
				{@render disparador('valores', 'Valores', '1', false, 2)}
				<Accordion.Content class="px-0 pb-1 [&_p:not(:last-child)]:mb-0">
					<p class="px-4 pb-2 text-xs text-muted-foreground">Un dato que escribes en la regla, como el «2» de «más de 2 socios».</p>
					<ul class="flex flex-col gap-1.5 px-2">
						<li>
							<button
								type="button"
								draggable="true"
								data-testid="constante-de-paleta"
								title="Arrástralo al lienzo o pulsa para agregarlo"
								class="flex w-full cursor-grab items-center gap-2 rounded-lg border border-border bg-card px-2 py-2 text-left transition-colors hover:bg-muted active:cursor-grabbing"
								ondragstart={(e) => alArrastrar(e, MIME_CONSTANTE, 'constante')}
								onclick={alAgregarConstante}
							>
								<GripVertical class="size-4 shrink-0 text-muted-foreground/60" />
								<span class="flex size-5 shrink-0 items-center justify-center rounded bg-primary/10 text-xs font-bold text-primary" aria-hidden="true">K</span>
								<span class="min-w-0 flex-1">
									<span class="block truncate text-sm font-medium text-foreground">Valor fijo</span>
									<span class="block text-xs text-muted-foreground">Un texto, un número, una fecha o un sí/no.</span>
								</span>
							</button>
						</li>
					</ul>
				</Accordion.Content>
			</Accordion.Item>

			<!-- «Consultar API» (2026-12-04): un dato que se le pide a una API de un conector de la organización. El ambiente que lo pida lo esconde (`OCULTAR_CONECTORES=1`, 2026-12-14). -->
			{#if !page.data.conectoresOcultos}
			<Accordion.Item value="conectores" class="border-border" data-testid="grupo-paleta" data-grupo="conectores">
				{@render disparador('conectores', 'Conectores', '1', false, 2)}
				<Accordion.Content class="px-0 pb-1 [&_p:not(:last-child)]:mb-0">
					<p class="px-4 pb-2 text-xs text-muted-foreground">Un dato que se le pide a una API de un tercero, como el estatus de un RFC en un padrón.</p>
					<ul class="flex flex-col gap-1.5 px-2">
						<li>
							<button
								type="button"
								draggable="true"
								data-testid="consulta-de-paleta"
								title="Arrástralo al lienzo o pulsa para agregarlo"
								class="flex w-full cursor-grab items-center gap-2 rounded-lg border border-border bg-card px-2 py-2 text-left transition-colors hover:bg-muted active:cursor-grabbing"
								ondragstart={(e) => alArrastrar(e, MIME_CONSULTA, 'consulta')}
								onclick={alAgregarConsulta}
							>
								<GripVertical class="size-4 shrink-0 text-muted-foreground/60" />
								<span class="flex size-5 shrink-0 items-center justify-center rounded bg-primary/10 text-primary" aria-hidden="true"><Globe class="size-3.5" /></span>
								<span class="min-w-0 flex-1">
									<span class="block truncate text-sm font-medium text-foreground">Consultar API</span>
									<span class="block text-xs text-muted-foreground">Llama a una operación de un conector y toma un dato de la respuesta.</span>
								</span>
							</button>
						</li>
					</ul>
				</Accordion.Content>
			</Accordion.Item>
			{/if}

			<!-- Lo que entrega el proceso al terminar: los valores finales y la palabra del resultado -->
			<Accordion.Item value="salidas" class="border-border" data-testid="grupo-paleta" data-grupo="salidas">
				{@render disparador('salidas', 'Salidas del proceso', '2', false, 2)}
				<Accordion.Content class="px-0 pb-1 [&_p:not(:last-child)]:mb-0">
					<p class="px-4 pb-2 text-xs text-muted-foreground">Lo que entrega el proceso al terminar: sus datos finales y la palabra del resultado.</p>
					<ul class="flex flex-col gap-1.5 px-2">
						<li>
							<button
								type="button"
								draggable="true"
								data-testid="valor-final-de-paleta"
								title="Arrástralo al lienzo o pulsa para agregarlo"
								class="flex w-full cursor-grab items-center gap-2 rounded-lg border border-border bg-card px-2 py-2 text-left transition-colors hover:bg-muted active:cursor-grabbing"
								ondragstart={(e) => alArrastrar(e, MIME_VALOR_FINAL, 'valor-final')}
								onclick={alAgregarValorFinal}
							>
								<GripVertical class="size-4 shrink-0 text-muted-foreground/60" />
								<span class="flex size-5 shrink-0 items-center justify-center rounded bg-primary/10 text-primary" aria-hidden="true"><Flag class="size-3" /></span>
								<span class="min-w-0 flex-1">
									<span class="block truncate text-sm font-medium text-foreground">Valor final</span>
									<span class="block text-xs text-muted-foreground">Un dato que entra a la lista de la corrida.</span>
								</span>
							</button>
						</li>
						<li>
							<button
								type="button"
								draggable="true"
								bind:this={botonResultado}
								data-testid="resultado-de-paleta"
								data-en-lienzo={hayResultado}
								data-resaltado={resaltado}
								title={hayResultado ? 'Ya está en el lienzo: pulsa para ir a él' : 'Arrástralo al lienzo o pulsa para agregarlo'}
								class="flex w-full cursor-grab items-center gap-2 rounded-lg border px-2 py-2 text-left transition-colors active:cursor-grabbing {resaltado
									? 'border-destructive ring-2 ring-destructive/40'
									: ''} {hayResultado ? 'border-primary/40 bg-primary/5' : 'border-border bg-card hover:bg-muted'}"
								ondragstart={(e) => alArrastrar(e, MIME_RESULTADO, 'resultado-final')}
								onclick={alAgregarResultado}
							>
								<GripVertical class="size-4 shrink-0 text-muted-foreground/60" />
								<span class="flex size-5 shrink-0 items-center justify-center rounded bg-primary/10 text-primary" aria-hidden="true"><BadgeCheck class="size-3.5" /></span>
								<span class="min-w-0 flex-1">
									<span class="block truncate text-sm font-medium text-foreground">Resultado</span>
									<span class="block text-xs text-muted-foreground">
										{#if hayResultado}En el lienzo · {/if}La palabra con la que termina el proceso.
									</span>
								</span>
							</button>
						</li>
					</ul>
				</Accordion.Content>
			</Accordion.Item>
		</Accordion.Root>
	</div>
</aside>
