<script lang="ts">
	/**
	 * El lienzo de UN proceso (motor de reglas, 2026-10-20): arriba la barra con el nombre del proceso y lo que se hace con él
	 * (volver a la lista, guardar, eliminar); abajo, a la izquierda la paleta (tipos documentales y operadores) y a la
	 * derecha el canvas de Svelte Flow donde se sueltan. Un proceso es un conjunto de reglas y corre sobre un expediente, o sea un
	 * conjunto de documentos: los tipos documentales son sus ENTRADAS y los operadores son las reglas. A un operador se le conectan
	 * CAMPOS, y a un operador lógico, el resultado de otras reglas.
	 *
	 * ## Qué proceso abre (2026-10-29)
	 *
	 * El motor arranca en la lista de procesos (`/motor-de-reglas`) y de ahí se llega aquí con `procesoDeEntrada`: `nuevo` es un proceso en
	 * blanco y cualquier otro valor es el id de uno guardado, que se lee de la organización (si ya no existe, se dice). Antes abría solo el
	 * último que se había tocado y la barra traía un selector para cambiar de proceso. Abrir otro o empezar uno nuevo ahora es volver a la
	 * lista, y de eso se encarga la navegación: la pregunta de «hay cambios sin guardar» ya salta sola al salir de la página.
	 *
	 * ## El alta (2026-11-06)
	 *
	 * «Nuevo proceso» ya no llega aquí en blanco: la lista pide primero el nombre y los TIPOS DOCUMENTALES (Figma HUN5; `NuevoProceso.svelte`) y los manda
	 * en la dirección (`/motor-de-reglas/nuevo?nombre=…&tipo=…&tipo=…`, `entradasDeProcesoNuevo`). Aquí se lee eso: el nombre se pone de una vez y cada
	 * tipo entra como un nodo, en columna, en cuanto la biblioteca está leída (sin ella no se sabe cuáles están activos). Es un borrador sin guardar
	 * (nada existe en el servidor hasta «Guardar»); los campos de cada tipo se eligen aquí, conectándolos a las reglas. Una dirección `nuevo` sin
	 * nada de eso sigue siendo un lienzo en blanco.
	 *
	 * Qué se acepta conectar lo decide `motivoDeRechazo` (en `reglas.ts`, probado aparte). Cuando se rechaza, el lienzo dice POR QUÉ
	 * en un aviso sobre el canvas: soltar un cable y que no pase nada es lo peor que le puede pasar a quien está armando una regla.
	 *
	 * ## Cómo termina (2026-11-03)
	 *
	 * Los nodos FINALES dicen qué entrega el proceso: cada «Valor final» es un dato que entra, con su nombre, a la lista de la corrida, y el
	 * «Resultado» —uno solo por proceso— es la palabra con la que termina («Aprobado», «Certificado»…) según pase o no la regla que se le conecta.
	 * No tienen salida. Con los valores de ejemplo, el lienzo dice qué entraría a la lista y con qué palabra terminaría (`evaluar`).
	 *
	 * ## Sobre qué corre (2026-11-05)
	 *
	 * Sobre CUALQUIER expediente de la organización. Moibe quitó los expedientes virtuales: «ahora podremos meter el expediente completo a la
	 * ejecución de un proceso […] en el canvas desplegaremos todos los tipos documentales, y lo que se vierta dentro del canvas ahora básicamente
	 * será el delineador de cuáles son las entradas de un proceso». Hasta ese día el proceso llevaba un «Corre sobre» (un tipo de expediente
	 * virtual) que era obligatorio para guardar y filtraba la paleta por su esquema; ya no hay selector, ni filtro, ni nodo «fuera del esquema».
	 * La paleta ofrece todos los tipos documentales ACTIVOS y los nodos que se ponen declaran qué documentos necesita el proceso del expediente.
	 *
	 * ## Guardar
	 *
	 * Un proceso se guarda cuando la persona lo pide (botón o Ctrl+S) y vive en el servidor, por organización (`procesos.svelte.ts`).
	 * «Cambios sin guardar» sale de comparar la huella del dibujo y el nombre de ahora con los del último guardado (`hayCambiosSinGuardar`): mover
	 * un nodo y devolverlo, o escribir un valor y borrarlo, deja el proceso como estaba, sin cambios. Un proceso viejo que traiga
	 * `tipoExpedienteVirtualId` en sus `datos` se abre igual: ese campo se ignora y no cuenta (`abrirProceso`). Qué le falta a un proceso para
	 * guardarse lo decide `faltaParaGuardar` (nombre, al menos un tipo documental, que ninguno haya dejado de estar activo y el Resultado). Antes de
	 * perder cambios —empezar uno nuevo, abrir otro o salir de la página— se pregunta. Si otra persona guardó el mismo proceso antes, no se pisa: se
	 * ofrece cargar lo suyo.
	 *
	 * Va dentro de un `<SvelteFlowProvider>` (lo pone la página): `useSvelteFlow` solo existe ahí dentro.
	 *
	 * `nodes` y `edges` son `$state.raw`: Svelte Flow los reemplaza completos en cada cambio y un proxy profundo solo le estorba.
	 */
	import {
		Background,
		BackgroundVariant,
		Controls,
		MiniMap,
		Panel,
		SvelteFlow,
		useSvelteFlow,
		type Edge,
		type Node,
		type OnBeforeDelete,
		type OnBeforeReconnect,
		type OnConnect,
		type OnConnectEnd,
		type OnReconnect,
		type OnReconnectEnd,
		type OnReconnectStart
	} from '@xyflow/svelte';
	import '@xyflow/svelte/dist/style.css';

	import { beforeNavigate, goto, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount, setContext, tick, untrack } from 'svelte';

	import BarraDeProceso from '$lib/components/reglas/BarraDeProceso.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import CableDeProceso from '$lib/components/reglas/CableDeProceso.svelte';
	import NodoConstante from '$lib/components/reglas/NodoConstante.svelte';
	import NodoConsulta from '$lib/components/reglas/NodoConsulta.svelte';
	import NodoOperador from '$lib/components/reglas/NodoOperador.svelte';
	import NodoResultado from '$lib/components/reglas/NodoResultado.svelte';
	import NodoTipoDocumental from '$lib/components/reglas/NodoTipoDocumental.svelte';
	import NodoValorFinal from '$lib/components/reglas/NodoValorFinal.svelte';
	import PaletaDeTipos from '$lib/components/reglas/PaletaDeTipos.svelte';
	import { ConfirmarAccion } from '$lib/components/ui/confirmar/index.js';
	import {
		CLAVE_VEREDICTOS,
		ID_NODO_RESULTADO,
		MIME_CONSTANTE,
		MIME_CONSULTA,
		MIME_OPERADOR,
		MIME_RESULTADO,
		MIME_TIPO_DOCUMENTAL,
		MIME_VALOR_FINAL,
		NODO_CONSTANTE,
		NODO_CONSULTA,
		NODO_OPERADOR,
		NODO_RESULTADO,
		NODO_TIPO,
		NODO_VALOR_FINAL,
		TEXTOS_DEL_RESULTADO,
		abrirProceso,
		acomodarAlCrecer,
		columnasDeOtroGrupo,
		entradasDeProcesoNuevo,
		evaluar,
		fechaDeHoy,
		llaveDeParecido,
		type MedidaDeParecido,
		faltaParaGuardar,
		motivosDeInactividad,
		hayCambiosSinGuardar,
		huellaDelDibujo,
		estadoDeTipoEnLienzo,
		idNodoDeTipo,
		motivoDeRechazo,
		nombreDeRegla,
		numeroDeOperador,
		reglasRepetidas,
		operadorDe,
		posicionLibre,
		textoDeMotivo,
		serializarDibujo,
		usaTerceraEntrada,
		usosDeNodo,
		type ClaveOperador,
		type Conexion,
		type DatosNodoConstante,
		type DatosNodoConsulta,
		type PedidoDeConsulta,
		type RespuestaDeConsulta,
		type DatosNodoOperador,
		type DatosNodoResultado,
		type DatosNodoTipo,
		type DatosNodoValorFinal,
		type FotoDeProceso
	} from '$lib/reglas/reglas';
	import { CLAVE_CATALOGO_CONECTORES, esPost, type CatalogoDeConectores, type Conector } from '$lib/conectores/conectores';
	import { avisarExito } from '$lib/state/avisos.svelte';
	import { estadoBiblioteca, tiposDocumentales } from '$lib/state/configuracion.svelte';
	import {
		borrarProceso,
		cargarProcesos,
		estadoProcesos,
		guardarProceso,
		idDeProceso,
		procesoActivo,
		reiniciarProcesos,
		type EstadoDeProceso,
		type ProcesoGuardado
	} from '$lib/state/procesos.svelte';
	import { tema } from '$lib/tema.svelte';

	/** `nuevo` (en blanco) o el id de un proceso guardado: lo que trae la dirección. Una pantalla nueva por cada valor (la página la repone con `key`). */
	let { procesoDeEntrada = 'nuevo' }: { procesoDeEntrada?: string } = $props();
	const esNuevo = $derived(procesoDeEntrada === 'nuevo');

	const { screenToFlowPosition, fitView, updateNodeData, getViewport, setViewport } = useSvelteFlow();

	let nodes = $state.raw<Node[]>([]);
	let edges = $state.raw<Edge[]>([]);
	let zona = $state<HTMLDivElement>();

	/** Todos los cables son el de `CableDeProceso`: se arrastran de un extremo y se quitan de un clic. No se guarda (`serializarDibujo` solo lleva extremos). */
	const edgeTypes = { cable: CableDeProceso };

	const nodeTypes = {
		[NODO_TIPO]: NodoTipoDocumental,
		[NODO_OPERADOR]: NodoOperador,
		[NODO_CONSTANTE]: NodoConstante,
		[NODO_CONSULTA]: NodoConsulta,
		[NODO_VALOR_FINAL]: NodoValorFinal,
		[NODO_RESULTADO]: NodoResultado
	};

	// El estado de CADA regla y el valor de las que entregan uno, lo que entrega cada valor final y con qué palabra termina el proceso, calculados
	// una vez para todo el grafo: una regla que depende de otra tiene que ver lo actual de ésa, y cada nodo no puede recorrer el grafo por su cuenta.
	/** Los parecidos que ya midió la IA, por par («Parecido a»; ver abajo). */
	let medidos = $state<Record<string, MedidaDeParecido>>({});
	/** «Antigüedad contra hoy» (2026-11-10): en el lienzo se prueba contra la fecha de hoy, salvo que el nodo traiga otra escrita para probar. */
	const hoy = fechaDeHoy();
	/** «Consultar API» (2026-12-04): lo que ya respondieron las APIs a las consultas del lienzo, por `llaveDeConsulta` (ver abajo). */
	let respuestas = $state<Record<string, RespuestaDeConsulta>>({});
	const evaluacion = $derived(evaluar(nodes, edges, tiposDocumentales, medidos, hoy, respuestas));

	// ── «Parecido a» (2026-11-10): el parecido lo mide la IA (Gemini, vía nexus_back). `evaluar` no pregunta: dice qué pares le faltan
	// (`pendientes`) y aquí se piden, con una pausa tras la última tecla para no preguntar a cada letra. Lo medido se recuerda mientras la
	// pantalla esté abierta: volver a un ejemplo ya medido no vuelve a preguntar. Un par que falló no se reintenta solo (se avisa en el nodo);
	// cambiar el ejemplo es otra pregunta.
	let midiendo = $state<Set<string>>(new Set());
	let erroresDeParecido = $state<Record<string, string>>({});
	const PAUSA_PARECIDO_MS = 700;
	let esperaParecido: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		const faltan = evaluacion.pendientes.filter((p) => {
			const llave = llaveDeParecido(p.a, p.b);
			return !untrack(() => midiendo.has(llave)) && !untrack(() => llave in erroresDeParecido);
		});
		clearTimeout(esperaParecido);
		if (faltan.length === 0) return;
		esperaParecido = setTimeout(() => void medirPendientes(faltan), PAUSA_PARECIDO_MS);
		return () => clearTimeout(esperaParecido);
	});
	async function medirPendientes(pares: { a: string; b: string }[]) {
		const llaves = pares.map((p) => llaveDeParecido(p.a, p.b));
		midiendo = new Set([...midiendo, ...llaves]);
		let mensaje = '';
		try {
			const r = await fetch('/api/procesos/parecido', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ pares })
			});
			const cuerpo = await r.json().catch(() => null);
			if (r.ok && Array.isArray(cuerpo?.resultados) && cuerpo.resultados.length === pares.length) {
				const nuevos = { ...medidos };
				llaves.forEach((l, i) => (nuevos[l] = cuerpo.resultados[i] as MedidaDeParecido));
				medidos = nuevos;
			} else {
				mensaje = typeof cuerpo?.mensaje === 'string' ? cuerpo.mensaje : 'No se pudo medir el parecido con IA.';
			}
		} catch {
			mensaje = 'No se pudo medir el parecido con IA: el servidor no respondió.';
		}
		if (mensaje) {
			const nuevos = { ...erroresDeParecido };
			for (const l of llaves) nuevos[l] = mensaje;
			erroresDeParecido = nuevos;
		}
		const quedan = new Set(midiendo);
		for (const l of llaves) quedan.delete(l);
		midiendo = quedan;
	}
	/** «Reintentar» del nodo: olvida el fallo de su par y lo vuelve a pedir. */
	function reintentarParecido(llave: string) {
		const nuevos = { ...erroresDeParecido };
		delete nuevos[llave];
		erroresDeParecido = nuevos;
	}

	// ── «Consultar API» (2026-12-04): como «Parecido a». `evaluar` dice qué consultas le faltan (`consultasPendientes`, con los valores de ejemplo) y
	// aquí se le preguntan a la API de verdad (por `/api/conectores/<id>/consultar`, que llama nexus_back con la credencial guardada), con una pausa tras
	// la última tecla. Lo respondido se recuerda mientras la pantalla esté abierta; una que no se pudo preguntar (el tope, la red, el conector ya no
	// existe) no se reintenta sola: se avisa en el nodo, con «Reintentar». Que la API conteste con un error suyo (404, 401) SÍ es una respuesta.
	//
	// Una operación que ENVÍA información (POST, NEX-680) no se consulta sola: probar un ejemplo no debe registrar nada en el sistema de un tercero sin que
	// alguien lo decida. El nodo ofrece «Consultar con los ejemplos»; al ejecutar el proceso sí se consulta. Cuál es POST lo dice el catálogo de conectores,
	// así que hasta que no está leído no se pregunta nada.
	let consultando = $state<Set<string>>(new Set());
	let erroresDeConsulta = $state<Record<string, string>>({});
	const PAUSA_CONSULTA_MS = 900;
	let esperaConsulta: ReturnType<typeof setTimeout> | undefined;
	const consultasAMano = $derived(
		new Set(
			evaluacion.consultasPendientes
				.filter((p) => esPost(catalogoConectores.find((c) => c.id === p.conectorId)?.operaciones.find((o) => o.id === p.operacionId)))
				.map((p) => p.llave)
		)
	);
	$effect(() => {
		const faltan = evaluacion.consultasPendientes.filter(
			(p) => !consultasAMano.has(p.llave) && !untrack(() => consultando.has(p.llave)) && !untrack(() => p.llave in erroresDeConsulta)
		);
		clearTimeout(esperaConsulta);
		if (catalogoEstado !== 'listo' || faltan.length === 0) return;
		esperaConsulta = setTimeout(() => void consultarPendientes(faltan), PAUSA_CONSULTA_MS);
		return () => clearTimeout(esperaConsulta);
	});
	async function consultarPendientes(pedidos: PedidoDeConsulta[]) {
		consultando = new Set([...consultando, ...pedidos.map((p) => p.llave)]);
		await Promise.all(
			pedidos.map(async (p) => {
				let mensaje = '';
				try {
					const r = await fetch(`/api/conectores/${encodeURIComponent(p.conectorId)}/consultar`, {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ operacion: p.operacionId, parametros: p.parametros })
					});
					const cuerpo = await r.json().catch(() => null);
					if (r.ok && cuerpo && typeof cuerpo.estatus === 'number') {
						respuestas = {
							...respuestas,
							[p.llave]: { ok: cuerpo.ok === true, estatus: cuerpo.estatus, json: cuerpo.json ?? null, error: cuerpo.error ?? null, credencialVencida: cuerpo.credencialVencida === true }
						};
					} else {
						mensaje = typeof cuerpo?.mensaje === 'string' ? cuerpo.mensaje : 'No se pudo consultar la API.';
					}
				} catch {
					mensaje = 'No se pudo consultar la API: el servidor no respondió.';
				}
				if (mensaje) erroresDeConsulta = { ...erroresDeConsulta, [p.llave]: mensaje };
				const quedan = new Set(consultando);
				quedan.delete(p.llave);
				consultando = quedan;
			})
		);
	}
	/** «Consultar con los ejemplos» del nodo (o su «Reintentar»): la persona pide una de las que no se piden solas. */
	function consultarAhora(llave: string) {
		const pedido = evaluacion.consultasPendientes.find((p) => p.llave === llave);
		if (pedido && !consultando.has(llave)) void consultarPendientes([pedido]);
	}
	/** «Reintentar» del nodo: olvida el fallo (y la respuesta, si la hubo) de su consulta y la vuelve a pedir. */
	function reintentarConsulta(llave: string) {
		const errores = { ...erroresDeConsulta };
		delete errores[llave];
		erroresDeConsulta = errores;
		const r = { ...respuestas };
		delete r[llave];
		respuestas = r;
		if (consultasAMano.has(llave)) consultarAhora(llave);
	}

	// Los conectores de la organización, para el desplegable de cada consulta: se piden la primera vez que el lienzo tiene una.
	let catalogoEstado = $state<CatalogoDeConectores['estado']>('sin_pedir');
	let catalogoConectores = $state.raw<Conector[]>([]);
	let catalogoMensaje = $state('');
	async function cargarCatalogo() {
		catalogoEstado = 'cargando';
		try {
			const r = await fetch('/api/conectores');
			const cuerpo = await r.json().catch(() => null);
			if (r.ok && Array.isArray(cuerpo?.conectores)) {
				catalogoConectores = cuerpo.conectores as Conector[];
				catalogoEstado = 'listo';
				return;
			}
			catalogoMensaje =
				r.status === 403
					? 'Solo quien administra la organización puede usar sus conectores.'
					: typeof cuerpo?.mensaje === 'string'
						? cuerpo.mensaje
						: 'No se pudieron leer los conectores.';
		} catch {
			catalogoMensaje = 'No se pudieron leer los conectores: el servidor no respondió.';
		}
		catalogoEstado = 'error';
	}
	$effect(() => {
		if (catalogoEstado === 'sin_pedir' && nodes.some((n) => n.type === NODO_CONSULTA)) untrack(() => void cargarCatalogo());
	});
	setContext<CatalogoDeConectores>(CLAVE_CATALOGO_CONECTORES, {
		get estado() {
			return catalogoEstado;
		},
		get conectores() {
			return catalogoConectores;
		},
		get mensaje() {
			return catalogoMensaje;
		},
		cargar: () => void cargarCatalogo()
	});

	setContext(CLAVE_VEREDICTOS, {
		get todos() {
			return evaluacion.estados;
		},
		get valores() {
			return evaluacion.valores;
		},
		get finales() {
			return evaluacion.finales;
		},
		get resultado() {
			return evaluacion.resultado;
		},
		get parecidos() {
			return evaluacion.parecidos;
		},
		get llavesDeParecido() {
			return evaluacion.llavesDeParecido;
		},
		get midiendo() {
			return midiendo;
		},
		get erroresDeParecido() {
			return erroresDeParecido;
		},
		reintentarParecido,
		get antiguedades() {
			return evaluacion.antiguedades;
		},
		get diasEntre() {
			return evaluacion.diasEntre;
		},
		get tolerancias() {
			return evaluacion.tolerancias;
		},
		get toleranciasNumericas() {
			return evaluacion.toleranciasNumericas;
		},
		get clabes() {
			return evaluacion.clabes;
		},
		get cuentas() {
			return evaluacion.cuentas;
		},
		get filas() {
			return evaluacion.filas;
		},
		hoy,
		get consultas() {
			return evaluacion.consultas;
		},
		get consultando() {
			return consultando;
		},
		get erroresDeConsulta() {
			return erroresDeConsulta;
		},
		reintentarConsulta,
		get consultasAMano() {
			return consultasAMano;
		},
		consultarAhora
	});

	/** Los tipos que ya tienen su nodo. */
	const enLienzo = $derived(
		new Set(nodes.flatMap((n) => (n.type === NODO_TIPO ? [(n.data as DatosNodoTipo).tipoId] : [])))
	);
	/** El proceso termina con UNA palabra: si ya tiene su nodo de resultado, la paleta no ofrece otro. */
	const hayResultado = $derived(nodes.some((n) => n.type === NODO_RESULTADO));

	// ── Solo los tipos documentales ACTIVOS se pueden usar (2026-11-05, Moibe: «no deberíamos poder usar en el canvas los tipos documentales
	// que no estén activos»). La paleta ya solo ofrece activos; faltaba lo demás: soltar uno que no lo es, conectar desde un nodo cuyo tipo
	// dejó de estar activo (se archivó, volvió a borrador con «Crear nueva versión» o lo borraron) y guardar un proceso que lo trae. Un nodo
	// así no se quita solo —describe lo que el proceso tenía—: se marca, no deja conectarlo ni guardar, y se quita o se vuelve a activar el
	// tipo. Mientras la biblioteca no está leída no se sabe nada de nadie, así que no se marca ni se rechaza nada.
	const ESTADO_EN_PALABRAS = { borrador: 'está en borrador', archivado: 'está archivado', ausente: 'ya no existe' } as const;
	/** Los nodos de tipo documental cuyo tipo NO está activo, con su nombre y por qué. */
	const tiposNoActivos = $derived(
		!estadoBiblioteca.cargada
			? []
			: nodes.flatMap((n) => {
					if (n.type !== NODO_TIPO) return [];
					const tipoId = (n.data as DatosNodoTipo).tipoId;
					const estado = estadoDeTipoEnLienzo(tiposDocumentales, tipoId);
					return estado === 'activo' ? [] : [{ nodoId: n.id, nombre: nombreDeTipoDocumental(tipoId), estado }];
				})
	);

	type Posicion = { x: number; y: number };

	/**
	 * Lo que mide un nodo nuevo mientras no se ha pintado: casi todos son de 288 px de ancho y nacen cortos. Los que ya están usan lo que midió la librería.
	 * Un nodo nuevo se corre a la derecha de lo que taparía (NEX-540); mover uno que ya está puesto no pasa por aquí.
	 */
	const TAMANO_DE_NODO_NUEVO = { ancho: 288, alto: 160 };
	/** «Consultar API» nace corto y crece al elegir la operación: se le aparta desde el principio lo que ocupa con tres parámetros, para que no brinque. */
	const TAMANO_DE_CONSULTA = { ancho: 320, alto: 700 };

	// ── Un nodo que CRECE no tapa a otro (2026-12-26): al elegir la operación de «Consultar API» o agregar campos a un tipo documental, la tarjeta se
	// alarga hacia abajo y dejaba escondida a la que estuviera ahí. Quién se corre lo decide `acomodarAlCrecer`; aquí se lleva la cuenta de lo que medía
	// cada una y de dónde la puso el lienzo: si sigue en ese punto exacto, nadie la ha movido. Las de un proceso abierto cuentan como puestas a mano.
	const puestasPorElLienzo = new Map<string, Posicion>();
	const medidas = new Map<string, { ancho: number; alto: number }>();
	/** Los que aún no se han pintado: si resultan más grandes de lo supuesto se corren ellos, también si se soltaron a mano (nadie los ha visto todavía). */
	const sinPintar = new Set<string>();
	/** Registra un nodo que se acaba de poner; `soltado` si la persona lo soltó en ese lugar. */
	function alPoner(id: string, posicion: Posicion, soltado: boolean, tamano = TAMANO_DE_NODO_NUEVO) {
		if (soltado) puestasPorElLienzo.delete(id);
		else puestasPorElLienzo.set(id, posicion);
		medidas.set(id, tamano);
		sinPintar.add(id);
	}
	const estaAMano = (n: Node) => {
		const p = puestasPorElLienzo.get(n.id);
		return !p || p.x !== n.position.x || p.y !== n.position.y;
	};
	$effect(() => {
		let actuales = nodes;
		for (const { id, measured } of nodes) {
			if (!measured?.width || !measured.height) continue;
			const ahora = { ancho: measured.width, alto: measured.height };
			const antes = medidas.get(id);
			const nuevo = sinPintar.delete(id);
			medidas.set(id, ahora);
			if (!antes || (ahora.ancho <= antes.ancho && ahora.alto <= antes.alto)) continue;
			const movidas = acomodarAlCrecer(
				id,
				antes,
				actuales.map((n) => ({
					id: n.id,
					x: n.position.x,
					y: n.position.y,
					ancho: n.measured?.width ?? TAMANO_DE_NODO_NUEVO.ancho,
					alto: n.measured?.height ?? TAMANO_DE_NODO_NUEVO.alto,
					aMano: n.id === id && nuevo ? false : estaAMano(n)
				}))
			);
			if (movidas.size === 0) continue;
			for (const [cual, lugar] of movidas) if (puestasPorElLienzo.has(cual)) puestasPorElLienzo.set(cual, lugar);
			actuales = actuales.map((n) => (movidas.has(n.id) ? { ...n, position: movidas.get(n.id)! } : n));
			const lugar = movidas.get(id);
			if (lugar) untrack(() => seguirALaVista(lugar.x, ahora.ancho));
		}
		if (actuales !== nodes) nodes = actuales;
	});
	/** Si la tarjeta que se acaba de poner, o en la que se está trabajando, quedó fuera de lo que se ve por la derecha, la vista la sigue (sin cambiar el acercamiento). */
	function seguirALaVista(x: number, ancho: number) {
		const visible = zona?.clientWidth;
		if (!visible) return;
		const vista = getViewport();
		const sobra = (x + ancho) * vista.zoom + vista.x + 24 - visible;
		if (sobra > 0) void setViewport({ ...vista, x: vista.x - sobra }, { duration: 300 });
	}

	function libre(posicion: Posicion, tamano = TAMANO_DE_NODO_NUEVO): Posicion {
		const ocupadas = nodes.map((n) => ({
			x: n.position.x,
			y: n.position.y,
			ancho: n.measured?.width ?? n.width ?? TAMANO_DE_NODO_NUEVO.ancho,
			alto: n.measured?.height ?? n.height ?? TAMANO_DE_NODO_NUEVO.alto
		}));
		return posicionLibre(posicion, tamano, ocupadas);
	}

	function ponerNodo(nuevo: Node, soltado: boolean, tamano = TAMANO_DE_NODO_NUEVO) {
		alPoner(nuevo.id, nuevo.position, soltado, tamano);
		nodes = [...nodes, nuevo];
		// Los del alta (`sembrar`) se ponen todos juntos y la vista se ajusta a ellos al final.
		if (!sumandoAvisos) seguirALaVista(nuevo.position.x, tamano.ancho);
	}

	/** Pone el tipo en el lienzo en `posicion` (coordenadas del lienzo). Si ya está, no lo duplica: lo enfoca. */
	function agregar(tipoId: string, posicion: Posicion, soltado = false) {
		// La paleta solo ofrece activos, pero lo que se suelta llega por el arrastre: se comprueba aquí también.
		const estado = estadoDeTipoEnLienzo(tiposDocumentales, tipoId);
		if (estado !== 'activo') {
			// Un id que nunca existió (o es de otra organización: una dirección armada a mano) no es «ya no existe»: no se le puede decir el nombre.
			avisar(
				estado === 'ausente'
					? 'Uno de los tipos documentales pedidos no existe en tu organización, así que no se puso en el lienzo.'
					: `«${nombreDeTipoDocumental(tipoId)}» ${ESTADO_EN_PALABRAS[estado]}: en un proceso solo se pueden usar tipos documentales activos. Se activan en Configuración › Tipos documentales.`
			);
			return;
		}
		const id = idNodoDeTipo(tipoId);
		if (nodes.some((n) => n.id === id)) {
			fitView({ nodes: [{ id }], duration: 300, maxZoom: 1 });
			return;
		}
		// Se registra la versión del tipo con la que se arma el proceso (NEX-542); si la biblioteca aún no lo trae, queda sin registrar.
		const version = tiposDocumentales.find((t) => t.id === tipoId)?.version;
		const nuevo: Node<DatosNodoTipo> = { id, type: NODO_TIPO, position: libre(posicion), data: { tipoId, campos: [], ...(version === undefined ? {} : { version }) } };
		ponerNodo(nuevo, soltado);
	}

	/** Un operador es una regla nueva cada vez: se puede poner las veces que haga falta. El número no se reutiliza al quitar. */
	let operadoresPuestos = 0;
	function agregarOperador(clave: string, posicion: Posicion, soltado = false) {
		const operador = operadorDe(clave);
		if (!operador) return;
		operadoresPuestos += 1;
		const nuevo: Node<DatosNodoOperador> = {
			id: `operador-${operadoresPuestos}`,
			type: NODO_OPERADOR,
			position: libre(posicion),
			data: { operador: operador.clave as ClaveOperador, a: '', b: '', ...(usaTerceraEntrada(operador.clave) ? { c: '' } : {}) }
		};
		ponerNodo(nuevo, soltado);
	}

	/** Un valor fijo también se puede poner las veces que haga falta, y su número tampoco se reutiliza. */
	let constantesPuestas = 0;
	function agregarConstante(posicion: Posicion, soltado = false) {
		constantesPuestas += 1;
		const nuevo: Node<DatosNodoConstante> = {
			id: `constante-${constantesPuestas}`,
			type: NODO_CONSTANTE,
			position: libre(posicion),
			data: { familia: 'texto', valor: '' }
		};
		ponerNodo(nuevo, soltado);
	}

	/** Una consulta a una API se puede poner las veces que haga falta, y su número tampoco se reutiliza. */
	let consultasPuestas = 0;
	function agregarConsulta(posicion: Posicion, soltado = false) {
		consultasPuestas += 1;
		const nuevo: Node<DatosNodoConsulta> = {
			id: `consulta-${consultasPuestas}`,
			type: NODO_CONSULTA,
			position: libre(posicion, TAMANO_DE_CONSULTA),
			data: { conectorId: '', conector: '', operacionId: '', operacion: '', parametros: [], campo: '', familia: 'texto' }
		};
		ponerNodo(nuevo, soltado, TAMANO_DE_CONSULTA);
	}

	/** Un valor final se puede poner las veces que haga falta (cada uno es un dato de la lista de la corrida) y su número no se reutiliza. */
	let valoresFinalesPuestos = 0;
	function agregarValorFinal(posicion: Posicion, soltado = false) {
		valoresFinalesPuestos += 1;
		const nuevo: Node<DatosNodoValorFinal> = {
			id: `valor-final-${valoresFinalesPuestos}`,
			type: NODO_VALOR_FINAL,
			position: libre(posicion),
			data: { nombre: '', a: '' }
		};
		ponerNodo(nuevo, soltado);
	}

	/** El resultado es UNO por proceso: si ya está, no se duplica, se enfoca (como un tipo documental). */
	function agregarResultado(posicion: Posicion, soltado = false) {
		if (nodes.some((n) => n.type === NODO_RESULTADO)) {
			const existente = nodes.find((n) => n.type === NODO_RESULTADO);
			if (existente) fitView({ nodes: [{ id: existente.id }], duration: 300, maxZoom: 1 });
			return;
		}
		const nuevo: Node<DatosNodoResultado> = { id: ID_NODO_RESULTADO, type: NODO_RESULTADO, position: libre(posicion), data: { ...TEXTOS_DEL_RESULTADO } };
		ponerNodo(nuevo, soltado);
	}

	/** Un clic en la paleta: el nodo aparece en el centro de lo que se ve, escalonado para que varios no queden encimados. */
	function alCentro(): Posicion | null {
		const caja = zona?.getBoundingClientRect();
		if (!caja) return null;
		const escalon = (nodes.length % 6) * 28;
		return screenToFlowPosition({ x: caja.left + caja.width / 2 - 144 + escalon, y: caja.top + 56 + escalon });
	}
	function agregarAlCentro(tipoId: string) {
		const posicion = alCentro();
		if (posicion) agregar(tipoId, posicion);
	}
	function agregarOperadorAlCentro(clave: string) {
		const posicion = alCentro();
		if (posicion) agregarOperador(clave, posicion);
	}
	function agregarConstanteAlCentro() {
		const posicion = alCentro();
		if (posicion) agregarConstante(posicion);
	}
	function agregarConsultaAlCentro() {
		const posicion = alCentro();
		if (posicion) agregarConsulta(posicion);
	}
	function agregarValorFinalAlCentro() {
		const posicion = alCentro();
		if (posicion) agregarValorFinal(posicion);
	}
	function agregarResultadoAlCentro() {
		const posicion = alCentro();
		if (posicion) agregarResultado(posicion);
	}

	function alPasarPorEncima(e: DragEvent) {
		const tipos = e.dataTransfer?.types;
		const cosas = [MIME_TIPO_DOCUMENTAL, MIME_OPERADOR, MIME_CONSTANTE, MIME_CONSULTA, MIME_VALOR_FINAL, MIME_RESULTADO];
		if (!cosas.some((mime) => tipos?.includes(mime))) return;
		e.preventDefault();
		if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
	}

	function alSoltar(e: DragEvent) {
		const posicion = screenToFlowPosition({ x: e.clientX, y: e.clientY });
		const tipoId = e.dataTransfer?.getData(MIME_TIPO_DOCUMENTAL);
		if (tipoId) {
			e.preventDefault();
			agregar(tipoId, posicion, true);
			return;
		}
		const operador = e.dataTransfer?.getData(MIME_OPERADOR);
		if (operador) {
			e.preventDefault();
			agregarOperador(operador, posicion, true);
			return;
		}
		if (e.dataTransfer?.getData(MIME_CONSTANTE)) {
			e.preventDefault();
			agregarConstante(posicion, true);
			return;
		}
		if (e.dataTransfer?.getData(MIME_CONSULTA)) {
			e.preventDefault();
			agregarConsulta(posicion, true);
			return;
		}
		if (e.dataTransfer?.getData(MIME_VALOR_FINAL)) {
			e.preventDefault();
			agregarValorFinal(posicion, true);
			return;
		}
		if (e.dataTransfer?.getData(MIME_RESULTADO)) {
			e.preventDefault();
			agregarResultado(posicion, true);
		}
	}

	// ── Conexiones ───────────────────────────────────────────────────────────

	/** El cable que se está arrastrando de un extremo (si lo hay): mientras se mueve, no cuenta para decidir si el nuevo lugar le cabe. */
	let cableEnMovimiento: Edge | null = null;
	const rechazo = (c: Conexion) => {
		// Un campo de un tipo que no está activo no se conecta a nada (ver «Solo los tipos documentales ACTIVOS»). Los cables que ya traía no se tocan.
		const noActivo = tiposNoActivos.find((t) => t.nodoId === c.source);
		if (noActivo) return `«${noActivo.nombre}» ${ESTADO_EN_PALABRAS[noActivo.estado]}: sus campos no se pueden conectar. Quítalo del proceso o vuelve a activar el tipo.`;
		return motivoDeRechazo(c, nodes, cableEnMovimiento ? edges.filter((e) => e.id !== cableEnMovimiento!.id) : edges, tiposDocumentales);
	};

	/** Cada entrada de un operador recibe UN campo: al conectar otro, el anterior se va. */
	const alConectar: OnConnect = (conexion) => {
		edges = edges.filter(
			(e, i, todas) => todas.findLastIndex((o) => o.target === e.target && o.targetHandle === e.targetHandle) === i
		);
		quitarColumnasDeOtroGrupo(conexion);
	};

	/**
	 * «Alguna fila coincide» (NEX-663): al conectar otro grupo a «Filas», las columnas elegidas que ese grupo no tiene se quitan y se dice, para elegirlas
	 * de nuevo. Dejarlas puestas impediría guardar: el servidor no acepta una columna que el grupo no tiene.
	 */
	function quitarColumnasDeOtroGrupo(conexion: Conexion) {
		const sobran = columnasDeOtroGrupo(conexion, nodes, tiposDocumentales);
		if (sobran.length === 0) return;
		updateNodeData(conexion.target, Object.fromEntries(sobran.map((s) => [s.llave, ''])));
		// «Y también» solo enseña su columna si tiene algo conectado: sin cable no hay dónde elegirla y no se menciona.
		const aLaVista = sobran.filter((s) => s.entrada === 'b' || edges.some((e) => e.target === conexion.target && e.targetHandle === 'c'));
		if (aLaVista.length === 0) return;
		const cuales = aLaVista.map((s) => `«${s.columna}»`).join(' y ');
		const donde = aLaVista.map((s) => (s.entrada === 'b' ? '«Valor»' : '«Y también»')).join(' y ');
		avisar(
			aLaVista.length === 1
				? `El grupo «${conexion.sourceHandle}» no tiene la columna ${cuales}: elige otra en ${donde}.`
				: `El grupo «${conexion.sourceHandle}» no tiene las columnas ${cuales}: elige otras en ${donde}.`
		);
	}

	const alEmpezarAMoverCable: OnReconnectStart = (_evento, cable) => {
		cableEnMovimiento = cable;
	};

	/** Un cable movido cambia de extremos, así que su id (que lleva los nombres de esos extremos) se rehace: si no, volver a conectar lo de antes repetiría el id. */
	const alRehacerCable: OnBeforeReconnect = (nuevo) => ({
		...nuevo,
		id: `xy-edge__${nuevo.source}${nuevo.sourceHandle ?? ''}-${nuevo.target}${nuevo.targetHandle ?? ''}`
	});

	/** Cada entrada recibe UN campo, también al mover un cable: el que estaba ahí se va y se queda el que se acaba de poner. */
	const alMoverCable: OnReconnect = (_viejo, conexion) => {
		edges = edges.filter((e) => !(e.target === conexion.target && e.targetHandle === conexion.targetHandle && !(e.source === conexion.source && e.sourceHandle === conexion.sourceHandle)));
		quitarColumnasDeOtroGrupo(conexion);
	};

	/** Soltar el extremo en el VACÍO desconecta el cable. Soltarlo sobre un punto que no lo acepta lo deja donde estaba (y `alTerminarConexion` dice por qué). */
	const alSoltarCable: OnReconnectEnd = (_evento, cable, _tipo, estado) => {
		cableEnMovimiento = null;
		if (estado.isValid || estado.toHandle) return;
		edges = edges.filter((e) => e.id !== cable.id);
	};

	let aviso = $state('');
	let relojAviso: ReturnType<typeof setTimeout> | undefined;
	/** Mientras se siembran los tipos del alta, los avisos se SUMAN (si varios tipos de la dirección no sirven, se dicen todos, no solo el último). */
	let sumandoAvisos = false;
	function avisar(texto: string) {
		aviso = sumandoAvisos && aviso && !aviso.includes(texto) ? `${aviso} ${texto}` : texto;
		clearTimeout(relojAviso);
		relojAviso = setTimeout(() => (aviso = ''), 6000);
	}

	/** Si se soltó el cable SOBRE un punto de conexión y no se aceptó, se dice por qué. Soltarlo en el vacío no es un error. */
	const alTerminarConexion: OnConnectEnd = (_evento, estado) => {
		if (estado.isValid || !estado.fromHandle || !estado.toHandle || !estado.fromNode || !estado.toNode) return;
		const desdeSalida = estado.fromHandle.type === 'source';
		const conexion: Conexion = desdeSalida
			? { source: estado.fromNode.id, sourceHandle: estado.fromHandle.id, target: estado.toNode.id, targetHandle: estado.toHandle.id }
			: { source: estado.toNode.id, sourceHandle: estado.toHandle.id, target: estado.fromNode.id, targetHandle: estado.fromHandle.id };
		avisar(rechazo(conexion) ?? 'Esa conexión no se puede hacer.');
	};

	// Cambiar la CLASE de un valor fijo que ya está conectado (de número a texto, por ejemplo) puede dejar su cable donde ya no cabe:
	// se desconecta y se dice por qué, igual que cuando se rechaza un cable nuevo. Solo se tocan los cables del valor fijo QUE CAMBIÓ:
	// si dos lados dejan de ser compatibles entre sí, los dos cables parecen inválidos, y el que está bien no se debe caer. Por eso se
	// recuerda la clase que tenía cada uno. Los cables de un campo no se revisan: dependen de la biblioteca de tipos, que puede estar
	// todavía cargándose, y no se deben quitar por eso.
	const clasesVistas = new Map<string, string>();
	$effect(() => {
		const cambiados = new Set<string>();
		for (const n of nodes) {
			if (n.type !== NODO_CONSTANTE) continue;
			const clase = String((n.data as DatosNodoConstante).familia);
			const antes = clasesVistas.get(n.id);
			if (antes !== undefined && antes !== clase) cambiados.add(n.id);
			clasesVistas.set(n.id, clase);
		}
		if (cambiados.size === 0) return;
		const sobran = edges.filter(
			(e) => cambiados.has(e.source) && motivoDeRechazo(e, nodes, edges.filter((o) => o !== e), tiposDocumentales) !== null
		);
		if (sobran.length === 0) return;
		avisar(
			sobran
				.map((e) => {
					const destino = nodes.find((n) => n.id === e.target);
					const motivo = motivoDeRechazo(e, nodes, edges.filter((o) => o !== e), tiposDocumentales);
					return `Se desconectó «Valor fijo #${numeroDeOperador(e.source)}» de «${nombreDeRegla(e.target, destino?.data as DatosNodoOperador | undefined)}»: ${motivo}`;
				})
				.join(' ')
		);
		edges = edges.filter((e) => !sobran.includes(e));
	});

	// ── El proceso que está en el lienzo ─────────────────────────────────────

	const HUELLA_VACIA = huellaDelDibujo({ nodos: [], aristas: [] });

	/** El que está en el lienzo. Un proceso nuevo ya trae su id, pero NO existe en el servidor hasta el primer guardado. */
	let procesoId = $state(idDeProceso());
	let revision = $state(0);
	let existe = $state(false);
	let nombre = $state('');
	let descripcion = $state('');
	/** Si el proceso está activo (se cambia desde la lista de procesos, no aquí). Aquí solo se CONSERVA: al guardar se manda lo mismo que se
	 *  leyó, porque guardar arma el proceso entero y, sin esto, cada guardado lo dejaría activo otra vez. */
	let activo = $state(true);
	/** Lo guardado está inactivo porque se guardó incompleto (`DatosProceso.inactivoPorIncompleto`): al guardarlo completo vuelve a estar activo. */
	let inactivoPorIncompleto = $state(false);

	const nombreDeTipoDocumental = (tipoId: string) => tiposDocumentales.find((t) => t.id === tipoId)?.nombre ?? 'Tipo documental no disponible';

	/** Lo último que se guardó (o se abrió): con esto se compara para saber si hay cambios. */
	let guardado = $state<FotoDeProceso>({ huella: HUELLA_VACIA, nombre: '' });
	let guardando = $state(false);

	/** Se está leyendo el proceso del servidor (solo cuando la dirección trae el id de uno guardado). */
	let cargandoProceso = $state(untrack(() => procesoDeEntrada !== 'nuevo'));
	/** Qué impide abrirlo: «no existe» (otra persona lo borró, o es de otra organización: no se distingue) o la lectura falló. */
	let noSePudoAbrir = $state<{ titulo: string; mensaje: string } | null>(null);

	const huella = $derived(huellaDelDibujo(serializarDibujo(nodes, edges)));
	const sucio = $derived(hayCambiosSinGuardar(existe, { huella, nombre, hayDibujo: nodes.length > 0 || edges.length > 0 }, guardado));
	const estadoDeProceso = $derived<EstadoDeProceso>(existe ? (sucio ? 'cambios' : 'guardado') : sucio ? 'sin_guardar' : 'nuevo');
	// Para guardar solo se exige el NOMBRE (2026-11-20, Moibe: «quiero poder guardar aún sin tipo documental u otras restricciones que tengamos»). Lo que
	// antes impedía guardar —un tipo documental (NEX-529), que todos estén activos (2026-11-05), el Resultado (2026-11-03)— y lo que impedía ejecutarlo
	// —una regla conectada al Resultado— ahora son los MOTIVOS por los que el proceso queda INACTIVO (`motivosDeInactividad`): se avisa antes de guardar
	// y la lista de procesos los dice junto a «Inactivo». Mientras la biblioteca no está leída no se juzgan los tipos no activos (no se sabe).
	// NEX-613: dos reglas con el mismo nombre propio no se guardan (el nodo lo marca y la barra lo dice).
	const repetidas = $derived(reglasRepetidas(nodes));
	const puedeGuardar = $derived(sucio && faltaParaGuardar({ nombre }) === null && repetidas.size === 0);
	const biblioteca = $derived(estadoBiblioteca.cargada ? tiposDocumentales : null);
	/** NEX-678: qué tipos documentales se verifican al cargar con este proceso; se dice antes de eliminarlo, porque sus documentos dejarían de verificarse. */
	const avisoDeVerificacion = $derived.by(() => {
		const nombres = tiposDocumentales.filter((t) => t.verificacionAlCargar?.procesoId === procesoId).map((t) => `«${t.nombre}»`);
		if (!nombres.length) return '';
		return ` Con él se verifican al cargar los documentos de ${new Intl.ListFormat('es').format(nombres)}: sin él quedarán «Sin verificar» hasta que elijas otro proceso.`;
	});
	const motivos = $derived(motivosDeInactividad({ nodos: nodes, aristas: edges }, biblioteca));
	/** El dibujo tal como está GUARDADO (al abrir y tras cada guardado): de él sale el estado efectivo de lo guardado. */
	let dibujoGuardado = $state<{ nodos: unknown[]; aristas: unknown[] }>({ nodos: [], aristas: [] });
	/** Por qué lo GUARDADO no puede estar activo: con alguno, el proceso está inactivo aunque su `activo` diga otra cosa (2026-11-20). */
	const motivosGuardados = $derived(motivosDeInactividad(dibujoGuardado, biblioteca));
	/** Lo guardado está activo de verdad: marcado activo y completo. Uno que aún no existe nace activo (guardarlo incompleto avisa). */
	const activoEfectivo = $derived(activo && (!existe || motivosGuardados.length === 0));
	/** El nombre que el servidor rechazó por repetido en la organización (409 `ya_existe`): la barra lo dice bajo el campo mientras siga escrito. */
	let nombreOcupado = $state<string | null>(null);
	/** La paleta, para señalarle a la persona dónde está el Resultado cuando «Guardar» lo echa de menos. */
	let paleta = $state<ReturnType<typeof PaletaDeTipos>>();

	/** Pone un proceso del servidor en el lienzo. */
	async function abrir(p: ProcesoGuardado) {
		// `foto` se saca de lo que quedó en el lienzo, no de lo que mandó el servidor: si algo no se pudo abrir (un operador que ya no existe) el
		// proceso no debe aparecer con cambios sin que nadie los haya hecho. Un `tipoExpedienteVirtualId` viejo en `p.datos` no entra a nada.
		const { dibujo, foto } = abrirProceso(p.datos);
		clasesVistas.clear();
		puestasPorElLienzo.clear();
		medidas.clear();
		sinPintar.clear();
		nodes = dibujo.nodes;
		edges = dibujo.edges;
		operadoresPuestos = dibujo.operadoresPuestos;
		constantesPuestas = dibujo.constantesPuestas;
		consultasPuestas = dibujo.consultasPuestas;
		valoresFinalesPuestos = dibujo.valoresFinalesPuestos;
		procesoId = p.id;
		revision = p.revision;
		existe = true;
		nombre = p.datos.nombre;
		descripcion = p.datos.descripcion ?? '';
		activo = procesoActivo(p);
		inactivoPorIncompleto = !activo && p.datos.inactivoPorIncompleto === true;
		dibujoGuardado = { nodos: dibujo.nodes, aristas: dibujo.edges };
		guardado = foto;
		aviso = '';
		await tick();
		fitView({ padding: 0.15, maxZoom: 1, duration: 0 });
	}

	// ── Lo que pregunta antes de perder algo, y lo que avisa ─────────────────

	type Dialogo =
		| null
		| { tipo: 'cambios'; despues: () => void }
		| { tipo: 'borrar' }
		| { tipo: 'conflicto' }
		| { tipo: 'inactivo'; motivos: string[]; despues: (() => void) | null }
		| { tipo: 'quitar'; mensaje: string }
		| { tipo: 'error'; titulo: string; mensaje: string };
	let dialogo = $state<Dialogo>(null);
	const dialogoDeError = $derived(dialogo?.tipo === 'error' ? dialogo : null);
	const dialogoDeQuitar = $derived(dialogo?.tipo === 'quitar' ? dialogo : null);

	/** Quien espera la respuesta del aviso de «quitar»: la librería no borra hasta que esto se resuelva con `true`. */
	let resolverQuitar: ((quitar: boolean) => void) | null = null;
	const contestarQuitar = (quitar: boolean) => {
		const r = resolverQuitar;
		resolverQuitar = null;
		dialogo = null;
		r?.(quitar);
	};

	/**
	 * Antes de quitar nodos del lienzo (la X del nodo, Suprimir o Retroceso) (NEX-543): un tipo documental que ya está en uso —tiene cables— pide
	 * confirmación y dice qué reglas se quedan sin esa entrada. Uno suelto, o cualquier otro nodo, se quita de una vez, como siempre.
	 */
	const alAntesDeQuitar: OnBeforeDelete = async ({ nodes: porQuitar }) => {
		const idsPorQuitar = new Set(porQuitar.map((n) => n.id));
		// Un cable hacia otro nodo que también se va no es una pérdida que haya que avisar.
		const cablesQueQuedan = edges.filter((e) => !idsPorQuitar.has(e.target));
		const enUso = porQuitar
			.filter((n) => n.type === NODO_TIPO)
			.map((n) => ({ nombre: nombreDeTipoDocumental((n.data as DatosNodoTipo).tipoId), usos: usosDeNodo(n.id, nodes, cablesQueQuedan) }))
			.filter((x) => x.usos.length > 0);
		if (enUso.length === 0) return true;
		const usosEnTexto = (usos: { destino: string; entrada: string | null }[]) =>
			usos.map((u) => (u.entrada ? `${u.destino} (${u.entrada})` : u.destino)).join(', ');
		const mensaje =
			enUso.length === 1
				? `Vas a quitar «${enUso[0].nombre}», que está conectado a ${usosEnTexto(enUso[0].usos)}. Se borrarán esas conexiones y esas reglas se quedarán sin esa entrada.`
				: `Vas a quitar ${enUso.map((x) => `«${x.nombre}» (conectado a ${usosEnTexto(x.usos)})`).join(' y ')}. Se borrarán esas conexiones y esas reglas se quedarán sin esas entradas.`;
		return new Promise<boolean>((resolver) => {
			resolverQuitar?.(false);
			resolverQuitar = resolver;
			dialogo = { tipo: 'quitar', mensaje };
		});
	};

	/** La dirección ya dice el id del proceso (después de su primer guardado), no `nuevo`. */
	let direccionAlDia = false;

	/**
	 * Guardar un proceso ACTIVO (o uno nuevo, que nace activo) al que le falta algo lo deja inactivo: antes se pregunta (2026-11-20, Moibe: «se le
	 * advertirá al usuario que ya no estará Activo ese proceso»). Uno que ya estaba inactivo se guarda sin preguntar: no cambia de estado.
	 */
	const avisarAntesDeGuardar = () => motivos.length > 0 && activoEfectivo;

	async function guardar(confirmado = false) {
		if (!puedeGuardar || guardando) return;
		if (!confirmado && avisarAntesDeGuardar()) {
			dialogo = { tipo: 'inactivo', motivos: motivos.map(textoDeMotivo), despues: null };
			return;
		}
		guardando = true;
		const limpio = nombre.trim();
		const dibujo = serializarDibujo(nodes, edges);
		const faltan = motivos.map(textoDeMotivo);
		// Incompleto: queda inactivo (y, si estaba activo, con la marca de que fue por eso). Completo: si estaba inactivo por incompleto, vuelve a estar
		// activo; uno desactivado desde la lista se queda como está.
		const quedaActivo = faltan.length > 0 ? false : inactivoPorIncompleto ? true : activo;
		const quedaPorIncompleto = faltan.length > 0 ? activo || inactivoPorIncompleto : false;
		const r = await guardarProceso(procesoId, existe ? revision : 0, {
			nombre: limpio,
			descripcion,
			activo: quedaActivo,
			...(quedaPorIncompleto ? { inactivoPorIncompleto: true } : {}),
			...dibujo
		});
		guardando = false;
		if (r.ok) {
			const reactivado = !activoEfectivo && quedaActivo;
			revision = r.proceso.revision;
			existe = true;
			nombre = limpio;
			activo = quedaActivo;
			inactivoPorIncompleto = quedaPorIncompleto;
			dibujoGuardado = dibujo;
			// Lo que se guardó es lo que se mandó: si durante el guardado se tocó algo, eso sigue siendo un cambio.
			guardado = { huella: huellaDelDibujo(dibujo), nombre: limpio };
			avisarExito(
				'Proceso guardado',
				faltan.length > 0
					? `«${limpio}» quedó guardado e inactivo. Para activarlo: ${faltan.join('; ')}.`
					: reactivado
						? `«${limpio}» quedó guardado y vuelve a estar activo.`
						: `«${limpio}» quedó guardado.`
			);
			// Un proceso que nació en `/motor-de-reglas/nuevo` ya tiene su dirección: se cambia la barra del navegador SIN navegar (recargar o
			// compartir el enlace abre ESTE proceso, y no un lienzo en blanco).
			if (esNuevo && !direccionAlDia) {
				direccionAlDia = true;
				replaceState(`/motor-de-reglas/${encodeURIComponent(procesoId)}`, {});
			}
		} else if (r.codigo === 'ya_existe') {
			nombreOcupado = limpio;
			document.getElementById('nombre-del-proceso')?.focus();
		} else if (r.conflicto) {
			dialogo = { tipo: 'conflicto' };
		} else if (r.status === 404) {
			// Otra persona lo eliminó mientras se editaba: el dibujo no se pierde, y guardar otra vez lo crea de nuevo.
			existe = false;
			revision = 0;
			dialogo = { tipo: 'error', titulo: 'Este proceso ya no existe', mensaje: 'Otra persona lo eliminó. Tu dibujo sigue aquí: al guardar se crea de nuevo.' };
		} else {
			dialogo = { tipo: 'error', titulo: 'No se pudo guardar el proceso', mensaje: r.mensaje };
		}
	}

	/** El proceso cambió en el servidor mientras se editaba: se carga lo de la otra persona y lo no guardado aquí se pierde. */
	async function cargarLoDeLaOtraPersona() {
		await cargarProcesos();
		const suyo = estadoProcesos.lista.find((x) => x.id === procesoId);
		if (suyo) await abrir(suyo);
	}

	async function eliminar() {
		const quitado = nombre.trim();
		const r = await borrarProceso(procesoId);
		if (r.ok) {
			// Ya no hay proceso al que volver: se regresa a la lista. Los cambios sin guardar de algo que ya no existe no se preguntan.
			salidaConfirmada = true;
			avisarExito('Proceso eliminado', `«${quitado}» se eliminó.`);
			await goto('/motor-de-reglas');
		} else {
			dialogo = { tipo: 'error', titulo: 'No se pudo eliminar el proceso', mensaje: r.mensaje };
		}
	}

	// ── Salir de la página ───────────────────────────────────────────────────

	let salidaConfirmada = false;
	beforeNavigate((navegacion) => {
		// `willUnload` es cerrar la pestaña o ir a otro sitio: de eso se encarga `beforeunload`, el único aviso que el navegador permite.
		if (navegacion.willUnload || salidaConfirmada || !sucio || !navegacion.to) return;
		navegacion.cancel();
		const destino = navegacion.to.url;
		dialogo = {
			tipo: 'cambios',
			despues: () => {
				salidaConfirmada = true;
				void goto(destino);
			}
		};
	});

	/** «Guardar y salir» (2026-11-04, Moibe): guarda y, solo si quedó guardado, sigue a donde iba. Si falla, el error se ve y la persona se queda. */
	async function guardarYSalir() {
		const despues = dialogo?.tipo === 'cambios' ? dialogo.despues : despuesPendiente;
		dialogo = null;
		// Si guardar lo deja inactivo, primero se avisa; la salida espera a que se confirme.
		if (puedeGuardar && avisarAntesDeGuardar()) {
			dialogo = { tipo: 'inactivo', motivos: motivos.map(textoDeMotivo), despues };
			return;
		}
		await guardar(true);
		if (existe && !sucio) despues?.();
	}

	/** Se confirmó guardar aunque quede inactivo: se guarda y, si venía de «Guardar y salir», se sale. */
	async function guardarInactivo() {
		const despues = dialogo?.tipo === 'inactivo' ? dialogo.despues : null;
		dialogo = null;
		await guardar(true);
		if (despues && existe && !sucio) despues();
	}
	/** Copia de a dónde iba, porque el diálogo se limpia al cerrarse antes de que corra `guardarYSalir`. */
	let despuesPendiente: (() => void) | null = null;
	$effect(() => {
		if (dialogo?.tipo === 'cambios') despuesPendiente = dialogo.despues;
	});

	function alCerrarPestana(e: BeforeUnloadEvent) {
		if (!sucio) return;
		e.preventDefault();
		e.returnValue = '';
	}

	function alPulsar(e: KeyboardEvent) {
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
			e.preventDefault();
			void guardar();
		}
	}

	// Un proceso en blanco no necesita nada del servidor. Uno guardado se busca en la lista de la organización: si no está, la dirección
	// apunta a algo que ya no existe (o que es de otra organización, que desde aquí es lo mismo) y se dice, en vez de enseñar un lienzo
	// vacío que parecería el proceso perdido.
	// El alta (2026-11-06): los tipos que eligió la persona antes de llegar, por poner en el lienzo. Esperan a que la biblioteca esté leída: sin ella
	// `agregar` no sabe si un tipo está activo y lo rechazaría. Se vacía al sembrar, así que solo se siembra una vez.
	let tiposPorSembrar = $state<string[]>([]);
	$effect(() => {
		if (tiposPorSembrar.length === 0 || !estadoBiblioteca.cargada) return;
		const tipos = tiposPorSembrar;
		tiposPorSembrar = [];
		untrack(() => void sembrar(tipos));
	});
	/** Un nodo por tipo, en una columna a la izquierda (el lienzo corre cada uno a la derecha de lo que taparía), y la vista ajustada a ellos.
	 *  240 px entre uno y otro: un nodo sin campos mide ~192 y con 190 quedaban pegados y solapados (lo vio la prueba en navegador, 2026-11-06). */
	async function sembrar(tipos: string[]) {
		aviso = '';
		sumandoAvisos = true;
		tipos.forEach((tipoId, i) => agregar(tipoId, { x: 40, y: 40 + i * 240 }));
		sumandoAvisos = false;
		await tick();
		fitView({ padding: 0.15, maxZoom: 1, duration: 0 });
	}

	onMount(() => {
		reiniciarProcesos();
		if (esNuevo) {
			const entradas = entradasDeProcesoNuevo(page.url.searchParams);
			if (entradas.nombre) nombre = entradas.nombre;
			tiposPorSembrar = entradas.tipos;
		}
		if (!esNuevo) {
			void cargarProcesos().then(async () => {
				cargandoProceso = false;
				if (!estadoProcesos.cargada) {
					noSePudoAbrir = { titulo: 'No se pudo abrir el proceso', mensaje: estadoProcesos.error || 'No se pudo leer la lista de procesos.' };
					return;
				}
				const p = estadoProcesos.lista.find((x) => x.id === procesoDeEntrada);
				if (!p) {
					noSePudoAbrir = {
						titulo: 'Este proceso ya no existe',
						mensaje: 'Puede que otra persona lo haya eliminado. Regresa a la lista para ver los procesos de tu organización.'
					};
					return;
				}
				await abrir(p);
			});
		}
		return () => reiniciarProcesos();
	});
