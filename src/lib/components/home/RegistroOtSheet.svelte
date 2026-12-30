<script lang="ts">
	/**
	 * Ventana "Registro de OT" (2026-09-10, a pedido explícito).
	 *
	 * El usuario la describió así: *"una ventana como ésta [el modal Detalle de
	 * documento] pero que mostrará los resultados de la extracción de cada
	 * campo"*. Eso es literalmente lo que hace: misma envoltura que
	 * `DetalleDocumentoSheet.svelte`, y en el cuerpo, campo por campo, lo que
	 * el extractor sacó del documento.
	 *
	 * ES DE SOLO LECTURA. "Registrar la OT" —asentar un folio, aprobar algo— NO
	 * existe todavía: no hay orden de trabajo como concepto en el back ni tabla
	 * donde asentarla. Si algún día se pide, esta ventana es donde vive, pero
	 * hoy no escribe nada en ningún lado.
	 *
	 * NO HAY FRAME DE FIGMA. El diseño está DERIVADO del modal de detalle
	 * (HU032, `905:49554`) más el bloque "Campos extraídos" que vivió en esa
	 * misma pantalla hasta el 2026-08-25. El UX no lo ha revisado. Está anotado
	 * en `docs/pendientes-ux.md` con sus desviaciones.
	 *
	 * POR QUÉ LOS CAMPOS VUELVEN AQUÍ Y NO AL DETALLE: en el detalle estuvieron
	 * y se quitaron justamente por no estar en su frame, que está en cola de
	 * revisión de UX. Devolverlos allá reabriría esa discusión; aquí son el
	 * contenido de una ventana que de todos modos nace sin frame.
	 *
	 * DUPLICACIONES A PROPÓSITO, las dos con la misma razón —no tocar una
	 * pantalla que está en cola de revisión de UX solo para compartir código—:
	 *   - El snippet `dato()`, nueve líneas, copiado del detalle.
	 *   - La cabecera, la banda de identidad y el pie.
	 * Cuando el UX apruebe el detalle, las dos se unifican.
	 *
	 * SIRVE PARA CUALQUIER TIPO DOCUMENTAL, no solo INE: `camposDe()` decide
	 * por FORMA (un objeto con `value_normalized` y `metodo_confianza`) y no por
	 * nombre, y desde el 2026-09-07 todos los tipos se extraen por el mismo
	 * `/ia/extraer`. Por eso aquí no hay una sola lista de campos escrita a
	 * mano: se pinta lo que venga.
	 */
	import { avisoDeFormatoLeido, leerFormato, renglonDeFormato } from '$lib/documentos/formatoDelDocumento';
	import { seccionDeMetadatos } from '$lib/documentos/metadatosDeArchivo';
	import SeccionDeMetadatos from '$lib/components/expedientes/SeccionDeMetadatos.svelte';
	import * as Sheet from '$lib/components/ui/sheet/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import CancelSquareIcon from '$lib/components/icons/CancelSquareIcon.svelte';
	import FileIcon from '$lib/components/icons/FileIcon.svelte';
	import FileText from '@lucide/svelte/icons/file-text';
	import Clock from '@lucide/svelte/icons/clock';
	import Braces from '@lucide/svelte/icons/braces';
	import VistaJson from './VistaJson.svelte';
	import FiltrosAvanzados from './FiltrosAvanzados.svelte';
	import { formatearTamano } from '$lib/state/bandeja.svelte';
	import { type DocumentoEnPipeline } from '$lib/state/pipeline.svelte';
	import { avisoDeAusentes, calidadDe, camposDe, type CampoExtraido } from '$lib/types/ine';
	import { usarVistaPrevia } from '$lib/hooks/usarVistaPrevia.svelte';
	import { usarCamposGuardados } from '$lib/hooks/usarCamposGuardados.svelte';
	import { avisoDeNoValidos, INSIGNIA_DE_NO_VALIDO, noValidosPorRuta } from '$lib/documentos/datosNoValidos';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import Download from '@lucide/svelte/icons/download';
	import { descargarJson, descargarPdf, sinExtension, type Informe } from '$lib/documentos/descargar';
	import { construirInforme } from '$lib/documentos/informeDocumento';

	let {
		open = $bindable(false),
		modoJson = $bindable(false),
		documento
	}: { open?: boolean; documento: DocumentoEnPipeline | null; modoJson?: boolean } = $props();

	const previa = usarVistaPrevia(() => documento);
	// NEX-689: qué dato no puede ser y por qué. Lo sabe el servidor; la respuesta del extractor, que es lo que pinta esta ventana, solo trae la confianza.
	const guardados = usarCamposGuardados(() => documento, () => open);
	const noValidos = $derived(noValidosPorRuta(guardados.campos));
	const avisoNoValidos = $derived(avisoDeNoValidos(guardados.campos, guardados.sinPoderDecirCuales));
	/** Cuál de las dos vistas está puesta: false = detalle, true = JSON. Vive
	 *  por panel y NO se reinicia al cambiar de documento: quien se pasó a JSON
	 *  está inspeccionando, y regresarlo al detalle en cada documento nuevo
	 *  sería pelear contra lo que está haciendo. */
	// `modoJson` llega como prop enlazable (2026-10-01): el expediente abre esta
	// ventana YA en una vista ("Ver documento .JSON" / "Ver campos extraídos"). La
	// guarda la página, así que se sigue recordando entre aperturas como antes.

	/** El modal de "Filtros avanzados", que abre el reloj de la banda. */
	let filtrosAbiertos = $state(false);
	/** El informe que se convierte en PDF. Es EL MISMO que baja "Detalle"
	 *  (2026-09-11, a pedido explícito: "ya bajan lo mismo"): se arma en
	 *  `informeDocumento.ts` y lo único que cambia es el título, que dice de
	 *  dónde se bajó. */
	const informe = $derived<Informe | null>(
		documento === null ? null : construirInforme(documento, 'Registro de OT', guardados.campos)
	);

	/** Hay una descarga en curso. El PDF trae consigo cargar jsPDF, que la
	 *  primera vez tarda lo suficiente para alcanzar a dar dos clics — y serían
	 *  dos archivos. */
	let descargando = $state(false);

	/** Baja LO QUE SE ESTÁ VIENDO: PDF en modo documento, JSON en modo JSON.
	 *  Mismo comportamiento que en "Detalle", que es de donde salió. */
	async function descargar() {
		if (documento === null || informe === null || descargando) return;
		descargando = true;
		try {
			const base = sinExtension(documento.nombre);
			if (modoJson) {
				descargarJson(datosJson, `${base}-registro-ot.json`);
			} else {
				await guardados.listos();
				await descargarPdf(informe, `${base}-registro-ot.pdf`);
			}
		} finally {
			descargando = false;
		}
	}


	/** Lo que este panel muestra, serializable. `resultado` va VERBATIM: es la
	 *  respuesta del extractor tal como llegó, con sus campos y su capa `ocr`,
	 *  que es la parte que sirve para pegar en un reporte o comparar dos
	 *  corridas. El `File` NO va: stringify de un File da `{}`. */
	const datosJson = $derived(
		documento === null
			? null
			: {
					archivo: {
						nombre: documento.nombre,
						formato: documento.extension,
						tamanioBytes: documento.tamanioBytes,
						hashSha256: documento.hashSha256,
						metadatos: documento.metadatosArchivo ?? null
					},
					documentoDetectado: documento.tipoDetectado,
					estado: documento.estado,
					error: documento.error ?? null,
					resultado: documento.resultado ?? null
				}
	);

	const campos = $derived(documento?.resultado ? camposDe(documento.resultado) : []);
	// El PROMEDIO de todos los campos, no el mínimo (cambio pedido el
	// 2026-09-10). El mínimo sigue llegando en la respuesta como
	// `confianza_minima` por si algún día se quiere señalar el peor campo.
	const confianza = $derived(documento?.resultado?.confianza_promedio ?? null);
	const calidad = $derived(calidadDe(confianza));
	// Lo obligatorio que el extractor no trajo (`_metadata.campos_ausentes`) y, desde NEX-594, si alguna página se leyó mal.
	const ausentes = $derived(avisoDeAusentes(documento?.resultado?._metadata));
	// NEX-677: si su formato coincide con los ejemplos de referencia de su tipo documental.
	const formato = $derived(leerFormato(documento?.resultado?._metadata?.formato));
	const formatoDistinto = $derived(avisoDeFormatoLeido(formato, documento?.tipoDetectado));

	// El número de página solo se muestra si el documento tiene más de una: en
	// uno de una sola página, "Página 1" en cada campo es ruido puro.
	const variasPaginas = $derived((documento?.resultado?.ocr?.page_count ?? 1) > 1);

	// Estados en los que todavía no hay nada que mostrar porque el pipeline no
	// ha terminado. Se listan explícitamente en vez de preguntar por
	// `resultado === null`, porque un documento fallido también lo tiene en null
	// y ese sí tiene algo que decir.
	const enProceso = $derived(
		documento !== null &&
			['en_cola', 'clasificando', 'clasificado', 'procesando'].includes(documento.estado)
	);

	/**
	 * El valor que se pinta. `??` NO alcanza: el back deja pasar la cadena
	 * vacía —su guardia es `is not None`, no `if not`— y `value_normalized ?? '—'`
	 * la dejaría como un renglón en blanco. Es la misma regla que usa
	 * `informeDocumento.ts` (la usaba también `RevisionPrompt.svelte`, que se
	 * quitó el 2026-11-06 con «Calibrar»).
	 */
	function valorExtraido(campo: CampoExtraido): string {
		return campo.value_normalized ?? campo.value_raw ?? '';
	}

	/**
	 * El crudo solo se muestra cuando de verdad aporta algo, o sea cuando la
	 * normalización lo cambió. Hoy eso pasa esencialmente en fechas completas,
	 * que el back convierte a ISO; en todo lo demás el normalizado ES el crudo y
	 * repetirlo sería ruido.
	 */
	function difiereDelCrudo(campo: CampoExtraido): boolean {
		return (
			campo.value_raw !== null &&
			campo.value_raw !== '' &&
			campo.value_raw !== campo.value_normalized
		);
	}

	/**
	 * El color se deriva de `calidadDe()` y no de umbrales escritos aquí: esos
	 * cortes ya viven en un solo lugar (`$lib/types/ine`) y van a morir el día
	 * que existan los umbrales por campo de `field_definition`. Una tercera
	 * copia de 85/60 garantizaba que se desincronizaran.
	 */
	function claseConfianza(valor: number | null): string {
		switch (calidadDe(valor)) {
			case 'Buena':
				return 'text-green-600';
			case 'Media':
				return 'text-amber-600';
			case 'Baja':
				return 'text-red-600';
			default:
				return 'text-muted-foreground';
		}
	}

	function fechaHoraIso(iso: string | undefined): string | null {
		if (!iso) return null;
		const fecha = new Date(iso);
		return Number.isNaN(fecha.getTime()) ? null : fechaHora(fecha);
	}

	function fechaHora(fecha: Date | null): string {
		if (!fecha) return '—';
		const dia = String(fecha.getDate()).padStart(2, '0');
		const mes = String(fecha.getMonth() + 1).padStart(2, '0');
		const hh = String(fecha.getHours()).padStart(2, '0');
		const mm = String(fecha.getMinutes()).padStart(2, '0');
		return `${dia}/${mes}/${fecha.getFullYear()} · ${hh}:${mm} h`;
	}
