/**
 * Ejecutar un proceso del motor de reglas con DATOS REALES (2026-11-03, Moibe: «adelante, házlo»), sin nada de pantalla ni de red.
 *
 * El lienzo ya sabe correr un proceso con valores de EJEMPLO escritos en cada regla (`evaluar`, en `reglas.ts`); una ejecución es lo mismo pero con
 * lo que dijeron los documentos del EXPEDIENTE. Hasta el 2026-11-05 se ejecutaba sobre un expediente virtual (un subconjunto de sus documentos);
 * Moibe los quitó: ahora el expediente entero entra a la ejecución, y lo que el proceso pone en el lienzo es el delineador de cuáles documentos
 * necesita de él. En vez de escribir otra implementación de qué significa «igual» (texto sin mayúsculas, números
 * con símbolo de moneda, fechas escritas de tres maneras, las tres posibilidades de «Y»…), aquí se reemplazan los valores de ejemplo por los reales y
 * se llama a la MISMA `evaluar`: lo que el lienzo enseña probando y lo que una ejecución decide no pueden discrepar. Es lo que corre el servidor del
 * front (el BFF `/api/ejecuciones`); nexus_back prepara los datos (`GET /ejecuciones/preparar`) y guarda lo que sale (`POST /ejecuciones`).
 *
 * Vive aparte de `reglas.ts` para no engordarlo, y por la misma razón que él NO importa nada que necesite el navegador o SvelteKit: se prueba sola con
 * `verificar-ejecutar.mjs`.
 *
 * ## Qué hace
 *
 *  1. Si el expediente trae DOS O MÁS documentos de un tipo que el proceso usa (`duplicados`), NO corre: no se sabe cuál es «el INE» (Moibe). Quien
 *     calcula `duplicados` es nexus_back y solo cuenta los tipos que el proceso usa: un tipo que el proceso NO usa puede repetirse sin estorbar.
 *  2. Reemplaza el ejemplo de cada entrada que viene de un campo por su valor real: un campo suelto es su valor; uno «1 a N» o la columna de un grupo que
 *     se repite, sus elementos (un renglón cada uno); las filas de un grupo, un renglón por fila; el punto «Documento» de un tipo es «sí» si el
 *     expediente lo trae. Un campo que el documento no trae (o un tipo sin documento) deja el ejemplo vacío: la regla dirá «sin valores».
 *  3. Evalúa. El Resultado dice con qué palabra termina: la de «se cumple», la de «no se cumple» o la de «faltan datos» (la corrida queda INCOMPLETA).
 *  4. Arma lo que se guarda: la palabra, la lista de valores finales (nombre, valor y de dónde salió) y la foto de cómo salió cada regla y de qué
 *     documento y campo se tomó cada dato (la evidencia), con lo que faltó.
 *
 * «Consultar API» (2026-12-04): antes de correr, quien ejecuta pide a nexus_back las consultas que el proceso hace con los valores REALES
 * (`consultasPorPedir`, en vueltas: una consulta puede usar el dato de otra) y se las pasa a `correr`; el historial guarda qué se consultó, con qué
 * parámetros, con qué código respondió la API y qué dato se tomó (`detalle.consultas`). La credencial del conector nunca pasa por aquí.
 *
 * Desde el 2026-12-24 (NEX-678, 679 y 680): una consulta que pide un ARCHIVO lleva el id del documento del expediente (los bytes los manda nexus_back); si la
 * API no contestó, no pudo o no aceptó la credencial, la ejecución se guarda igual, con «faltan datos» y su causa; el historial guarda además la operación
 * (método y ruta) y lo que respondió la API; y una ejecución puede ser la VERIFICACIÓN de un documento, la que corre sola al cargarlo (`verificacion`).
 *
 * Desde el 2026-12-29 (NEX-694) una regla puede usar los metadatos del archivo (`metadatos` del documento): entran como un valor más, por sus puntos
 * (`METADATOS_DEL_ARCHIVO`). Si el archivo no los trae, la falta lo dice (`sin_metadatos`) y no se toma como que se alteró (`soloFaltanMetadatos`).
 */
import {
	CAMPO_ESTATUS,
	HANDLE_DOCUMENTO,
	SEPARADOR_DE_COLUMNAS,
	SIN_ARCHIVO,
	columnaDeFila,
	filasDeEjemplo,
	textoDeFilas,
	NODO_CONSTANTE,
	NODO_CONSULTA,
	nombreDeConsulta,
	parametrosDeConsulta,
	type Consultas,
	type DatosNodoConsulta,
	type PedidoDeConsulta,
	type PorQueSinDato,
	type RespuestaDeConsulta,
	NODO_OPERADOR,
	NODO_RESULTADO,
	NODO_TIPO,
	NODO_VALOR_FINAL,
	cuantoTiempo,
	evaluar,
	fechaDeHoy,
	hidratarDibujo,
	ignoraEscritura,
	lineasDeEjemplo,
	metadatoDe,
	METADATOS_DEL_ARCHIVO,
	soloFaltanMetadatos,
	llaveDeParecido,
	maximoDeAntiguedad,
	nombreDeRegla,
	nombreDeValorFinal,
	nombrePropioDeRegla,
	numeroDeOperador,
	tipoDeRegla,
	operadorDe,
	salidaDeCampo,
	textoDeAntiguedad,
	textoDeClabe,
	textoDeCuenta,
	textoDeDiasEntre,
	textoDeParecido,
	textoDeTolerancia,
	textoDeToleranciaNumerica,
	comoPorcentaje,
	toleranciaDeFechas,
	toleranciaDeNumeros,
	unidadDeAntiguedad,
	type CasoDelResultado,
	type ClaveOperador,
	type DatosNodoOperador,
	type DatosNodoTipo,
	type Estado,
	type Familia,
	type MedidaDeAntiguedad,
	type MedidaDeParecido,
	type Parecidos,
	type Veredicto
} from './reglas';
import type { MetadatosDeArchivo } from '$lib/documentos/metadatosDeArchivo';
import type { TipoDocumentalGuardado } from '$lib/state/configuracion.svelte';

// ── Lo que entrega `GET /ejecuciones/preparar` ───────────────────────────────

/**
 * Los valores de un campo de un documento: un valor, una lista (en el orden del documento) o las filas de un grupo que se repite (en `valores`, solo sus
 * números). Desde NEX-651 las filas traen además `filas`: lo que trae cada una, por el nombre de su columna en la biblioteca (`null` si no lo trae).
 */
export type ValoresDeCampo = {
	forma: 'valor' | 'lista' | 'filas';
	valores: string[];
	confianza: number | null;
	pagina: number | null;
	filas?: Record<string, string | null>[];
	/** HU 5 de HITL (NEX-622): algún campo de este punto sigue pidiendo revisión (sin valor o con poca confianza, y nadie lo ha revisado). */
	enDuda?: boolean;
};