</script>

<svelte:window onbeforeunload={alCerrarPestana} onkeydown={alPulsar} />

<BarraDeProceso
	bind:nombre
	estado={estadoDeProceso}
	{guardando}
	{puedeGuardar}
	puedeBorrar={existe}
	inactivo={existe && !activoEfectivo ? { motivos: motivosGuardados.map(textoDeMotivo), porIncompleto: inactivoPorIncompleto } : null}
	{nombreOcupado}
	reglasRepetidas={repetidas.size > 0}
	alGuardar={() => void guardar()}
	alBorrar={() => (dialogo = { tipo: 'borrar' })}
/>

<div
	data-testid="lienzo-reglas"
	class="lienzo relative mt-4 flex h-[calc(100vh-22rem)] min-h-120 overflow-hidden rounded-xl border border-border bg-card"
>
	<PaletaDeTipos
		bind:this={paleta}
		{enLienzo}
		{hayResultado}
		alAgregar={agregarAlCentro}
		alAgregarOperador={agregarOperadorAlCentro}
		alAgregarConstante={agregarConstanteAlCentro}
		alAgregarConsulta={agregarConsultaAlCentro}
		alAgregarValorFinal={agregarValorFinalAlCentro}
		alAgregarResultado={agregarResultadoAlCentro} />

	<!-- Mientras se lee el proceso, o si no se pudo abrir, una cubierta tapa la paleta y el canvas: un lienzo en blanco se leería como un
	     proceso perdido, y soltar nodos encima de lo que está por llegar se perdería al abrirlo. -->
	{#if cargandoProceso}
		<div class="absolute inset-0 z-20 flex items-center justify-center bg-card text-sm text-muted-foreground" data-testid="proceso-cargando" role="status">
			Cargando el proceso…
		</div>
	{:else if noSePudoAbrir}
		<div class="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-card px-6 text-center" data-testid="proceso-no-abre" role="alert">
			<h2 class="text-lg font-semibold text-foreground">{noSePudoAbrir.titulo}</h2>
			<p class="max-w-md text-sm text-muted-foreground">{noSePudoAbrir.mensaje}</p>
			<Button href="/motor-de-reglas" data-testid="volver-a-procesos-desde-error">Volver a los procesos</Button>
		</div>
	{/if}

	<div bind:this={zona} role="presentation" class="relative min-w-0 flex-1" ondragover={alPasarPorEncima} ondrop={alSoltar}>
		<SvelteFlow
			bind:nodes
			bind:edges
			{nodeTypes}
			{edgeTypes}
			defaultEdgeOptions={{ type: 'cable' }}
			colorMode={tema.oscuro ? 'dark' : 'light'}
			deleteKey={['Backspace', 'Delete']}
			minZoom={0.05}
			maxZoom={4}
			onbeforedelete={alAntesDeQuitar}
			isValidConnection={(c) => rechazo(c) === null}
			onconnect={alConectar}
			onconnectend={alTerminarConexion}
			onreconnectstart={alEmpezarAMoverCable}
			onbeforereconnect={alRehacerCable}
			onreconnect={alMoverCable}
			onreconnectend={alSoltarCable}
			proOptions={{ hideAttribution: true }}
		>
			<Background variant={BackgroundVariant.Dots} gap={20} />
			<Controls showLock={false} />
			<!-- El mapa más chico y translúcido (2026-11-03, Moibe: «se encima»): con el tamaño de fábrica tapaba la esquina de lo que hubiera ahí y se leía como otro nodo. -->
			<MiniMap pannable zoomable width={150} height={96} bgColor="color-mix(in oklab, var(--card) 75%, transparent)" class="overflow-hidden rounded-lg border border-border opacity-90" />
			{#if aviso}
				<Panel position="top-center">
					<p
						role="status"
						data-testid="aviso-conexion"
						class="max-w-md rounded-lg border border-destructive/30 bg-card px-3 py-2 text-xs text-destructive shadow-md"
					>
						{aviso}
					</p>
				</Panel>
			{/if}
		</SvelteFlow>

		{#if nodes.length === 0}
			<p
				data-testid="lienzo-vacio"
				class="pointer-events-none absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-muted-foreground"
			>
				El lienzo está vacío. Abre un menú de la izquierda y arrastra aquí los tipos documentales del expediente y los operadores.
			</p>
		{/if}
	</div>
</div>

<ConfirmarAccion
	abierto={dialogo?.tipo === 'cambios'}
	titulo="Hay cambios sin guardar"
	mensaje="Si continúas, se pierden los cambios de «{nombre.trim() || 'este proceso'}» que no guardaste."
	etiquetaConfirmar="Salir sin guardar"
	etiquetaCancelar="Seguir editando"
	accionExtra={{
		etiqueta: 'Guardar y salir',
		deshabilitado: !puedeGuardar,
		titulo: puedeGuardar ? undefined : 'Ponle un nombre al proceso para guardarlo: sigue editando para escribirlo',
		alPulsar: guardarYSalir
	}}
	onConfirmar={() => {
		const despues = dialogo?.tipo === 'cambios' ? dialogo.despues : null;
		dialogo = null;
		despues?.();
	}}
	onCerrar={() => {
		if (dialogo?.tipo === 'cambios') dialogo = null;
	}}
/>

<!-- 2026-11-20: guardar un proceso activo (o nuevo) incompleto lo deja inactivo; se avisa con el porqué, el mismo que dirá la lista de procesos. -->
<ConfirmarAccion
	abierto={dialogo?.tipo === 'inactivo'}
	titulo="El proceso quedará inactivo"
	mensaje="Se guarda, pero no se podrá ejecutar hasta que esté completo. Le falta:"
	variante="neutral"
	etiquetaConfirmar="Guardar como inactivo"
	etiquetaCancelar="Seguir editando"
	onConfirmar={() => void guardarInactivo()}
	onCerrar={() => {
		if (dialogo?.tipo === 'inactivo') dialogo = null;
	}}
>
	<ul class="mt-1 list-disc space-y-1 pl-5 text-sm text-foreground" data-testid="motivos-inactivo">
		{#each dialogo?.tipo === 'inactivo' ? dialogo.motivos : [] as m (m)}
			<li>{m}</li>
		{/each}
	</ul>
</ConfirmarAccion>

<ConfirmarAccion
	abierto={dialogoDeQuitar !== null}
	titulo="Quitar del lienzo"
	mensaje={dialogoDeQuitar?.mensaje ?? ''}
	etiquetaConfirmar="Quitar y desconectar"
	etiquetaCancelar="Cancelar"
	onConfirmar={() => contestarQuitar(true)}
	onCerrar={() => {
		if (dialogo?.tipo === 'quitar') contestarQuitar(false);
	}}
/>

<ConfirmarAccion
	abierto={dialogo?.tipo === 'borrar'}
	titulo="Eliminar el proceso"
	mensaje="«{nombre.trim()}» se eliminará de la organización y no se puede deshacer.{avisoDeVerificacion}"
	etiquetaConfirmar="Eliminar"
	onConfirmar={() => {
		dialogo = null;
		void eliminar();
	}}
	onCerrar={() => {
		if (dialogo?.tipo === 'borrar') dialogo = null;
	}}
/>

<ConfirmarAccion
	abierto={dialogo?.tipo === 'conflicto'}
	titulo="Otra persona guardó este proceso"
	mensaje="Para no pisar su trabajo hay que cargar su versión. Los cambios que hiciste aquí y no guardaste se perderán."
	variante="neutral"
	etiquetaConfirmar="Cargar su versión"
	etiquetaCancelar="Seguir con la mía"
	onConfirmar={() => {
		dialogo = null;
		void cargarLoDeLaOtraPersona();
	}}
	onCerrar={() => {
		if (dialogo?.tipo === 'conflicto') dialogo = null;
	}}
/>

<ConfirmarAccion
	abierto={dialogoDeError !== null}
	titulo={dialogoDeError?.titulo ?? ''}
	mensaje={dialogoDeError?.mensaje ?? ''}
	variante="neutral"
	soloAviso
	etiquetaConfirmar="Entendido"
	onConfirmar={() => (dialogo = null)}
	onCerrar={() => {
		if (dialogo?.tipo === 'error') dialogo = null;
	}}
/>

<style>
	/* El lienzo toma los colores de Biblioratum en vez de los de la librería. */
	.lienzo :global(.svelte-flow) {
		--xy-background-color: var(--card);
		--xy-background-color-default: var(--card);
		--xy-minimap-background-color-default: var(--background);
		--xy-controls-button-background-color-default: var(--card);
		--xy-controls-button-background-color-hover-default: var(--muted);
		--xy-controls-button-color-default: var(--foreground);
		--xy-controls-button-border-color-default: var(--border);
	}
</style>
