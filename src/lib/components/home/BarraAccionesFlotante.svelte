<script lang="ts">
	/**
	 * LA barra de acciones: una sola, flotando al pie de la VENTANA, centrada,
	 * por encima de las tres tarjetas.
	 *
	 * ## Una sola barra para las tres bandejas (2026-10-01)
	 *
	 * Antes había una píldora por bandeja, apiladas en un carril. Se pidió
	 * juntarlas: *"que la barra de menú ya no sean barras independientes, para
	 * las 3 bandejas usarán la misma barra, es decir, todos los menús que cada
	 * uno ocupe aparecerán en esa barra única de en medio"*.
	 *
	 * Son **las tres**, no las dos que ya tenían píldora: por eso la Carga
	 * documental también entra, con su "Cancelar" y su "Subir documentos", que
	 * hasta hoy vivían al pie de su propia tarjeta. Se MOVIERON, no se
	 * duplicaron — dejarlas en los dos lados sería seguir teniendo barras
	 * independientes, que es justo lo que se pidió quitar.
	 *
	 * ## Lo que la unión obligó a resolver
	 *
	 * La separación existía desde el 2026-09-10 por una razón que no desapareció:
	 * **las bandejas pueden tener selección al mismo tiempo**, así que una barra
	 * única tiene que decir sobre cuál actúa cada acción. La respuesta son los
	 * grupos (ver `BarraAccionesPanel`): un grupo por bandeja, y cuando hay más
	 * de uno cada uno se abre con el nombre de su bandeja. Con uno solo no se
	 * dibuja nombre y se ve igual que el frame.
	 *
	 * ## Por qué vive aquí y no dentro de cada tarjeta
	 *
	 * Dentro de la tarjeta queda presa de un contenedor con `overflow-y-auto`, y
	 * `fixed` dentro de una columna no gana ancho: la columna da 433px y la
	 * píldora pide más con la tipografía real, así que aparecía una barra de
	 * scroll horizontal y las acciones quedaban cortadas. Montarla aquí, hermana
	 * de las tres columnas, es lo mismo que ya se hace con los paneles laterales.
	 */
	import BarraAccionesPanel, {
		type AccionPanel,
		type GrupoAcciones
	} from './BarraAccionesPanel.svelte';
	import Eye from '@lucide/svelte/icons/eye';
	import FileBadge from '@lucide/svelte/icons/file-badge';
	import Clock from '@lucide/svelte/icons/clock';
	import Workflow from '@lucide/svelte/icons/workflow';
	import FolderOpen from '@lucide/svelte/icons/folder-open';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import Play from '@lucide/svelte/icons/play';
	import Upload from '@lucide/svelte/icons/upload';
	import {
		archivosPendientesDeCarga,
		cancelarCargaPendiente,
		confirmarCargaPendiente,
		documentosEnBandeja
	} from '$lib/state/bandeja.svelte';
	import {
		cerrarPanelDeDescarte,
		confirmarDescarte,
		conservar,
		descarte,
		pedirDescarte
	} from '$lib/state/descarteBandeja.svelte';
	import { ConfirmarAccion } from '$lib/components/ui/confirmar/index.js';
	import {
		documentosEnPipeline,
		iniciarPipeline,
		quitarSeleccionadosDelPipeline,
		reintentarPipeline,
		sePuedeProcesar,
		sePuedeQuitar,
		sePuedeReintentar
	} from '$lib/state/pipeline.svelte';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import { page } from '$app/state';
	import type { Usuario } from '$lib/server/sesion';

	let {
		alAbrirDetalle,
		alAbrirRegistroOt,
		alAbrirEstado,
		alAbrirExpedientes
	}: {
		alAbrirDetalle: (id: string) => void;
		alAbrirRegistroOt: (id: string) => void;
		alAbrirEstado: (id: string) => void;
		alAbrirExpedientes: () => void;
	} = $props();

	// ── Carga documental ────────────────────────────────────────────────────
	// A diferencia de las otras dos, esta bandeja no aporta acciones "sobre lo
	// seleccionado" sino el cierre de su propio flujo. Aparecen en cuanto hay
	// algo pendiente de subir, no cuando hay selección: "Cancelar" tiene sentido
	// aunque no haya nada marcado, porque limpia la lista entera.
	const pendientesMarcados = $derived(archivosPendientesDeCarga.filter((a) => a.seleccionado));

	const accionesCarga = $derived<AccionPanel[]>([
		{
			etiqueta: 'Subir documentos',
			icono: Upload,
			// Igual que antes de mudarse: sin nada marcado no hay qué subir.
			alHacerClic: pendientesMarcados.length > 0 ? confirmarCargaPendiente : undefined,
			testid: 'accion-subir-documentos'
		},
		{
			etiqueta: 'Cancelar',
			icono: CircleX,
			peligro: true,
			alHacerClic: cancelarCargaPendiente,
			testid: 'accion-cancelar-carga'
		}
	]);

	// ── Bandeja de preparación ──────────────────────────────────────────────
	const enBandeja = $derived(documentosEnBandeja.filter((d) => d.seleccionado));

	// "Iniciar pipeline" solo aparece si hay algo seleccionado que de verdad se
	// pueda mandar. Un archivo protegido, corrupto o en blanco es seleccionable
	// pero no es procesable, y ofrecer el botón para que luego no pase nada es peor que no
	// ofrecerlo.
	const procesables = $derived(enBandeja.filter(sePuedeProcesar));

	const unicoBandeja = $derived(enBandeja.length === 1 ? enBandeja[0].id : null);

	// "Detalle" NO va en este grupo: un documento que sigue en la Bandeja
	// todavía no tiene resultado de OCR que mostrar, así que ahí estaría apagado
	// para siempre. Es el mismo criterio de cuando cada bandeja tenía su píldora:
	// juntar las barras no junta las acciones, cada grupo sigue mostrando solo lo
	// que aplica a SU bandeja.
	const accionesBandeja = $derived<AccionPanel[]>([
		...(procesables.length > 0
			? [
					{
						etiqueta: `Iniciar pipeline (${procesables.length})`,
						icono: Play,
						alHacerClic: () => iniciarPipeline((page.data.usuario as Usuario | null | undefined)?.nombre || null),
						testid: 'accion-iniciar-pipeline'
					}
				]
			: []),
		// "Estado" y "Ver expediente" también aquí (2026-10-01, a pedido): un
		// documento tiene historia desde que entra a la bandeja, no desde que
		// llega al pipeline, y el expediente lista las dos bandejas. "Estado"
		// exige UN documento, igual que en el grupo del Pipeline.
		{
			etiqueta: 'Estado',
			icono: Workflow,
			alHacerClic: unicoBandeja ? () => alAbrirEstado(unicoBandeja) : undefined,
			testid: 'accion-estado-bandeja'
		},
		{
			etiqueta: 'Ver expediente',
			icono: FolderOpen,
			alHacerClic: alAbrirExpedientes,
			testid: 'accion-ver-expediente-bandeja'
		},
		// Destructivo: pide confirmación en su propio panel (no un confirm() del navegador) y deja rastro en el servidor.
		{ etiqueta: 'Descartar', icono: CircleX, peligro: true, alHacerClic: () => pedirDescarte(enBandeja.map((d) => d.id)), testid: 'accion-descartar-bandeja' }
	]);

	// ── Pipeline documental ─────────────────────────────────────────────────
	const enPipeline = $derived(documentosEnPipeline.filter((d) => d.seleccionado));

	// El detalle es de UN documento: con varios seleccionados no se sabe cuál
	// abrir.
	const unico = $derived(enPipeline.length === 1 ? enPipeline[0].id : null);

	// "Iniciar pipeline" NO va en este grupo: estos documentos ya pasaron por
	// ahí. Pero uno que terminó MAL se quedaba «muerto» en la lista (Moibe,
	// 2026-10-29): ahora se puede reintentar y quitar. «Reintentar» solo aparece
	// si entre lo elegido hay algo que valga la pena volver a mandar.
	const reintentables = $derived(enPipeline.filter(sePuedeReintentar));
	const quitables = $derived(enPipeline.filter(sePuedeQuitar));
	let pidiendoQuitar = $state(false);
	const accionesPipeline = $derived<AccionPanel[]>([
		...(reintentables.length > 0
			? [{ etiqueta: `Reintentar pipeline (${reintentables.length})`, icono: RotateCcw, alHacerClic: reintentarPipeline, testid: 'accion-reintentar-pipeline' }]
			: []),
		{
			etiqueta: 'Detalle',
			icono: Eye,
			alHacerClic: unico ? () => alAbrirDetalle(unico) : undefined,
			testid: 'accion-detalle'
		},
		// "Registro de OT" se encendió el 2026-09-10. Abre una ventana de SOLO
		// LECTURA con los campos que el extractor sacó del documento. Sigue SIN
		// existir el acto de "registrar" una OT (asentar un folio, aprobar): no
		// hay orden de trabajo como concepto en el back ni tabla donde asentarla.
		// El nombre promete más de lo que hace, y es a propósito: es el nombre
		// que pidió el usuario. Misma regla que "Detalle": exige UN documento.
		{
			etiqueta: 'Registro de OT',
			icono: FileBadge,
			alHacerClic: unico ? () => alAbrirRegistroOt(unico) : undefined,
			testid: 'accion-registro-ot'
		},
		// "Eventos" sigue apagado y sin `onclick`, para que al leer el código sea
		// obvio que falta por cablear: necesita `audit_event`, que vive en SQL
		// Server y todavía no existe. NO es lo mismo que "Estado", que sí
		// funciona: aquélla sería la bitácora completa y duradera del documento
		// (quién lo tocó, desde dónde, qué cambió), y ésta es la historia de sus
		// estados tal como la vio este navegador.
		{ etiqueta: 'Eventos', icono: Clock, testid: 'accion-eventos' },
		// "Estado" (2026-10-01): la línea de tiempo de sus cambios de estado.
		// Como "Detalle", exige UN documento: la ventana cuenta la historia de
		// uno.
		{
			etiqueta: 'Estado',
			icono: Workflow,
			alHacerClic: unico ? () => alAbrirEstado(unico) : undefined,
			testid: 'accion-estado'
		},
		// "Ver expediente" (2026-10-01) es la única que NO exige un documento
		// único: abre la vista de expedientes, que hoy lista todos los documentos
		// de las bandejas y no depende de cuál esté seleccionado.
		{
			etiqueta: 'Ver expediente',
			icono: FolderOpen,
			alHacerClic: alAbrirExpedientes,
			testid: 'accion-ver-expediente'
		},
		// Antes era un «Descartar» sin cablear. Quitar saca de ESTA lista lo que ya terminó (con su confirmación de la casa); no
		// borra nada en el servidor. Apagado si todo lo elegido sigue en camino.
		{
			etiqueta: quitables.length > 1 ? `Quitar del pipeline (${quitables.length})` : 'Quitar del pipeline',
			icono: CircleX,
			peligro: true,
			alHacerClic: quitables.length > 0 ? () => (pidiendoQuitar = true) : undefined,
			testid: 'accion-quitar-pipeline'
		}
	]);

	// El orden es el de las columnas en pantalla, de izquierda a derecha. Leer la
	// barra y mirar las tarjetas tienen que dar el mismo orden; si no, el nombre
	// del grupo obliga a buscar de qué bandeja habla.
	const grupos = $derived<GrupoAcciones[]>(
		[
			{ bandeja: 'Carga documental', acciones: archivosPendientesDeCarga.length > 0 ? accionesCarga : [] },
			{ bandeja: 'Bandeja de preparación', acciones: enBandeja.length > 0 ? accionesBandeja : [] },
			{ bandeja: 'Pipeline', acciones: enPipeline.length > 0 ? accionesPipeline : [] }
		].filter((g) => g.acciones.length > 0)
	);