/** Un tipo documental del proceso y lo que el expediente trae de él. `valores` solo hay si es UN documento; por el nombre de cada punto del lienzo. */
export type DocumentoDeTipo = {
	tipoId: string;
	tipoNombre: string;
	/**
	 * El primero es el que se usa. HU 5 de HITL (NEX-622): ese trae su `estado` (el de la verificación: `requiere_verificacion`, `no_se_pudo_leer`…;
	 * `null` si nunca se extrajo); un nexus_back de antes no lo manda.
	 */
	encontrados: { id: string; nombre: string | null; origenTipo: string | null; estado?: string | null }[];
	valores: Record<string, ValoresDeCampo> | null;
	/** NEX-694: lo que el archivo del que se usa dice de sí mismo, solo si el proceso lo tiene conectado; `null` si no se pudo leer. */
	metadatos?: MetadatosDeArchivo | null;
};

export type Duplicado = { tipoId: string; tipoNombre: string; documentos: { id: string; nombre: string | null }[] };

/** Lo que `GET /ejecuciones/preparar` entrega para un expediente y un proceso. Sin expediente virtual (Moibe, 2026-11-05): los documentos salen del expediente completo. */
export type Preparacion = {
	expediente: { id: string; nombre: string };
	proceso: { id: string; revision: number; nombre: string; datos: { nodos?: unknown; aristas?: unknown } };
	/** Los tipos documentales que el proceso usa, con sus campos como están en la biblioteca. */
	tipos: { id: string; nombre: string; campos: unknown[] }[];
	documentos: DocumentoDeTipo[];
	duplicados: Duplicado[];
	/** Solo al VERIFICAR un documento (NEX-678): cuál. De su tipo documental se usa ese, aunque el expediente traiga otros. */
	documento?: { id: string; nombre: string | null; tipoId: string };
};

// ── Lo que sale ──────────────────────────────────────────────────────────────

/** Un valor final de la corrida: lo que `POST /ejecuciones` guarda como renglón. */
export type ValorFinalDeCorrida = {
	nodoId: string;
	nombre: string;
	forma: 'valor' | 'lista' | 'veredicto';
	familia: Familia | null;
	estado: 'listo' | 'sin_valores' | 'sin_conexion';
	valor: string | null;
	lista: string[] | null;
	origen: string | null;
};

/**
 * Lo que le llegó a UNA entrada de una regla al correr (2026-11-10, Moibe: «en los detalles de por qué fue rechazado no incluyes ese valor fijo, y eso
 * sería de utilidad»): de dónde vino y qué valor traía, para ver de un vistazo QUÉ se comparó.
 */
export type EntradaDeCorrida = {
	/** El rótulo de la entrada, como en el nodo: «Entrada A», «Valor», «Desde», «Lista», «Regla A», «Si (condición)», «Documento»… */
	etiqueta: string;
	/** De dónde vino: «Nombre · INE», «Valor fijo #1», «Igual a #2»; `null` si no tenía nada conectado. */
	origen: string | null;
	/**
	 * Lo que traía, como se lee: el valor; los elementos de una lista, separados por comas; «N filas» de un grupo; «Pasa» o «No pasa» de una regla (o
	 * el número que calculó); «Lo trae» o «No lo trae» de un documento. `null` si no traía nada (el documento no tenía ese dato, o no hay cable).
	 */
	valor: string | null;
};

/** `etiqueta` (y `tipo`, si la regla tiene nombre propio) de una regla para el historial (NEX-613). */
function nombresDeLaRegla(id: string, datos: DatosNodoOperador): { etiqueta: string; tipo?: string } {
	return nombrePropioDeRegla(datos) ? { etiqueta: nombreDeRegla(id, datos), tipo: tipoDeRegla(id, datos) } : { etiqueta: nombreDeRegla(id, datos) };
}

/** Cómo salió una regla. */
export type ReglaDeCorrida = {
	id: string;
	/** Cómo se llama la regla: su nombre propio («Vigencia de la INE», NEX-613) o, sin él, su operador y su número («Igual a #2»). */
	etiqueta: string;
	/** Solo si tiene nombre propio (NEX-613): qué regla es («Igual a #2»), para que el detalle diga las dos cosas. */
	tipo?: string;
	operador: ClaveOperador;
	estado: Estado;
	valor: string | null;
	texto: string;
	/** Solo de un «Parecido a» ya medido: lo que dijo la IA (porcentaje y razón) y el mínimo con que se decidió. Queda escrito en el historial. */
	parecido?: { porcentaje: number; razon: string; minimo: number; sinIA?: true };
	/** Solo de una «Antigüedad contra hoy» ya decidida (2026-11-10): con qué hoy, máximo y unidad, y cuánto tenía la fecha. Queda escrito en el historial. */
	antiguedad?: MedidaDeAntiguedad;
	/**
	 * Lo que le llegó a cada entrada, en el orden del nodo (2026-11-10). Las ejecuciones de antes no lo traen. A una «Antigüedad contra hoy» se le suman dos
	 * renglones que no son entradas pero también se compararon: su «Máximo» y el «Hoy» de la ejecución. A un «Igual a» con su casilla activada (NEX-579),
	 * uno que dice cómo se comparó: «Al comparar · En la regla · Sin fijarse en mayúsculas, acentos, guiones ni espacios». A un «Fechas con tolerancia»
	 * (NEX-646), su «Tolerancia · En la regla · 3 días», y a un «Números con tolerancia» (NEX-648), su «Tolerancia · En la regla · ±5 % de la referencia».
	 * A un «Alguna fila coincide» (NEX-651), sus «Columnas · En la regla · Valor: Nombre completo · Y también: Parentesco»; su entrada «Filas» trae, además
	 * de cuántas, lo que trae cada una en esas columnas.
	 */
	entradas?: EntradaDeCorrida[];
};

/** De qué documento se tomó lo de un tipo documental y qué campos del proceso se leyeron. */
export type EvidenciaDeCorrida = {
	tipoId: string;
	tipoNombre: string;
	documentoId: string | null;
	documentoNombre: string | null;
	/** De dónde se supo el tipo del documento: `extraccion` (ya se extrajo) o `clasificacion` (solo se clasificó, todavía sin datos). */
	origenTipo: string | null;
	campos: { campo: string; forma: ValoresDeCampo['forma']; valores: string[]; confianza: number | null; pagina: number | null }[];
};

/**
 * Por qué faltó algo (HU 5 de HITL, NEX-622): el expediente no trae el documento (`ausente`), el documento no se pudo leer (`ilegible`), todavía no se
 * ha leído (`sin_leer`: solo se clasificó), el dato está en duda (`en_duda`: la extracción no lo encontró y nadie lo ha revisado), el documento no
 * lo trae sin que quede duda (`sin_dato`: un campo opcional que no apareció, o uno que se revisó y se dejó sin valor) o no se pudo consultar una API
 * (`consulta`). `sin_metadatos` (NEX-694): el archivo no trae el metadato que usa una regla, o no se pudieron leer; no quiere decir que se haya alterado.
 */
