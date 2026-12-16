<script lang="ts">
	/**
	 * El listado de expedientes COMO LISTA (2026-10-25, pedido de Moibe): una fila por expediente y una columna por cada cosa que se
	 * quiere ver de él. (Hasta el 2026-10-29 llevaba también el TIPO de expediente; el expediente dejó de tenerlo ese día. Del 2026-11-03
	 * al 2026-11-06 llevó su GRUPO; los grupos se quitaron «en aras de la simplicidad».)
	 *
	 * Cada encabezado es un botón que ordena por esa columna y, picado otra vez, invierte la dirección: `aria-sort` dice por cuál va
	 * (para quien no ve la flecha). Qué orden sale de cada clic lo decide `ordenAlPicar`; aquí solo se pinta. La fila entera es un
	 * enlace al detalle —el del nombre, estirado sobre toda la fila—, así que también se abre con el teclado, con clic medio y con
	 * «abrir en una pestaña nueva».
	 *
	 * Con `alBorrar` (solo quien organiza, 2026-11-10) cada fila lleva al final un bote de basura que pide borrar el expediente; va por encima del
	 * enlace estirado de la fila, así que picarlo no abre el expediente.
	 *
	 * «Estado» (NEX-668): «Listo» o «Con dudas · N», lo mismo que dice el expediente abierto, y «Por decidir» (hasta entonces junto al nombre). No ordena.
	 *
	 * Recibe los expedientes YA filtrados y ordenados. «Creado por» no es una columna: el servidor solo guarda el id de quien lo creó.
	 */
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ChevronsUpDown from '@lucide/svelte/icons/chevrons-up-down';
	import Trash2 from '@lucide/svelte/icons/trash-2';

	import RevisionDeExpediente from '$lib/components/expedientes/RevisionDeExpediente.svelte';
	import {
		COLUMNAS_EXPEDIENTES,
		columnaDeOrden,
		fechaCorta,
		formatearTamano,
		type ColumnaExpedientes,
		type Expediente,
		type OrdenExpedientes
	} from '$lib/expedientes/expedientes';

	let {
		expedientes,
		orden,
		alPicar,
		alBorrar
	}: {
		expedientes: Expediente[];
		orden: OrdenExpedientes;
		alPicar: (columna: ColumnaExpedientes) => void;
		/** Pedir borrar un expediente (abre la confirmación). Sin esto no hay bote de basura. */
		alBorrar?: (expediente: Expediente) => void;
	} = $props();

	const activa = $derived(columnaDeOrden(orden));

	/** Cuánto ocupa cada columna (la tabla es de ancho fijo para que un nombre largo se corte con «…» en vez de ensanchar la lista). */
	const ANCHO: Record<ColumnaExpedientes, string> = {
		nombre: 'w-[40%]',
		archivos: 'w-[11%]',
		peso: 'w-[12%]',
		creado: 'w-[17%]'
	};
</script>

<!-- `relative`: lo que va con `position: absolute` dentro de la tabla (el «Acciones» para el lector de pantalla) se queda dentro del recuadro que se
     desplaza. Sin él se medía contra la página, y en un teléfono la ensanchaba a lo que mide la tabla (758 px a 390, 2026-11-26). -->