</script>

<!-- `pointer-events-none` en el carril y `auto` en la píldora: el carril mide
     todo el ancho de la ventana para poder centrar, y sin esto se comería los
     clics de lo que queda debajo. -->
{#if grupos.length > 0}
	<div
		class="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4"
		data-testid="carril-acciones"
	>
		<BarraAccionesPanel {grupos} />
	</div>
{/if}

<ConfirmarAccion
	abierto={descarte.ids !== null}
	titulo={descarte.ids && descarte.ids.length > 1 ? `¿Descartar ${descarte.ids.length} documentos?` : '¿Descartar este documento?'}
	mensaje="Saldrá de la bandeja activa y no se procesará. El archivo no se borra del almacén: lo encuentras en «Descartado» desde los filtros, y queda el registro de quién lo descartó."
	etiquetaCancelar="Conservar"
	etiquetaConfirmar={descarte.enviando ? 'Descartando…' : 'Descartar'}
	onConfirmar={confirmarDescarte}
	onCancelar={conservar}
	onCerrar={cerrarPanelDeDescarte}
>
	<label for="motivo-descarte" class="text-xs font-medium text-foreground">Motivo (opcional)</label>
	<textarea
		id="motivo-descarte"
		data-testid="motivo-descarte"
		bind:value={descarte.motivo}
		maxlength={500}
		rows={3}
		placeholder="Por qué se descarta, para quien revise después"
		class="mt-1.5 w-full resize-none rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
	></textarea>
</ConfirmarAccion>

<ConfirmarAccion
	abierto={pidiendoQuitar}
	titulo={quitables.length > 1 ? `¿Quitar ${quitables.length} documentos del Pipeline?` : '¿Quitar este documento del Pipeline?'}
	mensaje="Saldrá de esta lista y su resultado de esta sesión se pierde. Si ya se guardó como documento de tu organización, lo sigues encontrando en «Archivos procesados». Lo que todavía se está procesando no se quita."
	etiquetaCancelar="Conservar"
	etiquetaConfirmar="Quitar"
	onConfirmar={() => {
		quitarSeleccionadosDelPipeline();
		pidiendoQuitar = false;
	}}
	onCancelar={() => (pidiendoQuitar = false)}
	onCerrar={() => (pidiendoQuitar = false)}
/>

<ConfirmarAccion
	abierto={descarte.error !== ''}
	titulo="No se pudo descartar"
	mensaje={descarte.error}
	etiquetaConfirmar="Entendido"
	soloAviso
	onConfirmar={() => {}}
	onCerrar={() => (descarte.error = '')}
/>