export type MotivoDeFalta = 'ausente' | 'ilegible' | 'sin_leer' | 'en_duda' | 'sin_dato' | 'consulta' | 'sin_metadatos';

/** Una falta de la corrida, para enseñarla con su motivo y lo que se puede hacer (cargar el documento o revisarlo). */
export type FaltaDeCorrida = {
	motivo: MotivoDeFalta;
	tipoId: string | null;
	tipoNombre: string | null;
	/** El documento que se usó (el que no se pudo leer, el que está en duda…); `null` si faltó el documento entero o es una consulta. */
	documentoId: string | null;
	documentoNombre: string | null;
	/** Los datos que faltaron, por su nombre en el lienzo; vacío si faltó el documento entero. */
	campos: string[];
	/** De una consulta: cómo se llama («Consulta a «Padrón SAT» #1»), por qué no hubo dato y de qué clase es ese porqué (las de antes no lo traen). De unos metadatos, solo `detalle`. */
	etiqueta?: string;
	detalle?: string;
	porQue?: PorQueSinDato;
};

/** Una consulta a una API que hizo la corrida («Consultar API», 2026-12-04): qué se pidió, qué respondió y qué dato se tomó. */
export type ConsultaDeCorrida = {
	id: string;
	/** «Consulta a «Padrón SAT» #1». */
	etiqueta: string;
	conector: string;
	operacion: string;
	/** La operación tal como se llamó: «POST /validaciones» (NEX-678; las corridas de antes no lo traen, ni una que no llegó a llamarse). */
	metodo?: 'GET' | 'POST';
	ruta?: string;
	/** El dato que se tomó de la respuesta (la ruta, o «Código de respuesta»). */
	campo: string;
	/** Con qué se llamó. De uno que pide un archivo, el nombre del documento que se mandó. */
	parametros: Record<string, string>;
	/** El código con que respondió la API; `null` si no se le preguntó (faltó un valor) o no respondió. */
	estatus: number | null;
	valor: string | null;
	/** Por qué no hay dato, si no lo hay. */
	motivo: string | null;
	porQue?: PorQueSinDato;
	/** Lo que respondió la API (NEX-678), con la credencial ya tapada por nexus_back; `recortada` si era más larga de lo que se guarda. */
	respuesta?: string;
	recortada?: true;
};

export type DetalleDeCorrida = {
	reglas: ReglaDeCorrida[];
	evidencia: EvidenciaDeCorrida[];
	/** El veredicto de la regla conectada al Resultado, del que sale la palabra. */
	condicion: Veredicto;
	/** NEX-650 «BS-25»: el veredicto de la regla conectada a «Alerta» del Resultado; solo si esa entrada tiene cable (las corridas de antes no lo traen). */
	alerta?: Veredicto;
	/**
	 * NEX-650: por qué terminó así, con los nombres de las reglas que lo causaron (las que no pasaron, las que se quedaron sin datos o, con alerta, las
	 * de su rama). Solo si hay alguna: con «se cumple» no va (y las corridas de antes no lo traen).
	 */
	motivos?: string[];
	/** Lo que faltó, en palabras: un documento que el expediente no trae o un campo que el documento no tiene. */
	faltantes: string[];
	/** HU 5 de HITL (NEX-622): lo mismo, con su motivo y de qué documento. Las corridas de antes no lo traen. */
	faltas?: FaltaDeCorrida[];
	/** Las consultas a APIs de la corrida (solo si el proceso tiene alguna). */
	consultas?: ConsultaDeCorrida[];
	/**
	 * HU 6 de HITL (NEX-623): los documentos del expediente que pedían revisión al ejecutarse (los que cuenta «Con dudas · N»). Lo pone el BFF, no
	 * `correr`; sin él (las corridas de antes, o si no se pudo leer el expediente) no se sabe.
	 */
	sinRevisar?: { id: string; nombre: string }[];
	/**
	 * NEX-678: esta corrida es la verificación de UN documento (la que corre sola al cargarlo, o su reintento). `causa`: por qué no se pudo dar un veredicto,
	 * en una frase, si faltaron datos. Lo pone quien ejecuta (`$lib/server/ejecutarProceso`), no `correr`.
	 */
	verificacion?: { documentoId: string; causa?: string };
};

export type Corrida = {
	resultado: { caso: CasoDelResultado; texto: string };
	valoresFinales: ValorFinalDeCorrida[];
	detalle: DetalleDeCorrida;
};

/** Por qué no se corrió. */
export type NoCorre =
	| { codigo: 'duplicados'; mensaje: string; duplicados: Duplicado[] }
	| { codigo: 'sin_resultado' | 'regla_incompleta'; mensaje: string };

export type Salida = { corre: true; corrida: Corrida } | { corre: false; motivo: NoCorre };

// ── Cómo se escribe lo que se avisa ──────────────────────────────────────────

/** El aviso de tipos documentales repetidos (en el cable, `duplicados`; Moibe, 2026-11-06: «Duplicado» es solo el archivo idéntico): cuáles son y qué hacer. Lo usa quien ejecuta y la pantalla. */
export function avisoDeDuplicados(duplicados: readonly Duplicado[]): string {
	const partes = duplicados.map((d) => `«${d.tipoNombre}» (${d.documentos.map((x) => x.nombre ?? 'sin nombre').join(', ')})`);
	return `El expediente trae tipos documentales repetidos: ${partes.join('; ')}. No se sabe cuál usar, así que el proceso no se ejecutó. Deja uno de cada tipo en el expediente y vuelve a ejecutar.`;
}

// ── Valores reales en lugar de los de ejemplo ────────────────────────────────

/** Una línea por elemento: un salto de línea dentro de un valor lo partiría en dos elementos. */
const comoRenglon = (texto: string) => texto.replace(/\s*[\r\n]+\s*/g, ' ').trim();

/** El «ejemplo» que reemplaza lo real en una entrada: lo que `evaluar` leerá como si lo hubiera escrito una persona. */
export function muestraDeCampo(punto: string, doc: DocumentoDeTipo | undefined): string {
	if (punto === HANDLE_DOCUMENTO) return doc && doc.encontrados.length >= 1 ? 'si' : 'no';
	const v = doc?.valores?.[punto];
	if (!v) return '';
	if (v.forma === 'valor') return comoRenglon(v.valores[0] ?? '');
	return v.valores.map(comoRenglon).filter(Boolean).join('\n');
}

/**
 * El día de una fecha de los metadatos, como las demás fechas del motor («2026-03-10»). La que trae su desfase se pasa a la hora de México: la misma tarde
 * escrita en hora universal ya es el día siguiente, y dos fechas del mismo momento no deben parecer de días distintos.
 */
