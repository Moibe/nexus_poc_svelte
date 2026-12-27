<script lang="ts">
	import { confianzaCorta } from '$lib/expedientes/clasificador';
	/**
	 * Resolver las dudas de un documento DENTRO de su expediente (HU 4 de HITL, NEX-621; Moibe, 2026-12-14: «si, adelante», entrega 1). Va arriba del detalle
	 * del documento (`DatosExtraidosModal`, por su `acciones`) y solo para quien organiza. Dice qué le pasa al documento y ofrece qué hacer:
	 *
	 *  - **Tipo documental repetido** (criterio 7): el expediente trae más de un documento de un tipo que admite uno solo. Se elige cuál SE USA; los demás
	 *    quedan descartados a favor de ese (con quién y cuándo) y se pueden devolver. Pide confirmar antes, aquí mismo.
	 *  - **No se pudo leer / sin datos** (criterio 6; también si no se pudo ni clasificar, NEX-664): el motivo, y «Volver a procesar» (con el archivo guardado: si ya tiene tipo vuelve a extraer, si no
	 *    vuelve a clasificar; cuesta lo mismo que subirlo), «Reemplazar archivo» (sube otro y descarta este a favor del nuevo) y «Descartar».
	 *  - **Clasificación dudosa** (criterios 4 y 5, entrega 2): el clasificador lo reconoció con menos de 75 %. Dice el tipo propuesto con su confianza y los
 *    tipos cercanos; «Es «X»» lo confirma (no cuesta nada) y elegir otro tipo vuelve a extraer el documento con ese tipo (cuesta lo que subirlo). En un
 *    documento que NO está en duda, «Cambiar tipo documental» abre lo mismo, plegado.
 *  - **Tipo elegido a mano** (NEX-676): el documento se leyó con un tipo que el clasificador no había dicho, lo eligió una persona. Dice quién, cuándo, qué
 *    se había reconocido y por qué dudar si algo lo dice; «Es «X»» confirma que sí es, y también se puede elegir otro. Hasta entonces está «En duda».
 *  - **Formato distinto** (NEX-677): no se parece a los ejemplos de referencia de su tipo. Dice cuánto se parece y en qué no, y se resuelve con el mismo
 *    «Es «X»». Si además el tipo se eligió a mano, o la clasificación es dudosa, va en ese mismo recuadro: una sola confirmación resuelve todo.
 *  - **Sin tipo documental** (criterios 1 y 2, entrega 3): «Detectar campos» le pide a Gemini los pares campo: valor (cuesta; solo con el botón) y
 *    «Aceptar como genérico» lo deja «Revisado · Genérico» con esos valores, que ya no se editan ni entran a procesos. También: elegirle un tipo que
 *    ya existe, o configurar uno nuevo y «Volver a procesar».
 *  - **Separar por páginas** (criterio 9, entrega 3): en un PDF, los rangos de cada documento («1-2, 3-5»); cada parte se procesa como nueva y este
 *    queda en «Descartados». No se intenta adivinar dónde empieza cada documento.
 *  - **Descartar** (criterio 3), en cualquier documento: con un motivo opcional y después de confirmar aquí mismo.
	 *
	 * Lo que termina bien cierra el detalle y lo dice la página con su aviso verde (`alTerminar`); lo que no salió como se esperaba (volver a procesar y que
	 * siga sin leerse) se queda dicho aquí, con el detalle abierto.
	 */
	import { invalidateAll } from '$app/navigation';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import FileX from '@lucide/svelte/icons/file-x';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Upload from '@lucide/svelte/icons/upload';
	import Tags from '@lucide/svelte/icons/tags';
	import Scissors from '@lucide/svelte/icons/scissors';
	import ScanSearch from '@lucide/svelte/icons/scan-search';

	import { Button } from '$lib/components/ui/button/index.js';
	import { textoDeFormato } from '$lib/documentos/formatoDelDocumento';
	import { mensajeDeFallo } from '$lib/documentos/mensajeDeFallo';
	import {
		avisoDeReproceso,
		avisoTrasLeer,
		fechaCorta,
		formatoPorConfirmar,
		MAX_MOTIVO_DESCARTE,
		motivoDeEstado,
		textoDeTipoElegido,
		tipoPorConfirmar,
		type DocumentoDeExpediente,
		type DuplicadoDeTipo
	} from '$lib/expedientes/expedientes';
	import { ACEPTAR_ATRIBUTO, motivoDeRechazo } from '$lib/expedientes/subida';

	let {
		documento,
		expediente,
		repetido = null,
		tipos = [],
		alTerminar
	}: {
		documento: DocumentoDeExpediente;
		expediente: { id: string; nombre: string };
		/** El grupo de tipo repetido en el que está este documento, si está en uno (`duplicados` del expediente). */
		repetido?: DuplicadoDeTipo | null;
		/** Los tipos documentales activos de la organización, para elegir otro (entrega 2). */
		tipos?: { id: string; nombre: string }[];
		/** Algo terminó bien: la página cierra el detalle, se pone al día y lo dice. */
		alTerminar: (aviso: { testid: string; titulo: string; cuerpo: string }) => void;
	} = $props();

	const base = $derived(`/api/expedientes/${encodeURIComponent(expediente.id)}`);
	const sinLeer = $derived(!documento.verificacion || documento.verificacion.estado === 'no_se_pudo_leer');
	/** NEX-664: no se pudo ni clasificar (dañado, con contraseña, el servicio no contestó). Lo que procede es volver a procesarlo o reemplazarlo, no elegirle un tipo. */
	const ilegible = $derived(!documento.tipoDocumental && documento.verificacion?.estado === 'no_se_pudo_leer');
	/** Sin tipo porque nunca se clasificó, que no es lo mismo que no ser de ninguno (NEX-665). */
	const sinClasificar = $derived(!documento.tipoDocumental && documento.clasificacion === null && !documento.generico);
	const motivo = $derived(
		!documento.verificacion
			? documento.tipoDocumental
				? 'Se clasificó, pero todavía no tiene datos extraídos.'
				: 'No se reconoció como ninguno de los tipos documentales activos y no tiene datos extraídos.'
			: `${motivoDeEstado(documento.verificacion)}.`
	);

	let ocupado = $state<null | 'usar' | 'reproceso' | 'reemplazo' | 'descarte' | 'tipo' | 'deteccion' | 'generico' | 'separar'>(null);
	/** Entrega 3: lo detectado en un documento sin tipo, y «Separar por páginas». */
	const generico = $derived(documento.generico ?? null);
	const esPdf = $derived(documento.mime === 'application/pdf');
	let separando = $state(false);
	let paginas = $state('');
	/** Entrega 2: la clasificación del documento, si es dudosa; y el tipo que se eligió en «Otro tipo». */
	const clasificacion = $derived(documento.clasificacion ?? null);
	const dudosa = $derived(clasificacion?.dudosa === true);
	const tipoActual = $derived(documento.tipoDocumental ?? null);
	/** NEX-676: lo que falta es confirmar el tipo, que eligió una persona. */
	const aMano = $derived(tipoActual && tipoPorConfirmar(documento.verificacion) ? (documento.verificacion?.tipoAMano ?? null) : null);
	/** NEX-677: su formato no coincide con los ejemplos de referencia de su tipo y nadie ha confirmado que sí es. */
	const formatoDistinto = $derived(tipoActual && formatoPorConfirmar(documento.verificacion) ? (documento.verificacion?.formato ?? null) : null);
	/** Los campos que siguen pidiendo revisión: confirmar el tipo no los resuelve, y se dice. */
	const camposPorRevisar = $derived(documento.verificacion?.estado === 'requiere_verificacion' ? documento.verificacion.pendientes : 0);
	let cambiarTipo = $state(false);
	let otroTipo = $state('');
	/** Los demás tipos activos (sin el que ya tiene), para «Otro tipo». */
	const otrosTipos = $derived(tipos.filter((t) => t.id !== tipoActual?.id));
	/**
	 * Sin tipo aunque el clasificador SÍ reconoció uno: se tomó por una hoja que solo transcribe sus datos (2026-12-21), o el propio archivo dice que es una
	 * muestra o una prueba (2026-12-27). Lo dice `clasificacion.motivo`, y ese tipo va primero en `alternativas`. Si sigue activo, se ofrece de un clic por si
	 * era el documento de verdad.
	 */
	const reconocido = $derived(
		!tipoActual && clasificacion?.motivo ? (tipos.find((t) => t.id === clasificacion.alternativas[0]?.id) ?? null) : null
	);
	const pct = (n: number | null | undefined) => (typeof n === 'number' ? `${confianzaCorta(n)} %` : '');
	let error = $state('');
	/** Lo que dejó dicho un reproceso que no terminó como se esperaba. */
	let nota = $state<{ titulo: string; cuerpo: string } | null>(null);
	/** El documento del tipo repetido que se va a usar, mientras se confirma. */
	let aUsar = $state<{ id: string; nombre: string | null } | null>(null);
	let confirmandoDescarte = $state(false);
	let motivoDescarte = $state('');
	let entradaArchivo = $state<HTMLInputElement | null>(null);

	const nombreDe = (d: { id: string; nombre: string | null }) => d.nombre ?? 'documento sin nombre';
	const otrosQue = (id: string) => (repetido?.documentos ?? []).filter((d) => d.id !== id);

	async function pedir(ruta: string, init: RequestInit): Promise<Record<string, unknown> | null> {
		error = '';
		try {
			const r = await fetch(ruta, init);
			const cuerpo = await r.json().catch(() => null);
			if (!r.ok) {
				error = mensajeDeFallo(cuerpo, r.status, 'al hacerlo');
				if (r.status === 404 || r.status === 409) void invalidateAll();
				return null;
			}
			return cuerpo ?? {};
		} catch {
			error = 'No se pudo contactar al servidor. Revisa tu conexión e intenta de nuevo.';
			return null;
		}
	}

	const json = (cuerpo: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });

	async function usar() {
		const elegido = aUsar;
		if (!elegido || ocupado) return;
		ocupado = 'usar';
		const r = await pedir(`${base}/tipos-repetidos/eleccion`, json({ documento: elegido.id }));
		ocupado = null;
		if (!r) return;
		const fuera = otrosQue(elegido.id).map((d) => `«${nombreDe(d)}»`);
		aUsar = null;
		alTerminar({
			testid: 'tipo-repetido-resuelto',
			titulo: 'Tipo documental resuelto',
			cuerpo: `Se usa «${nombreDe(elegido)}» como ${repetido?.tipoNombre ? `«${repetido.tipoNombre}»` : 'su tipo'}. ${fuera.length === 1 ? `${fuera[0]} quedó descartado` : `${fuera.join(', ')} quedaron descartados`}: puedes devolverlo desde «Descartados».`
		});
	}

	async function reprocesar() {
		if (ocupado) return;
		ocupado = 'reproceso';
		nota = null;
		const r = await pedir(`${base}/documentos/${encodeURIComponent(documento.id)}/reproceso`, { method: 'POST' });
		ocupado = null;
		if (!r) return;
		const aviso = avisoDeReproceso(documento.nombreOriginal, r as Parameters<typeof avisoDeReproceso>[1]);
		if (aviso.bien) alTerminar({ testid: 'documento-reprocesado', titulo: aviso.titulo, cuerpo: aviso.cuerpo });
		else {
			nota = { titulo: aviso.titulo, cuerpo: aviso.cuerpo };
			void invalidateAll();
		}
	}

	async function reemplazar(e: Event) {
		const entrada = e.currentTarget as HTMLInputElement;
		const archivo = entrada.files?.[0];
		entrada.value = '';
		if (!archivo || ocupado) return;
		const rechazo = motivoDeRechazo(archivo);
		if (rechazo) {
			error = `«${archivo.name}» no se puede subir: ${rechazo}`;
			return;
		}
		ocupado = 'reemplazo';
		nota = null;
		const forma = new FormData();
		forma.append('archivo', archivo, archivo.name);
		const r = await pedir(`${base}/documentos/${encodeURIComponent(documento.id)}/reemplazo`, { method: 'POST', body: forma });
		ocupado = null;
		if (!r) return;
		const leido = r.extraccion as { estado?: string; formato?: unknown } | undefined;
		const extraido = leido?.estado === 'extraido';
		alTerminar({
			testid: 'documento-reemplazado',
			titulo: 'Archivo reemplazado',
			cuerpo: `«${archivo.name}» entró en lugar de «${documento.nombreOriginal}»${extraido ? ' y ya tiene sus datos' : ''}. El de antes quedó en «Descartados».${extraido ? avisoTrasLeer(leido?.formato) : ''}`
		});
	}

	/** Confirma el tipo que ya tiene (`tipo` = el actual) o elige otro, que vuelve a extraer el documento con ese tipo. */
	async function elegirTipo(tipo: { id: string; nombre: string }) {
		if (ocupado) return;
		ocupado = 'tipo';
		nota = null;
		const r = await pedir(`${base}/documentos/${encodeURIComponent(documento.id)}/tipo`, json({ tipo: tipo.id }));
		ocupado = null;
		if (!r) return;
		if (r.confirmado === true) {
			alTerminar({
				testid: 'tipo-confirmado',
				titulo: 'Tipo documental confirmado',
				cuerpo: `«${documento.nombreOriginal}» queda como «${tipo.nombre}»; quedó anotado que lo confirmaste.${camposPorRevisar > 0 ? ` Sigue «En duda»: ${camposPorRevisar === 1 ? 'queda 1 campo' : `quedan ${camposPorRevisar} campos`} por revisar.` : ''}`
			});
			return;
		}
		const extraccion = r.extraccion as { estado?: string; formato?: unknown } | null;
		if (extraccion?.estado === 'extraido') {
			alTerminar({
				testid: 'tipo-cambiado',
				titulo: 'Tipo documental cambiado',
				cuerpo: `«${documento.nombreOriginal}» ahora es «${tipo.nombre}» y se volvió a procesar con ese tipo.${r.tipoPorRevisar === true ? ' Como el tipo se eligió a mano, queda «En duda» hasta que alguien confirme en Detalle que sí es.' : avisoTrasLeer(extraccion.formato)}`
			});
			return;
		}
		const aviso = avisoDeReproceso(documento.nombreOriginal, { clasificacion: { tipo: { nombre: tipo.nombre } }, extraccion });
		nota = { titulo: `Ahora es «${tipo.nombre}», pero: ${aviso.titulo.toLowerCase()}`, cuerpo: aviso.cuerpo };
		cambiarTipo = false;
		void invalidateAll();
	}

	/** «Detectar campos» (Gemini) en un documento sin tipo: se queda abierto para enseñar lo detectado. */
	async function detectar() {
		if (ocupado) return;
		ocupado = 'deteccion';
		nota = null;
		const r = await pedir(`${base}/documentos/${encodeURIComponent(documento.id)}/deteccion`, { method: 'POST' });
		ocupado = null;
		if (!r) return;
		const n = ((r.generico as { campos?: unknown[] } | undefined)?.campos ?? []).length;
		if (n === 0) nota = { titulo: 'No se detectaron campos', cuerpo: 'El documento no trae datos legibles. Puedes reemplazar el archivo o descartarlo.' };
		await invalidateAll();
	}

	async function aceptarGenerico() {
		if (ocupado) return;
		ocupado = 'generico';
		const r = await pedir(`${base}/documentos/${encodeURIComponent(documento.id)}/generico`, { method: 'POST' });
		ocupado = null;
		if (!r) return;
		alTerminar({
			testid: 'aceptado-generico',
			titulo: 'Aceptado como genérico',
			cuerpo: `«${documento.nombreOriginal}» queda «Revisado · Genérico» con los campos detectados. Sus valores no se editan y no entran a los procesos.`
		});
	}

	async function separarDocumento() {
		if (ocupado || !paginas.trim()) return;
		ocupado = 'separar';
		nota = null;
		const r = await pedir(`${base}/documentos/${encodeURIComponent(documento.id)}/separacion`, json({ paginas: paginas.trim() }));
		ocupado = null;
		if (!r) return;
		const partes = (r.partes as { documento?: { nombreOriginal?: string } }[] | undefined) ?? [];
		alTerminar({
			testid: 'documento-separado',
			titulo: 'Documento separado',
			cuerpo: `«${documento.nombreOriginal}» se separó en ${partes.length} documentos (${partes.map((x) => `«${x.documento?.nombreOriginal ?? ''}»`).join(', ')}), que ya se procesaron. El original quedó en «Descartados».`
		});
	}

	async function descartar() {
		if (ocupado) return;
		ocupado = 'descarte';
		const r = await pedir(`${base}/documentos/${encodeURIComponent(documento.id)}/descarte`, json({ motivo: motivoDescarte.trim() || undefined }));
		ocupado = null;
		if (!r) return;
		confirmandoDescarte = false;
		alTerminar({
			testid: 'documento-descartado',
			titulo: 'Documento descartado',
			cuerpo: `«${documento.nombreOriginal}» salió de «${expediente.nombre}» y quedó en «Descartados». El archivo no se borró: puedes devolverlo.`
		});
	}
