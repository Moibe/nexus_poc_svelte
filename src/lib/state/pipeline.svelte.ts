/**
 * Estado del Pipeline documental (el tercer panel del Home).
 *
 * Un documento llega aquí cuando el usuario le da "Iniciar pipeline" en la
 * Bandeja de preparación. El movimiento es INMEDIATO: sale de la bandeja y
 * aparece aquí en cola, aunque la extracción tarde. Así lo muestra Figma
 * (HU001|106: la bandeja queda vacía y todo está del lado derecho) y además es
 * más honesto — el documento ya salió de "preparación", ya no se puede editar
 * ni descartar como si nada hubiera pasado.
 *
 * PROVISIONAL igual que la bandeja: vive solo en memoria del navegador. Cuando
 * exista SQL Server, cada corrida de aquí se convierte en un `extraction_run`
 * con sus `entity_fact`, y este módulo pasa a leer de la base en vez de
 * guardar el resultado en RAM.
 */

import {
	documentosEnBandeja,
	moverDocumentoAlPipeline,
	type DocumentoEnBandeja
} from './bandeja.svelte';
import {
	asegurarClasificadorAlDia,
	cargarBiblioteca,
	CATEGORIA_OTRO,
	estadoBiblioteca,
	normalizarCategoria,
	tiposDocumentales
} from './configuracion.svelte';
import { mensajeDeFallo } from '$lib/documentos/mensajeDeFallo';
import { leerFormato } from '$lib/documentos/formatoDelDocumento';
import { leerMetadatos, type MetadatosDeArchivo } from '$lib/documentos/metadatosDeArchivo';
import { estadoEnUnRenglon, estaRevisado, type DocumentoEnLista, type TonoDeEstado } from '$lib/expedientes/expedientes';
import type { ResultadoIne } from '$lib/types/ine';
import { anotarEstado, type EventoDeEstado, type TonoDeEtiqueta } from './historialEstados';
import { avisarSiTermino } from './avisosWebhook';

export type EstadoPipeline =
	| 'en_cola' // esperando turno; ver NOTA sobre por qué se procesa de a uno
	| 'clasificando'
	| 'clasificado' // se identificó el tipo; se muestra un momento antes de extraer
	| 'procesando'
	| 'procesado' // extracción exitosa
	| 'no_reconocido' // el clasificador SÍ ubicó un tipo, pero su extractor no reconoció el documento
	| 'no_configurado' // el clasificador no encontró ningún tipo documental activo que corresponda
	| 'pendiente_revision' // no_configurado + el usuario eligió seguir sin configurar el tipo
	| 'no_soportado' // formato que Document AI no procesa (DOCX, XLSX)
	| 'fallido'; // error de red, timeout o error del servicio

/** En qué estado está un documento según el servidor (`GET /api/documentos/estados`): con lo mismo que lo dicen «Archivos procesados» y su expediente. */
export type EstadoEnElServidor = Pick<DocumentoEnLista, 'tipoDocumental' | 'verificacion' | 'clasificacion' | 'generico'>;

export type DocumentoEnPipeline = {
	id: string;
	nombre: string;
	extension: string;
	tamanioBytes: number;
	origen: DocumentoEnBandeja['origen'];
	/** Solo lo que llegó por la API: el id de su entrada en el servidor, que es
	 *  el `id` que recibió el cliente al subirlo. Con él se le avisa al servidor
	 *  cómo terminó, para sus webhooks (ver `avisosWebhook.ts`). */
	idEntrada?: string;
	/** El id del documento en el servidor. Lo que llega por la API lo trae desde la bandeja; lo cargado a mano lo recibe al empezar a
	 *  procesarse (`registrarDocumentoManual`), y así no se registra dos veces si se reintenta. Con él, el servidor guarda la clasificación
	 *  y los datos extraídos del documento (migración 0007). */
	documentoId?: string;
	/** Ya se le avisó al servidor cómo terminó: se avisa UNA vez por documento. */
	avisado: boolean;
	agregadoEn: Date;
	hashSha256: string | null;
	archivo: File;
	seleccionado: boolean;

	estado: EstadoPipeline;
	/** Nombre del tipo documental que el clasificador identificó (el visible,
	 *  "INE", no su id). `null` mientras no se ha clasificado, y también cuando
	 *  la categoría fue `otro` — ahí no hay tipo que nombrar. Lo usa
	 *  `etiquetaDe` para que el renglón diga "Clasificado: INE" y luego
	 *  "Procesando INE" en vez de las etiquetas genéricas. */
	tipoDetectado: string | null;
	/** Por qué quedó sin tipo aunque el clasificador sí reconoció uno (2026-12-21): el
	 *  archivo parece una hoja que solo transcribe sus datos (el PDF del «Registro de
	 *  OT» de un pasaporte, por ejemplo), o él mismo dice que es una muestra o una prueba
	 *  (2026-12-27). Lo manda el servidor como `motivo`; se dice en vez de «no
	 *  configurado», que ahí no es lo que pasó. */
	motivoSinTipo?: string | null;
	/** Lo que el archivo dice de sí mismo: cuándo se creó, cuándo se modificó y con qué programa (NEX-681). Lo manda el servidor al clasificarlo, así que
	 *  también lo tiene un documento que quedó sin tipo. `null`: no se pudieron leer; `undefined`: aún no se clasifica, o es un servidor anterior. */
	metadatosArchivo?: MetadatosDeArchivo | null;
	/** Venía marcado como duplicado en la bandeja y aun así se mandó a procesar.
	 *  Figma lo etiqueta "Duplicado procesado de forma explícita". */
	eraDuplicado: boolean;
	/** Quién lo mandó a procesar: el nombre de la sesión en ese momento, el mismo de la barra de arriba. Se guarda aquí, y no se lee de la sesión al
	 *  enseñarlo, para que siga diciendo a la persona correcta aunque después entre otra. `null` si no se sabe: entonces el renglón no sale. */
	procesadoPor: string | null;
	enviadoEn: Date;
	terminadoEn: Date | null;
	resultado: ResultadoIne | null;
	/** Su estado según el servidor. Se pide al terminar de leerlo, antes de decir nada en pantalla, y otra vez al volver aquí, porque alguien pudo
	 *  revisarlo en otra pantalla. Sin él, una factura con campos por revisar decía «Listo» aquí y «En duda» en «Archivos procesados» (QA, 2026-12-28).
	 *  `undefined`: aún no se pide, no se pudo leer o el servidor es anterior. */
	enElServidor?: EstadoEnElServidor;
	error: string | null;
	/** Toda su historia de estados, incluida la que trae de la bandeja. Se anota
	 *  al momento del cambio; ver `historialEstados.ts`. */
	historial: EventoDeEstado[];
};