const diaDeMetadato = (iso: string): string => {
	const momento = /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(iso) ? new Date(iso) : null;
	return momento && !Number.isNaN(momento.getTime()) ? fechaDeHoy(momento) : iso.slice(0, 10);
};

/** Los documentos con los metadatos de su archivo entre sus valores, cada uno por su punto (NEX-694). */
function conMetadatos(documentos: readonly DocumentoDeTipo[]): DocumentoDeTipo[] {
	return documentos.map((d) => {
		if (!d.metadatos) return d;
		const valores: Record<string, ValoresDeCampo> = { ...d.valores };
		for (const m of METADATOS_DEL_ARCHIVO) {
			const v = d.metadatos[m.llave];
			valores[m.punto] = { forma: 'valor', valores: v ? [m.tipoDato === 'fecha' ? diaDeMetadato(v) : v] : [], confianza: null, pagina: null };
		}
		return { ...d, valores };
	});
}

/** Por qué no hay un metadato: no se pudieron leer, el archivo no trae ninguno o no trae ese. */
function faltaDeMetadatos(m: MetadatosDeArchivo | null | undefined): string {
	if (!m) return 'No se pudieron leer los metadatos del archivo: está dañado, pide contraseña o no está disponible. No se marca como alterado por eso.';
	return m.creadoEn || m.modificadoEn || m.programa
		? 'El archivo no trae ese metadato: no hay con qué evaluarlo. No se marca como alterado por eso.'
		: 'El archivo no trae metadatos: no hay con qué evaluarlo. No se marca como alterado por eso.';
}

type NodoDeLienzo = { id: string; type: string; position: { x: number; y: number }; data: Record<string, unknown> };
type CableDeLienzo = { id: string; source: string; sourceHandle: string | null; target: string; targetHandle: string | null };

/**
 * Las columnas que lee un «Alguna fila coincide» (NEX-651), en el orden en que compara: la de «Valor» y, si «Y también» tiene cable, la suya. Las que
 * no se eligieron no están (la regla queda incompleta y lo dice).
 */
export function columnasEnUso(n: NodoDeLienzo, cables: readonly CableDeLienzo[]): string[] {
	const conC = cables.some((a) => a.target === n.id && a.targetHandle === 'c');
	return [columnaDeFila(n.data, 'b'), conC ? columnaDeFila(n.data, 'c') : ''].filter(Boolean);
}

/** Con qué columna se comparó cada valor de un «Alguna fila coincide», para el historial: «Valor: Nombre completo · Y también: Parentesco». */
function columnasEnPalabras(n: NodoDeLienzo, cables: readonly CableDeLienzo[]): string {
	const conC = cables.some((a) => a.target === n.id && a.targetHandle === 'c');
	const de = (e: 'b' | 'c') => columnaDeFila(n.data, e) || 'sin elegir';
	return conC ? `Valor: ${de('b')} · Y también: ${de('c')}` : `Valor: ${de('b')}`;
}

/**
 * Las filas reales de un grupo como las escribiría una persona en «Filas» (NEX-651): un renglón por fila, con lo que trae en cada columna de `columnas`
 * separado por « | ». Una barra dentro de un valor se cambia por «¦» (si no, partiría la celda), y una fila sin nada en esas columnas queda como «|»
 * para que siga contando como fila. Sin `filas` (un back anterior a NEX-651) no hay de dónde sacarlas: vacío, y la regla dirá «sin valores».
 */
export function muestraDeFilas(v: ValoresDeCampo | undefined, columnas: readonly string[]): string {
	if (!v || v.forma !== 'filas' || !Array.isArray(v.filas) || columnas.length === 0) return '';
	return v.filas
		.map((fila) => {
			const celdas = columnas.map((c) => comoRenglon(String(fila?.[c] ?? '')).replaceAll(SEPARADOR_DE_COLUMNAS, '¦'));
			return celdas.some(Boolean) ? celdas.join(` ${SEPARADOR_DE_COLUMNAS} `) : SEPARADOR_DE_COLUMNAS;
		})
		.join('\n');
}

/** ¿Ese punto de una consulta pide un ARCHIVO (NEX-680)? */
const pideArchivo = (n: NodoDeLienzo, punto: string): boolean =>
	n.type === NODO_CONSULTA && parametrosDeConsulta(n.data).some((p) => p.archivo && `p:${p.nombre}` === punto);

/** El dibujo del proceso con los valores reales puestos donde el lienzo pone los de ejemplo. Devuelve copias: el proceso guardado no se toca. */
export function conValoresReales(nodos: readonly NodoDeLienzo[], cables: readonly CableDeLienzo[], documentos: readonly DocumentoDeTipo[]): NodoDeLienzo[] {
	const copia = nodos.map((n) => ({ ...n, data: { ...n.data } }));
	for (const cable of cables) {
		const origen = copia.find((n) => n.id === cable.source);
		const destino = copia.find((n) => n.id === cable.target);
		if (origen?.type !== NODO_TIPO || !destino || !cable.targetHandle || !cable.sourceHandle) continue;
		const doc = documentos.find((d) => d.tipoId === (origen.data as DatosNodoTipo).tipoId);
		// «Filas» de «Alguna fila coincide» (NEX-651): las filas con lo que traen en las columnas que la regla compara.
		const sonFilas = destino.type === NODO_OPERADOR && destino.data.operador === 'fila_coincide' && cable.targetHandle === 'a';
		destino.data[cable.targetHandle] = sonFilas
			? muestraDeFilas(doc?.valores?.[cable.sourceHandle], columnasEnUso(destino, cables))
			: pideArchivo(destino, cable.targetHandle)
				? (doc?.encontrados[0]?.id ?? SIN_ARCHIVO)
				: muestraDeCampo(cable.sourceHandle, doc);
	}
	return copia;
}

// ── De dónde sale cada cosa, en palabras ─────────────────────────────────────

/** «rfc · INE», «Igual a #1» o «Valor fijo #2»: de dónde viene lo que le llega a un punto de entrada. */
function origenDe(cable: CableDeLienzo | undefined, nodos: readonly NodoDeLienzo[], tipos: readonly TipoDocumentalGuardado[]): string | null {
	const origen = cable && nodos.find((n) => n.id === cable.source);
	if (!cable || !origen) return null;
	if (origen.type === NODO_TIPO) {
		const salida = salidaDeCampo(tipos, (origen.data as DatosNodoTipo).tipoId, cable.sourceHandle ?? '');
		return salida ? `${salida.campo} · ${salida.tipo}` : null;
	}
	if (origen.type === NODO_CONSTANTE) return `Valor fijo #${numeroDeOperador(origen.id)}`;
	if (origen.type === NODO_CONSULTA) return `${nombreDeConsulta(origen.id, origen.data)} · ${campoEnPalabras(origen.data as DatosNodoConsulta)}`;
	if (origen.type === NODO_OPERADOR) {
		const def = operadorDe(String((origen.data as DatosNodoOperador).operador));
		return def ? nombreDeRegla(origen.id, origen.data as DatosNodoOperador) : null;
	}
	return null;
}

