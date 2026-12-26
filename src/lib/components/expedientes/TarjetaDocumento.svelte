<script lang="ts">
	/**
	 * La tarjeta de un documento dentro de un expediente (Figma, Sprint 5, HUN2, `.Folder_preview` del detalle): la hoja arriba y abajo,
	 * el nombre del archivo, «PDF | 0.5 MB» y la fecha en que entró. Mide 210 px de ancho.
	 *
	 * Lo que el diseño trae y aquí falta: las páginas («Páginas 4»), porque el documento todavía no guarda cuántas tiene. Tampoco hay menú
	 * de tres puntos ni estado de seleccionada.
	 *
	 * **Tipo documental (2026-11-02).** Desde que subir un archivo a un expediente lo clasifica, la tarjeta dice de qué tipo es (el de su
	 * última extracción o, si no se extrajo, el de su última clasificación) y, al pasar el cursor, con cuánta confianza lo reconoció el
	 * clasificador. Desde el 2026-12-04 (Moibe: «que no solo diga INE, que diga Tipo: INE») la etiqueta dice «Tipo: INE»: sola, «INE» se confundía con el
	 * nombre del archivo o con una marca más. El nombre del tipo, sin el rótulo, va en `data-tipo-nombre`. Un documento SIN tipo (al subirlo no se reconoció
	 * como ninguno de los de la organización) dice «Tipo: Sin clasificar» en gris (Moibe, el mismo día: «los que no tengan diga: Tipo: Sin clasificar»);
	 * antes no llevaba nada y no se notaba que le faltaba.
	 *
	 * **Dos marcas distintas, y pueden salir las dos (2026-11-06, Moibe: «el duplicado es cuando está duplicado por ser archivo idéntico por hash,
	 * debe de poder marcar las dos cosas»):**
	 *   · «Tipo documental repetido» (`tipoRepetido`; antes, desde el 2026-11-03, se llamaba «Duplicado»): el expediente trae otro documento del MISMO
	 *     tipo (`duplicado` en el cable, lo calcula nexus_back). No se sabe cuál es «el INE», y un proceso que usa ese tipo no se ejecuta sobre el
	 *     expediente hasta que quede uno.
	 *   · «Duplicado» (`archivoRepetido`): el expediente trae otro archivo IDÉNTICO (misma huella SHA-256), aunque se llame distinto. Lo calcula la
	 *     página con `archivosRepetidos`. No frena ningún proceso; solo sobra una copia.
	 * Las dos se calculan al leer; al sacar un documento desaparecen de los demás.
	 *
	 * **Mismo tamaño y etiquetas alineadas (2026-12-04, Moibe: «quiero que tengan el mismo tamaño y que sus etiquetas estén alineadas para que se sepa más a
	 * simple vista qué tienen y qué no»).** Cada renglón mide siempre lo mismo (un renglón de alto, lo largo se corta) y, si alguna tarjeta a la vista lleva
	 * una marca, la página pide a TODAS que le dejen su renglón (`reservarTipoRepetido`, `reservarDuplicado`): la que no la lleva deja ese hueco vacío. Así
	 * todas miden lo mismo y «Tipo», cada marca, «Detalle» y la fecha caen a la misma altura en todas. Además la tarjeta llena el alto de su renglón.
	 * Ese mismo día (Moibe: «manda las advertencias hasta abajo») las dos marcas bajaron al fondo, debajo de la fecha y «Quitar»: lo de siempre (nombre,
	 * formato, tipo, «Detalle», fecha) queda arriba y en el mismo lugar, y las advertencias, juntas al pie, empujadas al fondo si algo midiera distinto.
	 *
	 * **«Detalle» (2026-11-06).** Un solo botón gris y discreto (`alVerDetalle`) que abre los datos extraídos del documento, con sus pestañas PDF y JSON y su botón
	 * «Descargar» (`DatosExtraidosModal`). Moibe: «es más cambio de opinión, quítalos y que solo sea un botón gris discreto que diga: Detalle». Hasta ese día la tarjeta
	 * traía dos enlaces, «PDF de resultados» (que bajaba el informe de la extracción, como en las bandejas) y «Ver JSON»; antes, un «Ver PDF/JPG» que abría el archivo
	 * mismo (Moibe: «no es que quiera ver el archivo, quiero ver los resultados de extracción»).
	 *
	 * **Veredicto (2026-12-24, NEX-678).** Si su tipo documental se verifica al cargar, debajo del estado dice «Veredicto: Cumple» (o «Cumple con alerta», «No cumple»,
	 * «Faltan datos», «Verificando…», «Sin verificar»). Como las marcas, si alguna tarjeta a la vista lo lleva, las demás le dejan su renglón (`reservarVeredicto`).
	 *
	 * **«Quitar» (2026-11-04, Moibe: «que un archivo pueda ser borrado de un expediente»).** La tarjeta puede llevarlo (`alQuitar`): saca el
	 * documento del expediente, sin borrar el archivo. Sin `alQuitar` (quien no organiza) no hay nada que hacer con ella. Los expedientes
	 * virtuales, donde esta misma tarjeta sacaba el documento del «grupito» y no del expediente, se quitaron el 2026-11-05 (y con ellos la
	 * marca «Agregado por el clasificador», que solo existía dentro de uno).
	 */
		import Copy from '@lucide/svelte/icons/copy';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';

	import EstadoDeDocumento from '$lib/components/expedientes/EstadoDeDocumento.svelte';
	import FormatoDeDocumento from '$lib/components/expedientes/FormatoDeDocumento.svelte';
	import VeredictoDeDocumento from '$lib/components/expedientes/VeredictoDeDocumento.svelte';
	import ArchivoIlustracion from '$lib/components/icons/ArchivoIlustracion.svelte';
	import { ayudaSinClasificar, fechaCorta, formatearTamano, formatoDe, formatoPorConfirmar, sinTipoPorResolver, type DocumentoDeExpediente } from '$lib/expedientes/expedientes';
	import { porcentaje } from '$lib/expedientes/clasificador';
	import type { VeredictoParaVer } from '$lib/expedientes/veredicto';

	let {
		documento,
		alQuitar,
		alVerDetalle,
		archivoRepetido = false,
		sinProcesar = false,
		veredicto = null,
		reservarVeredicto = false,
		reservarFormato = false,
		reservarTipoRepetido = false,
		reservarDuplicado = false,
		quitando = false,
		ayudaQuitar = `Quitar «${documento.nombreOriginal}» de este expediente`,
		testidQuitar = 'quitar-del-expediente',
		etiquetaQuitar = 'Quitar'
	}: {
		documento: DocumentoDeExpediente;
		/** Si viene, la tarjeta ofrece «Quitar» (del expediente). */
		alQuitar?: () => void;
		/** Si viene, la tarjeta ofrece «Detalle»: abre los datos extraídos del documento (pestañas PDF y JSON, con «Descargar»). */
		alVerDetalle?: () => void;
		/** El expediente trae otro archivo IDÉNTICO a este (misma huella): es un «Duplicado». Lo calcula la página (`archivosRepetidos`). */
		archivoRepetido?: boolean;
		/** Se quedó sin procesar y el expediente ya tiene otros procesados (`documentosSinProcesar`): dice «Sin procesar» (NEX-665). */
		sinProcesar?: boolean;
		/** Su veredicto, si su tipo documental se verifica al cargar (NEX-678); lo arma la página (`veredictoParaVer`). */
		veredicto?: VeredictoParaVer | null;
		/** Otra tarjeta a la vista lleva veredicto: si esta no, deja su renglón vacío. */
		reservarVeredicto?: boolean;
		/** Lo mismo con «Formato verificado» (o distinto, o sin verificar; NEX-677): un documento leído antes de que se comparara no lo dice. */
		reservarFormato?: boolean;
		/** Otra tarjeta a la vista lleva «Tipo documental repetido»: si esta no, deja su renglón vacío, para que todas queden alineadas. */
		reservarTipoRepetido?: boolean;
		/** Lo mismo con «Duplicado». */
		reservarDuplicado?: boolean;
		/** Se está quitando: el botón gira y no se puede volver a picar. */
		quitando?: boolean;
		/** Lo que el botón dice a un lector de pantalla: de DÓNDE se quita. */
		ayudaQuitar?: string;
		testidQuitar?: string;
		/** Lo que dice el botón: en el expediente, «Descartar» (HU 4 de HITL: el documento sale pero queda a la vista y se puede devolver). */
		etiquetaQuitar?: string;
	} = $props();

	const tipo = $derived(documento.tipoDocumental ?? null);
	/** ¿Su tipo documental está repetido? Hay otro documento del mismo tipo en el expediente (lo calcula nexus_back al leerlo; en el cable se llama `duplicado`). */
	const tipoRepetido = $derived(Boolean(documento.duplicado));
	const ayudaDelTipoRepetido =
		'Hay otro documento de este tipo en este expediente y el tipo admite uno solo: los procesos que lo usan no se ejecutan hasta que se elija cuál se usa (en Detalle).';
	const ayudaDelDuplicado = 'Hay otro archivo idéntico a este en este expediente (mismo contenido, aunque se llame distinto). Quita la copia que sobre.';
	/** Cualquiera de las dos marcas pone la tarjeta en ámbar. */
	const conMarca = $derived(tipoRepetido || archivoRepetido);
	/** Al pasar el cursor: cómo se supo el tipo y, si lo reconoció el clasificador, con cuánta confianza. */
	const ayudaDelTipo = $derived(
		!tipo ? undefined : tipo.origen === 'clasificacion' && tipo.confianza !== null ? `Clasificado como «${tipo.nombre}» con ${porcentaje(tipo.confianza)}` : `Tipo documental: ${tipo.nombre}`
	);