/**
 * Lo que Document AI acepta, por extensión de la bandeja.
 *
 * DOCX y XLSX NO están porque Document AI no los procesa — y desde el
 * 2026-09-06 la Bandeja ya ni los admite (`EXTENSIONES_PERMITIDAS` en
 * `bandeja.svelte.ts`), así que este caso hoy es defensivo, no el camino
 * esperado. Se deja el guardia igual: si algún día se vuelve a admitir un
 * formato que Document AI no procesa, se marca `no_soportado` sin gastar la
 * llamada — que además cuesta dinero — en vez de mandarlo y recibir un error
 * del proveedor.
 */
const MIME_POR_EXTENSION: Record<string, string> = {
	PDF: 'application/pdf',
	JPG: 'image/jpeg',
	JPEG: 'image/jpeg',
	PNG: 'image/png',
	TIFF: 'image/tiff'
};

export const documentosEnPipeline = $state<DocumentoEnPipeline[]>([]);

/**
 * Hay un worker drenando la cola ahora mismo.
 *
 * Lo que este candado impide es que corran DOS workers a la vez — o sea,
 * llamadas simultáneas a Document AI, que cuestan dinero y provocan 429. Lo
 * que NO impide, desde el 2026-09-08, es seguir ENCOLANDO: hasta esa fecha
 * era un "candado de lote" que además deshabilitaba "Iniciar pipeline"
 * mientras el lote corría, así que había que esperar a que terminara todo para
 * poder mandar un documento más. A pedido explícito, ahora los que se agregan
 * se suman a la cola y el mismo worker los recoge cuando llega a ellos.
 *
 * Vive en el MÓDULO y no en el componente de la barra flotante a propósito:
 * esa barra se desmonta en cuanto la selección queda vacía —justo lo que pasa
 * al mover los documentos al pipeline— así que un `let` local se perdería al
 * instante.
 */
let drenandoCola = false;

/** Solo lo que se puede mandar: un archivo que sigue subiendo no tiene bytes
 *  confirmados, y uno protegido o corrupto no se va a poder abrir del otro
 *  lado. Un duplicado SÍ se puede mandar a propósito — es una decisión del
 *  usuario, y así lo contempla el diseño. */
/**
 * Cambia el estado Y lo anota en su historia. Es una sola función para que no
 * se pueda mover un documento sin dejar rastro: los estados del pipeline se
 * asignan en quince lugares distintos.
 *
 * La etiqueta se toma DESPUÉS de cambiar el estado y con `etiquetaDe`, que es
 * la misma que ve la persona en el renglón — incluido el tipo detectado
 * ("Procesando INE").
 */
function pasarA(doc: DocumentoEnPipeline, estado: EstadoPipeline): void {
	doc.estado = estado;
	const dicho = etiquetaDe(doc);
	anotarEstado(doc.historial, {
		estado,
		etiqueta: dicho.texto,
		fase: 'pipeline',
		tono: dicho.tono
	});
	// Si con esto el pipeline terminó con un documento que llegó por la API, se
	// le avisa al servidor para los webhooks del cliente. Aquí y no en cada uno
	// de los quince lugares, por la misma razón que el historial.
	avisarSiTermino(doc);
}

export function sePuedeProcesar(doc: DocumentoEnBandeja): boolean {
	// `archivo` siempre existe para 'listo'/'duplicado' (solo se llega ahí
	// después de leerlo), pero lo que llega por la API nace sin él hasta que
	// se baja del almacén: se exige explícito para que nunca entre uno vacío.
	return (doc.estado === 'listo' || doc.estado === 'duplicado') && doc.archivo !== null;
}

/**
 * Encola los documentos seleccionados en la Bandeja y se asegura de que haya
 * un worker procesándolos.
 *
 * NOTA sobre el orden: los documentos se procesan de UNO EN UNO, no en
 * paralelo. Cada llamada a Document AI se cobra y tiene límite de tasa; si
 * alguien selecciona veinte archivos, veinte llamadas simultáneas son un pico
 * de costo y un 429 casi seguro. La cola se ve en la UI (`en_cola`) para que la
 * espera sea explícita en vez de parecer que la app se colgó.
 *
 * Se puede llamar CON UN LOTE YA CORRIENDO: los nuevos se agregan al final de
 * la cola y el worker que ya está trabajando los recoge. Es la diferencia con
 * la versión anterior, que rechazaba la llamada entera mientras hubiera algo
 * en curso.
 *
 * `procesadoPor` es el nombre de quien está en la sesión: lo dicen «Detalle» y los informes en PDF.
 */
