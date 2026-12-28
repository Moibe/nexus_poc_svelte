<script lang="ts">
	/**
	 * Expediente · un expediente abierto (2026-10-24, Figma Sprint 5 HUN2, detalle `5397:104132`): «Atrás», el nombre del expediente con
	 * el total de archivos, buscador y «Ordenar», y una tarjeta por documento. Cuelga del listado de `/expediente`.
	 *
	 * Un expediente vacío se dice como tal. El diseño no trae ese estado; se hizo con el mismo lenguaje del estado vacío del listado y
	 * con el botón «Subir archivos» para quien organiza (hasta el 2026-10-30 no prometía una forma de agregar documentos, porque no existía).
	 *
	 * Lo que se aparta del diseño: el encabezado lleva el NOMBRE del expediente y no un folio. Los documentos no traen páginas; el tipo
	 * documental sí lo traen desde la migración 0007 (ver `TarjetaDocumento`).
	 *
	 * **Sin expedientes virtuales (2026-11-05, decisión de Moibe).** El expediente es el receptáculo de sus documentos (no tiene tipo desde el
	 * 2026-10-29) y hasta ayer debajo de ellos iba una sección con sus «expedientes virtuales»: grupitos de esos documentos con un tipo, para
	 * el motor de reglas, con su pantalla `/expediente/[id]/virtual/[vid]`. Moibe los quitó («ahora podremos meter el expediente completo a la
	 * ejecución de un proceso»): la página vuelve a ser solo el encabezado y los documentos, y el proceso corre sobre el expediente entero.
	 *
	 * **Tipo documental repetido (2026-11-03, Moibe; del expediente entero desde el 2026-11-05; así se llama desde el 2026-11-06, antes «Duplicados»).**
	 * Si el expediente trae DOS O MÁS documentos de un mismo tipo documental no se sabe cuál es «el INE»: un proceso que use ese tipo no se ejecuta
	 * sobre el expediente mientras haya más de uno. Se dice en tres lugares, todos calculados por nexus_back al leer (sacar uno los apaga): la
	 * insignia ámbar «Tipo documental repetido» del encabezado, un aviso que lista cada tipo repetido con sus documentos y la marca en la tarjeta de
	 * cada uno (`TarjetaDocumento`). Es solo una marca: no impide nada, y un tipo repetido que el proceso no usa no estorba a su corrida. En el cable
	 * de nexus_back esto se sigue llamando `duplicado`/`duplicados`; aquí se llama `tiposRepetidos`.
	 *
	 * **Duplicado (2026-11-06, Moibe: «el duplicado es cuando está duplicado por ser archivo idéntico por hash, debe de poder marcar las dos
	 * cosas»).** Un archivo que está más de una vez en el expediente, por su contenido (SHA-256, `archivosRepetidos`), aunque se llamen distinto.
	 * Tiene sus mismos tres lugares (insignia, aviso y marca «Duplicado» en cada tarjeta) y se calcula aquí, de lo que cada documento ya trae. No
	 * frena ningún proceso. Un documento puede llevar las dos marcas: dos copias de un mismo INE son un tipo repetido Y un duplicado.
	 *
	 * **Detalle (2026-11-06, Moibe: «quítalos y que solo sea un botón gris discreto que diga: Detalle»).** Cada tarjeta trae un solo botón, «Detalle», que abre los
	 * datos extraídos del documento (`DatosExtraidosModal`) con las pestañas PDF y JSON; cada una se descarga con el «Descargar» de su pie, como en el detalle de las
	 * bandejas (el PDF es el mismo informe, `construirInformeDeDatos` + `descargarPdf`). Antes la tarjeta traía los enlaces «PDF de resultados» y «Ver JSON».
	 *
	 * **Subir archivos (2026-10-30, pedido de Moibe: «al picar un expediente, poderle subir archivos»).** El botón «Subir archivos» del
	 * encabezado (solo para quien organiza: Administrador, Supervisor, Analista y Operador) abre `SubirArchivosModal`: se arrastran o se eligen
	 * archivos y se suben a ESTE expediente como documentos de la organización (carga manual, salen también en «Archivos procesados»). Al cerrar
	 * la ventana, la página se pone al día y dice cuántos entraron. Los DUPLICADOS de lo que se sube (mismo contenido que algo que ya está en el
	 * expediente o que otro archivo de la misma tanda) se avisan en la ventana y no se suben salvo que la persona lo decida (2026-11-02).
	 *
	 * **El clasificador (2026-11-02, Moibe: «los dos clasifican»; sin confianza mínima: basta con ser de ese tipo).** Cada archivo se CLASIFICA al
	 * subirlo (ya no queda sin tipo): la tarjeta dice su tipo, y por ese tipo lo encuentran los procesos del motor de reglas. La ventana de
	 * subir dice la regla y cómo le fue a cada archivo.
	 *
	 * **Sin grupos (2026-11-06, decisión de Moibe).** Del 2026-11-03 al 2026-11-06 el encabezado decía en qué GRUPO vivía el expediente («Sin
	 * grupo» si era de antes) y quien organiza lo asignaba o lo cambiaba con un botón. Moibe quitó los grupos «en aras de la simplicidad»: el
	 * encabezado vuelve a decir solo el nombre y el total de archivos.
	 *
	 * **Quitar un documento (2026-11-04, Moibe: «que un archivo pueda ser borrado de un expediente»).** Quien organiza tiene «Quitar» en cada
	 * tarjeta. Pregunta antes con la confirmación de la casa (`ConfirmarAccion`). Sacarlo NO borra el archivo: sigue siendo de la organización
	 * (en Archivos procesados) y en otros expedientes donde esté; si era el único, vuelve al void. El historial de Ejecuciones no cambia.
	 *
	 * **Descartar, devolver y resolver dudas (HU 4 de HITL, NEX-621, 2026-12-14; Moibe: «si, adelante»).** «Quitar» pasó a ser «Descartar»: pide un
	 * motivo opcional, y el documento sale de la lista y de las cuentas (estado, procesos, tipo repetido) pero queda a la vista en «Descartados», con
	 * quién, cuándo y por qué, y con «Devolver». En el detalle de un documento, quien organiza tiene además `ResolverDuda`: si es de un tipo documental
	 * repetido, elegir cuál se usa (los demás se descartan a favor de ese); si no se pudo leer, volver a procesarlo o reemplazar el archivo. El aviso de
	 * «necesitan revisión» cuenta también los de tipo repetido.
	 *
	 * **Ejecutar un proceso (2026-11-06, Moibe: «Ejecuciones ahora existirá dentro del Expediente [...] solo tenemos que escoger el proceso y darle Play.
	 * Ubícalo en un lugar que tú consideres apropiado»).** Debajo del encabezado y antes de los avisos y los documentos va `EjecutarProceso`: un selector con
	 * los procesos activos y el botón Play, que corre el proceso con los datos de los documentos de ESTE expediente y enseña el resultado ahí mismo. Es una
	 * acción de todo el expediente (no de un documento) y de quien organiza, y un expediente sin documentos no la trae (no habría con qué decidir; su estado
	 * vacío ya dice que se suban archivos). Los procesos los lee el `load` de esta página.
	 *
	 * **Historial de ejecuciones (2026-11-07, Moibe: «quita ejecuciones de la sección aparte»).** La pantalla de Ejecuciones desapareció (su tarjeta del módulo de
	 * uso y su ruta) y su historial se mudó al final de esta página (`HistorialDeEjecuciones`): las ejecuciones de ESTE expediente, para todos los roles; lo lee
	 * el `load` junto con el expediente.
	 *
	 * **Preguntar (NEX-612, 2026-11-26: «va, dale al 612»).** «Preguntar» en el encabezado (para todos los roles: solo lee) abre un panel con la búsqueda en
	 * lenguaje natural ACOTADA a este expediente: el back fija el expediente en la conexión y todas las vistas solo traen lo suyo (sus documentos y sus datos,
	 * sus ejecuciones con sus reglas y faltantes, lo que le falta y lo que se corrigió). Es la misma conversación de /busqueda (`ConversacionBusqueda`), con
	 * preguntas para empezar sobre el expediente; la conversación vive en esta página, así que cerrar el panel y volver a abrirlo la conserva.
	 *
	 * **Tres pestañas (2026-12-04, Moibe: «me gustaría hacer una división en pestañas: en una quiero solo poder ver los expedientes, la otra tendrá las
	 * ejecuciones y lo relacionado a eso, y la 3ra será donde podremos hacer preguntas»).** Todo lo anterior vivía en una sola página, uno debajo del otro,
	 * y «Preguntar» en un panel lateral. Ahora el encabezado (de qué expediente se trata, cuántos archivos y sus marcas) vale para las tres y debajo van
	 * «Documentos» (buscar, ordenar, subir y las tarjetas), «Ejecuciones» (ejecutar un proceso y el historial, que en su pestaña se enseña siempre) y
	 * «Preguntar» (la conversación, ya sin panel). La pestaña vive en la dirección (`?pestana=`, ver `$lib/expedientes/pestanas`): recargar la conserva, y
	 * el «Abrir» de la búsqueda que trae `?ejecucion=` cae en «Ejecuciones». Los tres paneles quedan montados: cambiar de pestaña no pierde nada.
	 *
	 * **Sin insignias en el encabezado (2026-12-04, Moibe: «estos indicadores ya no los pongas porque ya están abajo y quiero que solo pertenezcan a la
	 * pestaña Documentos, no a todo»).** «Tipo documental repetido» y «Duplicados» ya no se dicen arriba, junto al nombre: quedan solo en la tarjeta de
	 * cada documento, dentro de «Documentos». De los «tres lugares» de los párrafos de arriba hoy queda uno, la marca de la tarjeta.
	 *
	 * **Veredicto (2026-12-24, NEX-678).** Un documento cuyo tipo documental se verifica al cargar lleva su veredicto en la lista, en la tarjeta y en su detalle. La
	 * verificación corre sola en el servidor en cuanto termina la extracción; esta página espera las que estén en curso y, al terminar cada una, se pone al día sin
	 * que nadie recargue. «Ver el detalle» abre la verificación (una ejecución del historial) ENCIMA del detalle del documento: al cerrarla se sigue donde se estaba.
	 */
	import { tick, untrack } from 'svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import FileText from '@lucide/svelte/icons/file-text';
	import Folder from '@lucide/svelte/icons/folder';
	import MessageSquareText from '@lucide/svelte/icons/message-square-text';
	import Play from '@lucide/svelte/icons/play';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Upload from '@lucide/svelte/icons/upload';

	import ConversacionBusqueda from '$lib/components/busqueda/ConversacionBusqueda.svelte';
	import AvisoVerde from '$lib/components/config/AvisoVerde.svelte';
	import EjecucionModal from '$lib/components/ejecuciones/EjecucionModal.svelte';
	import DatosExtraidosModal from '$lib/components/expedientes/DatosExtraidosModal.svelte';
	import EjecutarProceso from '$lib/components/expedientes/EjecutarProceso.svelte';
	import HistorialDeEjecuciones from '$lib/components/expedientes/HistorialDeEjecuciones.svelte';
	import ResolverDuda from '$lib/components/expedientes/ResolverDuda.svelte';
	import OrdenarMenu from '$lib/components/expedientes/OrdenarMenu.svelte';
	import SubirArchivosModal from '$lib/components/expedientes/SubirArchivosModal.svelte';
	import AlternarVista from '$lib/components/expedientes/AlternarVista.svelte';
	import TablaDocumentosExpediente from '$lib/components/expedientes/TablaDocumentosExpediente.svelte';
	import TarjetaDocumento from '$lib/components/expedientes/TarjetaDocumento.svelte';
	import VeredictoEnDetalle from '$lib/components/expedientes/VeredictoEnDetalle.svelte';
	import SearchIcon from '$lib/components/icons/SearchIcon.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { ConfirmarAccion } from '$lib/components/ui/confirmar/index.js';
	import { nuevoEstadoDeConversacion, preguntasDelExpediente } from '$lib/busqueda/busqueda';
	import { mensajeDeFallo } from '$lib/documentos/mensajeDeFallo';
	import {
		archivosRepetidos,
		COOKIE_VISTA_DOCUMENTOS,
		desgloseDeRevision,
		documentosPorRevisar,
		documentosSinProcesar,
		estadoDeExpediente,
		estaRevisado,
		FILTROS_DE_REVISION,
		textoPorDecidir,
		MAX_MOTIVO_DESCARTE,
		normalizar,
		OPCIONES_ORDEN_DOCUMENTOS,
		ordenarDocumentos,
		textoDeDescarte,
		type DocumentoDeExpediente,
		type DocumentoDescartado,
		type FiltroDeRevision,
		type OrdenDocumentos,
		type VistaExpedientes
	} from '$lib/expedientes/expedientes';
	import {
		PESTANAS_DE_EXPEDIENTE,
		direccionDeLaPestana,
		pestanaConLaTecla,
		pestanaDeLaDireccion,
		type PestanaDeExpediente
	} from '$lib/expedientes/pestanas';
	import { avisoDeSubida } from '$lib/expedientes/subida';
	import { NADA_QUE_ESPERAR, pedirVerificacion, veredictoParaVer } from '$lib/expedientes/veredicto';
	import { ejecutarProceso, leerEjecucion, type AccionesDeEjecucion, type EjecucionCompleta } from '$lib/ejecuciones/ejecuciones';

	let { data } = $props();

	/** El icono de cada pestaña (2026-12-04, Moibe: «que se vean más como pestañas… como las pestañas de un expediente»). */
	const ICONOS = { documentos: FileText, ejecuciones: Play, preguntar: MessageSquareText };

	/** La caja de «Preguntar»: al picar su pestaña, el cursor queda en ella. */
	const ID_DE_LA_CAJA = 'pregunta-expediente';

	/**
	 * La pestaña a la vista. Empieza en la que pide la dirección y la sigue cuando la dirección cambia por fuera (el «Abrir» de un renglón de «Preguntar»
	 * que lleva a una ejecución de este mismo expediente, o «atrás» del navegador). Elegir una la pone al instante y después la anota en la dirección con
	 * una navegación de verdad (un `replaceState` superficial dejaría a SvelteKit con la dirección de antes; ver /busqueda): esos cambios propios no la
	 * mueven, y la recarga periódica de datos tampoco, porque no cambia lo que la dirección pide.
	 */
	let pestana = $state<PestanaDeExpediente>(pestanaDeLaDireccion(page.url));
	let pedidaPorLaDireccion = pestanaDeLaDireccion(page.url);
	let cambiosPropios = 0;
	$effect(() => {
		const pedida = pestanaDeLaDireccion(page.url);
		if (pedida === pedidaPorLaDireccion) return;
		pedidaPorLaDireccion = pedida;
		if (cambiosPropios === 0) untrack(() => (pestana = pedida));
	});

	/** `conClic`: se eligió picándola (o con Enter sobre ella), no moviéndose con las flechas. */
	function elegir(p: PestanaDeExpediente, conClic = false) {
		pestana = p;
		const destino = direccionDeLaPestana(page.url, p);
		if (destino !== `${page.url.pathname}${page.url.search}`) {
			cambiosPropios++;
			void goto(destino, { replaceState: true, noScroll: true, keepFocus: true })
				.catch(() => undefined)
				.finally(() => cambiosPropios--);
		}
		// Quien pica «Preguntar» viene a escribir: el cursor queda en la caja (en un teléfono no: abriría el teclado encima de la pantalla).
		if (conClic && p === 'preguntar' && !matchMedia('(pointer: coarse)').matches) {
			void tick().then(() => document.getElementById(ID_DE_LA_CAJA)?.focus({ preventScroll: true }));
		}
	}

	/** Flechas, Inicio y Fin entre las pestañas, como pide el patrón: el foco se va con la pestaña. */
	function alTeclearPestana(e: KeyboardEvent) {
		const otra = pestanaConLaTecla(pestana, e.key);
		if (!otra) return;
		e.preventDefault();
		elegir(otra);
		void tick().then(() => document.getElementById(`pestana-${otra}`)?.focus());
	}

	/** NEX-612: la conversación de «Preguntar» (vive aquí; si cambia el expediente, empieza de cero). */
	let conversacionDelExpediente = $state(nuevoEstadoDeConversacion());
	/** Las preguntas para empezar: con la palabra de su última ejecución, «¿Por qué quedó en …?». */
	const sugeridasDelExpediente = $derived(preguntasDelExpediente(data.historial?.ejecuciones?.[0]?.resultado?.texto ?? null));

	const expediente = $derived(data.expediente);
	/** «Listo» o «Con dudas» (HU 1 de HITL, NEX-618): lo dicen los estados de sus documentos. */
	const estado = $derived(estadoDeExpediente(expediente.documentos));
	/** «Por decidir» (HU 7 de HITL): alguna ejecución terminó en una salida que pide decisión humana y nadie ha decidido. */
	const porDecidir = $derived(textoPorDecidir(expediente.porDecidir));
	/** Los archivos IDÉNTICOS (misma huella SHA-256) que el expediente trae más de una vez: los «Duplicados» (se calculan aquí, de lo que cada documento ya trae). */
	const duplicados = $derived(archivosRepetidos(expediente.documentos));
	/** Los documentos que tienen una copia idéntica en el expediente, para marcar su tarjeta. */
	const conCopia = $derived(new Set(duplicados.flatMap((g) => g.documentos.map((d) => d.id))));
	/** Qué documentos tiene el expediente ahora (sus ids juntos): si cambia, lo que salió de la última ejecución ya no es de lo que hay (`EjecutarProceso`). */
	const huellaDeDocumentos = $derived(expediente.documentos.map((d) => d.id).join('|'));

	let busqueda = $state('');
	let orden = $state<OrdenDocumentos>('recientes');
	/**
	 * Lista o mosaico de los documentos (Moibe, 2026-12-08: «en expedientes también quiero vista de lista, no solo de mosaico»). Mientras no se elija en
	 * esta visita manda la cookie que leyó el servidor; al elegir se guarda un año, solo bajo `/expediente` (la del listado de expedientes es otra).
	 */
	let vistaElegida = $state<VistaExpedientes | null>(null);
	const vistaDocumentos = $derived(vistaElegida ?? data.vistaDocumentos);
	function elegirVista(nueva: VistaExpedientes) {
		vistaElegida = nueva;
		document.cookie = `${COOKIE_VISTA_DOCUMENTOS}=${nueva}; path=/expediente; max-age=31536000; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}`;
	}
	const abrible = (documento: DocumentoDeExpediente) => ({ id: documento.id, nombre: documento.nombreOriginal, contexto: expediente.nombre, detalle: documento });
	function verDetalle(documento: DocumentoDeExpediente) {
		datosDe = abrible(documento);
	}
	/**
	 * Los documentos que necesitan revisión («En duda» o «No se pudo leer»; HU 2 de HITL, NEX-619), en el orden elegido (sin el filtro del buscador: el aviso
	 * cuenta los del expediente entero). «Revisar» abre el primero y el detalle sigue con los demás. Desde la HU 4 (NEX-621) también los de un tipo documental
	 * repetido: hasta elegir cuál se usa, los procesos que usan ese tipo no se ejecutan. Y desde NEX-665 los que se quedaron sin procesar.
	 */
	const idsPorRevisar = $derived(new Set(documentosPorRevisar(expediente.documentos).map((d) => d.id)));
	const idsSinProcesar = $derived(new Set(documentosSinProcesar(expediente.documentos).map((d) => d.id)));
	const pendientes = $derived(ordenarDocumentos(expediente.documentos, orden, idsPorRevisar).filter((d) => idsPorRevisar.has(d.id)));
	const colaDePendientes = $derived(pendientes.map(abrible));
	const desgloseDePendientes = $derived.by(() => {
		const partes = desgloseDeRevision(expediente.documentos);
		const juntas = partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}` : (partes[0] ?? '');
		return `${juntas.replace(/^./, (c) => c.toUpperCase())}. «Revisar» los abre uno tras otro.`;
	});
	/** El grupo de tipo repetido en el que está un documento, si está en uno: el detalle ofrece elegir cuál se usa. */
	const repetidoDe = (id: string) => expediente.duplicados.find((g) => g.documentos.some((d) => d.id === id)) ?? null;
	/** Los descartados (HU 4 de HITL): fuera de la lista y de las cuentas, a la vista en su sección, con quién y cuándo. */
	const descartados = $derived<DocumentoDescartado[]>(expediente.descartados ?? []);
	let verDescartados = $state(false);
	function revisarPendientes() {
		if (pendientes.length) datosDe = { ...abrible(pendientes[0]), vista: 'revisar' };
	}
	function pedirQuitar(documento: DocumentoDeExpediente) {
		aviso = null;
		error = '';
		motivoDescarte = '';
		aQuitar = documento;
	}
	let subida = $state(false);
	/** El documento cuyo detalle (datos extraídos: PDF y JSON) se está viendo (2026-11-06). */
	let datosDe = $state<{ id: string; nombre: string; contexto?: string; detalle?: DocumentoDeExpediente; vista?: 'revisar' } | null>(null);
	let aviso = $state<{ testid: string; titulo: string; cuerpo: string } | null>(null);
	let error = $state('');
	/** El documento que se va a descartar, mientras la confirmación está abierta. */
	let aQuitar = $state<DocumentoDeExpediente | null>(null);
	/** El motivo (opcional) que se escribe en la confirmación. */
	let motivoDescarte = $state('');
	/** El que se está descartando (su botón gira). */
	let quitando = $state<string | null>(null);
	/** El descartado que se está devolviendo. */
	let devolviendo = $state<string | null>(null);

	/**
	 * HU 5 de HITL (NEX-622): lo que el detalle de una ejecución puede hacer aquí, solo para quien organiza. «Cargar documento» abre la subida y «Revisar»
	 * el documento en «Revisar campos»; al cerrarse (se haya subido o revisado algo o no) se vuelve a abrir el detalle de donde se vino. «Ejecutar de
	 * nuevo» corre el mismo proceso y recarga el historial.
	 */
	let volverTrasSubir: (() => void) | null = null;
	let volverTrasRevisar: (() => void) | null = null;
	$effect(() => {
		if (subida || !volverTrasSubir) return;
		const volver = volverTrasSubir;
		volverTrasSubir = null;
		untrack(volver);
	});
	$effect(() => {
		if (datosDe !== null || !volverTrasRevisar) return;
		const volver = volverTrasRevisar;
		volverTrasRevisar = null;
		untrack(volver);
	});
	const accionesDeEjecucion = $derived<AccionesDeEjecucion | undefined>(
		data.puedeOrganizar
			? {
					cargar: (volver) => {
						volverTrasSubir = volver;
						subida = true;
					},
					revisar: (id, volver) => {
						const documento = expediente.documentos.find((d) => d.id === id);
						if (!documento) return volver();
						volverTrasRevisar = volver;
						datosDe = { ...abrible(documento), vista: 'revisar' };
					},
					revisarPendientes: (volver) => {
						if (!pendientes.length) return volver();
						volverTrasRevisar = volver;
						revisarPendientes();
					},
					puedeEjecutar: (procesoId) => data.procesos.some((p) => p.id === procesoId && p.ejecutable),
					ejecutar: async (procesoId, documentoId) => {
						const salida = await ejecutarProceso(expediente.id, procesoId, documentoId);
						if (salida.ok) await invalidateAll().catch(() => {});
						return salida;
					},
					// HU 7 de HITL: decidir es de Administrador, Supervisor y Analista (todos organizan); tras decidir se pone al día el expediente y su historial.
					puedeDecidir: data.puedeDecidir,
					alDecidir: () => void invalidateAll().catch(() => {})
				}
			: undefined
	);

	// ── El veredicto de cada documento (NEX-678) ──
	/** Cuántas verificaciones se esperan a la vez: cada una ocupa una conexión con el servidor hasta que termina, y el navegador solo abre seis. */
	const ESPERAS_A_LA_VEZ = 2;
	/** Lo que se espera antes de volver a preguntar por la misma: si preguntar fallara, esto evita insistir sin parar. */
	const ENTRE_PREGUNTAS_MS = 15_000;
	/** Las que esta página está esperando (o acaba de pedir) y las que no se pudieron hacer, con su porqué. */
	const esperando = new SvelteSet<string>();
	const fallas = new SvelteMap<string, string>();
	const preguntadas = new Map<string, number>();
	/** Los documentos que se están verificando ahora: los que dice el servidor y los que se pidieron aquí. */
	const verificando = $derived(new Set([...data.verificando, ...esperando]));
	const veredictoDe = (d: DocumentoDeExpediente) => veredictoParaVer(d.verificacionAlCargar, { verificando: verificando.has(d.id), falla: fallas.get(d.id) ?? null });

	/** Verifica un documento ahora o, con `esperar`, espera la que empezó sola al cargarlo; al terminar, la página se pone al día. */
	async function verificar(id: string, esperar = false) {
		if (esperando.has(id)) return;
		const deEste = expediente.id;
		esperando.add(id);
		preguntadas.set(id, Date.now());
		fallas.delete(id);
		const salida = await pedirVerificacion(deEste, id, esperar);
		// Primero se recarga y luego se suelta: al revés, el veredicto anterior (o «Sin verificar») se asomaría un instante.
		await invalidateAll().catch(() => {});
		esperando.delete(id);
		if (!salida.ok && salida.error.codigo !== NADA_QUE_ESPERAR && expediente.id === deEste) fallas.set(id, salida.error.mensaje);
	}

	// Las que empezaron solas. Con la ventana de subir abierta no: ella espera las de lo que acaba de subir.
	$effect(() => {
		const enCurso = data.puedeOrganizar && !subida ? data.verificando : [];
		// Al soltarse una le toca a la que sigue.
		void esperando.size;
		untrack(() => {
			for (const id of enCurso) {
				if (esperando.size >= ESPERAS_A_LA_VEZ) break;
				if (!esperando.has(id) && Date.now() - (preguntadas.get(id) ?? 0) > ENTRE_PREGUNTAS_MS) void verificar(id, true);
			}
		});
	});
	// Lo que no se pudo hacer es de este expediente: al abrir otro, se olvida.
	const idDelExpediente = $derived(expediente.id);
	$effect(() => {
		void idDelExpediente;
		untrack(() => fallas.clear());
	});

	/** ¿El documento abierto tiene veredicto? Quien solo mira no tiene nada más que ver arriba de sus datos. */
	const veredictoDelAbierto = $derived.by(() => {
		const abierto = expediente.documentos.find((d) => d.id === datosDe?.id);
		return abierto ? veredictoDe(abierto) !== null : false;
	});

	/** La verificación que se está viendo, encima del detalle del documento. */
	let verificacionAbierta = $state(false);
	let verificacionVista = $state<EjecucionCompleta | null>(null);
	let verificacionError = $state('');
	let verificacionPedida = '';
	async function verVerificacion(ejecucionId: string) {
		verificacionPedida = ejecucionId;
		verificacionVista = null;
		verificacionError = '';
		verificacionAbierta = true;
		const salida = await leerEjecucion(ejecucionId);
		if (verificacionPedida !== ejecucionId) return;
		if (salida.ok) verificacionVista = salida.ejecucion;
		else verificacionError = salida.mensaje;
	}

	const rutaDelDocumento = (id: string) => `/api/expedientes/${encodeURIComponent(expediente.id)}/documentos/${encodeURIComponent(id)}`;

	/**
	 * Descartar (HU 4 de HITL, NEX-621; antes «Quitar»): sale del expediente y de sus cuentas, pero queda a la vista en «Descartados» con quién, cuándo y el
	 * motivo, y se puede devolver. El archivo no se borra.
	 */
	async function quitar(documento: DocumentoDeExpediente, motivo: string) {
		if (quitando) return;
		quitando = documento.id;
		aviso = null;
		error = '';
		try {
			const r = await fetch(`${rutaDelDocumento(documento.id)}/descarte`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ motivo: motivo.trim() || undefined })
			});
			const datos = await r.json().catch(() => null);
			if (!r.ok) {
				error = `No se pudo descartar «${documento.nombreOriginal}»: ${mensajeDeFallo(datos, r.status, 'al descartar')}`;
				// Si ya no estaba (otra persona lo descartó), la página se pone al día para que deje de mostrarlo.
				if (r.status === 404) await invalidateAll();
				return;
			}
			// El documento YA salió: el aviso se pone antes de recargar, y si recargar fallara seguiría siendo verdad.
			aviso = {
				testid: 'documento-descartado',
				titulo: 'Documento descartado',
				cuerpo: `«${documento.nombreOriginal}» salió de «${expediente.nombre}» y quedó en «Descartados». El archivo no se borró: puedes devolverlo.`
			};
			await invalidateAll();
		} catch {
			error = 'No se pudo contactar al servidor. Revisa tu conexión e intenta de nuevo.';
		} finally {
			quitando = null;
		}
	}

	/** «Devolver»: el descartado vuelve al expediente con la fecha y la persona de entrada que tenía. */
	async function devolver(documento: DocumentoDescartado) {
		if (devolviendo) return;
		devolviendo = documento.id;
		aviso = null;
		error = '';
		try {
			const r = await fetch(`${rutaDelDocumento(documento.id)}/devolucion`, { method: 'POST' });
			const datos = await r.json().catch(() => null);
			if (!r.ok) {
				error = `No se pudo devolver «${documento.nombreOriginal}»: ${mensajeDeFallo(datos, r.status, 'al devolverlo')}`;
				if (r.status === 404) await invalidateAll();
				return;
			}
			aviso = {
				testid: 'documento-devuelto',
				titulo: 'Documento devuelto',
				cuerpo: `«${documento.nombreOriginal}» volvió a «${expediente.nombre}» y cuenta otra vez para su estado y sus procesos.`
			};
			await invalidateAll();
		} catch {
			error = 'No se pudo contactar al servidor. Revisa tu conexión e intenta de nuevo.';
		} finally {
			devolviendo = null;
		}
	}

	/**
	 * El filtro por revisión (NEX-668), el mismo de «Archivos procesados»: todos, los que requieren revisión (los mismos que cuenta «Con dudas · N») y los ya
	 * revisados. Cuenta los del expediente entero, sin el buscador.
	 */
	let filtroRevision = $state<FiltroDeRevision>('todos');
	const pasaFiltro = (d: DocumentoDeExpediente, f: FiltroDeRevision) =>
		f === 'revision' ? idsPorRevisar.has(d.id) : f === 'revisados' ? estaRevisado(d.verificacion) && !idsPorRevisar.has(d.id) : true;
	const cuantosPorFiltro = $derived(
		Object.fromEntries(FILTROS_DE_REVISION.map((f) => [f.valor, expediente.documentos.filter((d) => pasaFiltro(d, f.valor)).length])) as Record<FiltroDeRevision, number>
	);
	const visibles = $derived.by(() => {
		const q = normalizar(busqueda);
		const coinciden = expediente.documentos.filter((d) => (!q || normalizar(d.nombreOriginal).includes(q)) && pasaFiltro(d, filtroRevision));
		return ordenarDocumentos(coinciden, orden, idsPorRevisar);
	});
	/** Por qué no queda ninguno a la vista. */
	const sinVisibles = $derived(
		busqueda.trim()
			? `No encontramos documentos con «${busqueda.trim()}»${filtroRevision === 'todos' ? '' : filtroRevision === 'revision' ? ' que requieran revisión' : ' ya revisados'}. Revisa el nombre e intenta de nuevo.`
			: filtroRevision === 'revision'
				? 'Ningún documento de este expediente requiere revisión.'
				: 'Todavía no se ha revisado ningún documento de este expediente.'
	);
	/**
	 * Si alguna tarjeta a la vista lleva una marca, TODAS le dejan su renglón (vacío en las que no la llevan): así las tarjetas miden lo mismo y cada etiqueta
	 * queda a la misma altura en todas, y se ve de un vistazo cuáles la tienen y cuáles no (Moibe, 2026-12-04). Si ninguna la lleva, nadie reserva nada.
	 */
	const conTipoRepetido = $derived(visibles.some((d) => d.duplicado));
	const conDuplicado = $derived(visibles.some((d) => conCopia.has(d.id)));
	const conVeredicto = $derived(visibles.some((d) => veredictoDe(d) !== null));
	const conFormato = $derived(visibles.some((d) => d.verificacion?.formato));
</script>

<svelte:head><title>Biblioratum — {expediente.nombre}</title></svelte:head>

<div role="status" aria-live="polite">
	{#if aviso}
		<div class="mb-4"><AvisoVerde testid={aviso.testid} titulo={aviso.titulo} cuerpo={aviso.cuerpo} /></div>
	{/if}
</div>

<div class="rounded-2xl border-2 border-border bg-card p-3">
	<div class="flex min-h-12.5 flex-wrap items-center justify-between gap-3">
		<div class="flex min-w-0 items-center gap-3">
			<a
				href="/expediente"
				data-testid="volver-a-expedientes"
				class="flex shrink-0 items-center gap-1 rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
			>
				<!-- Flecha recta (Moibe, 2026-12-04: «que la flecha de atrás sea recta, sin esa curvita»); antes era `undo-2`. Más chica y pegada al texto
				     (Moibe, 2026-12-08: «reduce un poco el espacio que usan la flecha y el Atrás»): antes size-6 con gap-2. -->
				<ArrowLeft class="size-5 text-primary dark:text-blue-400" />
				Atrás
			</a>
			<span class="h-4 w-px shrink-0 bg-border" aria-hidden="true"></span>
			<span class="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-foreground">
				<Folder class="size-4" />
			</span>
			<div class="min-w-0">
				<h2 class="truncate text-sm font-medium text-foreground" data-testid="expediente-detalle-nombre" title={expediente.nombre}>
					{expediente.nombre}
				</h2>
				<!-- Solo el total. Las insignias «Tipo documental repetido» y «Duplicados» que iban aquí se quitaron el 2026-12-04 (Moibe: «ya están abajo y
				     quiero que solo pertenezcan a la pestaña Documentos, no a todo»): cada tarjeta lleva su marca. -->
				<div class="flex items-center gap-1 text-xs text-muted-foreground">
					<span
						class="flex size-4.25 shrink-0 items-center justify-center rounded-sm bg-primary/10 text-[10px] font-medium text-primary dark:text-blue-300"
						data-testid="total-documentos">{expediente.documentos.length}</span
					>
					<span class="shrink-0">Total de documentos</span>
					<!-- El estado del expediente (HU 1 de HITL, NEX-618, 2026-12-11): «Con dudas» si algún documento pide revisión o falta por procesar; si no, «Listo». -->
					{#if estado}
						<span
							class="ml-1.5 inline-flex shrink-0 items-center gap-1 rounded-sm border px-1.5 py-px text-[11px] font-medium {estado.conDudas
								? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200'
								: 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'}"
							title={estado.ayuda}
							data-testid="expediente-estado"
							data-estado={estado.conDudas ? 'con_dudas' : 'listo'}>{estado.etiqueta}{#if estado.conDudas}<span class="tabular-nums">{' · '}{estado.conDudas}</span>{/if}</span
						>
					{/if}
					<!-- HU 7 de HITL (NEX-624): una ejecución terminó en una salida que requiere decisión humana y nadie ha decidido. -->
					{#if porDecidir}
						<a
							href="?pestana=ejecuciones"
							class="ml-1.5 inline-flex shrink-0 items-center gap-1 rounded-sm border border-primary/30 bg-primary/5 px-1.5 py-px text-[11px] font-medium text-primary hover:bg-primary/10 dark:border-primary/50 dark:bg-primary/15"
							title={porDecidir.ayuda}
							data-testid="expediente-por-decidir"
							data-cuantos={expediente.porDecidir?.length ?? 0}>{porDecidir.etiqueta}{#if (expediente.porDecidir?.length ?? 0) > 1}<span class="tabular-nums">{` · ${expediente.porDecidir?.length}`}</span>{/if}</a
						>
					{/if}
				</div>
			</div>
		</div>
	</div>

	<!-- Las tres pestañas (Moibe, 2026-12-04). El encabezado de arriba dice DE QUÉ expediente se trata y vale para las tres; lo que es de una sola (buscar,
	     ordenar y subir documentos; ejecutar un proceso; preguntar) va dentro de la suya. Los tres paneles quedan montados y solo se oculta el que no se ve:
	     cambiar de pestaña no pierde lo escrito en el buscador, el resultado de la última ejecución ni la conversación. El envoltorio con desplazamiento es para
	     un teléfono muy angosto (a 360 px caben las tres); su relleno deja sitio al anillo de foco, que si no se recortaría.
	     Tienen forma de pestaña de carpeta (Moibe, 2026-12-04: «más visual, como las pestañas de un expediente»): la elegida es más alta, del color de la
	     hoja, con una franja azul arriba y sin raya abajo, así que se continúa con su contenido; las otras quedan detrás, en gris. -->
	<div class="-mx-1 mt-2 -mb-1 overflow-x-auto p-1" data-testid="pestanas-expediente">
		<div role="tablist" aria-label="Secciones del expediente" class="flex min-w-max items-end gap-0.5 border-b border-border sm:gap-1">
			{#each PESTANAS_DE_EXPEDIENTE as p (p.id)}
				{@const Icono = ICONOS[p.id]}
				<button
					type="button"
					role="tab"
					id="pestana-{p.id}"
					aria-selected={pestana === p.id}
					aria-controls="panel-{p.id}"
					tabindex={pestana === p.id ? 0 : -1}
					data-testid="pestana-{p.id}"
					onclick={() => elegir(p.id, true)}
					onkeydown={alTeclearPestana}
					class="-mb-px inline-flex items-center gap-1.5 rounded-t-xl border px-1.5 text-[13px] font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:gap-2 sm:px-4 sm:text-sm {pestana ===
					p.id
						? 'border-border border-b-card bg-card pt-2.5 pb-2 text-foreground shadow-[inset_0_2px_0_var(--color-primary)] dark:shadow-[inset_0_2px_0_var(--color-blue-300)]'
						: 'border-border/70 border-b-border bg-muted/60 pt-2 pb-1.5 text-muted-foreground hover:bg-muted hover:text-foreground'}"
				>
					<Icono class="hidden size-4 shrink-0 sm:block {pestana === p.id ? 'text-primary dark:text-blue-300' : ''}" aria-hidden="true" />
					{p.etiqueta}
					<!-- Sin contador de ejecuciones en la pestaña (Moibe, 2026-12-08: «parece un pendiente»). -->
				</button>
			{/each}
		</div>
	</div>

	<!-- ── Documentos: lo que el expediente reúne ── -->
	<div role="tabpanel" id="panel-documentos" aria-labelledby="pestana-documentos" data-testid="panel-documentos" hidden={pestana !== 'documentos'}>
		{#if expediente.documentos.length > 0 || data.puedeOrganizar}
			<!-- «Subir documentos» primero, hasta la izquierda (Moibe, 2026-12-08: «hasta la izquierda, que el azul sea el primero»); luego el buscador, raya y «Ordenar». -->
			<div class="mt-3 flex flex-wrap items-center gap-2">
				<!-- Subir documentos a ESTE expediente (2026-10-30): solo quien organiza. Está también con el expediente vacío, que es justo donde más hace falta. -->
				{#if data.puedeOrganizar}
					<Button
						data-testid="subir-archivos-expediente"
						onclick={() => {
							aviso = null;
							subida = true;
						}}
					>
						<Upload class="size-4" />
						Subir documentos
					</Button>
				{/if}
				{#if expediente.documentos.length > 0}
					<div class="flex h-9 min-w-0 flex-1 basis-48 items-center gap-3 rounded-lg border border-border bg-background px-3 sm:w-58.5 sm:flex-none">
						<SearchIcon />
						<input
							type="search"
							placeholder="Buscar documento"
							aria-label="Buscar documento"
							bind:value={busqueda}
							data-testid="buscar-documento"
							class="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
						/>
					</div>
					<span class="hidden h-9 w-px bg-border sm:block" aria-hidden="true"></span>
					<OrdenarMenu valor={orden} opciones={OPCIONES_ORDEN_DOCUMENTOS} alCambiar={(valor) => (orden = valor)} testid="ordenar-documentos" />
					<AlternarVista valor={vistaDocumentos} alCambiar={elegirVista} />
				{/if}
			</div>
		{/if}

		{#if expediente.documentos.length > 0}
			<div class="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar por revisión" data-testid="filtro-revision">
				{#each FILTROS_DE_REVISION as f (f.valor)}
					<button
						type="button"
						aria-pressed={filtroRevision === f.valor}
						data-testid="filtro-revision-{f.valor}"
						class="inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 {filtroRevision ===
						f.valor
							? 'border-primary/40 bg-primary/10 font-medium text-primary dark:border-blue-400/50 dark:bg-blue-400/15 dark:text-blue-200'
							: 'border-border text-muted-foreground hover:bg-muted hover:text-foreground'}"
						onclick={() => (filtroRevision = f.valor)}
					>
						{f.etiqueta}
						<span class="tabular-nums opacity-80">{cuantosPorFiltro[f.valor]}</span>
					</button>
				{/each}
			</div>
		{/if}

		{#if error}
			<p class="mt-2 rounded-lg bg-destructive/5 px-3 py-2 text-xs text-destructive" role="alert" data-testid="error-expediente">{error}</p>
		{/if}

		<!-- Lo que necesita revisión (HU 2 de HITL, NEX-619, 2026-12-11): cuántos y «Revisar», que abre el primero y sigue con los demás sin volver aquí. -->
		{#if pendientes.length > 0}
			<div
				class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-800 dark:bg-amber-950/40"
				data-testid="aviso-revision"
			>
				<CircleAlert class="size-4 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden="true" />
				<div class="min-w-0 flex-1">
					<p class="text-sm font-medium text-amber-900 dark:text-amber-100" data-testid="aviso-revision-titulo">
						{pendientes.length === 1 ? '1 documento necesita revisión' : `${pendientes.length} documentos necesitan revisión`}
					</p>
					<p class="text-xs text-amber-800 dark:text-amber-200" data-testid="aviso-revision-desglose">{desgloseDePendientes}</p>
				</div>
				<Button type="button" variant="outline" class="h-8 gap-1 border-amber-300 bg-card px-3 dark:border-amber-700" data-testid="revisar-pendientes" onclick={revisarPendientes}>
					Revisar
					<ChevronRight class="size-4" />
				</Button>
			</div>
		{/if}

		{#if expediente.documentos.length === 0}
			<div class="flex flex-col items-center gap-2 py-24 text-center" data-testid="expediente-sin-documentos">
				<h3 class="text-2xl font-semibold text-foreground">Este expediente todavía no tiene documentos</h3>
				{#if data.puedeOrganizar}
					<p class="max-w-xl text-base text-muted-foreground">Sube documentos a «{expediente.nombre}» con el botón «Subir documentos»; aparecerán aquí.</p>
				{:else}
					<p class="max-w-xl text-base text-muted-foreground">Cuando se agreguen documentos a «{expediente.nombre}», aparecerán aquí.</p>
				{/if}
			</div>
		{:else if visibles.length === 0}
			<p class="py-16 text-center text-sm text-muted-foreground" data-testid="documentos-sin-resultados">{sinVisibles}</p>
		{:else if vistaDocumentos === 'lista'}
			<TablaDocumentosExpediente
				documentos={visibles}
				{conCopia}
				sinProcesar={idsSinProcesar}
				{veredictoDe}
				alVerDetalle={verDetalle}
				alQuitar={data.puedeOrganizar ? pedirQuitar : undefined}
				{quitando}
			/>
		{:else}
			<ul class="mt-3 flex flex-wrap gap-3" data-testid="lista-documentos">
				{#each visibles as documento (documento.id)}
					<li class="flex">
						<TarjetaDocumento
							{documento}
							alVerDetalle={() => verDetalle(documento)}
							archivoRepetido={conCopia.has(documento.id)}
							sinProcesar={idsSinProcesar.has(documento.id)}
							veredicto={veredictoDe(documento)}
							reservarVeredicto={conVeredicto}
							reservarFormato={conFormato}
							reservarTipoRepetido={conTipoRepetido}
							reservarDuplicado={conDuplicado}
							alQuitar={data.puedeOrganizar ? () => pedirQuitar(documento) : undefined}
							quitando={quitando === documento.id}
							etiquetaQuitar="Descartar"
							testidQuitar="descartar-del-expediente"
							ayudaQuitar="Descartar «{documento.nombreOriginal}» de este expediente"
						/>
					</li>
				{/each}
			</ul>
		{/if}

		<!-- Los descartados (HU 4 de HITL, NEX-621): plegados al final, con por qué salieron, quién y cuándo, y «Devolver» para quien organiza. -->
		{#if descartados.length > 0}
			<section class="mt-6 border-t border-border pt-3" data-testid="descartados">
				<button
					type="button"
					class="flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
					aria-expanded={verDescartados}
					aria-controls="lista-descartados"
					onclick={() => (verDescartados = !verDescartados)}
					data-testid="descartados-alternar"
				>
					<ChevronDown class="size-4 transition-transform {verDescartados ? '' : '-rotate-90'}" aria-hidden="true" />
					Descartados ({descartados.length})
				</button>
				{#if verDescartados}
					<ul id="lista-descartados" class="mt-2 flex flex-col divide-y divide-border rounded-lg border border-border bg-card" data-testid="lista-descartados">
						{#each descartados as d (d.id)}
							{@const t = textoDeDescarte(d)}
							<li class="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2.5" data-testid="descartado" data-documento-id={d.id}>
								<div class="min-w-0 flex-1 basis-64">
									<p class="truncate text-sm text-foreground" title={d.nombreOriginal}>{d.nombreOriginal}</p>
									<p class="text-xs text-muted-foreground"><span data-testid="descartado-porque">{t.porque}</span> · <span data-testid="descartado-quien">{t.quien}</span></p>
								</div>
								{#if data.puedeOrganizar}
									<Button
										variant="outline"
										size="sm"
										class="h-7 gap-1.5 px-3"
										disabled={devolviendo !== null}
										onclick={() => devolver(d)}
										data-testid="devolver-descartado"
										aria-label="Devolver «{d.nombreOriginal}» al expediente"
									>
										<RotateCcw class="size-3.5 {devolviendo === d.id ? 'animate-spin' : ''}" />
										Devolver
									</Button>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/if}
	</div>

	<!-- ── Ejecuciones: correr un proceso sobre ESTE expediente y lo que ya se le corrió ── -->
	<div role="tabpanel" id="panel-ejecuciones" aria-labelledby="pestana-ejecuciones" data-testid="panel-ejecuciones" hidden={pestana !== 'ejecuciones'}>
		<!-- Ejecutar (Moibe, 2026-11-06): el selector de proceso y Play. Solo quien organiza, y solo si hay documentos con qué decidir; sin ellos se dice
		     qué falta, porque una pestaña de ejecuciones sin dónde ejecutar no se explica sola. -->
		{#if data.puedeOrganizar}
			{#if expediente.documentos.length > 0}
				<EjecutarProceso
					expedienteId={expediente.id}
					expedienteNombre={expediente.nombre}
					procesos={data.procesos}
					procesosFallo={data.procesosFallo}
					huella={huellaDeDocumentos}
					alVerDocumentos={() => elegir('documentos')}
					documentos={expediente.documentos}
					acciones={accionesDeEjecucion}
					historial={data.historial.ejecuciones}
					alRevisarPendientes={revisarPendientes}
				/>
			{:else}
				<div class="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-border px-4 py-3" data-testid="ejecutar-sin-documentos">
					<p class="min-w-0 flex-1 basis-64 text-sm text-muted-foreground">Para ejecutar un proceso, este expediente necesita documentos.</p>
					<Button variant="outline" size="sm" data-testid="ejecutar-ir-a-documentos" onclick={() => elegir('documentos')}>Ir a Documentos</Button>
				</div>
			{/if}
		{/if}
		<!-- El historial de ESTE expediente (Moibe, 2026-11-07), para todos los roles. En su pestaña va siempre: sin ejecuciones lo dice, en vez de dejar la
		     pestaña en blanco. «Ver el historial» de la tarjeta de ejecutar lleva aquí. -->
		<HistorialDeEjecuciones
			expedienteId={expediente.id}
			historial={data.historial}
			fallo={data.historialFallo}
			documentos={expediente.documentos}
			acciones={accionesDeEjecucion}
		/>
	</div>

	<!-- ── Preguntar (NEX-612): la búsqueda en lenguaje natural acotada a este expediente, para todos los roles (solo lee) ── -->
	<div role="tabpanel" id="panel-preguntar" aria-labelledby="pestana-preguntar" data-testid="panel-preguntar" hidden={pestana !== 'preguntar'}>
		<section class="mt-3 rounded-lg border border-border bg-background px-4 pt-3 pb-5" data-testid="preguntar-seccion" aria-labelledby="titulo-preguntar-expediente">
			<div class="flex items-start gap-3">
				<span class="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-primary" aria-hidden="true">
					<MessageSquareText class="size-4" />
				</span>
				<div class="min-w-0">
					<h3 id="titulo-preguntar-expediente" class="text-sm font-medium text-foreground">Pregúntale a este expediente</h3>
					<p class="max-w-3xl text-xs text-muted-foreground">
						Contesta solo sobre «{expediente.nombre}»: sus documentos y sus datos, los procesos que se le han ejecutado y por qué quedaron así, lo que le
						falta y lo que se corrigió a mano.
					</p>
				</div>
			</div>
			<ConversacionBusqueda
				bind:estado={conversacionDelExpediente}
				organizacion={data.usuario?.tenantGuid ?? null}
				expediente={expediente.id}
				sugeridas={sugeridasDelExpediente}
				idCaja={ID_DE_LA_CAJA}
				placeholder="Por ejemplo: ¿qué documentos le faltan?"
				aviso="Contesta con lo que ya se guardó de este expediente: los datos extraídos de sus documentos, su historial de ejecuciones y las correcciones. Lo que no está ahí no se puede responder. Puedes seguir preguntando sobre cada respuesta."
			/>
		</section>
	</div>
</div>

<!-- En el detalle: su veredicto, si lo tiene (NEX-678, para todos los roles), y quien organiza resuelve ahí mismo las dudas del documento (HU 4 de HITL, NEX-621). -->
{#snippet accionesDelDocumento(abierto: { id: string })}
	{@const documento = expediente.documentos.find((d) => d.id === abierto.id)}
	{#if documento}
		<div class="flex flex-col gap-2">
			<VeredictoEnDetalle
				verificacion={documento.verificacionAlCargar}
				verificando={verificando.has(documento.id)}
				falla={fallas.get(documento.id) ?? null}
				puedeVerificar={data.puedeOrganizar}
				alVerificar={() => void verificar(documento.id)}
				alVerDetalle={(id) => void verVerificacion(id)}
			/>
			{#if data.puedeOrganizar}
				<ResolverDuda
					{documento}
					expediente={{ id: expediente.id, nombre: expediente.nombre }}
					repetido={repetidoDe(documento.id)}
					tipos={data.tiposActivos}
					alTerminar={async (dicho) => {
						aviso = dicho;
						error = '';
						datosDe = null;
						await invalidateAll();
					}}
				/>
			{/if}
		</div>
	{/if}
{/snippet}
<DatosExtraidosModal bind:documento={datosDe} puedeCorregir={data.puedeOrganizar} cola={colaDePendientes} acciones={data.puedeOrganizar || veredictoDelAbierto ? accionesDelDocumento : undefined} />

<!-- La verificación completa de un documento: qué operación se consultó, qué respondió y qué regla se aplicó (NEX-678). Es una ejecución del historial. -->
<EjecucionModal
	bind:abierto={verificacionAbierta}
	ejecucion={verificacionVista}
	error={verificacionError}
	documentos={expediente.documentos}
	acciones={accionesDeEjecucion}
	alEjecutarDeNuevo={(nueva) => {
		verificacionPedida = nueva.id;
		verificacionVista = nueva;
	}}
/>

<!-- Antes de descartar un documento: dice que el archivo NO se borra y que se puede devolver; el motivo es opcional. -->
<ConfirmarAccion
	abierto={aQuitar !== null}
	titulo="Descartar el documento"
	mensaje={aQuitar
		? `«${aQuitar.nombreOriginal}» saldrá de «${expediente.nombre}» y quedará en «Descartados», con tu nombre y la fecha. El archivo no se borra y lo puedes devolver.`
		: ''}
	etiquetaConfirmar="Descartar"
	onConfirmar={() => {
		const documento = aQuitar;
		if (documento) void quitar(documento, motivoDescarte);
	}}
	onCerrar={() => (aQuitar = null)}
>
	<label class="block text-xs text-muted-foreground" for="motivo-descarte-pagina">Motivo (opcional)</label>
	<input
		id="motivo-descarte-pagina"
		type="text"
		maxlength={MAX_MOTIVO_DESCARTE}
		bind:value={motivoDescarte}
		placeholder="Por ejemplo: es de otro cliente"
		class="mt-1 h-9 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
		data-testid="motivo-descarte"
	/>
</ConfirmarAccion>

<SubirArchivosModal
	bind:open={subida}
	expediente={{ id: expediente.id, nombre: expediente.nombre }}
	existentes={expediente.documentos.map((d) => ({ nombre: d.nombreOriginal, sha256: d.sha256 }))}
	alTerminar={async ({ subidos, fallidos, omitidos }) => {
		// Los archivos YA entraron: el aviso se pone antes de recargar, y si recargar fallara seguiría siendo verdad.
		const dicho = avisoDeSubida(expediente.nombre, subidos, fallidos, omitidos);
		if (dicho) aviso = { testid: 'archivos-subidos-aviso', ...dicho };
		await invalidateAll();
	}}
/>
