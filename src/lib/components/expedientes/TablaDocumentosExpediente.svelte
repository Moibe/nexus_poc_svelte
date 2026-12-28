<script lang="ts">
	/**
	 * Los documentos de un expediente abierto como LISTA (Moibe, 2026-12-08: «en expedientes también quiero vista de lista, no solo de mosaico»). Una fila
	 * por documento con lo mismo que dice su tarjeta: nombre, tipo, formato y peso, fecha, su estado (0027; «Procesado», «En duda»… desde el 2026-12-11) y las dos marcas (tipo documental repetido, duplicado), más
	 * «Detalle» y «Descartar» (hasta la HU 4 de HITL, «Quitar»). Picar la fila abre el detalle, igual que el icono de la tarjeta; «Detalle» sigue siendo el camino con el teclado.
	 * El orden lo pone el «Ordenar» de la barra, el mismo para las dos vistas.
	 *
	 * «Veredicto» (2026-12-24, NEX-678) es una columna más, solo si alguno de los documentos a la vista lo lleva: en un expediente cuyos tipos documentales no se
	 * verifican al cargar, la lista queda como siempre.
	 */
	import Copy from '@lucide/svelte/icons/copy';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';

	import EstadoDeDocumento from '$lib/components/expedientes/EstadoDeDocumento.svelte';
	import FormatoDeDocumento from '$lib/components/expedientes/FormatoDeDocumento.svelte';
	import VeredictoDeDocumento from '$lib/components/expedientes/VeredictoDeDocumento.svelte';
	import { porcentaje } from '$lib/expedientes/clasificador';
	import { ayudaSinClasificar, fechaCorta, formatearTamano, formatoDe, formatoPorConfirmar, sinTipoPorResolver, type DocumentoDeExpediente } from '$lib/expedientes/expedientes';
	import type { VeredictoParaVer } from '$lib/expedientes/veredicto';

	let {
		documentos,
		conCopia,
		sinProcesar = new Set(),
		veredictoDe = () => null,
		alVerDetalle,
		alQuitar,
		quitando = null
	}: {
		documentos: DocumentoDeExpediente[];
		/** Los ids de los documentos que tienen una copia idéntica en el expediente («Duplicado»). */
		conCopia: Set<string>;
		/** Los ids de los que se quedaron sin procesar (`documentosSinProcesar`): dicen «Sin procesar» (NEX-665). */
		sinProcesar?: ReadonlySet<string>;
		/** El veredicto de cada documento, si su tipo documental se verifica al cargar (NEX-678). */
		veredictoDe?: (documento: DocumentoDeExpediente) => VeredictoParaVer | null;
		alVerDetalle: (documento: DocumentoDeExpediente) => void;
		/** Si viene, cada fila ofrece «Descartar» (HU 4 de HITL: sale del expediente, queda a la vista y se puede devolver). */
		alQuitar?: (documento: DocumentoDeExpediente) => void;
		/** El id del que se está quitando (su botón gira). */
		quitando?: string | null;
	} = $props();

	/** ¿Alguno a la vista lleva veredicto? Entonces hay una columna más, y las otras se angostan un poco para que quepa. */
	const conVeredicto = $derived(documentos.some((d) => veredictoDe(d) !== null));

	const ayudaDelTipoRepetido =
		'Hay otro documento de este tipo en este expediente y el tipo admite uno solo: los procesos que lo usan no se ejecutan hasta que se elija cuál se usa (en Detalle).';
	const ayudaDelDuplicado = 'Hay otro archivo idéntico a este en este expediente (mismo contenido, aunque se llame distinto). Quita la copia que sobre.';

	function ayudaDelTipo(d: DocumentoDeExpediente): string | undefined {
		const tipo = d.tipoDocumental;
		if (!tipo) return ayudaSinClasificar(d);
		return tipo.origen === 'clasificacion' && tipo.confianza !== null ? `Clasificado como «${tipo.nombre}» con ${porcentaje(tipo.confianza)}` : `Tipo documental: ${tipo.nombre}`;
	}