export async function iniciarPipeline(procesadoPor: string | null) {
	const elegibles = documentosEnBandeja.filter((d) => d.seleccionado && sePuedeProcesar(d));
	if (elegibles.length === 0) return;

	// Se mueven TODOS primero y después se procesan: si se hiciera de a uno, la
	// bandeja se iría vaciando poco a poco y el usuario vería saltar las filas
	// mientras las mira.
	for (const doc of elegibles) {
		if (!doc.archivo) continue; // sePuedeProcesar ya lo descartó; esto es para el tipo
		const entrada: DocumentoEnPipeline = {
			id: doc.id,
			nombre: doc.nombre,
			extension: doc.extension,
			tamanioBytes: doc.tamanioBytes,
			origen: doc.origen,
			idEntrada: doc.idEntrada,
			documentoId: doc.documentoId,
			avisado: false,
			agregadoEn: doc.agregadoEn,
			hashSha256: doc.hashSha256,
			archivo: doc.archivo,
			seleccionado: false,
			estado: 'en_cola',
			tipoDetectado: null,
			eraDuplicado: doc.estado === 'duplicado',
			procesadoPor,
			enviadoEn: new Date(),
			terminadoEn: null,
			resultado: null,
			error: null,
			// La historia VIENE de la bandeja: el documento es el mismo y su vida
			// empezó allá. Se copia el arreglo para que las dos listas no queden
			// compartiendo el mismo objeto.
			historial: [...doc.historial]
		};
		anotarEstado(entrada.historial, {
			estado: 'en_cola',
			etiqueta: 'En cola del pipeline',
			fase: 'pipeline',
			tono: 'proceso'
		});
		documentosEnPipeline.push(entrada);
		moverDocumentoAlPipeline(doc.id);
	}

	// Lo cargado a mano se registra AHORA, al entrar al pipeline, y no hasta que le toque turno: así queda en «Archivos procesados»
	// aunque la preparación del lote (leer los tipos, revisar el clasificador) falle o el procesamiento termine mal. Lo que llega por la
	// API no pasa por aquí: ya nació como documento en el servidor. Las subidas son chicas y van en paralelo.
	await Promise.all(
		elegibles
			.filter((d) => d.origen === 'Manual')
			.map(async (d) => {
				const registro = await asegurarRegistro(d.id);
				const vivo = documentosEnPipeline.find((x) => x.id === d.id);
				if (!vivo || registro.ok || vivo.estado !== 'en_cola') return;
				pasarA(vivo, 'fallido');
				vivo.terminadoEn = new Date();
				vivo.error = `No se pudo guardar el documento: ${registro.mensaje}`;
			})
	);

	await drenarCola();
}

/**
 * Procesa la cola de a uno hasta vaciarla, y se apaga.
 *
 * Toma el SIGUIENTE `en_cola` en cada vuelta en vez de recorrer una lista
 * capturada al arrancar: así, lo que se agregue mientras corre entra en la
 * misma pasada y no necesita que nadie levante un worker nuevo.
 *
 * Sobre la carrera que uno esperaría —encolar justo cuando el worker está por
 * apagarse y que nadie recoja lo nuevo—: no puede pasar. Entre la última
 * búsqueda que sale vacía y el `finally` que apaga el candado no hay ningún
 * `await`, así que ningún otro código se intercala ahí. Si alguien encola
 * mientras el worker está esperando una llamada, el candado está puesto y la
 * siguiente búsqueda lo encuentra; si encola después de apagarse, arranca un
 * worker nuevo.
 */
async function drenarCola() {
	if (drenandoCola) return; // ya hay quien va a tomar lo que se acaba de encolar
	drenandoCola = true;
	try {
		// La biblioteca de tipos documentales vive en el servidor (por organización): sin haberla leído, TODO documento caería
		// en «Tipo documental no configurado» aunque haya tipos activos. Normalmente ya está cargada (el layout la pide al
		// entrar); esto cubre la carrera de quien sube un documento antes de que llegue.
		await cargarBiblioteca();
		if (!estadoBiblioteca.cargada) {
			// No se pudo leer. Los documentos en cola fallan con el motivo —no se mandan a «no configurado», que diría que no
			// hay tipo cuando lo que pasa es que no se pudo preguntar— y se reintentan como cualquier otro fallido.
			for (const d of documentosEnPipeline.filter((x) => x.estado === 'en_cola')) {
				pasarA(d, 'fallido');
				d.terminadoEn = new Date();
				d.error = 'No se pudieron cargar los tipos documentales de tu organización. Revisa la conexión y reintenta.';
			}
			return;
		}

		// Antes de clasificar nada: comprobar que el clasificador de Google
		// sigue conociendo los mismos tipos que la Biblioteca. Es el momento
		// exacto en que un desfase duele —clasificar contra un catálogo viejo
		// manda documentos buenos a "Tipo documental no configurado"— y se
		// hace UNA vez por sesión, no por documento. Ver
		// `asegurarClasificadorAlDia` para el fallo real que lo motivó.
		await asegurarClasificadorAlDia();

		let siguiente = documentosEnPipeline.find((d) => d.estado === 'en_cola');
		while (siguiente) {
			const id = siguiente.id;
			try {
				await procesarUno(id);
			} catch (err) {
				// `procesarUno` ya atrapa lo suyo, así que esto es la red de
				// abajo — pero es una red OBLIGATORIA: si algo tronara antes de
				// que el documento saliera de `en_cola`, la búsqueda de la
				// siguiente vuelta devolvería el MISMO documento y la cola giraría
				// para siempre. Marcarlo como fallido es lo que garantiza que la
				// cola siempre avance.
				const vivo = documentosEnPipeline.find((d) => d.id === id);
				if (vivo && vivo.estado === 'en_cola') {
					pasarA(vivo, 'fallido');
					vivo.terminadoEn = new Date();
					vivo.error = err instanceof Error ? err.message : 'Error inesperado al procesar.';
				}
			}
			siguiente = documentosEnPipeline.find((d) => d.estado === 'en_cola');
		}
	} finally {
		drenandoCola = false;
	}
}


