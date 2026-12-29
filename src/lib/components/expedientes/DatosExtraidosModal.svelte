<script lang="ts">
	import { confianzaCorta } from '$lib/expedientes/clasificador';
	/**
	 * El DETALLE de un documento: los DATOS EXTRAÍDOS que se guardaron al procesarlo (2026-10-29, Moibe: «una cosa es el file y otra los datos que se
	 * extrajeron»; migración 0007). Enseña su tipo documental, su última corrida (cuándo, con qué confianza, cuántas lleva) y, en dos pestañas:
	 *
	 *   · «PDF»: lo que diría el informe en PDF de las bandejas —«Información», «Procesamiento OCR», «Campos extraídos» (valor, confianza y página de cada campo; lo que
	 *     el esquema pedía y no apareció sale como «No apareció»), «Metadatos del archivo» (NEX-681) y los avisos—, armado con `construirInformeDeDatos`: lo que se ve aquí es lo que se descarga.
	 *   · «JSON»: lo mismo que dice nexus_back, tal cual.
	 *
	 * Moibe, 2026-11-06: «Detalle nos llevará aquí. En lugar de decir Campos y JSON debe decir PDF y JSON, y mostrará la info acorde, ambos tendrán abajo un botón de
	 * descargar, y ahí sí los descargamos. Así como cuando consultamos los detalles en lo procesado en las bandejas». Por eso las pestañas se llaman PDF y JSON (antes «Campos» y
	 * «JSON») y el botón «Descargar» del pie baja lo que se está viendo: el PDF en la pestaña PDF y el `.json` en la JSON (igual que el «Descargar» del detalle de las
	 * bandejas). Ya no hay botones de PDF y JSON sueltos en la tarjeta del documento.
	 *
	 * «Revisar campos» (HU073, 2026-11-26): una tercera pestaña, solo para quien puede organizar (`puedeCorregir`), con los campos que piden revisión y la
	 * corrección a mano de cualquier campo (`CorregirCampos`). Su pie cambia a «Cerrar» / «Guardar y cerrar»; cerrar con algo escrito sin guardar no lo tira
	 * sin preguntar. La capa de OCR (de qué bloque salió cada valor) quedó para después.
	 *
	 * La zona en el original (HU 1 de HITL, NEX-618, 2026-12-11): al seleccionar un campo —un renglón de «Campos extraídos» o «Ver en el documento» de
	 * «Revisar campos»— el detalle se ensancha y a la derecha sale el documento original en la página del campo, con la línea de donde salió el valor
	 * resaltada (`ZonaEnDocumento`). Lo ve cualquiera que vea el detalle. Un campo sin página (uno que no apareció) no se puede seleccionar.
	 *
	 * Los pendientes uno tras otro (HU 2 de HITL, NEX-619, 2026-12-11): quien lo abre puede pasarle `cola`, los pendientes de su lista. Entonces el título dice
	 * «Pendiente 2 de 5», el pie ofrece «Siguiente pendiente» y «Marcar como verificado» pasa al siguiente en vez de cerrar; con el último, cierra y lo dice.
	 *
	 * «Está bien» y «Reabrir» (HU 3 de HITL, NEX-620, 2026-12-14): tras cada corrección o «Está bien» el detalle vuelve a pedir los datos al servidor, que
	 * dice el estado del documento (resolver todo lo deja «Revisado») y su historial. Un documento «Revisado» ofrece «Reabrir» en lugar de «Marcar como
	 * verificado»: vuelve a «En duda» y «Revisar campos» se arma de nuevo con lo que pide revisión. «Historial de la revisión», plegado al final, dice
	 * quién verificó, reabrió, corrigió o dio por bueno cada cosa.
	 *
	 * NEX-614 (2026-11-20): una corrección a mano se conserva cuando el documento se vuelve a extraer. El campo lo dice («corregido; se conservó al volver a
	 * extraer» y lo que leyó la extracción nueva), y lo que NO se pudo conservar sale como aviso al final, con su motivo (`avisoDeCorreccionesSinTrasladar`).
	 *
	 * Datos que no pueden ser (NEX-675, 2026-12-23): la cabecera dice la confianza de la lectura y, aparte, cuántos datos no son válidos; cada campo que trae
	 * uno lo dice debajo de su valor, con el porqué, y el informe lleva un aviso al final. Se puede leer al 100 % un dato que no es posible.
	 *
	 * Tipo elegido a mano (NEX-676, 2026-12-25): si el tipo lo eligió una persona y no el clasificador, el documento está «En duda» hasta que alguien confirme
	 * que sí es, aunque no quede ningún campo por revisar. Dentro de su expediente, quien organiza lo confirma arriba (`ResolverDuda`); donde eso no sale
	 * («Archivos procesados», o quien solo consulta) lo dice aquí un aviso, y «Marcar como verificado» también lo da por bueno. El informe lleva el suyo.
	 */
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import { invalidateAll } from '$app/navigation';
	import { untrack, type Snippet } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import BadgeCheck from '@lucide/svelte/icons/badge-check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Download from '@lucide/svelte/icons/download';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import ScanText from '@lucide/svelte/icons/scan-text';

	import CancelSquareIcon from '$lib/components/icons/CancelSquareIcon.svelte';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';

	import CorregirCampos from '$lib/components/expedientes/CorregirCampos.svelte';
	import RegistrarComoEjemplo from '$lib/components/expedientes/RegistrarComoEjemplo.svelte';
	import ZonaEnDocumento from '$lib/components/expedientes/ZonaEnDocumento.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { avisarExito } from '$lib/state/avisos.svelte';
	import { descargarBlob, descargarPdf, sinExtension, type FilaInforme } from '$lib/documentos/descargar';
	import {
		avisoDeFormatoDistinto,
		avisoDeTipoElegido,
		construirInformeDeDatos,
		cuantosDatosInvalidos,
		datosInvalidos,
		fechaHoraDe,
		nombreDeCampo,
		revisionDeCampos,
		textoDeEvento,
		zonaDe,
		type Campo,
		type Datos
	} from '$lib/expedientes/datosExtraidos';
	import FormatoDeDocumento from '$lib/components/expedientes/FormatoDeDocumento.svelte';
	import SeccionDeMetadatos from '$lib/components/expedientes/SeccionDeMetadatos.svelte';
	import { TITULO_METADATOS } from '$lib/documentos/metadatosDeArchivo';
	import { estaRevisado, faltaConfirmarTipo, fechaCorta, formatoPorConfirmar, textoDeVerificacion, tipoPorConfirmar, type DocumentoDeExpediente, type VerificacionDeDocumento } from '$lib/expedientes/expedientes';

	/**
	 * `contexto` es de dónde se abrió, para la migaja de arriba («Archivos procesados» por omisión) y, si viene, el expediente que sale en el informe. `detalle` es el documento
	 * tal como lo trae la lista (su tamaño, su canal, su huella…): el informe lo dice; sin él se arma con lo único que hay, el nombre.
	 */
	type DocumentoAbierto = {
		id: string;
		nombre: string;
		contexto?: string;
		detalle?: DocumentoDeExpediente;
		vista?: 'revisar';
		/** La duda de su tipo documental que desde donde se abrió no se puede resolver («Archivos procesados», 2026-12-28): se avisa, y qué hacer con ella. */
		dudaDeTipo?: { titulo: string; texto: string };
	};
	let {
		documento = $bindable(),
		puedeCorregir = false,
		cola = [],
		acciones
	}: {
		/**
		 * Lo que se puede hacer con el documento desde donde se abrió (HU 4 de HITL, NEX-621: en el expediente, resolver su tipo repetido, volver a procesarlo,
		 * reemplazarlo o descartarlo). Va entre la cabecera y las pestañas.
		 */
		acciones?: Snippet<[DocumentoAbierto]>;
		/** `vista: 'revisar'` lo abre en «Revisar campos» (si quien mira puede corregir y hay campos; si no, en el PDF). */
		documento: DocumentoAbierto | null;
		/** Si quien mira puede corregir datos (su rol organiza): sin esto no ve «Revisar campos». El servidor lo exige igual. */
		puedeCorregir?: boolean;
		/**
		 * Los documentos PENDIENTES de la lista desde la que se abrió, en su orden («En duda» o «No se pudo leer»; HU 2 de HITL, NEX-619). Si el abierto es
		 * uno de ellos, el detalle dice «Pendiente 2 de 5», ofrece «Siguiente pendiente» y, al marcarlo como verificado, pasa al siguiente en vez de cerrarse.
		 */
		cola?: DocumentoAbierto[];
	} = $props();

	/** Los que se marcaron como verificados en esta visita: la lista de la página tarda un momento en ponerse al día y no deben volver a ofrecerse. */
	const atendidos = new SvelteSet<string>();
	const pendientesDeLaCola = $derived(cola.filter((d) => !atendidos.has(d.id)));
	const posicionEnCola = $derived(documento ? pendientesDeLaCola.findIndex((d) => d.id === documento!.id) : -1);
	/** El siguiente pendiente después del abierto (y si ya no hay después, el primero que quede antes), o `null`. */
	function siguienteDe(id: string | undefined): DocumentoAbierto | null {
		const lista = pendientesDeLaCola.filter((d) => d.id !== id);
		if (!lista.length) return null;
		const i = cola.findIndex((d) => d.id === id);
		return lista.find((d) => cola.findIndex((x) => x.id === d.id) > i) ?? lista[0];
	}
	/** Si el abierto es de la lista de pendientes (aunque ya se haya atendido en esta visita: sigue ofreciendo el siguiente). */
	const enCola = $derived(!!documento && cola.some((d) => d.id === documento!.id));
	const siguiente = $derived(enCola ? siguienteDe(documento?.id) : null);

	/** «Siguiente pendiente»: guarda antes lo escrito en «Revisar campos» (como «Marcar como verificado») y abre el siguiente, sin cerrar. */
	async function irAlSiguiente() {
		const otro = siguiente;
		if (!otro || guardandoTodo || verificando) return;
		if (vista === 'revisar' && corregir && cambiosSinGuardar > 0) {
			guardandoTodo = true;
			const { fallidos } = await corregir.guardarTodo();
			guardandoTodo = false;
			if (fallidos > 0) return;
		}
		if (corregidosEnLaSesion > 0) void invalidateAll();
		documento = { ...otro, vista: 'revisar' };
	}

	let vista = $state<'pdf' | 'json' | 'revisar'>('pdf');
	let datos = $state<Datos | null>(null);
	/**
	 * Cuántos piden revisión hoy (la insignia de la pestaña). Un documento ya «Revisado» no pide nada aunque tenga campos sin resolver uno por uno
	 * («Marcar como verificado» da por buenos los datos; Moibe, 2026-12-14: «que deje de decir «por revisar» cuando ya está Revisado»).
	 */
	const porRevisar = $derived.by(() => (datos && !estaRevisado(verificacion) ? revisionDeCampos(datos.campos).pendientes.length : 0));
	const conRevisar = $derived(puedeCorregir && !!datos && Array.isArray(datos.campos) && datos.campos.length > 0);
	/** NEX-675: cuántos campos traen hoy un dato que no puede ser (la cabecera lo dice aparte de la confianza de la lectura). */
	const invalidos = $derived(datosInvalidos(datos?.campos));
	const pestanas = $derived<[typeof vista, string][]>([['pdf', 'PDF'], ['json', 'JSON'], ...(conRevisar ? [['revisar', 'Revisar campos'] as [typeof vista, string]] : [])]);

	/** El campo cuya zona se está viendo en el documento original (su ruta), o `null`. */
	let rutaVista = $state<string | null>(null);
	const campoVisto = $derived(rutaVista && datos ? (datos.campos.find((c) => c.ruta === rutaVista && typeof c.pagina === 'number' && c.pagina >= 1) ?? null) : null);
	const seVe = (c: Campo | undefined): c is Campo => !!c && typeof c.pagina === 'number' && c.pagina >= 1;

	let corregir = $state<ReturnType<typeof CorregirCampos> | null>(null);
	let cambiosSinGuardar = $state(0);
	let guardandoTodo = $state(false);
	/** Se quiso cerrar con algo escrito sin guardar: el pie pregunta qué hacer con eso. */
	let preguntarAlCerrar = $state(false);
	let corregidosEnLaSesion = $state(0);

	/**
	 * El campo como quedó tras corregirlo o darlo por bueno: se enseña al instante y luego se piden otra vez los datos, que traen el estado del documento
	 * (HU 3 de HITL: resolver todo lo deja «Revisado») y su historial.
	 */
	function alCorregir(nuevo: Campo) {
		if (!datos) return;
		datos.campos = datos.campos.map((c) => (c.ruta === nuevo.ruta ? { ...c, ...nuevo } : c));
		if (nuevo.revision?.como !== 'esta_bien') corregidosEnLaSesion++;
		void refrescar();
		// NEX-670 y NEX-671: lo de atrás (la tarjeta del resultado, el historial, las cuentas) se pone al día en cuanto se guarda, sin esperar a recargar:
		// una ejecución que usó este documento pasa a «Desactualizada» en ese momento.
		void invalidateAll().catch(() => {});
	}

	/** Vuelve a pedir los datos del documento abierto, sin cambiar de pestaña. Si quedó «Revisado» por sus campos, lo avisa y la lista se pone al día. */
	let pedidas = 0;
	async function refrescar() {
		const doc = documento;
		if (!doc) return;
		const esta = ++pedidas;
		try {
			const r = await fetch(`/api/documentos/${encodeURIComponent(doc.id)}/datos`);
			const cuerpo = await r.json().catch(() => null);
			if (esta !== pedidas || documento?.id !== doc.id || !r.ok || !cuerpo) return;
			const antes = verificacion;
			datos = cuerpo as Datos;
			if (datos.verificacion !== undefined) verificacion = datos.verificacion;
			if (estaRevisado(verificacion) && !estaRevisado(antes)) {
				atendidos.add(doc.id);
				if (doc.dudaDeTipo) avisarExito('Datos revisados', `Ya no queda ningún campo por revisar en «${doc.nombre}». ${FALTA_SU_TIPO}`);
				else avisarExito('Documento revisado', `«${doc.nombre}» quedó como «Revisado»: ya no queda ningún campo por revisar.`);
				void invalidateAll();
			}
		} catch {
			// Lo ya enseñado sigue valiendo; la próxima acción vuelve a intentarlo.
		}
	}

	function cerrar() {
		if (corregidosEnLaSesion > 0)
			avisarExito(
				'Correcciones guardadas correctamente',
				corregidosEnLaSesion === 1
					? 'El dato corregido ya es el valor vigente del documento: lo usan las ejecuciones de procesos y la búsqueda.'
					: `Los ${corregidosEnLaSesion} datos corregidos ya son los valores vigentes del documento: los usan las ejecuciones de procesos y la búsqueda.`
			);
		documento = null;
	}

	/** Cerrar (la X, Escape, fuera o «Cerrar»): con algo sin guardar, primero se pregunta. */
	function pedirCerrar() {
		if (cambiosSinGuardar > 0 && vista === 'revisar') {
			preguntarAlCerrar = true;
			abierto = true;
			return;
		}
		cerrar();
	}

	async function guardarYCerrar() {
		if (!corregir || guardandoTodo) return;
		guardandoTodo = true;
		const { fallidos } = await corregir.guardarTodo();
		guardandoTodo = false;
		preguntarAlCerrar = false;
		if (fallidos === 0) cerrar();
	}

	/**
	 * «Marcar como verificado» (0027, Moibe, 2026-12-08): guarda lo escrito y da por verificado el documento en su extracción vigente. Si algún campo pedía
	 * revisión queda `verificado`; si nada la pedía, `verificado_sin_solicitud`: los dos se leen «Revisado» desde el 2026-12-11. La página se pone al día para que la columna «Estado» lo diga.
	 */
	let verificando = $state(false);
	let errorVerificar = $state('');
	/** La verificación vigente, según lo que trajo la página (y lo que contestó el servidor al verificar aquí). */
	let verificacion = $state<VerificacionDeDocumento | null>(null);
	const textoVerificacion = $derived(textoDeVerificacion(verificacion));
	/** NEX-676: falta confirmar el tipo documental, que eligió una persona. */
	const faltaElTipo = $derived(tipoPorConfirmar(verificacion));
	/** NEX-677: su formato no coincide con los ejemplos de su tipo y nadie ha confirmado que sí es. */
	const faltaElFormato = $derived(formatoPorConfirmar(verificacion));
	const nombreDelTipo = $derived(datos?.extraccion?.tipoDocumental.nombre ?? documento?.detalle?.tipoDocumental?.nombre);
	/** Los avisos de aquí solo salen donde no está el recuadro que lo resuelve (`ResolverDuda`: dentro del expediente y para quien organiza). */
	const avisosPorConfirmar = $derived(
		acciones && puedeCorregir
			? []
			: [
					faltaElTipo ? { id: 'tipo-a-mano', aviso: avisoDeTipoElegido(verificacion, nombreDelTipo) } : null,
					faltaElFormato ? { id: 'formato-distinto', aviso: avisoDeFormatoDistinto(verificacion, nombreDelTipo) } : null
				].flatMap((a) => (a?.aviso ? [{ id: a.id, ...a.aviso }] : []))
	);
	/** Con la clasificación dudosa, revisar los datos no basta: el documento sigue «En duda» hasta que se confirme su tipo, y no se dice que quedó «Revisado». */
	const FALTA_SU_TIPO = 'El documento queda «En duda» hasta que se confirme su tipo documental.';
	/** Qué da por bueno «Marcar como verificado». */
	const ayudaDeVerificar = $derived.by(() => {
		const revision = `${porRevisar === 1 ? '1 campo pide' : `${porRevisar} campos piden`} revisión`;
		if (documento?.dudaDeTipo) return `Da por buenos los datos${porRevisar > 0 ? `; ${revision}` : ''}. ${FALTA_SU_TIPO}`;
		if (faltaElTipo || faltaElFormato)
			return `Da por bueno el tipo documental, ${faltaElTipo ? 'que se eligió a mano' : 'aunque su formato no coincide con los ejemplos'}${porRevisar > 0 ? `, y los datos; ${revision}` : ': quedará como «Revisado»'}`;
		return porRevisar > 0 ? `Da por buenos los datos; ${revision}` : 'Ningún campo pide revisión: quedará como «Revisado»';
	});
	async function marcarVerificado() {
		if (!documento || verificando || guardandoTodo) return;
		errorVerificar = '';
		verificando = true;
		try {
			if (corregir && cambiosSinGuardar > 0) {
				const { fallidos } = await corregir.guardarTodo();
				if (fallidos > 0) {
					errorVerificar = 'Primero corrige lo que no se pudo guardar.';
					return;
				}
			}
			const r = await fetch(`/api/documentos/${encodeURIComponent(documento.id)}/datos/verificacion`, { method: 'POST' });
			const cuerpo = await r.json().catch(() => null);
			if (!r.ok || !cuerpo) {
				errorVerificar = cuerpo?.mensaje ?? cuerpo?.message ?? cuerpo?.detail ?? 'No se pudo marcar como verificado. Intenta de nuevo.';
				return;
			}
			verificacion = cuerpo as VerificacionDeDocumento;
			// HU 2 de HITL (NEX-619): si era un pendiente de la lista y quedan otros, se pasa al siguiente sin volver a la lista.
			const eraPendiente = posicionEnCola >= 0;
			const otro = eraPendiente ? siguiente : null;
			atendidos.add(documento.id);
			const quedo = documento.dudaDeTipo
				? `Los datos de «${documento.nombre}» quedaron revisados. ${FALTA_SU_TIPO}`
				: verificacion.estado === 'verificado_sin_solicitud'
					? `«${documento.nombre}» quedó como «Revisado»: ningún campo pedía revisión.`
					: `«${documento.nombre}» quedó como «Revisado».`;
			const quedan = pendientesDeLaCola.length;
			avisarExito(
				documento.dudaDeTipo ? 'Datos revisados' : 'Documento revisado',
				otro
					? `${quedo} Sigue «${otro.nombre}» (${quedan === 1 ? 'queda 1 pendiente' : `quedan ${quedan} pendientes`}).`
					: eraPendiente && !documento.dudaDeTipo
						? `${quedo} No quedan pendientes.`
						: quedo
			);
			corregidosEnLaSesion = 0;
			if (otro) documento = { ...otro, vista: 'revisar' };
			else cerrar();
			await invalidateAll();
		} catch {
			errorVerificar = 'No se pudo contactar al servidor. Revisa tu conexión e intenta de nuevo.';
		} finally {
			verificando = false;
		}
	}

	/** «Reabrir» (HU 3 de HITL): un documento «Revisado» vuelve a lo que digan sus campos. «Revisar campos» se arma de nuevo con lo que pide revisión. */
	let reabriendo = $state(false);
	/** Cambia cada vez que se reabre: «Revisar campos» vuelve a fijar lo que pide revisión. */
	let vueltas = $state(0);
	async function reabrir() {
		const doc = documento;
		if (!doc || reabriendo || verificando || guardandoTodo) return;
		errorVerificar = '';
		if (cambiosSinGuardar > 0) {
			errorVerificar = 'Primero guarda o descarta lo que escribiste.';
			return;
		}
		reabriendo = true;
		try {
			const r = await fetch(`/api/documentos/${encodeURIComponent(doc.id)}/datos/reapertura`, { method: 'POST' });
			const cuerpo = await r.json().catch(() => null);
			if (!r.ok || !cuerpo) {
				errorVerificar =
					r.status === 409 ? 'Este documento ya no está revisado.' : (cuerpo?.mensaje ?? cuerpo?.detail ?? 'No se pudo reabrir. Intenta de nuevo.');
				return;
			}
			// Los datos de nuevo (con lo que pide revisión y el historial) antes de cambiar la pantalla, para que todo cambie a la vez.
			const rd = await fetch(`/api/documentos/${encodeURIComponent(doc.id)}/datos`).catch(() => null);
			const nuevos = rd?.ok ? await rd.json().catch(() => null) : null;
			const quedo = cuerpo as VerificacionDeDocumento;
			if (documento?.id === doc.id) {
				verificacion = quedo;
				if (nuevos) {
					datos = nuevos as Datos;
					vueltas++;
				}
			}
			atendidos.delete(doc.id);
			const n = quedo.pendientes;
			// NEX-676 y NEX-677: puede haber vuelto solo por su tipo (elegido a mano, o con formato distinto), sin ningún campo que revisar.
			const porQue = [
				n > 0 || !faltaConfirmarTipo(quedo) ? `${n === 1 ? '1 campo pide' : `${n} campos piden`} revisión` : '',
				faltaConfirmarTipo(quedo) ? `falta confirmar su tipo documental, ${tipoPorConfirmar(quedo) ? 'que se eligió a mano' : 'porque su formato no coincide con los ejemplos'}` : ''
			];
			avisarExito(
				'Documento reabierto',
				quedo.estado === 'requiere_verificacion'
					? `«${doc.nombre}» volvió a «En duda»: ${porQue.filter(Boolean).join(' y ')}. Lo anterior se conserva en su historial.`
					: `«${doc.nombre}» volvió a «Procesado»: ningún campo pide revisión.`
			);
			await invalidateAll();
		} catch {
			errorVerificar = 'No se pudo contactar al servidor. Revisa tu conexión e intenta de nuevo.';
		} finally {
			reabriendo = false;
		}
	}

	let historialAbierto = $state(false);
	const historial = $derived(datos?.historialRevision ?? []);

	function descartarYCerrar() {
		corregir?.descartarTodo();
		preguntarAlCerrar = false;
		cambiosSinGuardar = 0;
		cerrar();
	}
	const json = $derived(datos ? JSON.stringify(datos, null, 2) : '');
	const informe = $derived(
		datos && documento
			? construirInformeDeDatos(
					documento.detalle ?? { id: documento.id, nombreOriginal: documento.nombre, mime: '', tamanoBytes: 0, canal: 'MANUAL', recibidoEn: null },
					datos,
					documento.contexto ?? null
				)
			: null
	);

	let descargando = $state(false);
	let errorDescarga = $state('');
	/** Baja LO QUE SE ESTÁ VIENDO: el PDF del informe en la pestaña PDF, el JSON en la JSON. */
	async function descargar() {
		if (!documento || !datos || descargando) return;
		errorDescarga = '';
		const base = sinExtension(documento.nombre) || 'documento';
		if (vista === 'json') {
			descargarBlob(new Blob([json], { type: 'application/json;charset=utf-8' }), `${base}.datos.json`);
			return;
		}
		if (!informe) return;
		descargando = true;
		try {
			await descargarPdf(informe, `${base}-resultados.pdf`);
		} catch {
			errorDescarga = 'No se pudo armar el PDF. Intenta de nuevo.';
		} finally {
			descargando = false;
		}
	}

	let error = $state('');
	let abierto = $state(false);
	/** El documento que ya se está enseñando. */
	let idAbierto: string | null = null;

	$effect(() => {
		const doc = documento;
		// Se pidió revisar el que ya está abierto (desde su veredicto, que se abre encima; NEX-678): solo cambia de pestaña. Armarlo de nuevo tiraría lo escrito.
		if (doc && doc.id === idAbierto && untrack(() => datos !== null)) {
			if (doc.vista === 'revisar' && untrack(() => conRevisar)) vista = 'revisar';
			return;
		}
		idAbierto = doc?.id ?? null;
		abierto = doc !== null;
		datos = null;
		error = '';
		errorDescarga = '';
		vista = 'pdf';
		rutaVista = null;
		cambiosSinGuardar = 0;
		preguntarAlCerrar = false;
		corregidosEnLaSesion = 0;
		errorVerificar = '';
		historialAbierto = false;
		verificacion = doc?.detalle?.verificacion ?? null;
		if (!doc) return;
		let vigente = true;
		fetch(`/api/documentos/${encodeURIComponent(doc.id)}/datos`)
			.then(async (r) => {
				const cuerpo = await r.json().catch(() => null);
				if (!vigente) return;
				if (!r.ok || !cuerpo) error = cuerpo?.message ?? cuerpo?.mensaje ?? 'No se pudieron leer los datos del documento.';
				else {
					datos = cuerpo as Datos;
					// HU 3 de HITL: el servidor dice el estado del documento (más al día que el de la lista).
					if (datos.verificacion !== undefined) verificacion = datos.verificacion;
					// «Revisar» y «Siguiente pendiente» lo abren en «Revisar campos», si existe para quien mira (sin campos, como «No se pudo leer», se queda en el PDF).
					if (doc.vista === 'revisar' && puedeCorregir && Array.isArray(datos.campos) && datos.campos.length > 0) vista = 'revisar';
				}
			})
			.catch(() => {
				if (vigente) error = 'No se pudieron leer los datos del documento.';
			});
		return () => {
			vigente = false;
		};
	});