</script>

<!-- `relative`: lo absoluto de dentro (la fila entera que abre el detalle) se mide contra el recuadro que se desplaza, no contra la página. -->
<div class="relative mt-3 overflow-x-auto">
	<!-- Mínimo 73 rem: las columnas fijas suman 61 rem y «Documento» se queda con lo demás; con menos, en un teléfono se quedaba sin ancho (2026-12-08). Con la
	     de «Veredicto» las fijas se angostan a lo que mide su texto más largo (suman 63 rem) y el mínimo es de 75: así cabe entera en una pantalla de 1280. -->
	<table class="w-full {conVeredicto ? 'min-w-300' : 'min-w-292'} table-fixed text-left text-sm" data-testid="tabla-documentos" data-con-veredicto={conVeredicto}>
		<caption class="sr-only">Documentos de este expediente</caption>
		<thead>
			<tr class="border-y border-border text-xs text-muted-foreground">
				<th scope="col" class="py-2 pr-4 pl-2 font-normal">Documento</th>
				<th scope="col" class="{conVeredicto ? 'w-40' : 'w-44'} py-2 pr-4 font-normal">Tipo</th>
				<th scope="col" class="{conVeredicto ? 'w-30' : 'w-32'} py-2 pr-4 font-normal">Formato y peso</th>
				<th scope="col" class="{conVeredicto ? 'w-24' : 'w-28'} py-2 pr-4 font-normal">Recibido</th>
				<th scope="col" class="{conVeredicto ? 'w-38' : 'w-52'} py-2 pr-4 font-normal">Estado</th>
				{#if conVeredicto}<th scope="col" class="w-42 py-2 pr-4 font-normal">Veredicto</th>{/if}
				<th scope="col" class="{conVeredicto ? 'w-43' : 'w-48'} py-2 pr-4 font-normal">Advertencias</th>
				<th scope="col" class="{conVeredicto ? 'w-36' : 'w-40'} py-2 pr-2"><span class="sr-only">Acciones</span></th>
			</tr>
		</thead>
		<tbody data-testid="filas-documentos">
			{#each documentos as documento (documento.id)}
				{@const tipo = documento.tipoDocumental ?? null}
				{@const tipoRepetido = Boolean(documento.duplicado)}
				{@const copia = conCopia.has(documento.id)}
				{@const veredicto = veredictoDe(documento)}
				<tr
					class="relative border-b border-border transition-colors last:border-0 hover:bg-muted/50 {tipoRepetido || copia ? 'bg-amber-50/60 dark:bg-amber-950/20' : ''}"
					data-testid="fila-documento"
					data-documento-id={documento.id}
					data-tipo-repetido={tipoRepetido}
					data-duplicado={copia}
				>
					<td class="py-2.5 pr-4 pl-2">
						<!-- Toda la fila abre el detalle (el botón se estira con `after:inset-0`), fuera del tabulador: con el teclado se llega por «Detalle». -->
						<button
							type="button"
							tabindex="-1"
							class="block w-full cursor-pointer text-left outline-none after:absolute after:inset-0"
							onclick={() => alVerDetalle(documento)}
							aria-label="Ver el detalle de «{documento.nombreOriginal}»"
						>
							<span class="block truncate font-medium text-foreground" data-testid="documento-nombre" title={documento.nombreOriginal}>{documento.nombreOriginal}</span>
						</button>
					</td>
					<td class="py-2.5 pr-4" title={ayudaDelTipo(documento)}>
						{#if tipo}
							<span class="inline-block max-w-full truncate rounded-sm border border-primary/20 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary dark:text-blue-300" data-testid="documento-tipo" data-tipo-nombre={tipo.nombre}
								>{tipo.nombre}</span
							>
						{:else}
							<span class="inline-block max-w-full truncate rounded-sm border border-border bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground" data-testid="documento-sin-tipo">Sin clasificar</span>
						{/if}
					</td>
					<td class="py-2.5 pr-4 text-xs text-muted-foreground tabular-nums" data-testid="documento-detalle">{formatoDe(documento)} | {formatearTamano(documento.tamanoBytes)}</td>
					<td class="py-2.5 pr-4 text-xs text-muted-foreground" data-testid="documento-fecha">{fechaCorta(documento.recibidoEn)}</td>
					<!-- El estado del documento (HU 1 de HITL, NEX-618): Procesado, En duda, No se pudo leer o Revisado; una raya si nunca se intentó extraer. -->
					<td class="py-2.5 pr-4" data-testid="documento-verificacion" data-estado={documento.verificacion?.estado ?? (sinProcesar.has(documento.id) ? 'sin_procesar' : 'sin_datos')}>
						<EstadoDeDocumento verificacion={documento.verificacion} tipoRepetido={tipoRepetido ? (tipo?.nombre ?? '') : null} clasificacionDudosa={documento.clasificacion?.dudosa ? documento.clasificacion : null} sinTipo={sinTipoPorResolver(documento)} motivoSinTipo={documento.clasificacion?.motivo ?? null} sinProcesar={sinProcesar.has(documento.id)} />
						<!-- NEX-677: si su formato coincide con los ejemplos de referencia de su tipo. -->
						{#if documento.verificacion?.formato}<div class="mt-0.5"><FormatoDeDocumento formato={documento.verificacion.formato} tipo={tipo?.nombre} confirmado={!formatoPorConfirmar(documento.verificacion)} /></div>{/if}
					</td>
					{#if conVeredicto}
						<!-- Su veredicto (NEX-678); una raya si su tipo documental no se verifica al cargar. -->
						<td class="py-2.5 pr-4" data-testid="celda-veredicto">
							{#if veredicto}<VeredictoDeDocumento {veredicto} />{:else}<span class="text-xs text-muted-foreground/60" title="Su tipo documental no se verifica al cargar.">—</span>{/if}
						</td>
					{/if}
					<td class="py-2.5 pr-4">
						{#if tipoRepetido || copia}
							<div class="flex flex-col gap-1" data-testid="documento-advertencias">
								{#if tipoRepetido}
									<p class="flex items-center gap-1 text-[11px] leading-4 font-medium text-amber-700 dark:text-amber-400" data-testid="documento-tipo-repetido" title={ayudaDelTipoRepetido}>
										<TriangleAlert class="size-3 shrink-0" />
										<span class="truncate">Tipo documental repetido</span>
									</p>
								{/if}
								{#if copia}
									<p class="flex items-center gap-1 text-[11px] leading-4 font-medium text-amber-700 dark:text-amber-400" data-testid="documento-duplicado" title={ayudaDelDuplicado}>
										<Copy class="size-3 shrink-0" />
										<span class="truncate">Duplicado</span>
									</p>
								{/if}
							</div>
						{:else}
							<span class="text-xs text-muted-foreground/60" aria-label="Sin advertencias">—</span>
						{/if}
					</td>
					<td class="py-2.5 pr-2">
						<div class="relative z-10 flex items-center justify-end gap-3">
							<button
								type="button"
								class="rounded-md border border-border bg-muted/50 px-2.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
								onclick={() => alVerDetalle(documento)}
								aria-label="Ver el detalle de «{documento.nombreOriginal}»: sus datos extraídos en PDF y en JSON"
								data-testid="detalle-documento"
							>
								Detalle
							</button>
							{#if alQuitar}
								<button
									type="button"
									class="flex items-center gap-1 text-xs text-destructive underline-offset-2 hover:underline disabled:opacity-50 dark:text-red-300"
									disabled={quitando === documento.id}
									onclick={() => alQuitar?.(documento)}
									aria-label="Descartar «{documento.nombreOriginal}» de este expediente"
									data-testid="descartar-del-expediente"
								>
									{#if quitando === documento.id}<LoaderCircle class="size-3 animate-spin" />{/if}
									Descartar
								</button>
							{/if}
						</div>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>