</script>

<div class="flex flex-col gap-2" data-testid="resolver-duda">
	{#if repetido}
		<!-- Criterio 7: el tipo admite uno solo y hay varios. -->
		<div class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 dark:border-amber-800 dark:bg-amber-950/40" data-testid="resolver-tipo-repetido">
			<p class="flex items-center gap-1.5 text-sm font-medium text-amber-900 dark:text-amber-100">
				<CircleAlert class="size-4 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden="true" />
				Tipo documental repetido
			</p>
			<p class="mt-0.5 text-xs text-amber-800 dark:text-amber-200">
				Este expediente tiene {repetido.documentos.length} documentos de «{repetido.tipoNombre ?? 'este tipo'}» y ese tipo admite uno solo. Elige cuál se usa: los demás
				quedan descartados y se pueden devolver.
			</p>
			{#if aUsar}
				{@const fuera = otrosQue(aUsar.id)}
				<div class="mt-2 rounded-md border border-amber-300 bg-card px-3 py-2 dark:border-amber-700" data-testid="confirmar-usar" role="group" aria-label="Confirmar cuál se usa">
					<p class="text-xs text-foreground">
						Se usará <span class="font-medium">«{nombreDe(aUsar)}»</span>. {fuera.length === 1 ? 'Quedará descartado' : 'Quedarán descartados'}:
						{fuera.map((d) => `«${nombreDe(d)}»`).join(', ')}.
					</p>
					<div class="mt-2 flex flex-wrap gap-2">
						<Button size="sm" class="h-7 px-3" disabled={ocupado !== null} onclick={usar} data-testid="confirmar-usar-si">
							{#if ocupado === 'usar'}<LoaderCircle class="size-3.5 animate-spin" />{/if}
							Usar «{nombreDe(aUsar)}»
						</Button>
						<Button size="sm" variant="outline" class="h-7 px-3" disabled={ocupado !== null} onclick={() => (aUsar = null)} data-testid="confirmar-usar-no">Cancelar</Button>
					</div>
				</div>
			{:else}
				<ul class="mt-2 flex flex-col gap-1.5" data-testid="opciones-tipo-repetido">
					{#each repetido.documentos as d (d.id)}
						<li class="flex items-center justify-between gap-3 rounded-md border border-amber-200 bg-card px-2.5 py-1.5 dark:border-amber-800" data-testid="opcion-tipo-repetido" data-documento-id={d.id}>
							<span class="min-w-0 truncate text-xs text-foreground" title={nombreDe(d)}>
								{nombreDe(d)}
								{#if d.id === documento.id}<span class="text-muted-foreground">{' · el que estás viendo'}</span>{/if}
							</span>
							<Button size="sm" variant="outline" class="h-7 shrink-0 px-3" disabled={ocupado !== null} onclick={() => (aUsar = d)} data-testid="usar-este">Usar este</Button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	{/if}

	{#if dudosa && clasificacion}
		<!-- Criterios 4 y 5: el clasificador no estaba seguro. Confirmar el propuesto, uno cercano u otro. -->
		<div class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 dark:border-amber-800 dark:bg-amber-950/40" data-testid="resolver-clasificacion-dudosa">
			<p class="flex items-center gap-1.5 text-sm font-medium text-amber-900 dark:text-amber-100">
				<CircleAlert class="size-4 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden="true" />
				Clasificación dudosa
			</p>
			<p class="mt-0.5 text-xs text-amber-800 dark:text-amber-200" data-testid="clasificacion-propuesta">
				Se reconoció como «{clasificacion.tipoNombre ?? tipoActual?.nombre ?? 'un tipo'}»{clasificacion.confianza !== null ? ` con ${pct(clasificacion.confianza)} de confianza` : ''}.
				{#if clasificacion.alternativas.length}
					Tipos cercanos: {clasificacion.alternativas.map((a) => `«${a.nombre}»${a.confianza !== null ? ` (${pct(a.confianza)})` : ''}`).join(', ')}.
				{/if}
				{#if formatoDistinto}{` ${textoDeFormato(formatoDistinto, tipoActual?.nombre)}`}{/if}
			</p>
			{@render elegirTipoDocumental(true)}
			{#if esPdf && !separando}
				<!-- NEX-669: una clasificación dudosa suele ser un archivo con varios documentos juntos; se propone separarlo aquí mismo, no solo al pie. -->
				<p class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-amber-200 pt-2 text-xs text-amber-800 dark:border-amber-800 dark:text-amber-200" data-testid="sugerir-separar">
					<span>¿El archivo trae más de un documento? Por eso puede no reconocerse bien.</span>
					<button
						type="button"
						class="inline-flex items-center gap-1 font-medium underline underline-offset-2 hover:text-amber-950 disabled:opacity-50 dark:hover:text-amber-50"
						disabled={ocupado !== null}
						onclick={() => {
							paginas = '';
							separando = true;
						}}
						data-testid="sugerir-separar-boton"
					>
						<Scissors class="size-3" aria-hidden="true" />
						Separar por páginas
					</button>
				</p>
			{/if}
		</div>
	{/if}

	{#if (aMano || (formatoDistinto && !dudosa)) && tipoActual}
		<!-- NEX-676: el tipo lo eligió una persona y no el clasificador. NEX-677: su formato no coincide con los ejemplos de ese tipo. Alguien compara el documento
		     con lo que se leyó y confirma, o elige otro. -->
		<div
			class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 dark:border-amber-800 dark:bg-amber-950/40"
			data-testid={aMano ? 'resolver-tipo-a-mano' : 'resolver-formato-distinto'}
		>
			<p class="flex items-center gap-1.5 text-sm font-medium text-amber-900 dark:text-amber-100">
				<CircleAlert class="size-4 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden="true" />
				{aMano ? (formatoDistinto ? 'Tipo documental elegido a mano, con formato distinto' : 'Tipo documental elegido a mano') : 'Formato distinto al de los ejemplos'}
			</p>
			<p class="mt-0.5 text-xs text-amber-800 dark:text-amber-200" data-testid={aMano ? 'tipo-a-mano-texto' : 'formato-distinto-texto'}>
				{[aMano && textoDeTipoElegido(aMano, tipoActual.nombre), formatoDistinto && textoDeFormato(formatoDistinto, tipoActual.nombre)].filter(Boolean).join(' ')}
				{aMano ? '' : 'Puede ser otro documento con los mismos datos.'} Revisa el documento: confirma que sí es o elige otro tipo.
			</p>
			{@render elegirTipoDocumental(true)}
		</div>
	{/if}

	{#if !tipoActual && !repetido && !(ilegible && !generico)}
		<!-- Criterios 1 y 2: no es de ningún tipo activo. Detectar sus campos y aceptarlos como genéricos, elegirle un tipo o configurar uno nuevo. -->
		<div
			class="rounded-lg border px-3 py-2.5 {generico?.aceptado
				? 'border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/40'
				: 'border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40'}"
			data-testid="resolver-sin-tipo"
		>
			<p class="flex items-center gap-1.5 text-sm font-medium {generico?.aceptado ? 'text-emerald-900 dark:text-emerald-100' : 'text-amber-900 dark:text-amber-100'}">
				<CircleAlert class="size-4 shrink-0 {generico?.aceptado ? 'text-emerald-600 dark:text-emerald-300' : 'text-amber-600 dark:text-amber-300'}" aria-hidden="true" />
				{generico?.aceptado ? 'Aceptado como genérico' : sinClasificar ? 'Sin procesar' : 'Sin tipo documental'}
			</p>
			<p class="mt-0.5 text-xs {generico?.aceptado ? 'text-emerald-800 dark:text-emerald-200' : 'text-amber-800 dark:text-amber-200'}" data-testid="sin-tipo-texto">
				{#if generico?.aceptado}
					Lo aceptó {[generico.aceptadoPorNombre, generico.aceptadoEn && `el ${fechaCorta(generico.aceptadoEn)}`].filter(Boolean).join(' ')}. Sus valores
					quedan como se detectaron: no se editan y no entran a los procesos.
				{:else if sinClasificar}
					Todavía no se ha clasificado ni se han extraído sus datos.
				{:else if clasificacion?.motivo}
					{clasificacion.motivo}
				{:else}
					No corresponde a ninguno de los tipos documentales activos de tu organización.
				{/if}
			</p>
			{#if !generico?.aceptado && reconocido}
				<!-- 2026-12-21: el clasificador sí lo reconoció, pero no se tomó ese tipo por el motivo de arriba. Si fue un error, un clic lo corrige. -->
				<div class="mt-2 flex flex-wrap items-center gap-2" data-testid="sin-tipo-reconocido">
					<span class="text-xs text-amber-900 dark:text-amber-100">¿Sí es el documento?</span>
					<Button size="sm" variant="outline" class="h-7 bg-card px-3" disabled={ocupado !== null} onclick={() => elegirTipo(reconocido)} data-testid="es-el-reconocido" data-tipo-id={reconocido.id}>
						{#if ocupado === 'tipo'}<LoaderCircle class="size-3.5 animate-spin" />{/if}
						Es «{reconocido.nombre}»
					</Button>
				</div>
			{/if}
			{#if generico && generico.campos.length}
				<dl class="mt-2 grid max-h-48 grid-cols-[minmax(0,10rem)_1fr] gap-x-3 gap-y-1 overflow-y-auto rounded-md border border-border bg-card px-3 py-2 text-xs" data-testid="campos-detectados">
					{#each generico.campos as c, i (i)}
						<dt class="truncate text-muted-foreground" title={c.nombre}>{c.nombre}</dt>
						<dd class="min-w-0 break-words text-foreground" data-testid="campo-detectado">
							{c.valor}{#if c.pagina}<span class="text-muted-foreground">{` · pág. ${c.pagina}`}</span>{/if}
						</dd>
					{/each}
				</dl>
			{/if}
			{#if !generico?.aceptado}
				<div class="mt-2 flex flex-wrap gap-2">
					<Button size="sm" variant="outline" class="h-7 gap-1.5 bg-card px-3" disabled={ocupado !== null} onclick={detectar} data-testid="detectar-campos">
						{#if ocupado === 'deteccion'}<LoaderCircle class="size-3.5 animate-spin" />{:else}<ScanSearch class="size-3.5" />{/if}
						{generico ? 'Volver a detectar' : 'Detectar campos'}
					</Button>
					{#if generico && generico.campos.length}
						<Button size="sm" class="h-7 px-3" disabled={ocupado !== null} onclick={aceptarGenerico} data-testid="aceptar-generico">
							{#if ocupado === 'generico'}<LoaderCircle class="size-3.5 animate-spin" />{/if}
							Aceptar como genérico
						</Button>
					{/if}
					<Button size="sm" variant="outline" class="h-7 gap-1.5 bg-card px-3" disabled={ocupado !== null} onclick={reprocesar} data-testid="volver-a-procesar">
						{#if ocupado === 'reproceso'}<LoaderCircle class="size-3.5 animate-spin" />{:else}<RefreshCw class="size-3.5" />{/if}
						{sinClasificar ? 'Procesar' : 'Volver a clasificar'}
					</Button>
				</div>
				{#if ocupado === 'deteccion' || ocupado === 'reproceso'}
					<p class="mt-1.5 text-[11px] text-amber-800 dark:text-amber-200" role="status">Leyendo el documento; puede tardar hasta un minuto.</p>
				{/if}
				{#if otrosTipos.length}
					<p class="mt-2.5 text-xs text-amber-900 dark:text-amber-100">¿Es de un tipo que ya existe? Elígelo: se procesa con ese tipo y queda por confirmar.</p>
					{@render elegirTipoDocumental(false, false)}
				{/if}
				<p class="mt-2 text-[11px] text-amber-800 dark:text-amber-200">
					¿Es de un tipo nuevo? Configúralo en
					<a href="/configuracion/tipos-documentales" class="font-medium underline underline-offset-2" data-testid="configurar-tipo">Configuración › Tipos documentales</a>
					y después usa «{sinClasificar ? 'Procesar' : 'Volver a clasificar'}».
				</p>
			{/if}
		</div>
	{/if}

	{#if sinLeer && !repetido && (tipoActual || ilegible)}
		<!-- Criterio 6: no se pudo leer (con tipo o sin él), o tiene tipo y nunca se extrajo. -->
		<div class="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 dark:border-red-900 dark:bg-red-950/40" data-testid="resolver-sin-leer">
			<p class="flex items-center gap-1.5 text-sm font-medium text-red-900 dark:text-red-100">
				<FileX class="size-4 shrink-0 text-red-600 dark:text-red-300" aria-hidden="true" />
				{documento.verificacion ? 'No se pudo leer' : 'Sin datos extraídos'}
			</p>
			<p class="mt-0.5 text-xs text-red-800 dark:text-red-200" data-testid="resolver-motivo">{motivo}</p>
			<div class="mt-2 flex flex-wrap gap-2">
				<Button size="sm" variant="outline" class="h-7 gap-1.5 bg-card px-3" disabled={ocupado !== null} onclick={reprocesar} data-testid="volver-a-procesar">
					{#if ocupado === 'reproceso'}<LoaderCircle class="size-3.5 animate-spin" />{:else}<RefreshCw class="size-3.5" />{/if}
					Volver a procesar
				</Button>
				<Button size="sm" variant="outline" class="h-7 gap-1.5 bg-card px-3" disabled={ocupado !== null} onclick={() => entradaArchivo?.click()} data-testid="reemplazar-archivo">
					{#if ocupado === 'reemplazo'}<LoaderCircle class="size-3.5 animate-spin" />{:else}<Upload class="size-3.5" />{/if}
					Reemplazar archivo
				</Button>
				<input bind:this={entradaArchivo} type="file" accept={ACEPTAR_ATRIBUTO} class="hidden" onchange={reemplazar} data-testid="reemplazar-archivo-entrada" />
			</div>
			{#if ocupado === 'reproceso' || ocupado === 'reemplazo'}
				<p class="mt-1.5 text-[11px] text-red-800 dark:text-red-200" role="status">Procesando el documento; puede tardar hasta un minuto.</p>
			{/if}
		</div>
	{/if}

	{#if nota}
		<p class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100" role="status" data-testid="resolver-nota">
			<span class="font-medium">{nota.titulo}.</span>
			{nota.cuerpo}
		</p>
	{/if}

	<!-- Entrega 2: cambiar el tipo de un documento que no está en duda (se equivocó con confianza alta). Plegado: es la excepción. -->
	{#if !dudosa && !aMano && !formatoDistinto && tipoActual && otrosTipos.length > 0}
		{#if cambiarTipo}
			<div class="rounded-lg border border-border bg-muted/40 px-3 py-2.5" data-testid="resolver-cambiar-tipo">
				<p class="text-xs text-foreground">Es «{tipoActual.nombre}». Si es de otro tipo, elígelo.</p>
				{@render elegirTipoDocumental(false)}
			</div>
		{/if}
	{/if}

	<!-- Criterio 9: separar un PDF por páginas (plegado; la persona dice los rangos). -->
	{#if separando}
		<div class="rounded-lg border border-border bg-muted/40 px-3 py-2.5" data-testid="resolver-separar">
			<label class="block text-xs text-foreground" for="paginas-{documento.id}">Páginas de cada documento, en orden</label>
			<div class="mt-1 flex flex-wrap items-center gap-2">
				<input
					id="paginas-{documento.id}"
					type="text"
					maxlength={200}
					bind:value={paginas}
					placeholder="Por ejemplo: 1-2, 3-5"
					class="h-8 w-56 rounded-md border border-border bg-background px-2.5 text-xs text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
					data-testid="paginas-separar"
					onkeydown={(e) => {
						if (e.key === 'Enter') void separarDocumento();
					}}
				/>
				<Button size="sm" class="h-7 gap-1.5 px-3" disabled={ocupado !== null || !paginas.trim()} onclick={separarDocumento} data-testid="separar-si">
					{#if ocupado === 'separar'}<LoaderCircle class="size-3.5 animate-spin" />{:else}<Scissors class="size-3.5" />{/if}
					Separar
				</Button>
				<Button size="sm" variant="ghost" class="h-7 px-2" disabled={ocupado !== null} onclick={() => (separando = false)} data-testid="separar-no">Cancelar</Button>
			</div>
			<p class="mt-1.5 text-[11px] text-muted-foreground">
				{ocupado === 'separar'
					? 'Separando y procesando cada parte; puede tardar un minuto por parte.'
					: 'Cada parte entra al expediente como un documento nuevo y se procesa; este queda en «Descartados».'}
			</p>
		</div>
	{/if}

	<!-- Criterio 3: descartar, en cualquier documento, después de confirmar aquí mismo. -->
	{#if confirmandoDescarte}
		<div class="rounded-lg border border-border bg-muted/40 px-3 py-2.5" data-testid="confirmar-descarte" role="group" aria-label="Confirmar el descarte">
			<p class="text-xs text-foreground">
				<span class="font-medium">«{documento.nombreOriginal}»</span> saldrá de «{expediente.nombre}» y quedará en «Descartados», con tu nombre y la fecha. El archivo no se
				borra y lo puedes devolver.
			</p>
			<label class="mt-2 block text-xs text-muted-foreground" for="motivo-descarte-{documento.id}">Motivo (opcional)</label>
			<input
				id="motivo-descarte-{documento.id}"
				type="text"
				maxlength={MAX_MOTIVO_DESCARTE}
				bind:value={motivoDescarte}
				placeholder="Por ejemplo: es de otro cliente"
				class="mt-1 h-8 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
				data-testid="motivo-descarte"
			/>
			<div class="mt-2 flex flex-wrap gap-2">
				<Button size="sm" variant="destructive" class="h-7 px-3" disabled={ocupado !== null} onclick={descartar} data-testid="confirmar-descarte-si">
					{#if ocupado === 'descarte'}<LoaderCircle class="size-3.5 animate-spin" />{/if}
					Descartar
				</Button>
				<Button size="sm" variant="outline" class="h-7 px-3" disabled={ocupado !== null} onclick={() => (confirmandoDescarte = false)} data-testid="confirmar-descarte-no">Cancelar</Button>
			</div>
		</div>
	{:else}
		<div class="flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
			{#if esPdf && !separando && !ilegible}
				<button
					type="button"
					class="flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50"
					disabled={ocupado !== null}
					onclick={() => {
						paginas = '';
						separando = true;
					}}
					data-testid="separar-paginas"
				>
					<Scissors class="size-3" aria-hidden="true" />
					Separar por páginas
				</button>
			{/if}
			{#if !dudosa && !aMano && !formatoDistinto && tipoActual && otrosTipos.length > 0 && !cambiarTipo}
				<button
					type="button"
					class="flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50"
					disabled={ocupado !== null}
					onclick={() => {
						otroTipo = '';
						cambiarTipo = true;
					}}
					data-testid="cambiar-tipo"
				>
					<Tags class="size-3" aria-hidden="true" />
					Cambiar tipo documental
				</button>
			{/if}
			<button
				type="button"
				class="flex items-center gap-1 text-xs text-destructive underline-offset-2 hover:underline disabled:opacity-50 dark:text-red-300"
				disabled={ocupado !== null}
				onclick={() => {
					motivoDescarte = '';
					confirmandoDescarte = true;
				}}
				data-testid="descartar-documento"
			>
				<Trash2 class="size-3" aria-hidden="true" />
				Descartar este documento
			</button>
		</div>
	{/if}

	{#if error}
		<p class="rounded-lg bg-destructive/5 px-3 py-2 text-xs text-destructive" role="alert" data-testid="resolver-error">{error}</p>
	{/if}
</div>

<!-- Los botones para decidir el tipo: confirmar el actual (solo en la duda), uno de los cercanos u otro de la lista. -->
{#snippet elegirTipoDocumental(conConfirmar: boolean, conCancelar = !conConfirmar)}
	<div class="mt-2 flex flex-wrap items-center gap-2">
		{#if conConfirmar && tipoActual}
			<Button size="sm" class="h-7 px-3" disabled={ocupado !== null} onclick={() => elegirTipo(tipoActual)} data-testid="confirmar-tipo">
				{#if ocupado === 'tipo'}<LoaderCircle class="size-3.5 animate-spin" />{/if}
				Es «{tipoActual.nombre}»
			</Button>
			{#each (clasificacion?.alternativas ?? []).filter((a) => a.id !== tipoActual.id) as a (a.id)}
				<Button size="sm" variant="outline" class="h-7 bg-card px-3" disabled={ocupado !== null} onclick={() => elegirTipo(a)} data-testid="elegir-alternativa" data-tipo-id={a.id}>
					Es «{a.nombre}»
				</Button>
			{/each}
		{/if}
		{#if otrosTipos.length}
			<label class="sr-only" for="otro-tipo-{documento.id}">Otro tipo documental</label>
			<select
				id="otro-tipo-{documento.id}"
				bind:value={otroTipo}
				disabled={ocupado !== null}
				class="h-7 max-w-56 rounded-md border border-border bg-card px-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
				data-testid="otro-tipo"
			>
				<option value="">Otro tipo…</option>
				{#each otrosTipos as t (t.id)}<option value={t.id}>{t.nombre}</option>{/each}
			</select>
			<Button
				size="sm"
				variant="outline"
				class="h-7 bg-card px-3"
				disabled={ocupado !== null || !otroTipo}
				onclick={() => {
					const t = otrosTipos.find((x) => x.id === otroTipo);
					if (t) void elegirTipo(t);
				}}
				data-testid="usar-otro-tipo"
			>
				{#if ocupado === 'tipo' && !conConfirmar}<LoaderCircle class="size-3.5 animate-spin" />{/if}
				Usar ese tipo
			</Button>
			{#if conCancelar}
				<Button size="sm" variant="ghost" class="h-7 px-2" disabled={ocupado !== null} onclick={() => (cambiarTipo = false)} data-testid="cambiar-tipo-cancelar">Cancelar</Button>
			{/if}
		{/if}
	</div>
	{#if ocupado === 'tipo'}
		<p class="mt-1.5 text-[11px] text-muted-foreground" role="status">Guardando el tipo; si cambió, se vuelve a procesar y puede tardar hasta un minuto.</p>
	{:else}
		<p class="mt-1.5 text-[11px] text-muted-foreground">Elegir otro tipo vuelve a procesar el documento con ese tipo.</p>
	{/if}
{/snippet}