</script>

<!-- El valor de un renglón del informe y, debajo, su nota si la trae (NEX-675: «Dato no válido: …»). -->
{#snippet valorDeFila(fila: FilaInforme)}
	{fila.valor}
	{#if fila.nota}
		<span class="mt-1 flex items-start gap-1 text-xs font-medium text-amber-800 dark:text-amber-200" data-testid="fila-nota">
			<TriangleAlert class="mt-0.5 size-3 shrink-0" aria-hidden="true" />
			<span>{fila.nota}</span>
		</span>
	{/if}
{/snippet}

<!-- Un renglón del informe que no lleva a ningún lado: «etiqueta · valor». -->
{#snippet renglonDeInforme(fila: FilaInforme)}
	<div class="flex gap-4 border-b border-border px-1 py-2 text-sm" data-testid="informe-fila">
		<dt class="w-44 shrink-0 text-xs text-muted-foreground">{fila.etiqueta}</dt>
		<dd class="min-w-0 flex-1 wrap-break-word text-foreground">{@render valorDeFila(fila)}</dd>
	</div>
{/snippet}

{#snippet avisoDeDuda(id: string, titulo: string, texto: string)}
	<div class="shrink-0 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 dark:border-amber-800 dark:bg-amber-950/40" data-testid="aviso-{id}">
		<p class="flex items-center gap-1.5 text-sm font-medium text-amber-900 dark:text-amber-100">
			<CircleAlert class="size-4 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden="true" />
			{titulo}
		</p>
		<p class="mt-0.5 text-xs text-amber-800 dark:text-amber-200">{texto}</p>
	</div>
{/snippet}

<DialogPrimitive.Root bind:open={abierto} onOpenChange={(v) => !v && pedirCerrar()}>
	<DialogPrimitive.Portal>
		<DialogPrimitive.Overlay class="supports-backdrop-filter:backdrop-blur-xs fixed inset-0 z-60 bg-black/10" />
		<DialogPrimitive.Content
			data-testid="modal-datos-extraidos"
			class="fixed top-1/2 left-1/2 z-60 flex max-h-[92vh] w-[92vw] {campoVisto ? 'max-w-7xl' : 'max-w-171'} -translate-x-1/2 -translate-y-1/2 flex-col gap-2 overflow-y-auto rounded-xl border border-border bg-card p-6 shadow-lg"
		>
			<div class="flex h-10 shrink-0 items-center gap-3 border-b border-border">
				<p class="min-w-0 flex-1 truncate text-sm text-muted-foreground">{documento?.contexto ?? 'Archivos procesados'} / {documento?.nombre}</p>
				<DialogPrimitive.Close class="flex size-6 shrink-0 items-center justify-center text-[#475569] transition-colors hover:text-foreground dark:text-slate-300">
					<CancelSquareIcon />
					<span class="sr-only">Cerrar</span>
				</DialogPrimitive.Close>
			</div>

			<div class="flex h-16 shrink-0 items-center gap-3">
				<span class="flex size-10 shrink-0 items-center justify-center rounded-full border border-border bg-card text-primary">
					<ScanText class="size-4" />
				</span>
				<div class="min-w-0">
					<DialogPrimitive.Title class="flex flex-wrap items-center gap-x-2 text-lg leading-relaxed font-medium text-foreground">
						Datos extraídos
						{#if posicionEnCola >= 0}
							<!-- HU 2 de HITL: en qué pendiente va, de los que quedan en la lista desde la que se abrió. -->
							<span
								class="rounded-sm border border-amber-300 bg-amber-50 px-1.5 py-px text-[11px] font-medium text-amber-800 tabular-nums dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200"
								data-testid="posicion-pendiente">Pendiente {posicionEnCola + 1} de {pendientesDeLaCola.length}</span
							>
						{/if}
					</DialogPrimitive.Title>
					<DialogPrimitive.Description class="text-xs leading-relaxed text-muted-foreground">
						{#if datos?.extraccion}
							{datos.extraccion.tipoDocumental.nombre ?? 'Tipo documental eliminado'} · {fechaCorta(datos.extraccion.terminadaEn)}
							{#if datos.extraccion.confianzaPromedio !== null}· confianza {confianzaCorta(datos.extraccion.confianzaPromedio)}%{/if}
							{#if invalidos > 0}
								<!-- NEX-675: aparte de la confianza con que se leyó. -->
								·
								<span class="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-300" data-testid="datos-invalidos">
									<TriangleAlert class="size-3 shrink-0" aria-hidden="true" />{cuantosDatosInvalidos(invalidos).toLowerCase()}
								</span>
							{/if}
							{#if verificacion?.formato}
								<!-- NEX-677: si su formato coincide con los ejemplos de referencia de su tipo. -->
								· <span class="inline-flex align-middle"><FormatoDeDocumento formato={verificacion.formato} tipo={nombreDelTipo} confirmado={!faltaElFormato} /></span>
							{/if}
							{#if datos.extraccion.totalCorridas > 1}· procesado {datos.extraccion.totalCorridas} veces{/if}
						{:else if datos?.clasificacion?.tipoDocumental}
							Clasificado como {datos.clasificacion.tipoDocumental.nombre}, sin datos extraídos todavía
						{:else}
							Lo que Biblioratum leyó del documento
						{/if}
					</DialogPrimitive.Description>
				</div>
			</div>

			{#if acciones && documento}
				<div class="max-h-[40%] shrink-0 overflow-y-auto pb-3" data-testid="datos-acciones">{@render acciones(documento)}</div>
			{/if}

			{#if datos && documento?.dudaDeTipo}
				{@render avisoDeDuda('duda-de-tipo', documento.dudaDeTipo.titulo, documento.dudaDeTipo.texto)}
			{/if}
			{#each datos ? avisosPorConfirmar : [] as aviso, i (aviso.id)}
				<!-- NEX-676 y NEX-677: por qué está «En duda» aunque sus campos vengan bien, donde no sale el recuadro que lo resuelve. Con los datos ya leídos, para que
				     salga entero de una vez: qué hacer depende de si hay campos que revisar. -->
				{@const quehacer =
					conRevisar && i === avisosPorConfirmar.length - 1
						? ' Si es correcto, usa «Marcar como verificado» en «Revisar campos»; si no, elígele otro tipo en el Detalle de su expediente.'
						: ''}
				{@render avisoDeDuda(aviso.id, aviso.titulo, `${aviso.texto}${quehacer}`)}
			{/each}

			<!-- Dos pestañas: el PDF (lo que diría el informe) y el JSON. Sin datos no hay nada que cambiar. -->
			{#if datos}
				<div class="flex gap-1 border-b border-border px-1" role="tablist" aria-label="Cómo ver el detalle">
					{#each pestanas as [clave, texto] (clave)}
						<button
							type="button"
							role="tab"
							aria-selected={vista === clave}
							data-testid="datos-pestana-{clave}"
							class="-mb-px flex items-center gap-1.5 border-b-2 px-3 py-1.5 text-sm transition-colors {vista === clave ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}"
							onclick={() => (vista = clave)}
						>
							{#if clave === 'revisar' && porRevisar > 0}
								<TriangleAlert class="size-3.5 shrink-0 fill-amber-300 text-amber-600 dark:fill-amber-400/30 dark:text-amber-300" aria-hidden="true" />
							{/if}
							{texto}
							{#if clave === 'revisar' && porRevisar > 0}
								<span class="rounded-full bg-amber-100 px-1.5 text-[11px] font-medium text-amber-800 tabular-nums dark:bg-amber-950 dark:text-amber-200" data-testid="datos-por-revisar">
									<!-- El espacio va como expresión: Svelte 5 quita el que queda al inicio de una etiqueta y el lector de pantalla leía «2por revisar». -->
									{porRevisar}<span class="sr-only">{' por revisar'}</span>
								</span>
							{/if}
						</button>
					{/each}
				</div>
			{/if}

			<!-- La parte que cede cuando arriba hay más que decir (una duda por resolver) y abajo va la franja del ejemplo: se desplaza su contenido, en vez de
			     salirse y encimarse con lo de abajo (2026-12-16). Con muy poco alto ya no se achica y se desplaza la ventana entera. -->
			<div class="flex min-h-48 flex-col gap-3 lg:flex-row">
			<div class="flex min-h-0 min-w-0 flex-1 flex-col px-1 pb-2">
				{#if error}
					<p class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200" role="alert">{error}</p>
				{:else if !datos}
					<p class="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
				{:else if vista === 'revisar' && documento}
					<!-- 4.5rem menos que antes: es lo que ocupa abajo la franja de «Registrar como ejemplo» (HU 8 de HITL). -->
					<div class="max-h-[calc(56vh-4.5rem)] overflow-auto pr-1">
						{#key vueltas}
							<CorregirCampos bind:this={corregir} bind:cambiosSinGuardar documentoId={documento.id} campos={datos.campos} revisado={estaRevisado(verificacion)} {alCorregir} alVerEnDocumento={(c) => (rutaVista = c.ruta)} {rutaVista} />
						{/key}
						{#if historial.length > 0}
							<!-- HU 3 de HITL: «conserva el historial de lo anterior». Plegado: lo de todos los días es revisar, no auditar. -->
							<button
								type="button"
								class="mt-4 flex w-full items-center gap-2 rounded-md py-1 text-left text-sm font-medium text-foreground hover:text-primary"
								aria-expanded={historialAbierto}
								data-testid="historial-revision"
								onclick={() => (historialAbierto = !historialAbierto)}
							>
								<ChevronDown class="size-4 shrink-0 transition-transform {historialAbierto ? '' : '-rotate-90'}" aria-hidden="true" />
								Historial de la revisión ({historial.length})
							</button>
							{#if historialAbierto}
								<ol class="mt-1 flex flex-col border-l border-border pl-3" data-testid="historial-revision-lista">
									{#each historial as e, i (i)}
										<li class="py-1.5 text-xs" data-testid="historial-evento" data-accion={e.accion}>
											<p class="text-foreground">{textoDeEvento(e)}</p>
											{#if e.en}<p class="text-muted-foreground tabular-nums">{fechaHoraDe(e.en)}</p>{/if}
										</li>
									{/each}
								</ol>
							{/if}
						{/if}
					</div>
				{:else if vista === 'json'}
					<pre class="mt-3 max-h-[50vh] overflow-auto rounded-lg border border-border bg-muted/40 p-3 text-xs leading-relaxed text-foreground" data-testid="json-datos-extraidos">{json}</pre>
				{:else if informe}
					<!-- Lo mismo que lleva el PDF, en pantalla: secciones con renglones «etiqueta · valor» y los recuadros de aviso al final. -->
					<div class="mt-3 max-h-[50vh] overflow-auto" data-testid="informe-datos-extraidos">
						{#each informe.secciones as seccion, s (seccion.titulo)}
							<!-- La tercera sección son los campos, uno por renglón y en el orden de `datos.campos`: el que tiene página se puede seleccionar para verlo en el original. -->
							{@const sonCampos = s === 2 && datos.campos.length > 0}
							{#if seccion.titulo === TITULO_METADATOS}
								<SeccionDeMetadatos {seccion} clase="mb-4" claseTitulo="mb-1 text-sm font-semibold text-foreground">
									<dl>
										{#each seccion.filas as fila (fila.etiqueta)}{@render renglonDeInforme(fila)}{/each}
									</dl>
								</SeccionDeMetadatos>
							{:else}
							<section class="mb-4">
								<h3 class="mb-1 text-sm font-semibold text-foreground">{seccion.titulo}</h3>
								{#if sonCampos}
									<p class="mb-1 text-xs text-muted-foreground" data-testid="ayuda-zona">Selecciona un campo para ver en el documento original de dónde salió.</p>
								{/if}
								<dl>
									{#each seccion.filas as fila, i (i)}
										{@const campo = sonCampos ? datos.campos[i] : undefined}
										{#if seVe(campo)}
											<div class="border-b border-border" data-testid="informe-fila">
												<button
													type="button"
													class="flex w-full gap-4 rounded-sm px-1 py-2 text-left text-sm transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none {rutaVista === campo.ruta ? 'bg-amber-50 dark:bg-amber-950/40' : ''}"
													aria-pressed={rutaVista === campo.ruta}
													title={zonaDe(campo) ? 'Ver en el documento de dónde salió' : 'Ver su página en el documento'}
													data-testid="campo-ver-zona"
													data-ruta={campo.ruta}
													onclick={() => (rutaVista = rutaVista === campo.ruta ? null : campo.ruta)}
												>
													<dt class="w-44 shrink-0 text-xs text-muted-foreground">{fila.etiqueta}</dt>
													<dd class="min-w-0 flex-1 wrap-break-word text-foreground">{@render valorDeFila(fila)}</dd>
												</button>
											</div>
										{:else}
											{@render renglonDeInforme(fila)}
										{/if}
									{/each}
								</dl>
							</section>
							{/if}
						{/each}
						{#each informe.avisos ?? [] as aviso (aviso.titulo)}
							<div class="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200" data-testid="informe-aviso">
								<p class="font-medium">{aviso.titulo}</p>
								<p class="mt-0.5">{aviso.texto}</p>
							</div>
						{/each}
					</div>
				{/if}
				{#if errorDescarga}
					<p class="mt-2 text-xs text-destructive" role="alert" data-testid="error-descarga-datos">{errorDescarga}</p>
				{/if}
				{#if vista === 'revisar' && (textoVerificacion || errorVerificar)}
					<div class="mt-2 flex flex-col gap-1 text-xs">
						{#if textoVerificacion && (verificacion?.estado === 'verificado' || verificacion?.estado === 'verificado_sin_solicitud')}
							<p class="flex items-center gap-1 text-emerald-700 dark:text-emerald-300" data-testid="ya-verificado">
								<BadgeCheck class="size-3.5 shrink-0" aria-hidden="true" />{documento?.dudaDeTipo ? 'Datos revisados' : textoVerificacion.etiqueta}. {textoVerificacion.ayuda}
							</p>
						{/if}
						{#if errorVerificar}
							<p class="text-destructive" role="alert" data-testid="error-verificar">{errorVerificar}</p>
						{/if}
					</div>
				{/if}
			</div>
			{#if campoVisto && documento}
				<div class="flex max-h-[62vh] min-h-0 min-w-0 lg:w-[52%] lg:shrink-0">
					<ZonaEnDocumento documentoId={documento.id} campo={nombreDeCampo(campoVisto.ruta)} zona={zonaDe(campoVisto)} pagina={campoVisto.pagina ?? 1} alCerrar={() => (rutaVista = null)} />
				</div>
			{/if}
			</div>

			{#if puedeCorregir && datos && documento}
				<!-- HU 8 de HITL (NEX-625): dejar el documento revisado como ejemplo candidato de su tipo; el servidor dice si se puede y por qué no. -->
				<RegistrarComoEjemplo documentoId={documento.id} nombre={documento.nombre} marca={datos} {cambiosSinGuardar} />
			{/if}

			<!-- Abajo, «Descargar» baja lo que se está viendo (PDF o JSON), como en el detalle de las bandejas. -->
			{#if vista === 'revisar'}
				<!-- El pie del diseño (HU073): «Guardar y cerrar» guarda todo lo escrito. «Registrar como ejemplo» (HU074) va arriba del pie, en `RegistrarComoEjemplo`. -->
				<div class="flex flex-wrap items-center justify-end gap-2 border-t border-border p-2.5">
					{#if preguntarAlCerrar && cambiosSinGuardar > 0}
						<p class="mr-auto text-xs text-amber-700 dark:text-amber-300" role="alert" data-testid="aviso-sin-guardar">
							{cambiosSinGuardar === 1 ? 'Tienes un cambio sin guardar.' : `Tienes ${cambiosSinGuardar} cambios sin guardar.`}
						</p>
						<Button type="button" variant="link" class="h-9.5 px-4 text-muted-foreground" data-testid="descartar-y-cerrar" onclick={descartarYCerrar}>
							Descartar y cerrar
						</Button>
					{:else}
						{#if cambiosSinGuardar > 0}
							<p class="mr-auto text-xs text-muted-foreground" data-testid="cambios-sin-guardar">
								{cambiosSinGuardar === 1 ? '1 cambio sin guardar' : `${cambiosSinGuardar} cambios sin guardar`}
							</p>
						{/if}
						<Button type="button" variant="link" class="h-9.5 px-4 dark:text-blue-300" data-testid="cerrar-revisar" onclick={pedirCerrar}>Cerrar</Button>
						{#if siguiente}
							<Button
								type="button"
								variant="outline"
								class="h-9.5 gap-1 px-4"
								data-testid="siguiente-pendiente"
								disabled={verificando || guardandoTodo}
								title="Pasar a «{siguiente.nombre}» sin marcar este como verificado{cambiosSinGuardar > 0 ? ' (guarda antes lo escrito)' : ''}"
								onclick={irAlSiguiente}
							>
								Siguiente pendiente
								<ChevronRight class="size-4" />
							</Button>
						{/if}
					{/if}
					{#if estaRevisado(verificacion)}
						<!-- HU 3 de HITL: ya está «Revisado»; reabrirlo lo devuelve a lo que digan sus campos, sin borrar lo anterior. -->
						<Button
							type="button"
							variant="outline"
							class="h-9.5 gap-2 px-4"
							data-testid="reabrir"
							disabled={reabriendo || guardandoTodo}
							title="Vuelve a «En duda» si algo pedía revisión; lo revisado antes se conserva en el historial"
							onclick={reabrir}
						>
							{#if reabriendo}<LoaderCircle class="size-4 animate-spin" />{:else}<RotateCcw class="size-4" />{/if}
							Reabrir
						</Button>
					{:else}
						<!-- Da por verificado el documento entero (guarda antes lo escrito). Con campos sin corregir, quien lo pulsa los da por buenos. -->
						<Button
							type="button"
							variant="outline"
							class="h-9.5 gap-2 px-4"
							data-testid="marcar-verificado"
							disabled={verificando || guardandoTodo}
							title={ayudaDeVerificar}
							onclick={marcarVerificado}
						>
							{#if verificando}<LoaderCircle class="size-4 animate-spin" />{:else}<BadgeCheck class="size-4" />{/if}
							Marcar como verificado
						</Button>
					{/if}
					<Button type="button" class="h-9.5 gap-2 px-4" data-testid="guardar-y-cerrar" disabled={guardandoTodo || verificando} onclick={guardarYCerrar}>
						{#if guardandoTodo}<LoaderCircle class="size-4 animate-spin" />{/if}
						Guardar y cerrar
					</Button>
				</div>
			{:else}
			<div class="flex items-center justify-end gap-2 border-t border-border p-2.5">
				<Button
					type="button"
					variant="outline"
					class="h-9.5 gap-2 px-4"
					data-testid="descargar-datos"
					disabled={!datos || descargando}
					title={vista === 'json' ? 'Descargar JSON' : 'Descargar PDF'}
					onclick={descargar}
				>
					{#if descargando}<LoaderCircle class="size-4 animate-spin" />{:else}<Download class="size-4" />{/if}
					Descargar
				</Button>
				<Button type="button" variant="link" class="h-9.5 px-4 dark:text-blue-300" onclick={cerrar}>Cerrar</Button>
				{#if siguiente}
					<!-- Un pendiente que no se pudo leer no tiene «Revisar campos»: desde aquí también se sigue con el siguiente. -->
					<Button type="button" variant="outline" class="h-9.5 gap-1 px-4" data-testid="siguiente-pendiente" title="Pasar a «{siguiente.nombre}»" onclick={irAlSiguiente}>
						Siguiente pendiente
						<ChevronRight class="size-4" />
					</Button>
				{/if}
			</div>
			{/if}
		</DialogPrimitive.Content>
	</DialogPrimitive.Portal>
</DialogPrimitive.Root>