</script>

{#snippet dato(etiquetaTexto: string, contenido: import('svelte').Snippet)}
	<div class="flex items-start justify-between gap-4 border-b border-border py-3">
		<span class="shrink-0 text-sm text-muted-foreground">{etiquetaTexto}</span>
		<div class="min-w-0 max-w-[62%] text-right text-sm text-foreground">{@render contenido()}</div>
	</div>
{/snippet}

{#snippet aviso(tono: 'ambar' | 'rojo', titulo: string, cuerpo: string)}
	<div
		class="mb-4 rounded-lg border p-3 {tono === 'rojo'
			? 'border-red-200 bg-red-50'
			: 'border-amber-200 bg-amber-50'}"
	>
		<p class="text-sm font-medium {tono === 'rojo' ? 'text-red-700' : 'text-amber-800'}">
			{titulo}
		</p>
		<p class="mt-1 text-xs {tono === 'rojo' ? 'text-red-600' : 'text-amber-700'}">{cuerpo}</p>
	</div>
{/snippet}

<Sheet.Root bind:open>
	<Sheet.Content
		side="right"
		showCloseButton={false}
		data-testid="modal-registro-ot"
		class="flex flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-147.5"
	>
		<div class="flex items-center gap-3 border-b border-border px-6 py-4">
			<Sheet.Title class="flex-1 text-sm font-normal text-muted-foreground">
				Registro de OT
			</Sheet.Title>
			<!-- Los dos accesos de vista viven en la CABECERA, junto al tache
			     (2026-09-11, a pedido explícito: "que se vean más generales, que se
			     vea que pertenecen a ambos"). Estaban en la banda del archivo, y ahí
			     se leían como acciones sobre ESE archivo; arriba, en el mismo
			     renglón que el título y el cierre, se leen como lo que son: en qué
			     vista está el panel.
			     Son dos botones y no un interruptor: cada uno LLEVA a su vista y el
			     activo se queda pintado, así que la cabecera dice en cuál estás sin
			     tener que leer el contenido. -->
			<button
				type="button"
				onclick={() => (modoJson = false)}
				aria-pressed={!modoJson}
				aria-label="Ver detalle"
				title="Ver detalle"
				data-testid="ver-detalle"
				class="flex size-8 shrink-0 items-center justify-center rounded-lg border transition-colors {modoJson
					? 'border-border text-muted-foreground hover:bg-muted hover:text-foreground'
					: 'border-primary bg-primary text-primary-foreground'}"
			>
				<FileText class="size-4" />
			</button>
			<button
				type="button"
				onclick={() => (modoJson = true)}
				aria-pressed={modoJson}
				aria-label="Ver como JSON"
				title="Ver como JSON"
				data-testid="ver-json"
				class="flex size-8 shrink-0 items-center justify-center rounded-lg border transition-colors {modoJson
					? 'border-primary bg-primary text-primary-foreground'
					: 'border-border text-muted-foreground hover:bg-muted hover:text-foreground'}"
			>
				<Braces class="size-4" />
			</button>
			<Sheet.Close
				class="flex size-6 shrink-0 items-center justify-center text-[#475569] transition-colors hover:text-foreground"
			>
				<CancelSquareIcon />
				<span class="sr-only">Cerrar</span>
			</Sheet.Close>
		</div>

		{#if documento}
			<div class="flex items-center gap-3 px-6 py-4">
				<span
					class="flex size-10 shrink-0 items-center justify-center rounded-full border border-border bg-card text-primary"
				>
					<FileIcon />
				</span>
				<div class="min-w-0 flex-1">
					<h2 class="truncate text-lg font-medium text-foreground">{documento.nombre}</h2>
					<Sheet.Description class="text-sm">
						{documento.extension} • {formatearTamano(documento.tamanioBytes)} | {fechaHora(
							documento.agregadoEn
						)}
					</Sheet.Description>
				</div>
				<!-- El reloj de "Filtros avanzados" se OCULTA momentáneamente
				     (2026-09-11, a pedido explícito: "quiero volver a quitar el
				     reloj"). NO es el mismo caso que el retiro del 2026-09-10: aquel
				     era un botón que nunca había funcionado; este SÍ funciona —abre
				     `FiltrosAvanzados.svelte` de verdad— y se apaga solo por ahora.
				     Todo el cableado se queda intacto a propósito (el estado
				     `filtrosAbiertos`, el import, el modal montado al final del
				     archivo): reactivar esto es descomentar el bloque de abajo, no
				     reconstruir nada.
				     <button
				     	type="button"
				     	onclick={() => (filtrosAbiertos = true)}
				     	aria-label="Filtros avanzados"
				     	title="Filtros avanzados"
				     	data-testid="historial-eventos"
				     	class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
				     >
				     	<Clock class="size-4" />
				     </button>
				     -->
			</div>

			<div class="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
				{#if modoJson}
					<VistaJson datos={datosJson} testid="json-registro-ot" />
				{:else}
					<div
						class="flex h-52 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/40"
					>
						{#if previa.url}
							<img
								src={previa.url}
								alt={documento.nombre}
								class="max-h-full max-w-full object-contain"
							/>
						{:else}
							<span
								class="flex size-28 items-center justify-center rounded-2xl border border-border bg-card text-foreground"
							>
								<FileIcon />
							</span>
						{/if}
					</div>

					<!-- Resumen corto, no el "Información" completo del detalle: esa
					     ventana ya existe y repetir sus nueve renglones aquí solo
					     alejaría los campos, que son el contenido de ésta. Se conserva
					     únicamente lo que da contexto para LEER los campos. -->
					<h3 class="mt-6 mb-1 text-base font-medium text-foreground">Extracción</h3>

					{#snippet valorTipo()}{documento.tipoDetectado ?? '—'}{/snippet}
					{@render dato('Documento detectado', valorTipo)}

					{#snippet valorEjecucion()}{fechaHoraIso(
							documento.resultado?._metadata?.procesado_en
						) ?? fechaHora(documento.terminadoEn)}{/snippet}
					{@render dato('Fecha y hora de ejecución', valorEjecucion)}

					{#snippet valorConfianza()}
						<!-- toFixed(2) y no toFixed(1): con un decimal, 99.98 se imprime
						     "100.0", un cien que no existe. Es además la precisión real,
						     porque el back ya redondea a dos al pasar de 0-1 a 0-100. -->
						{confianza === null ? '—' : `${confianza.toFixed(2)} %`}{calidad
							? ` · ${calidad}`
							: ''}
					{/snippet}
					{@render dato('Nivel de confianza obtenida', valorConfianza)}

					{#if formato}
						{#snippet valorFormato()}{renglonDeFormato(formato)}{/snippet}
						{@render dato('Verificación de formato', valorFormato)}
					{/if}

					<h3 class="mt-6 mb-2 text-base font-medium text-foreground">
						Campos extraídos
						{#if campos.length > 0}
							<span class="ml-1 text-xs font-normal text-muted-foreground">({campos.length})</span>
						{/if}
					</h3>

					<!-- Los avisos van ARRIBA de la lista y no abajo como en el detalle:
					     aquí, cuando hay aviso, normalmente no hay campos, así que el
					     aviso ES el contenido de la ventana. -->
					{#if documento.error}
						{@render aviso('rojo', 'No se pudo procesar', documento.error)}
					{/if}

					{#if documento.resultado?._metadata?.quality_alert}
						{@render aviso(
							'ambar',
							'No se reconocieron sus campos',
							documento.resultado._metadata.motivo ??
								'Biblioratum no encontró campos en este documento.'
						)}
					{/if}

					{#if formatoDistinto}
						<div data-testid="aviso-formato-distinto">
							{@render aviso('ambar', formatoDistinto.titulo, formatoDistinto.texto)}
						</div>
					{/if}

					{#if avisoNoValidos}
						<div data-testid="aviso-no-validos" class="wrap-anywhere">
							{@render aviso('ambar', avisoNoValidos.titulo, avisoNoValidos.texto)}
						</div>
					{/if}

					{#if ausentes}
						<div data-testid="aviso-campos-ausentes">
							{@render aviso('ambar', ausentes.titulo, ausentes.texto)}
						</div>
					{/if}

					{#if documento.estado === 'no_configurado'}
						{#if documento.motivoSinTipo}
							{@render aviso('ambar', 'Sin tipo documental', `${documento.motivoSinTipo} No se le extrajo ningún dato.`)}
						{:else}
							{@render aviso(
								'ambar',
								'Tipo documental no configurado',
								'El clasificador no encontró ningún tipo documental activo que corresponda a este documento, así que no se le extrajo ningún dato.'
							)}
						{/if}
					{/if}

					{#if documento.estado === 'pendiente_revision'}
						{@render aviso(
							'ambar',
							'Pendiente de revisión humana',
							'Su tipo documental no está configurado y se eligió continuar sin configurarlo, así que no se le extrajo ningún dato.'
						)}
					{/if}

					{#if campos.length > 0}
						<div class="flex flex-col gap-2">
							{#each campos as [nombre, campo] (nombre)}
								{@const noValido = noValidos.get(nombre)}
								{@const marcado = !!noValido && noValido.como !== 'corregido'}
								<div
									class="rounded-lg border bg-background px-3 py-2 {marcado ? 'border-amber-300 dark:border-amber-800' : 'border-border'}"
									data-testid="ficha-campo-ot"
									data-campo={nombre}
									data-no-valido={marcado ? '' : undefined}
								>
									<div class="flex items-baseline justify-between gap-3">
										<!-- El nombre se pinta CRUDO, en monoespaciada: llega en
										     snake_case sin acentos porque el back lo normaliza al
										     crear el esquema (`fecha_de_nacimiento`). Convertirlo a
										     una etiqueta bonita no se puede con una función pura —la
										     normalización trunca y desambigua con sufijos—, así que
										     mostrar la llave real es más honesto que adivinar. -->
										<span class="min-w-0 font-mono text-xs break-all text-muted-foreground">
											{nombre}
										</span>
										<!-- Sin confianza NO se pinta nada, en vez de un "0 %": el
										     back manda null cuando Document AI omite el dato, y
										     confundir "no lo sé" con "cero" ya causó un incidente. -->
										{#if noValido}
											<!-- La confianza de la lectura va abajo y con su nombre: en verde y con «Buena» se leía como que el dato estaba bien. -->
											<span
												class="shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium {marcado
													? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100'
													: 'border-border text-muted-foreground'}"
												data-testid="insignia-no-valido">{INSIGNIA_DE_NO_VALIDO[noValido.como]}</span
											>
										{:else if campo.confianza !== null}
											<span
												class="shrink-0 text-xs tabular-nums {claseConfianza(campo.confianza)}"
											>
												{campo.confianza.toFixed(2)} % · {calidadDe(campo.confianza)}
											</span>
										{/if}
									</div>
									<p class="mt-0.5 text-sm break-words text-foreground">
										{valorExtraido(campo) || '—'}
									</p>
									{#if noValido}
										<p
											class="mt-1 flex items-start gap-1.5 text-xs leading-relaxed {marcado ? 'text-amber-900 dark:text-amber-200' : 'text-foreground'}"
											data-testid="motivo-no-valido"
										>
											{#if marcado}<TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />{/if}
											<span class="min-w-0 wrap-anywhere">{noValido.motivo}</span>
										</p>
										{#if campo.confianza !== null}
											<p class="mt-0.5 text-xs text-muted-foreground" data-testid="confianza-de-lectura">
												Confianza de lectura: <span class="tabular-nums">{campo.confianza.toFixed(2)} %</span>
											</p>
										{/if}
									{/if}
									{#if difiereDelCrudo(campo)}
										<p class="mt-0.5 text-xs text-muted-foreground">
											Crudo: <span class="font-mono">{campo.value_raw}</span>
										</p>
									{/if}
									{#if variasPaginas && campo.page_number !== null}
										<p class="mt-0.5 text-xs text-muted-foreground">Página {campo.page_number}</p>
									{/if}
								</div>
							{/each}
						</div>
					{:else if enProceso}
						<p class="text-sm text-muted-foreground" data-testid="ot-en-proceso">
							Este documento todavía se está procesando. Sus campos aparecerán aquí al terminar.
						</p>
					{:else if !documento.error && documento.estado !== 'no_configurado' && documento.estado !== 'pendiente_revision' && !documento.resultado?._metadata?.quality_alert}
						<!-- Caso real y fácil de pasar por alto: el documento salió "Listo",
						     en verde, sin alerta de calidad, y aun así no hay un solo campo.
						     Pasa cuando el extractor responde con la lista de entidades
						     vacía, o cuando todas vienen sin valor. Se dice en gris neutro y
						     no en ámbar a propósito: el sistema funcionó, simplemente no
						     encontró nada. -->
						<p class="text-sm text-muted-foreground" data-testid="ot-sin-campos">
							El extractor no reconoció ningún campo en este documento.
						</p>
					{/if}

					<!-- NEX-681: lo que el archivo dice de sí mismo, junto a sus campos. Aparte, porque no los leyó el extractor: no tienen confianza ni página. -->
					{#each seccionDeMetadatos(documento.metadatosArchivo) as seccion (seccion.titulo)}
						<SeccionDeMetadatos {seccion} clase="mt-6" claseTitulo="mb-1 text-base font-medium text-foreground">
							{#each seccion.filas as fila (fila.etiqueta)}
								{#snippet valorMetadato()}<span class="wrap-break-word">{fila.valor}</span>{/snippet}
								{@render dato(fila.etiqueta, valorMetadato)}
							{/each}
						</SeccionDeMetadatos>
					{/each}
				{/if}
			</div>

			<!-- "Descargar" baja lo que se está viendo: PDF en modo documento,
			     JSON en modo JSON. Va en el pie junto a "Cerrar", igual que en
			     "Detalle", y NO arriba con los dos accesos de vista: esos ELIGEN
			     vista y éste obedece a la que esté puesta. Por eso la leyenda dice
			     sólo "Descargar" y el formato se anuncia en el title. -->
			<div class="flex justify-end gap-2 border-t border-border px-6 py-4">
				<Button
					variant="outline"
					onclick={descargar}
					disabled={descargando}
					title={modoJson ? 'Descargar JSON' : 'Descargar PDF'}
					data-testid="descargar-registro-ot"
				>
					<Download />
					Descargar
				</Button>
				<Button onclick={() => (open = false)}>Cerrar</Button>
			</div>
		{/if}
	</Sheet.Content>
</Sheet.Root>

<FiltrosAvanzados abierto={filtrosAbiertos} onCerrar={() => (filtrosAbiertos = false)} />