async function procesarUno(id: string) {
	const doc = documentosEnPipeline.find((d) => d.id === id);
	if (!doc) return; // lo quitaron mientras esperaba turno

	const mime = MIME_POR_EXTENSION[doc.extension];
	if (!mime) {
		pasarA(doc, 'no_soportado');
		doc.terminadoEn = new Date();
		doc.error = `Biblioratum no procesa archivos ${doc.extension}. Se aceptan PDF, JPG, JPEG y TIFF.`;
		return;
	}

	// Se reconstruye el File con el MIME correcto en vez de mandar el original:
	// el navegador deja `File.type` vacío para extensiones que no conoce (pasa
	// seguido con .tiff), y el back valida justamente ese header. Sin esto, un
	// TIFF válido se rechazaría con "formato no soportado" sin motivo real.
	const archivo = new File([doc.archivo], doc.nombre, { type: mime });

	// Lo cargado a mano ya se registró al entrar al pipeline (`iniciarPipeline`); esto cubre el REINTENTO de uno que no se pudo
	// registrar entonces. Si sigue sin poderse, se queda en `fallido` con el motivo: lo contrario sería procesarlo sin dejar rastro.
	if (doc.origen === 'Manual' && !doc.documentoId) {
		const registro = await asegurarRegistro(id);
		const vivo = documentosEnPipeline.find((d) => d.id === id);
		if (!vivo) return; // lo quitaron mientras se registraba
		if (!registro.ok) {
			pasarA(vivo, 'fallido');
			vivo.terminadoEn = new Date();
			vivo.error = `No se pudo guardar el documento: ${registro.mensaje}`;
			return;
		}
	}

	pasarA(doc, 'clasificando');
	const categoria = await clasificar(id, archivo);
	if (categoria === null) return; // clasificar() ya dejó el documento en 'fallido'

	const vivo = documentosEnPipeline.find((d) => d.id === id);
	if (!vivo) return; // lo quitaron mientras se clasificaba

	// El clasificador nombra cada categoría con el ID del tipo documental (ver
	// `esquema_clasificador_desde_tipos`), así que mapear de vuelta es buscar
	// ese id entre los tipos ACTIVOS de la Biblioteca. Antes esto era una
	// comparación contra un `procesadorId` fijo, con un comentario que afirmaba
	// que las categorías se nombraban por procesador — era falso, y quedó al
	// descubierto el 2026-09-07: en cuanto el front empezó a sincronizar el
	// clasificador de verdad, ninguna categoría empató y TODO caía en el error
	// "el front todavía no sabe a qué extractor mandarla".
	// Estar activo alcanza para IDENTIFICARLO; para procesarlo además hace falta
	// su procesador (el corte va más abajo, después de anotar `tipoDetectado`,
	// para poder nombrar el tipo en el aviso en vez de mandarlo al cajón de los
	// desconocidos). Del 2026-09-14 al 2026-11-06 también había que estar
	// calibrado; la calibración se quitó.
	const tipo =
		categoria === CATEGORIA_OTRO
			? undefined
			: tiposDocumentales.find(
					(t) => t.estado === 'activo' && normalizarCategoria(t.id) === categoria
				);

	if (categoria === CATEGORIA_OTRO || !tipo) {
		// Ningún tipo documental activo corresponde: no hay extractor al que
		// mandarlo, así que aquí termina — mandarlo de todos modos a /ia/ine
		// sería repetir el bug original (todo se procesaba como INE sin
		// importar qué fuera). Desde aquí el renglón ofrece las dos salidas
		// reales: "Continuar sin configuración" (revisión humana) o
		// "Configurar" (darlo de alta como tipo nuevo).
		//
		// El `!tipo` cae en el MISMO desenlace a propósito, aunque signifique
		// algo distinto (el clasificador nombró una categoría que ya no existe
		// en la Biblioteca — un tipo archivado o borrado cuya sincronización
		// no alcanzó a correr): para quien está viendo la pantalla el
		// resultado es idéntico —no hay tipo configurado que aplique— y
		// ofrecerle las mismas dos salidas es más útil que un error técnico.
		pasarA(vivo, 'no_configurado');
		vivo.terminadoEn = new Date();
		return;
	}

	// El tipo YA se identificó: se anota y se muestra un momento ("Clasificado:
	// INE") para que se alcance a leer, antes de seguir. `tipoDetectado` se
	// queda pegado al documento a partir de aquí, así que el paso siguiente
	// dice "Procesando INE" en vez de solo "Procesando" — ver `etiquetaDe`.
	vivo.tipoDetectado = tipo.nombre;
	pasarA(vivo, 'clasificado');
	await esperar(PAUSA_CLASIFICADO_MS);

	// Se vuelve a buscar tras la espera: en ese segundo el documento pudo
	// haberse quitado del pipeline. Mismo patrón que en el resto del módulo.
	const sigueVivo = documentosEnPipeline.find((d) => d.id === id);
	if (!sigueVivo) return;

	if (!tipo.procesadorId) {
		// Tipo activo sin procesador guardado: no debería pasar (activar lo
		// escribe antes de marcar el estado), pero si pasa no hay con qué
		// extraer. Va a revisión humana y no a 'fallido' porque el documento SÍ
		// se entendió — lo que falta es la configuración del tipo, y eso no se
		// arregla reintentando.
		pasarA(sigueVivo, 'pendiente_revision');
		sigueVivo.terminadoEn = new Date();
		sigueVivo.error = `Se identificó como "${tipo.nombre}", pero ese tipo documental no tiene un procesador de extracción asociado. Vuelve a activarlo desde el Módulo de configuración.`;
		return;
	}

	// (Del 2026-09-14 al 2026-11-06 aquí había un segundo corte: el tipo, además de activo y con procesador, tenía que estar «calibrado»
	// (`calibradoEn`), y si no el documento iba a `pendiente_revision` diciendo "todavía no se ha calibrado". Moibe quitó la calibración
	// («ya no se requiere para activarlos»): un tipo activo con procesador extrae.)

	// SIN excepciones por tipo: cada documento se extrae con el Custom
	// Extractor que "Activar" le creó a SU tipo documental. Hubo por unas horas
	// una tabla `EXTRACTORES_DEDICADOS` que mandaba el tipo llamado "INE" al
	// endpoint `/ia/ine` (el procesador INE LEGADO del `.env`, con más campos
	// ya afinados); se quitó a pedido explícito — "no quiero que el procesador
	// de INE sea mi genérico que ya tenía ahí, quiero que sea el que
	// genuinamente le toca al procesador que construí". El costo asumido es
	// justo ese: se extraen los campos que el tipo tenga configurados en el
	// wizard, ni uno más, y las dos limpiezas propias de una credencial (el
	// punto de `estado`, partir `fecha_registro`) dejan de aplicarse porque
	// viven del lado de `/ia/ine`.
	pasarA(sigueVivo, 'procesando');
	await extraerConProcesador(id, archivo, tipo.procesadorId, tipo.procesadorVersion, tipo.id);
}