/** El dato que entrega una consulta, en palabras: su ruta en la respuesta, o «Código de respuesta». */
export function campoEnPalabras(datos: Pick<DatosNodoConsulta, 'campo'>): string {
	const campo = String(datos.campo ?? '').trim();
	return campo === CAMPO_ESTATUS ? 'Código de respuesta' : campo || 'Respuesta completa';
}

/** Lo que se guarda de lo que respondió una API: hasta cuánto de cada respuesta, y de todas las de una corrida juntas (el historial tiene su tope). */
export const TOPE_RESPUESTA = 4_000;
const TOPE_DE_TODAS_LAS_RESPUESTAS = 60_000;

/** Lo que respondió la API, para el historial: su JSON con sangría o su texto, recortado. Nada si no respondió o vino vacía. */
function respuestaGuardada(r: RespuestaDeConsulta | undefined, tope: number): Pick<ConsultaDeCorrida, 'respuesta' | 'recortada'> {
	if (!r || r.estatus === null) return {};
	const texto = (r.json !== undefined && r.json !== null ? JSON.stringify(r.json, null, 2) : (r.cuerpo ?? '')).trim();
	if (!texto) return {};
	return texto.length > tope ? { respuesta: texto.slice(0, tope), recortada: true } : { respuesta: texto };
}

/** Los parámetros con que se consultó, para el historial: el de un archivo se dice con el nombre del documento, no con su id. */
function parametrosParaVer(parametros: Record<string, string>, datos: DatosNodoConsulta, documentos: readonly DocumentoDeTipo[]): Record<string, string> {
	const archivos = new Set(parametrosDeConsulta(datos).flatMap((p) => (p.archivo ? [p.nombre] : [])));
	return Object.fromEntries(
		Object.entries(parametros).map(([nombre, valor]) => {
			const documento = archivos.has(nombre) ? documentos.flatMap((d) => d.encontrados).find((d) => d.id === valor) : undefined;
			return [nombre, documento ? (documento.nombre ?? 'El archivo del documento') : valor];
		})
	);
}

/** Hasta cuánto se guarda de la causa de una verificación sin veredicto (nexus_back la lee del detalle para la lista de documentos). */
const TOPE_CAUSA = 500;
/** Primero lo que impidió preguntar o que contestaran; al final, lo que la API no trajo. */
const ORDEN_DE_CAUSA: Record<PorQueSinDato, number> = { credencial: 0, sin_respuesta: 1, parametro: 2, sin_dato: 3 };

/**
 * Por qué una corrida terminó sin datos, en UNA frase, para el veredicto de un documento (NEX-678: «se indica la causa»). Manda lo de las consultas («Consulta a
 * «Macro Art»: Credencial vencida…»), que es lo que se puede reintentar; si no hubo, lo que faltó de los documentos; y si tampoco, las reglas que se
 * quedaron sin decidir. `null` si no faltó nada.
 *
 * Una llamada se dibuja varias veces cuando se toma más de un dato de su respuesta (el resultado y el puntaje): si falla, es UNA causa, no dos. Por eso va sin el
 * número del nodo, que solo dice algo en el lienzo; el detalle de la corrida sí las enumera.
 */
export function causaDe(detalle: Pick<DetalleDeCorrida, 'faltas' | 'faltantes' | 'motivos'>): string | null {
	const consultas = (detalle.faltas ?? []).filter((f) => f.motivo === 'consulta').sort((a, b) => ORDEN_DE_CAUSA[a.porQue ?? 'sin_dato'] - ORDEN_DE_CAUSA[b.porQue ?? 'sin_dato']);
	const causas = consultas.length ? [...new Set(consultas.map((f) => `${(f.etiqueta ?? 'Consulta a una API').replace(/ #\d+$/, '')}: ${f.detalle}`))] : detalle.faltantes;
	if (!causas.length) return detalle.motivos?.length ? `Faltaron valores para decidir: ${detalle.motivos.map((m) => `«${m}»`).join(', ')}`.slice(0, TOPE_CAUSA) : null;
	const resto = causas.length > 1 ? ` (y ${causas.length - 1} más)` : '';
	return `${causas[0].slice(0, TOPE_CAUSA)}${resto}`;
}

const TEXTO_SIN_VALORES = 'Faltan valores para decidirla';
const TEXTO_SIN_METADATOS = 'No se evaluó: el archivo no trae los metadatos que usa';
const TEXTO_INCOMPLETA = 'Le falta algo conectado';
/** Cómo comparó un «Igual a» con su casilla activada (NEX-579): el renglón que se suma a sus entradas en el historial. */
export const COMPARADO_SIN_ESCRITURA = 'Sin fijarse en mayúsculas, acentos, guiones ni espacios';

/** Lo que dice el historial de una regla que llega a otra: su veredicto en palabras (igual que la insignia del lienzo). */
const ESTADO_EN_PALABRAS: Record<Estado, string> = { pasa: 'Pasa', no_pasa: 'No pasa', listo: 'Listo', sin_valores: 'Sin valores', sin_conexion: 'Incompleta' };
/** Hasta cuánto se guarda de lo que llegó a una entrada: una lista larga no debe engordar el historial (lo completo está en «De dónde salieron los datos»). */
export const TOPE_VALOR_DE_ENTRADA = 300;
const recortar = (t: string) => (t.length > TOPE_VALOR_DE_ENTRADA ? `${t.slice(0, TOPE_VALOR_DE_ENTRADA - 1)}…` : t);

/**
 * Lo que le llegó a cada entrada de la regla `n` (con los valores REALES ya puestos por `conValoresReales`): de un campo, su valor (o los elementos de
 * su lista, o cuántas filas); de un valor fijo, su valor; de otra regla, su veredicto o el número que calculó; del documento entero, si el expediente lo
 * trae. Es lo mismo que leyó `evaluar`, puesto en palabras.
 */