<div class="relative mt-3 overflow-x-auto">
	<table class="w-full min-w-3xl table-fixed text-left text-sm" data-testid="tabla-expedientes">
		<caption class="sr-only">Expedientes de tu organización, ordenados por la columna marcada</caption>
		<thead>
			<tr class="border-y border-border text-xs text-muted-foreground">
				{#each COLUMNAS_EXPEDIENTES as c (c.columna)}
					{@const esta = activa.columna === c.columna}
					<th
						scope="col"
						class="py-1.5 pr-4 font-normal first:pl-2 {ANCHO[c.columna]}"
						aria-sort={esta ? (activa.direccion === 'asc' ? 'ascending' : 'descending') : undefined}
					>
						<button
							type="button"
							title="Ordenar por {c.etiqueta.toLowerCase()}"
							data-testid="ordenar-columna-{c.columna}"
							class="-ml-2 flex items-center gap-1 rounded-md px-2 py-1 text-left whitespace-nowrap transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 {esta
								? 'font-medium text-foreground'
								: ''}"
							onclick={() => alPicar(c.columna)}
						>
							{c.etiqueta}
							{#if !esta}
								<ChevronsUpDown class="size-3.5 shrink-0 opacity-40" aria-hidden="true" />
							{:else if activa.direccion === 'asc'}
								<ArrowUp class="size-3.5 shrink-0" aria-hidden="true" />
							{:else}
								<ArrowDown class="size-3.5 shrink-0" aria-hidden="true" />
							{/if}
						</button>
					</th>
					{#if c.columna === 'nombre'}<th scope="col" class="w-[20%] py-1.5 pr-4 font-normal">Estado</th>{/if}
				{/each}
				{#if alBorrar}
					<th scope="col" class="w-12 py-1.5"><span class="sr-only">Acciones</span></th>
				{/if}
			</tr>
		</thead>
		<tbody data-testid="filas-expedientes">
			{#each expedientes as expediente (expediente.id)}
				<tr
					class="relative border-b border-border transition-colors last:border-0 focus-within:bg-muted/50 hover:bg-muted/50"
					data-testid="fila-expediente"
				>
					<td class="py-3 pr-4 pl-2">
						<a
							href={`/expediente/${expediente.id}`}
							class="block outline-none after:absolute after:inset-0 focus-visible:after:rounded-lg focus-visible:after:ring-3 focus-visible:after:ring-ring/50"
						>
							<span class="block truncate font-medium text-foreground" data-testid="expediente-nombre" title={expediente.nombre}>
								{expediente.nombre}
							</span>
						</a>
					</td>
					<td class="py-2 pr-4" data-testid="expediente-estado">
						<span class="flex flex-wrap items-center gap-1">
							<RevisionDeExpediente revision={expediente.revision} />
							<!-- HU 7 de HITL: alguna ejecución espera que una persona decida el resultado. -->
							{#if expediente.porDecidir}<span class="inline-flex shrink-0 items-center rounded-sm border border-primary/30 bg-primary/5 px-1.5 py-px text-[11px] font-medium text-primary dark:border-primary/50 dark:bg-primary/15" title="Una ejecución terminó en una salida que requiere decisión humana" data-testid="expediente-por-decidir">Por decidir{#if expediente.porDecidir > 1}<span class="tabular-nums">{` · ${expediente.porDecidir}`}</span>{/if}</span>{/if}
							{#if !expediente.revision?.estado && !expediente.porDecidir}<span class="text-xs text-muted-foreground/60" title="Todavía no se ha procesado ninguno de sus documentos">—</span>{/if}
						</span>
					</td>
					<td class="py-3 pr-4 text-foreground tabular-nums" data-testid="expediente-archivos">{expediente.totalDocumentos}</td>
					<!-- Un servidor anterior al peso no lo manda: sin dato se calla, en vez de decir «0 MB» de algo que sí tiene documentos. -->
					<td class="py-3 pr-4 text-foreground tabular-nums" data-testid="expediente-peso">
						{expediente.tamanoBytes === undefined ? '—' : formatearTamano(expediente.tamanoBytes)}
					</td>
					<td class="py-3 pr-2 text-xs text-muted-foreground" data-testid="expediente-creado">{fechaCorta(expediente.creadoEn)}</td>
					{#if alBorrar}
						<td class="py-1.5 pr-2">
							<button
								type="button"
								data-testid="borrar-expediente"
								aria-label="Borrar «{expediente.nombre}»"
								title="Borrar expediente"
								class="relative z-10 ml-auto flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-destructive/10 hover:text-destructive focus-visible:ring-3 focus-visible:ring-ring/50"
								onclick={() => alBorrar?.(expediente)}
							>
								<Trash2 class="size-4" />
							</button>
						</td>
					{/if}
				</tr>
			{/each}
		</tbody>
	</table>
</div>