/**
 * Cuánto se queda "Clasificado: X" en pantalla antes de pasar a extraer
 * (2026-09-07, a pedido explícito: "si identifico al documento que se alcance
 * a leer 'Clasificado: INE'").
 *
 * Es una espera DELIBERADA, no un artefacto: sin ella el paso existe pero
 * dura lo que tarda un `await` en resolverse —milisegundos— y nadie alcanza a
 * verlo, así que el usuario no tendría forma de saber como qué se identificó
 * su documento hasta el final. El costo es real y hay que tenerlo presente:
 * los documentos se procesan de a uno (ver la NOTA de `iniciarPipeline`), así
 * que esto suma ~1s por documento a un lote.
 *
 * Solo se paga cuando SÍ se identificó un tipo: la categoría `otro` no pasa
 * por aquí, va directo a `no_configurado`, que ya trae su propio mensaje.
 */
const PAUSA_CLASIFICADO_MS = 1000;

function esperar(ms: number): Promise<void> {
	return new Promise((listo) => setTimeout(listo, ms));
}

type Registro = { ok: true; documentoId: string } | { ok: false; mensaje: string };

/** Los registros que van en vuelo, por documento: así el que se hace al entrar al pipeline y el que haría `procesarUno` si le toca
 *  turno mientras tanto son UNO solo, y un documento no nace dos veces. */
const registrosEnCurso = new Map<string, Promise<Registro>>();

/**
 * Se asegura de que un documento cargado a mano esté registrado en el servidor, y deja su `documentoId` en el documento.
 * Si ya lo tiene, no vuelve a registrarlo; si ya hay un registro en vuelo, espera ese. El archivo lleva el MIME que le toca por su
 * extensión (el navegador deja `File.type` vacío con algunas, como .tiff, y el servidor valida justo ese tipo).
 */
function asegurarRegistro(id: string): Promise<Registro> {
	const doc = documentosEnPipeline.find((d) => d.id === id);
	if (!doc) return Promise.resolve({ ok: false, mensaje: 'El documento ya no está en el pipeline.' });
	if (doc.documentoId) return Promise.resolve({ ok: true, documentoId: doc.documentoId });
	const enCurso = registrosEnCurso.get(id);
	if (enCurso) return enCurso;
	const mime = MIME_POR_EXTENSION[doc.extension];
	if (!mime) return Promise.resolve({ ok: false, mensaje: `Biblioratum no procesa archivos ${doc.extension}.` });
	const promesa = registrarDocumentoManual(new File([doc.archivo], doc.nombre, { type: mime }))
		.then((r) => {
			const vivo = documentosEnPipeline.find((d) => d.id === id);
			if (vivo && r.ok) vivo.documentoId = r.documentoId;
			return r;
		})
		.finally(() => registrosEnCurso.delete(id));
	registrosEnCurso.set(id, promesa);
	return promesa;
}

/** Registra en el servidor el documento de una carga manual (`/api/documentos`, que lo anota con `canal: MANUAL`). No lanza: devuelve
 *  el id que le dio el servidor o el motivo. */
async function registrarDocumentoManual(archivo: File): Promise<Registro> {
	const cuerpo = new FormData();
	cuerpo.append('archivo', archivo, archivo.name);
	try {
		const respuesta = await fetch('/api/documentos', { method: 'POST', body: cuerpo });
		const datos: unknown = await respuesta.json().catch(() => null);
		const id = (datos as { id?: unknown } | null)?.id;
		if (!respuesta.ok || typeof id !== 'string' || id === '') {
			return { ok: false, mensaje: mensajeDeFallo(datos, respuesta.status, 'al guardar el documento') };
		}
		return { ok: true, documentoId: id };
	} catch (err) {
		return { ok: false, mensaje: err instanceof Error ? err.message : 'Error desconocido al guardar el documento.' };
	}
}

/** Llama a `/api/pipeline/clasificar`. Devuelve la categoría ganadora
 *  ("otro" incluido), o `null` si algo falló — en ese caso ya dejó al
 *  documento en 'fallido' con su mensaje, igual que hacía `procesarUno` antes
 *  de separar este paso. */