</script>

<div
	data-testid="tarjeta-documento"
	data-documento-id={documento.id}
	data-tipo-repetido={tipoRepetido}
	data-duplicado={archivoRepetido}
	class="flex w-52.5 flex-col overflow-hidden rounded-xl border-2 bg-card dark:bg-background {conMarca ? 'border-amber-300 dark:border-amber-700' : 'border-border'}"
>
	<div class="p-3">
		<!-- La ilustración abre lo mismo que «Detalle» (Moibe, 2026-12-08: «oprimir detalle o el icono de archivo nos deben llevar al mismo lugar»). Fuera del
		     orden del tabulador: con el teclado ya se llega por «Detalle», y dos paradas iguales por tarjeta estorban. -->
		{#if alVerDetalle}
			<button
				type="button"
				tabindex="-1"
				class="flex w-full cursor-pointer items-center justify-center rounded-md border border-border bg-background p-6 transition-colors hover:border-primary/40 hover:bg-muted/40 dark:bg-card dark:hover:border-blue-300/40"
				onclick={alVerDetalle}
				aria-label="Ver el detalle de «{documento.nombreOriginal}»"
				title="Ver el detalle"
				data-testid="detalle-documento-icono"
			>
				<span class="flex size-12 items-center justify-center"><ArchivoIlustracion /></span>
			</button>
		{:else}
			<div class="flex items-center justify-center rounded-md border border-border bg-background p-6 dark:bg-card">
				<span class="flex size-12 items-center justify-center"><ArchivoIlustracion /></span>
			</div>
		{/if}
	</div>
	<div class="flex flex-1 flex-col gap-1.5 px-3 pb-4">
		<p class="truncate text-xs font-medium text-foreground" data-testid="documento-nombre" title={documento.nombreOriginal}>{documento.nombreOriginal}</p>
		<p class="text-xs font-medium text-muted-foreground" data-testid="documento-detalle">{formatoDe(documento)} | {formatearTamano(documento.tamanoBytes)}</p>
		{#if tipo}
			<p class="flex min-w-0" title={ayudaDelTipo}>
				<span class="max-w-full truncate rounded-sm border border-primary/20 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary dark:text-blue-300" data-testid="documento-tipo" data-tipo-nombre={tipo.nombre}
					><span class="font-normal">Tipo:</span> {tipo.nombre}</span
				>
			</p>
		{:else}
			<!-- Sin tipo: la misma etiqueta en gris, para que se note que le falta (2026-12-04). -->
			<p class="flex min-w-0" title={ayudaSinClasificar(documento)}>
				<span class="max-w-full truncate rounded-sm border border-border bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground" data-testid="documento-sin-tipo"
					><span class="font-normal">Tipo:</span> Sin clasificar</span
				>
			</p>
		{/if}
		<!-- Su estado (HU 1 de HITL, NEX-618, 2026-12-11): el mismo de la columna «Estado» de la lista. Sin intento de extracción su renglón queda vacío, para que las tarjetas sigan alineadas. -->
		<p class="flex h-5 min-w-0 items-center" data-testid="documento-verificacion" data-estado={documento.verificacion?.estado ?? (sinProcesar ? 'sin_procesar' : 'sin_datos')}>
			<EstadoDeDocumento verificacion={documento.verificacion} tipoRepetido={tipoRepetido ? (tipo?.nombre ?? '') : null} clasificacionDudosa={documento.clasificacion?.dudosa ? documento.clasificacion : null} sinTipo={sinTipoPorResolver(documento)} motivoSinTipo={documento.clasificacion?.motivo ?? null} {sinProcesar} sinRaya recortar />
		</p>
		<!-- Si su formato coincide con los ejemplos de referencia de su tipo (NEX-677). -->
		{#if documento.verificacion?.formato}
			<p class="flex h-4 min-w-0 items-center"><FormatoDeDocumento formato={documento.verificacion.formato} tipo={tipo?.nombre} confirmado={!formatoPorConfirmar(documento.verificacion)} /></p>
		{:else if reservarFormato}
			<div class="h-4" aria-hidden="true"></div>
		{/if}
		<!-- Su veredicto (NEX-678), solo si alguna tarjeta a la vista lo lleva; la que no, deja su renglón vacío. -->
		{#if veredicto}
			<p class="flex h-5 min-w-0 items-center"><VeredictoDeDocumento {veredicto} conRotulo recortar /></p>
		{:else if reservarVeredicto}
			<div class="h-5" aria-hidden="true" data-testid="hueco-veredicto"></div>
		{/if}
		<!-- Las dos marcas, juntas si hacen falta (2026-11-06): el tipo repetido frena procesos; el duplicado es solo una copia que sobra. -->
		<!-- «Detalle» (2026-11-06, Moibe): un solo botón gris y discreto que abre los datos extraídos (PDF y JSON, con «Descargar»). Lo ve quien vea el expediente. -->
		{#if alVerDetalle}
			<div class="flex">
				<button
					type="button"
					class="rounded-md border border-border bg-muted/50 px-2.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
					onclick={alVerDetalle}
					aria-label="Ver el detalle de «{documento.nombreOriginal}»: sus datos extraídos en PDF y en JSON"
					data-testid="detalle-documento"
				>
					Detalle
				</button>
			</div>
		{/if}
		<div class="flex items-center justify-between gap-2">
			<p class="text-xs font-medium text-muted-foreground" data-testid="documento-fecha">{fechaCorta(documento.recibidoEn)}</p>
			{#if alQuitar}
				<button
					type="button"
					class="flex items-center gap-1 text-xs text-destructive underline-offset-2 hover:underline disabled:opacity-50 dark:text-red-300"
					disabled={quitando}
					onclick={alQuitar}
					aria-label={ayudaQuitar}
					data-testid={testidQuitar}
				>
					{#if quitando}<LoaderCircle class="size-3 animate-spin" />{/if}
					{etiquetaQuitar}
				</button>
			{/if}
		</div>
		<!-- Las advertencias, al fondo (2026-12-04, Moibe: «manda las advertencias hasta abajo»). Cada una mide un renglón fijo (h-4); sin la marca pero con su
		     renglón reservado queda el hueco del mismo alto, así quedan alineadas entre tarjetas. Sin marcas ni huecos no hay bloque (no suma espacio). -->
		{#if tipoRepetido || archivoRepetido || reservarTipoRepetido || reservarDuplicado}
			<div class="mt-auto flex flex-col gap-1.5 pt-0.5" data-testid="documento-advertencias">
				{#if tipoRepetido}
					<p class="flex h-4 items-center gap-1 text-[11px] leading-4 font-medium text-amber-700 dark:text-amber-400" data-testid="documento-tipo-repetido" title={ayudaDelTipoRepetido}>
						<TriangleAlert class="size-3 shrink-0" />
						<span class="truncate">Tipo documental repetido</span>
					</p>
				{:else if reservarTipoRepetido}
					<div class="h-4" aria-hidden="true" data-testid="hueco-tipo-repetido"></div>
				{/if}
				{#if archivoRepetido}
					<p class="flex h-4 items-center gap-1 text-[11px] leading-4 font-medium text-amber-700 dark:text-amber-400" data-testid="documento-duplicado" title={ayudaDelDuplicado}>
						<Copy class="size-3 shrink-0" />
						<span class="truncate">Duplicado</span>
					</p>
				{:else if reservarDuplicado}
					<div class="h-4" aria-hidden="true" data-testid="hueco-duplicado"></div>
				{/if}
			</div>
		{/if}
	</div>
</div>