function entradasDe(n: NodoDeLienzo, cables: readonly CableDeLienzo[], nodos: readonly NodoDeLienzo[], tipos: readonly TipoDocumentalGuardado[], ev: ReturnType<typeof evaluar>): EntradaDeCorrida[] {
	const def = operadorDe(String((n.data as DatosNodoOperador).operador));
	if (!def) return [];
	return def.entradas.map((e): EntradaDeCorrida => {
		const cable = cables.find((a) => a.target === n.id && a.targetHandle === e.id);
		const origen = cable && nodos.find((x) => x.id === cable.source);
		if (!cable || !origen) return { etiqueta: e.etiqueta, origen: null, valor: null };
		let valor: string | null = null;
		if (origen.type === NODO_TIPO) {
			const muestra = String(n.data[e.id] ?? '');
			if (cable.sourceHandle === HANDLE_DOCUMENTO) {
				valor = muestra === 'si' ? 'Lo trae' : muestra === 'no' ? 'No lo trae' : null;
			} else {
				const lineas = lineasDeEjemplo(muestra);
				const forma = salidaDeCampo(tipos, (origen.data as DatosNodoTipo).tipoId, cable.sourceHandle ?? '')?.forma;
				const cuantas = `${lineas.length} fila${lineas.length === 1 ? '' : 's'}`;
				// «Alguna fila coincide» (NEX-651): además de cuántas, lo que trae cada una en las columnas que comparó («LUIS PÉREZ · cónyuge; …»).
				const conCeldas = def.clave === 'fila_coincide' && e.id === 'a';
				valor =
					lineas.length === 0
						? null
						: forma === 'filas'
							? conCeldas
								? `${cuantas}: ${filasDeEjemplo(muestra).map((f) => f.map((c) => c || '—').join(' · ')).join('; ')}`
								: cuantas
							: lineas.join(', ');
			}
		} else if (origen.type === NODO_CONSTANTE) {
			valor = String(origen.data.valor ?? '').trim() || null;
		} else if (origen.type === NODO_CONSULTA) {
			const c = ev.consultas[origen.id];
			valor = c?.estado === 'listo' ? (c.valor ?? null) : ESTADO_EN_PALABRAS[c?.estado ?? 'sin_conexion'];
		} else if (origen.type === NODO_OPERADOR) {
			const otro = operadorDe(String((origen.data as DatosNodoOperador).operador));
			const estado = ev.estados[origen.id] ?? 'sin_conexion';
			valor = otro?.salida === 'valor' && estado === 'listo' ? (ev.valores[origen.id] ?? null) : ESTADO_EN_PALABRAS[estado];
		}
		return { etiqueta: e.etiqueta, origen: origenDe(cable, nodos, tipos), valor: valor === null ? null : recortar(valor) };
	});
}

// ── Correr ───────────────────────────────────────────────────────────────────

/**
 * Los pares de textos REALES que los «Parecido a» del proceso necesitan medir con IA antes de correr (vacío si no hay o no aplica). Quien ejecuta los
 * mide (`POST /procesos/parecido`), arma el mapa con `parecidosMedidos` y llama a `correr` con él. Con duplicados no corre: no hay nada que medir.
 */
export function paresPorMedir(prep: Preparacion, consultas: Consultas = {}): { a: string; b: string }[] {
	if (prep.duplicados.length > 0) return [];
	const dibujo = hidratarDibujo(prep.proceso.datos);
	const nodos = conValoresReales(dibujo.nodes, dibujo.edges, conMetadatos(prep.documentos));
	return evaluar(nodos, dibujo.edges, prep.tipos as unknown as TipoDocumentalGuardado[], {}, fechaDeHoy(), consultas).pendientes;
}

/**
 * Las consultas a APIs que el proceso necesita con los valores REALES y todavía no tiene (vacío si no hay o no aplica). Se piden en VUELTAS: con las
 * respuestas de una vuelta puede aparecer otra consulta que usa ese dato. Quien ejecuta las pide (`POST /conectores/<id>/consultar`), las suma al mapa
 * y vuelve a llamar, hasta que no quede ninguna; luego mide los «Parecido a» (pueden comparar un dato de una consulta) y llama a `correr`.
 */
export function consultasPorPedir(prep: Preparacion, consultas: Consultas = {}): PedidoDeConsulta[] {
	if (prep.duplicados.length > 0) return [];
	const dibujo = hidratarDibujo(prep.proceso.datos);
	const nodos = conValoresReales(dibujo.nodes, dibujo.edges, conMetadatos(prep.documentos));
	return evaluar(nodos, dibujo.edges, prep.tipos as unknown as TipoDocumentalGuardado[], {}, fechaDeHoy(), consultas).consultasPendientes;
}

/** El mapa que recibe `correr`: cada par con lo que dijo la IA, en el mismo orden en que se pidieron. */
export function parecidosMedidos(pares: readonly { a: string; b: string }[], medidas: readonly MedidaDeParecido[]): Parecidos {
	const mapa: Record<string, MedidaDeParecido> = {};
	pares.forEach((p, i) => {
		if (medidas[i]) mapa[llaveDeParecido(p.a, p.b)] = medidas[i];
	});
	return mapa;
}

/**
 * Corre el proceso con los datos de `prep` y arma lo que se guarda. Si no hay con qué decidir (duplicados, sin Resultado, una regla incompleta) NO
 * corre y dice por qué: eso no es una corrida y no se guarda.
 */