async function clasificar(id: string, archivo: File): Promise<string | null> {
	const cuerpo = new FormData();
	cuerpo.append('archivo', archivo);
	// Con el documento, el servidor guarda la clasificación (qué tipo documental es). Sin él clasifica igual, pero sin dejar rastro.
	const documentoId = documentosEnPipeline.find((d) => d.id === id)?.documentoId;
	if (documentoId) cuerpo.append('documento', documentoId);

	try {
		const respuesta = await fetch('/api/pipeline/clasificar', { method: 'POST', body: cuerpo });

		let datos: { mensaje?: string; categoria?: string | null; motivo?: string | null; metadatosArchivo?: unknown } | null = null;
		try {
			datos = await respuesta.json();
		} catch {
			datos = null;
		}

		const vivo = documentosEnPipeline.find((d) => d.id === id);
		if (!vivo) return null; // lo quitaron mientras se clasificaba

		if (!respuesta.ok || datos === null) {
			pasarA(vivo, 'fallido');
			vivo.terminadoEn = new Date();
			vivo.error = mensajeDeFallo(datos, respuesta.status, 'al clasificar');
			return null;
		}

		// `categoria: null` es el mismo caso de negocio que "otro" (Document AI
		// respondió sin ninguna entidad) — se contempla en vez de asumir que
		// nunca pasa, pero para quien llama significa exactamente lo mismo.
		vivo.motivoSinTipo = typeof datos.motivo === 'string' && datos.motivo.trim() ? datos.motivo.trim() : null;
		vivo.metadatosArchivo = leerMetadatos(datos.metadatosArchivo);
		return datos.categoria ?? 'otro';
	} catch (err) {
		const vivo = documentosEnPipeline.find((d) => d.id === id);
		if (vivo) {
			pasarA(vivo, 'fallido');
			vivo.terminadoEn = new Date();
			vivo.error = err instanceof Error ? err.message : 'Error desconocido al clasificar.';
		}
		return null;
	}
}

/**
 * Extrae con el Custom Extractor PROPIO de un tipo documental, vía
 * `/api/pipeline/extraer` (2026-09-07). Es el ÚNICO camino de extracción del
 * pipeline: antes el único extractor estaba atado al procesador de INE del
 * `.env` del back, así que un documento se podía clasificar bien y no tener a
 * dónde ir.
 *
 * `quality_alert` en la respuesta significa que el extractor no reconoció
 * ninguno de los campos que su esquema esperaba — ver
 * `procesarRespuestaExtraccion`.
 */
async function extraerConProcesador(
	id: string,
	archivo: File,
	procesador: string,
	version: string,
	tipoId: string
) {
	const cuerpo = new FormData();
	cuerpo.append('archivo', archivo);
	cuerpo.append('procesador', procesador);
	// Con el documento y su tipo, el servidor GUARDA la corrida y sus datos extraídos (uno por campo); reprocesar crea otra corrida.
	const documentoId = documentosEnPipeline.find((d) => d.id === id)?.documentoId;
	if (documentoId) {
		cuerpo.append('documento', documentoId);
		cuerpo.append('tipoDocumental', tipoId);
	}
	// La versión viaja solo si el tipo la tiene guardada. Sin ella Google usa
	// su default, que puede cambiar sin aviso — mismo criterio que
	// DOCAI_VERSION_INE en el back.
	if (version) cuerpo.append('version', version);

	await procesarRespuestaExtraccion(
		id,
		fetch('/api/pipeline/extraer', { method: 'POST', body: cuerpo })
	);
}

/** El manejo de la respuesta de una extracción. Sigue aparte de
 *  `extraerConProcesador` —aunque hoy solo lo llame él— porque separa dos
 *  cosas que cambian por motivos distintos: a quién se le pide la extracción,
 *  y cómo se lee lo que contestó. */
async function procesarRespuestaExtraccion(id: string, promesa: Promise<Response>) {
	try {
		const respuesta = await promesa;

		// Se parsea con red: no todo error llega del BFF con forma {mensaje}. Un
		// 502 de infraestructura o una página de error devuelven HTML, y hacer
		// .json() a ciegas convertía eso en un SyntaxError de parseo que tapaba
		// el error real con un mensaje sobre JSON.
		let datos: { mensaje?: string; _metadata?: { quality_alert?: boolean } } | null = null;
		try {
			datos = await respuesta.json();
		} catch {
			datos = null;
		}

		let vivo = documentosEnPipeline.find((d) => d.id === id);
		if (!vivo) return; // lo quitaron mientras se procesaba

		vivo.terminadoEn = new Date();

		if (!respuesta.ok || datos === null) {
			pasarA(vivo, 'fallido');
			vivo.error = mensajeDeFallo(datos, respuesta.status);
			return;
		}

		vivo.resultado = datos as ResultadoIne;
		// Que se haya leído no quiere decir que esté «Listo»: puede haber quedado «En duda». Se pregunta ANTES de decirlo, para que no diga primero una
		// cosa y luego otra, y para que su historia guarde lo que de verdad pasó. Si no contesta, sigue como siempre.
		if (vivo.documentoId) {
			const estados = await leerEstados([vivo.documentoId]);
			vivo = documentosEnPipeline.find((d) => d.id === id);
			if (!vivo) return; // lo quitaron mientras se preguntaba
			vivo.enElServidor = estados.get(vivo.documentoId ?? '');
		}
		// `quality_alert` no es un error: la API funcionó y su respuesta es que
		// el extractor no reconoció ninguno de los campos que su esquema
		// esperaba. Se distingue de `fallido` para que el usuario sepa que no
		// tiene nada que reintentar. Y es distinto de 'no_configurado': aquí el
		// clasificador SÍ ubicó el tipo documental, pero su extractor, ya
		// viendo el documento con detalle, no encontró nada — un segundo
		// chequeo, más fino, que puede discrepar del primero.
		pasarA(vivo, datos?._metadata?.quality_alert ? 'no_reconocido' : 'procesado');
	} catch (err) {
		const vivo = documentosEnPipeline.find((d) => d.id === id);
		if (!vivo) return;
		pasarA(vivo, 'fallido');
		vivo.terminadoEn = new Date();
		vivo.error = err instanceof Error ? err.message : 'Error desconocido al llamar a la API.';
	}
}

