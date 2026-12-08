<script lang="ts">
	/**
	 * Los documentos de un expediente abierto como LISTA (Moibe, 2026-12-08: «en expedientes también quiero vista de lista, no solo de mosaico»). Una fila
	 * por documento con lo mismo que dice su tarjeta: nombre, tipo, formato y peso, fecha, su verificación (0027) y las dos marcas (tipo documental repetido, duplicado), más
	 * «Detalle» y «Quitar». Picar la fila abre el detalle, igual que el icono de la tarjeta; «Detalle» sigue siendo el camino con el teclado.
	 * El orden lo pone el «Ordenar» de la barra, el mismo para las dos vistas.
	 */
	import BadgeCheck from '@lucide/svelte/icons/badge-check';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import Copy from '@lucide/svelte/icons/copy';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';

	import { porcentaje } from '$lib/expedientes/clasificador';
	import { fechaCorta, formatearTamano, formatoDe, textoDeVerificacion, type DocumentoDeExpediente } from '$lib/expedientes/expedientes';

	let {
		documentos,
		conCopia,
		alVerDetalle,
		alQuitar,
		quitando = null
	}: {
		documentos: DocumentoDeExpediente[];
		/** Los ids de los documentos que tienen una copia idéntica en el expediente («Duplicado»). */
		conCopia: Set<string>;
		alVerDetalle: (documento: DocumentoDeExpediente) => void;
		/** Si viene, cada fila ofrece «Quitar» (del expediente). */
		alQuitar?: (documento: DocumentoDeExpediente) => void;
		/** El id del que se está quitando (su botón gira). */
		quitando?: string | null;
	} = $props();

	const ayudaDelTipoRepetido = 'Hay otro documento de este tipo en este expediente: los procesos que usan este tipo no se ejecutan sobre el expediente hasta que quede uno.';
	const ayudaDelDuplicado = 'Hay otro archivo idéntico a este en este expediente (mismo contenido, aunque se llame distinto). Quita la copia que sobre.';

	function ayudaDelTipo(d: DocumentoDeExpediente): string | undefined {
		const tipo = d.tipoDocumental;
		if (!tipo) return 'Al subirlo no se reconoció como ninguno de los tipos documentales de tu organización.';
		return tipo.origen === 'clasificacion' && tipo.confianza !== null ? `Clasificado como «${tipo.nombre}» con ${porcentaje(tipo.confianza)}` : `Tipo documental: ${tipo.nombre}`;
	}
</script>

<!-- `relative`: lo absoluto de dentro (la fila entera que abre el detalle) se mide contra el recuadro que se desplaza, no contra la página. -->
<div class="relative mt-3 overflow-x-auto">
	<!-- Mínimo 73 rem: las columnas fijas suman 61 rem y «Documento» se queda con lo demás; con menos, en un teléfono se quedaba sin ancho (2026-12-08). -->
	<table class="w-full min-w-292 table-fixed text-left text-sm" data-testid="tabla-documentos">
		<caption class="sr-only">Documentos de este expediente</caption>
		<thead>
			<tr class="border-y border-border text-xs text-muted-foreground">
				<th scope="col" class="py-2 pr-4 pl-2 font-normal">Documento</th>
				<th scope="col" class="w-44 py-2 pr-4 font-normal">Tipo</th>
				<th scope="col" class="w-32 py-2 pr-4 font-normal">Formato y peso</th>
				<th scope="col" class="w-28 py-2 pr-4 font-normal">Recibido</th>
				<th scope="col" class="w-52 py-2 pr-4 font-normal">Verificación</th>
				<th scope="col" class="w-48 py-2 pr-4 font-normal">Advertencias</th>
				<th scope="col" class="w-40 py-2 pr-2"><span class="sr-only">Acciones</span></th>
			</tr>
		</thead>
		<tbody data-testid="filas-documentos">
			{#each documentos as documento (documento.id)}
				{@const tipo = documento.tipoDocumental ?? null}
				{@const tipoRepetido = Boolean(documento.duplicado)}
				{@const copia = conCopia.has(documento.id)}
				{@const verificacion = documento.verificacion ?? null}
				{@const texto = textoDeVerificacion(verificacion)}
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
					<!-- Verificación (0027, Moibe, 2026-12-08): requiere, verificado o verificado sin solicitud. Sin datos extraídos, o sin nada que lo pida y sin
					     verificar, una raya. La ayuda (al pasar el cursor) dice cuántos campos, quién y cuándo. -->
					<td class="py-2.5 pr-4" data-testid="documento-verificacion" data-estado={documento.verificacion?.estado ?? 'sin_datos'}>
						{#if verificacion?.estado === 'requiere_verificacion'}
							<span class="inline-flex max-w-full items-center gap-1 rounded-sm border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200" title={texto?.ayuda}>
								<CircleAlert class="size-3 shrink-0" aria-hidden="true" />
								<span class="truncate">{texto?.etiqueta}</span>
								<span class="shrink-0 tabular-nums">· {verificacion.pendientes}</span>
							</span>
						{:else if verificacion?.estado === 'verificado'}
							<span class="inline-flex max-w-full items-center gap-1 rounded-sm border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200" title={texto?.ayuda}>
								<BadgeCheck class="size-3 shrink-0" aria-hidden="true" />
								<span class="truncate">{texto?.etiqueta}</span>
							</span>
						{:else if verificacion?.estado === 'verificado_sin_solicitud'}
							<span class="inline-flex max-w-full items-center gap-1 rounded-sm border border-emerald-300 bg-transparent px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:border-emerald-800 dark:text-emerald-300" title={texto?.ayuda}>
								<BadgeCheck class="size-3 shrink-0" aria-hidden="true" />
								<span class="truncate">{texto?.etiqueta}</span>
							</span>
						{:else}
							<span class="text-xs text-muted-foreground/60" title={verificacion ? 'Ningún campo pide verificación.' : 'Todavía no tiene datos extraídos.'}>—</span>
						{/if}
					</td>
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
									aria-label="Quitar «{documento.nombreOriginal}» de este expediente"
									data-testid="quitar-del-expediente"
								>
									{#if quitando === documento.id}<LoaderCircle class="size-3 animate-spin" />{/if}
									Quitar
								</button>
							{/if}
						</div>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>