export function correr(prep: Preparacion, medidos: Parecidos = {}, hoy: string = fechaDeHoy(), consultas: Consultas = {}): Salida {
	if (prep.duplicados.length > 0) return { corre: false, motivo: { codigo: 'duplicados', mensaje: avisoDeDuplicados(prep.duplicados), duplicados: prep.duplicados } };

	const dibujo = hidratarDibujo(prep.proceso.datos);
	const aristas = dibujo.edges;
	const documentos = conMetadatos(prep.documentos);
	const nodos = conValoresReales(dibujo.nodes, aristas, documentos);
	// Los tipos llegan como `{id, nombre, campos}`: es lo único que `evaluar` lee de ellos.
	const tipos = prep.tipos as unknown as TipoDocumentalGuardado[];
	// «Antigüedad contra hoy» se cuenta hasta el día en que se ejecuta (en México): el dibujo guardado no trae ningún hoy de ejemplo.
	const ev = evaluar(nodos, aristas, tipos, medidos, hoy, consultas);

	const nodoResultado = nodos.find((n) => n.type === NODO_RESULTADO);
	if (!nodoResultado || !ev.resultado) {
		return { corre: false, motivo: { codigo: 'sin_resultado', mensaje: 'El proceso no tiene su nodo de Resultado: ábrelo en el motor de reglas y agrégalo.' } };
	}
	if (ev.resultado.caso === null || ev.resultado.texto === null) {
		return {
			corre: false,
			motivo: { codigo: 'regla_incompleta', mensaje: 'Una regla del proceso está incompleta (le falta algo conectado): ábrelo en el motor de reglas y complétala.' }
		};
	}

	const cableDe = (id: string) => aristas.find((a) => a.target === id && a.targetHandle === 'a');

	// Los valores finales, en el orden de los nodos del proceso.
	const valoresFinales: ValorFinalDeCorrida[] = nodos
		.filter((n) => n.type === NODO_VALOR_FINAL)
		.map((n): ValorFinalDeCorrida => {
			const f = ev.finales[n.id] ?? { estado: 'sin_conexion' as const };
			return {
				nodoId: n.id,
				nombre: nombreDeValorFinal(n.id, n.data),
				forma: f.forma ?? 'valor',
				familia: f.familia ?? null,
				estado: f.estado,
				valor: f.estado === 'listo' ? (f.valor ?? '') : null,
				lista: f.estado === 'listo' && f.forma === 'lista' ? (f.elementos ?? []) : null,
				origen: origenDe(cableDe(n.id), nodos, tipos)
			};
		});

	// Cómo salió cada regla, en el orden de los nodos.
	const reglas: ReglaDeCorrida[] = [];
	for (const n of nodos) {
		if (n.type !== NODO_OPERADOR) continue;
		const def = operadorDe(String((n.data as DatosNodoOperador).operador));
		if (!def) continue;
		const estado = ev.estados[n.id] ?? 'sin_conexion';
		const valor = ev.valores[n.id] ?? null;
		const parecido = ev.parecidos[n.id];
		const antiguedad = ev.antiguedades[n.id];
		// «Días entre fechas» (NEX-645) con sus dos fechas: los días que contó o, si no pudo, cuál de las dos no se entiende.
		const dias = ev.diasEntre[n.id];
		// «Fechas con tolerancia» (NEX-646) ya decidida: cuántos días hay entre sus dos fechas y con qué tolerancia (o cuál no se entiende).
		const tolerancia = ev.tolerancias[n.id];
		// «Números con tolerancia» (NEX-648) ya decidida: cuánto se aleja el valor de la referencia y con qué tolerancia (o por qué no se midió).
		const toleranciaNumerica = ev.toleranciasNumericas[n.id];
		// «CLABE válida» (NEX-649) ya decidida: con qué verificador pasó, o por qué no (una letra, cuántos dígitos, qué verificador le tocaba).
		const clabe = ev.clabes[n.id];
		// Una cuenta (NEX-647) con sus dos números: lo que dio o, si no pudo, por qué (una entrada que no es número, dividir entre cero).
		const cuenta = ev.cuentas[n.id];
		// «Alguna fila coincide» (NEX-651) ya decidido: qué fila coincidió, o cuál casi (y qué traía en la otra columna).
		const fila = ev.filas[n.id];
		const entradas = [
			...entradasDe(n, aristas, nodos, tipos, ev),
			// «Antigüedad contra hoy»: su máximo y el hoy de la ejecución no llegan por cable, pero también se compararon.
			...(def.clave === 'antiguedad'
				? [
						{ etiqueta: 'Máximo', origen: 'En la regla', valor: cuantoTiempo(maximoDeAntiguedad(n.data), unidadDeAntiguedad(n.data)) },
						{ etiqueta: 'Hoy', origen: 'Día de la ejecución', valor: hoy }
					]
				: []),
			// «Fechas con tolerancia»: su tolerancia tampoco llega por cable, y es con lo que se decidió.
			...(def.clave === 'fechas_tolerancia' ? [{ etiqueta: 'Tolerancia', origen: 'En la regla', valor: cuantoTiempo(toleranciaDeFechas(n.data), 'dias') }] : []),
			// «Números con tolerancia» (NEX-648): lo mismo, en porcentaje de la referencia.
			...(def.clave === 'numeros_tolerancia'
				? [{ etiqueta: 'Tolerancia', origen: 'En la regla', valor: `±${comoPorcentaje(toleranciaDeNumeros(n.data))} de la referencia` }]
				: []),
			// «Alguna fila coincide» (NEX-651): con qué columna del grupo se comparó cada valor.
			...(def.clave === 'fila_coincide' ? [{ etiqueta: 'Columnas', origen: 'En la regla', valor: columnasEnPalabras(n, aristas) }] : []),
			// «Igual a» con su casilla (NEX-579): que el historial diga que «ABC-123-D» y «abc123d» pasaron porque así se pidió comparar.
			...(ignoraEscritura(n.data) ? [{ etiqueta: 'Al comparar', origen: 'En la regla', valor: COMPARADO_SIN_ESCRITURA }] : [])
		];
		if (parecido && (estado === 'pasa' || estado === 'no_pasa')) {
			reglas.push({ id: n.id, ...nombresDeLaRegla(n.id, n.data as DatosNodoOperador), operador: def.clave, estado, valor, texto: textoDeParecido(estado, parecido), parecido: { ...parecido }, entradas });
			continue;
		}
		if (antiguedad && (estado === 'pasa' || estado === 'no_pasa')) {
			reglas.push({ id: n.id, ...nombresDeLaRegla(n.id, n.data as DatosNodoOperador), operador: def.clave, estado, valor, texto: textoDeAntiguedad(estado, antiguedad), antiguedad: { ...antiguedad }, entradas });
			continue;
		}
		reglas.push({
			id: n.id,
			...nombresDeLaRegla(n.id, n.data as DatosNodoOperador),
			operador: def.clave,
			estado,
			valor,
			// «Días entre fechas» lo dice con su unidad («Resultado: 12 días») y, cuando no hay número, con el porqué («la fecha de «Desde» no se entiende»).
			texto: dias
				? textoDeDiasEntre(dias)
				: cuenta
					? textoDeCuenta(def.clave, cuenta)
				: tolerancia && (estado === 'pasa' || estado === 'no_pasa')
					? textoDeTolerancia(estado, tolerancia)
				: toleranciaNumerica && (estado === 'pasa' || estado === 'no_pasa')
					? textoDeToleranciaNumerica(estado, toleranciaNumerica)
				: clabe && (estado === 'pasa' || estado === 'no_pasa')
					? textoDeClabe(clabe)
				: fila && (estado === 'pasa' || estado === 'no_pasa')
					? textoDeFilas(estado, fila)
				: estado === 'pasa'
					? def.textoPasa
					: estado === 'no_pasa'
						? def.textoNoPasa
						: estado === 'listo'
							? `Resultado: ${valor ?? ''}`
							: estado === 'sin_valores'
								? soloFaltanMetadatos(n.id, nodos, aristas, ev.estados, ev.consultas)
									? TEXTO_SIN_METADATOS
									: TEXTO_SIN_VALORES
								: TEXTO_INCOMPLETA,
			entradas
		});
	}

	// La evidencia: por cada tipo del proceso, de qué documento se tomó y qué campos se leyeron (los que tienen cable).
	const faltantes: string[] = [];
	const faltas: FaltaDeCorrida[] = [];
	const evidencia: EvidenciaDeCorrida[] = [];
	for (const n of nodos) {
		if (n.type !== NODO_TIPO) continue;
		const tipoId = (n.data as DatosNodoTipo).tipoId;
		const tipo = prep.tipos.find((t) => t.id === tipoId);
		const doc = documentos.find((d) => d.tipoId === tipoId);
		if (!tipo || evidencia.some((e) => e.tipoId === tipoId)) continue;
		const encontrado = doc?.encontrados[0] ?? null;
		const usados = [
			...new Set(
				aristas
					.filter((a) => a.source === n.id && a.sourceHandle && a.sourceHandle !== HANDLE_DOCUMENTO)
					.flatMap((a) => {
						// Un grupo que lee «Alguna fila coincide» (NEX-651): además de sus filas, las columnas que comparó, con lo que trajo cada una.
						const destino = nodos.find((x) => x.id === a.target);
						const columnas = destino?.type === NODO_OPERADOR && destino.data.operador === 'fila_coincide' && a.targetHandle === 'a' ? columnasEnUso(destino, aristas) : [];
						return [a.sourceHandle as string, ...columnas.map((c) => `${a.sourceHandle}.${c}`)];
					})
			)
		];
		/** Un campo se nombra como en la biblioteca; un metadato del archivo, con su nombre y no con el de su punto. */
		const nombreDelPunto = (punto: string) => metadatoDe(punto)?.campo ?? punto;
		const sinMetadatos: string[] = [];
		const usaDocumento = aristas.some((a) => a.source === n.id && a.sourceHandle === HANDLE_DOCUMENTO);
		if (!encontrado && (usados.length > 0 || usaDocumento)) {
			faltantes.push(`${tipo.nombre}: el expediente no trae el documento`);
			faltas.push({ motivo: 'ausente', tipoId, tipoNombre: tipo.nombre, documentoId: null, documentoNombre: null, campos: usados.map(nombreDelPunto) });
		}
		// HU 5 de HITL (NEX-622): por qué falta cada dato. Si el documento no se pudo leer o todavía no se lee, es por el documento entero (una falta con
		// todos sus datos); si no, el dato está en duda (la extracción no lo encontró y nadie lo ha revisado) o el documento no lo trae.
		const motivoDelDocumento: MotivoDeFalta | null = !encontrado
			? null
			: encontrado.estado === 'no_se_pudo_leer'
				? 'ilegible'
				: encontrado.origenTipo === 'clasificacion' || encontrado.estado === null
					? 'sin_leer'
					: null;
		const porMotivo = new Map<MotivoDeFalta, string[]>();
		const TEXTO_DE_LA_FALTA: Record<'ilegible' | 'sin_leer' | 'en_duda' | 'sin_dato', string> = {
			ilegible: 'no se pudo leer el documento',
			sin_leer: 'el documento todavía no se ha leído',
			en_duda: 'el dato está en duda: la extracción no lo encontró y nadie lo ha revisado',
			sin_dato: 'el documento no trae el dato'
		};
		const campos = usados.map((punto) => {
			const v = doc?.valores?.[punto];
			if (encontrado && metadatoDe(punto)) {
				if (!v?.valores.length) sinMetadatos.push(nombreDelPunto(punto));
			} else if (encontrado && (!v || v.valores.length === 0)) {
				const motivo = motivoDelDocumento ?? (v?.enDuda ? 'en_duda' : 'sin_dato');
				faltantes.push(`${tipo.nombre} · ${punto}: ${TEXTO_DE_LA_FALTA[motivo as keyof typeof TEXTO_DE_LA_FALTA]}`);
				porMotivo.set(motivo, [...(porMotivo.get(motivo) ?? []), punto]);
			}
			return { campo: nombreDelPunto(punto), forma: v?.forma ?? 'valor', valores: v?.valores ?? [], confianza: v?.confianza ?? null, pagina: v?.pagina ?? null };
		});
		for (const [motivo, puntos] of porMotivo)
			faltas.push({ motivo, tipoId, tipoNombre: tipo.nombre, documentoId: encontrado?.id ?? null, documentoNombre: encontrado?.nombre ?? null, campos: puntos });
		if (sinMetadatos.length) {
			const detalle = faltaDeMetadatos(doc?.metadatos);
			faltantes.push(`${tipo.nombre} · ${sinMetadatos.join(', ')}: ${detalle}`);
			faltas.push({ motivo: 'sin_metadatos', tipoId, tipoNombre: tipo.nombre, documentoId: encontrado?.id ?? null, documentoNombre: encontrado?.nombre ?? null, campos: sinMetadatos, detalle });
		}
		evidencia.push({ tipoId, tipoNombre: tipo.nombre, documentoId: encontrado?.id ?? null, documentoNombre: encontrado?.nombre ?? null, origenTipo: encontrado?.origenTipo ?? null, campos });
	}

	// Las consultas a APIs: qué se pidió, qué respondió y qué dato se tomó (o por qué no hubo).
	const deConsulta = nodos.filter((n) => n.type === NODO_CONSULTA);
	const topeDeRespuesta = Math.min(TOPE_RESPUESTA, Math.floor(TOPE_DE_TODAS_LAS_RESPUESTAS / Math.max(1, deConsulta.length)));
	const consultasDeCorrida: ConsultaDeCorrida[] = deConsulta.map((n): ConsultaDeCorrida => {
		const d = n.data as DatosNodoConsulta;
		const c = ev.consultas[n.id] ?? { estado: 'sin_conexion' as const };
		const etiqueta = nombreDeConsulta(n.id, d);
		if (c.estado !== 'listo') {
			const detalle = c.motivo ?? 'no se pudo consultar';
			faltantes.push(`${etiqueta}: ${detalle}`);
			faltas.push({ motivo: 'consulta', tipoId: null, tipoNombre: null, documentoId: null, documentoNombre: null, campos: [], etiqueta, detalle, ...(c.porQue ? { porQue: c.porQue } : {}) });
		}
		return {
			id: n.id,
			etiqueta,
			conector: String(d.conector ?? ''),
			operacion: String(d.operacion ?? ''),
			...(c.respuesta?.metodo ? { metodo: c.respuesta.metodo } : {}),
			...(c.respuesta?.ruta ? { ruta: c.respuesta.ruta } : {}),
			campo: campoEnPalabras(d),
			parametros: parametrosParaVer(c.parametros ?? {}, d, prep.documentos),
			estatus: c.respuesta?.estatus ?? null,
			valor: c.estado === 'listo' ? recortar(c.valor ?? '') : null,
			motivo: c.estado === 'listo' ? null : (c.motivo ?? null),
			...(c.estado !== 'listo' && c.porQue ? { porQue: c.porQue } : {}),
			...respuestaGuardada(c.respuesta, topeDeRespuesta)
		};
	});

	return {
		corre: true,
		corrida: {
			resultado: { caso: ev.resultado.caso, texto: ev.resultado.texto },
			valoresFinales,
			detalle: {
				reglas,
				evidencia,
				condicion: ev.resultado.condicion,
				...(ev.resultado.alerta !== null ? { alerta: ev.resultado.alerta } : {}),
				...(ev.resultado.motivos.length ? { motivos: ev.resultado.motivos } : {}),
				faltantes,
				faltas,
				...(consultasDeCorrida.length ? { consultas: consultasDeCorrida } : {})
			}
		}
	};
}