/** Cuántos documentos admite una consulta de estados, el tope del servidor. */
const MAX_ESTADOS = 100;
/** Lo que se espera por esa consulta: es corta, y al terminar un documento la cola la espera para seguir. */
const ESPERA_ESTADOS_MS = 5_000;

/** Le pregunta al servidor en qué estado están unos documentos. Si no contesta, los que falten no vienen: no se afirma nada de ellos. */
async function leerEstados(documentos: string[]): Promise<Map<string, EstadoEnElServidor>> {
	const estados = new Map<string, EstadoEnElServidor>();
	for (let i = 0; i < documentos.length; i += MAX_ESTADOS) {
		const pedidos = new URLSearchParams(documentos.slice(i, i + MAX_ESTADOS).map((id) => ['ids', id]));
		try {
			const respuesta = await fetch(`/api/documentos/estados?${pedidos}`, { signal: AbortSignal.timeout(ESPERA_ESTADOS_MS) });
			if (!respuesta.ok) continue;
			const cuerpo: { documentos?: (EstadoEnElServidor & { id: string })[] } | null = await respuesta.json();
			for (const { id, ...estado } of cuerpo?.documentos ?? []) estados.set(id, estado);
		} catch {
			// Sin respuesta, la pantalla se queda con lo que ya decía; al volver a ella se pregunta otra vez.
		}
	}
	return estados;
}

let refrescando = false;

/**
 * Vuelve a preguntar por los documentos con los que el pipeline ya terminó: su estado pudo cambiar en otra pantalla (se revisó, se le eligió un tipo…). La
 * llama el panel al aparecer y cuando se vuelve a esta ventana. No se anota en su historia, que es la de lo que pasó aquí.
 */
export async function refrescarEstados(): Promise<void> {
	if (refrescando) return;
	const conocidos = documentosEnPipeline.filter(sePuedeQuitar).flatMap((d) => d.documentoId ?? []);
	if (conocidos.length === 0) return;
	refrescando = true;
	try {
		const estados = await leerEstados([...new Set(conocidos)]);
		for (const d of documentosEnPipeline) {
			const estado = d.documentoId ? estados.get(d.documentoId) : undefined;
			if (estado && sePuedeQuitar(d)) d.enElServidor = estado;
		}
	} finally {
		refrescando = false;
	}
}

/**
 * Lo que dice el servidor, si manda sobre lo que dejó el pipeline: siempre, cuando aquí se leyó. De uno que aquí NO se leyó (sin tipo, falló…) solo cuenta que
 * después se haya leído o aceptado en otra pantalla; mientras no, el renglón dice qué pasó y ofrece sus salidas.
 */
function vigenteEnElServidor(d: DocumentoEnPipeline): EstadoEnElServidor | null {
	const s = d.enElServidor;
	if (!s || !sePuedeQuitar(d)) return null;
	if (d.estado === 'procesado') return s;
	const seLeyo = !!s.verificacion && s.verificacion.estado !== 'no_se_pudo_leer';
	return seLeyo && (estaRevisado(s.verificacion) || s.tipoDocumental?.estado !== 'no_reconocido') ? s : null;
}

/** Aquí no se pudo leer y después se resolvió en otra pantalla: ni sus salidas ni «Reintentar» hacen falta ya. */
export const seResolvioFuera = (d: DocumentoEnPipeline): boolean => d.estado !== 'procesado' && vigenteEnElServidor(d) !== null;

export function alternarSeleccionPipeline(id: string) {
	const doc = documentosEnPipeline.find((d) => d.id === id);
	if (doc) doc.seleccionado = !doc.seleccionado;
}

/**
 * "Continuar sin configuración": el documento se queda en el pipeline pero
 * SIN extraerse, esperando a que una persona decida qué hacer con él.
 *
 * No es un estado de error ni de reintento: la clasificación funcionó
 * perfecto, su respuesta fue "esto no es ninguno de tus tipos", y el usuario
 * decidió no configurar uno ahora. Se distingue de `no_configurado` (que aún
 * ofrece las dos opciones) porque la decisión ya se tomó — por eso las
 * opciones desaparecen al pasar aquí.
 */
export function continuarSinConfiguracion(id: string) {
	const doc = documentosEnPipeline.find((d) => d.id === id);
	if (!doc || doc.estado !== 'no_configurado') return;
	pasarA(doc, 'pendiente_revision');
}

export function quitarDelPipeline(id: string) {
	const indice = documentosEnPipeline.findIndex((d) => d.id === id);
	if (indice !== -1) documentosEnPipeline.splice(indice, 1);
}

/** Terminaron sin resultado útil y vale la pena volver a mandarlos (2026-10-29, Moibe: «si no se pudo procesar se queda muerto
 *  ahí»). Fuera quedan `no_soportado` (Document AI no lee ese formato: reintentar sería pagar por el mismo «no»), `procesado`
 *  (ya tiene resultado) y lo que todavía está en camino. */
const SE_PUEDE_REINTENTAR: readonly EstadoPipeline[] = ['fallido', 'no_configurado', 'pendiente_revision', 'no_reconocido'];
export const sePuedeReintentar = (doc: DocumentoEnPipeline) => SE_PUEDE_REINTENTAR.includes(doc.estado) && !seResolvioFuera(doc);

/** Lo que todavía está en camino no se quita: el worker lo está procesando y lo buscaría después. */
const EN_CAMINO: readonly EstadoPipeline[] = ['en_cola', 'clasificando', 'clasificado', 'procesando'];
export const sePuedeQuitar = (doc: DocumentoEnPipeline) => !EN_CAMINO.includes(doc.estado);

/**
 * «Reintentar pipeline»: los documentos elegidos que terminaron mal vuelven a la cola, con su archivo, y el mismo worker los
 * procesa de nuevo de a uno (clasificar y extraer otra vez: si ya se configuró o activó el tipo, ahora sí entra). Se limpia lo
 * del intento anterior (error, tipo detectado, resultado) y queda en su historia. Lo cargado a mano NO se registra dos veces: ya
 * trae su `documentoId` (ver `asegurarRegistro`).
 */
export async function reintentarPipeline() {
	const elegidos = documentosEnPipeline.filter((d) => d.seleccionado && sePuedeReintentar(d));
	if (elegidos.length === 0) return;
	for (const d of elegidos) {
		d.seleccionado = false;
		d.error = null;
		d.tipoDetectado = null;
		d.resultado = null;
		d.enElServidor = undefined;
		d.terminadoEn = null;
		d.enviadoEn = new Date();
		pasarA(d, 'en_cola');
	}
	await drenarCola();
}

/** «Quitar del pipeline»: saca de esta lista los elegidos que ya terminaron. No borra nada en el servidor: lo que se guardó
 *  como documento sigue en «Archivos procesados». */
export function quitarSeleccionadosDelPipeline(): number {
	const ids = documentosEnPipeline.filter((d) => d.seleccionado && sePuedeQuitar(d)).map((d) => d.id);
	for (const id of ids) quitarDelPipeline(id);
	return ids.length;
}

/** Texto y color de cada estado, en un solo lugar, para que la fila y el modal
 *  de detalle no se contradigan. */
export const ETIQUETA_ESTADO: Record<EstadoPipeline, { texto: string; tono: TonoDeEtiqueta }> = {
	en_cola: { texto: 'En cola', tono: 'proceso' },
	clasificando: { texto: 'Clasificando', tono: 'proceso' },
	// Los textos de estos dos son el CASO SIN TIPO, que en la práctica no se
	// ve: cuando se llega a ellos ya se identificó un tipo documental y
	// `etiquetaDe` los reescribe a "Clasificado: INE" / "Procesando INE".
	// Quedan como respaldo honesto por si alguna vez se llega sin nombre.
	clasificado: { texto: 'Clasificado', tono: 'proceso' },
	procesando: { texto: 'Procesando', tono: 'proceso' },
	procesado: { texto: 'Listo', tono: 'ok' },
	// "como INE" hasta el 2026-09-07, cuando el pipeline dejó de tener un solo
	// extractor: el mismo estado ahora puede venir del extractor de cualquier
	// tipo documental, y nombrar a INE ahí sería mentira en todos los demás.
	no_reconocido: { texto: 'No se reconocieron sus campos', tono: 'error' },
	no_configurado: { texto: 'Tipo documental no configurado', tono: 'error' },
	pendiente_revision: { texto: 'Pendiente de revisión humana', tono: 'error' },
	no_soportado: { texto: 'Formato no procesable', tono: 'error' },
	fallido: { texto: 'Falló el procesamiento', tono: 'error' }
};

const TONO_DEL_ESTADO: Record<TonoDeEstado, TonoDeEtiqueta> = { duda: 'duda', revisado: 'ok', procesado: 'ok', sin_leer: 'error' };

/**
 * La etiqueta de un documento CONCRETO: igual que `ETIQUETA_ESTADO`, salvo
 * que nombra el tipo documental identificado cuando lo hay (2026-09-07, a
 * pedido explícito: "Clasificado: INE ... y así persista en Procesando, que
 * ahora diría Procesando INE").
 *
 * Existe porque `ETIQUETA_ESTADO` es un mapa estático por estado y estos dos
 * textos ya no dependen solo del estado, sino también de QUÉ se encontró. Se
 * dejó el mapa como base —sigue siendo la fuente del tono y de los otros
 * estados— en vez de convertirlo todo en función: así el caso sin tipo sigue
 * teniendo un texto declarado en un solo lugar.
 */
export function etiquetaDe(documento: DocumentoEnPipeline): {
	texto: string;
	tono: TonoDeEtiqueta;
} {
	const base = ETIQUETA_ESTADO[documento.estado];
	// Lo que dice el servidor, con las palabras de «Archivos procesados» (2026-12-28). El estado sigue siendo `procesado`: el pipeline sí terminó, y es lo que
	// se le avisa al cliente. Uno sin nada pendiente dice «Listo», como siempre.
	const vigente = vigenteEnElServidor(documento);
	const dicho = vigente && estadoEnUnRenglon(vigente);
	if (dicho) return dicho.tono === 'procesado' ? ETIQUETA_ESTADO.procesado : { texto: dicho.texto, tono: TONO_DEL_ESTADO[dicho.tono] };
	// NEX-677: aunque no se haya podido preguntar, la extracción misma ya dijo que no tiene la forma de su tipo: no es un «Listo».
	if (documento.estado === 'procesado' && leerFormato(documento.resultado?._metadata?.formato)?.estado === 'distinto') return { texto: 'En duda: formato distinto', tono: 'duda' };
	const tipo = documento.tipoDetectado;
	if (!tipo) return base;
	if (documento.estado === 'clasificado') return { ...base, texto: `Clasificado: ${tipo}` };
	if (documento.estado === 'procesando') return { ...base, texto: `Procesando ${tipo}` };
	return base;
}
