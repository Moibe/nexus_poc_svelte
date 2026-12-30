/**
 * La lógica del lienzo del motor de reglas, sin nada de pantalla (2026-10-20): qué operadores hay, qué se puede conectar con qué,
 * cuándo dos valores son «iguales» y cómo se evalúa una cadena de reglas. Vive aparte de los componentes para poder probarla sola
 * (`verificar-reglas.mjs`): por eso aquí solo se importan TIPOS, nunca código.
 *
 * El modelo: un PROCESO es un conjunto de reglas y corre sobre un EXPEDIENTE (un conjunto de documentos): cualquiera de la organización, sin
 * limitarse a nada (Moibe, 2026-11-05: se quitaron los expedientes virtuales, y con ellos el «tipo sobre el que corre» el proceso). Los tipos
 * documentales son sus entradas —lo que se pone en el lienzo es el delineador de qué documentos necesita el proceso del expediente—; por cada
 * conexión viaja un CAMPO (no el documento entero) y su tipo de dato decide qué se puede comparar.
 *
 * Por un cable puede viajar:
 *   · un VALOR: un campo suelto, un valor fijo escrito en el lienzo, o el número que entrega una regla (`Cantidad`, `Suma`, `Días entre fechas`,
 *     las cuentas);
 *   · una LISTA de valores: un campo «1 a N» o una columna de un grupo que se repite;
 *   · las FILAS de un grupo que se repite (solo para contarlas);
 *   · un VEREDICTO (pasa / no pasa): lo que entrega una comparación, una pregunta por un documento o un operador lógico;
 *   · el DOCUMENTO entero (el punto «Documento» de un tipo documental): no es ningún dato, solo sirve para preguntar si el
 *     expediente lo trae (`Existe documento`).
 *
 * Los operadores de COMPARACIÓN (igual, distinto, contiene, parecido, mayor, mayor o igual, menor, menor o igual) reciben dos valores y dan un
 * veredicto; «Entre» (2026-11-10) recibe TRES —el valor y sus dos límites— y es el único con una tercera entrada (`c`), y «Números con tolerancia»
 * (NEX-648, 2026-12-10) pasa si el valor se aleja de la referencia, como máximo, el porcentaje de tolerancia de su nodo. Las CUENTAS (NEX-647,
 * 2026-12-10: sumar, restar, multiplicar, dividir y «Porcentaje de») reciben dos números y entregan el que sale, para compararlo o seguir
 * calculando. Los de FECHAS:
 * «Antigüedad contra hoy» (2026-11-10) recibe UNA fecha y la mide contra el día de hoy con el máximo de su nodo («3 meses»), y «Días entre
 * fechas» (NEX-645, 2026-12-10) recibe DOS y entrega cuántos días hay de la primera a la segunda: un número que otra regla compara, y «Fechas con
 * tolerancia» (NEX-646, 2026-12-10) recibe DOS y pasa si coinciden o se llevan, como máximo, los días de tolerancia de su nodo. Los de LISTAS
 * (cantidad, suma, alguno, todos, unicos) reciben una lista: `cantidad` y `suma` entregan un valor (que se puede comparar) y los demás,
 * un veredicto. `Existe documento` recibe un documento entero y dice si el expediente lo trae, y «CLABE válida» (NEX-649, 2026-12-10) recibe un
 * texto y pasa si es una CLABE de 18 dígitos con su dígito verificador correcto. Los LÓGICOS (Y, O, No, Implica) reciben
 * veredictos de otras reglas, y así se encadenan: `Implica` es el «si… entonces…» (si la primera regla pasa, la segunda también debe
 * pasar; si la primera no pasa no hay nada que exigir).
 *
 * Los nodos FINALES (2026-11-03) dicen qué entrega el proceso al terminar. Un VALOR FINAL es un dato que ya no se compara más y que entra,
 * con su nombre, a la lista de valores finales de la corrida; el RESULTADO es la palabra con la que termina el proceso («Aprobado»,
 * «Certificado»…): recibe una regla y guarda un texto para cuando pasa, otro para cuando no y otro para cuando no se puede saber por falta de
 * datos. No entregan nada a otro nodo: solo reciben cable.
 */
import type { TipoDocumentalGuardado } from '$lib/state/configuracion.svelte';

// ── Los nodos del lienzo ─────────────────────────────────────────────────────

/**
 * Lo que lleva un nodo de tipo documental: cuál es y, SOLO mientras está en pantalla, qué campos se ven (`campos`: los puntos de salida
 * `campo` o `grupo.subcampo`, 2026-11-03). Los campos se leen en vivo de la biblioteca. `campos` NO se guarda: `serializarDibujo` solo
 * escribe `tipoId`, y `hidratarDibujo` lo reconstruye con los campos que tienen cable.
 *
 * `version` (2026-11-04, NEX-542) es la versión del tipo con la que se armó el proceso, o con la que se confirmó por última vez: sí se guarda. El nodo
 * enseña ESA versión y, si el tipo ya va en otra, avisa y ofrece usar la nueva (lo cual cuenta como un cambio por guardar). Los procesos de antes no la
 * traen (`undefined`): se enseña la del tipo y no hay aviso, porque no se sabe con cuál se armaron.
 */
export type DatosNodoTipo = { tipoId: string; campos?: string[]; version?: number };

/**
 * En qué estado está, para el lienzo, el tipo documental de un nodo: `activo` es el único que se puede USAR en un proceso (2026-11-05, Moibe:
 * «no deberíamos poder usar en el canvas los tipos documentales que no estén activos»). Un `borrador` todavía no se puede procesar (incluye
 * el activo que está en «Crear nueva versión»: vuelve a `borrador` hasta que se publica), uno `archivado` ya no está en la biblioteca y uno
 * `ausente` ya no existe (lo borraron).
 */
export type EstadoDeTipoEnLienzo = 'activo' | 'borrador' | 'archivado' | 'ausente';
export function estadoDeTipoEnLienzo(tipos: readonly Pick<TipoDocumentalGuardado, 'id' | 'estado'>[], tipoId: string): EstadoDeTipoEnLienzo {
	return tipos.find((t) => t.id === tipoId)?.estado ?? 'ausente';
}

/**
 * Lo que lleva un nodo operador: cuál es y, para los que reciben datos de un documento, los valores de EJEMPLO con los que se
 * prueba la regla (uno por entrada: el lienzo aún no corre sobre un expediente de verdad). Si lo que entra es una LISTA, el ejemplo
 * son varios renglones, uno por elemento. Los operadores lógicos no usan `a` ni `b`. `c` es el ejemplo de la tercera entrada y solo lo lleva un
 * operador que la tiene («Entre»: Valor, Desde y Hasta; ver `usaTerceraEntrada`).
 *
 * «Antigüedad contra hoy» (2026-11-10) lleva además su `maximo` y su `unidad` («3 meses»), que son parte de la regla y se guardan, y `hoy`: la fecha de
 * hoy de EJEMPLO que se escribe en el lienzo para probarla. `hoy` NO se guarda (ni `serializarDibujo` lo escribe ni `hidratarDibujo` lo lee): sin
 * él, la regla se decide con la fecha del día, que es lo que hace una ejecución.
 *
 * «Igual a» (NEX-579, 2026-11-20) lleva `ignorarEscritura`, su casilla «Ignorar mayúsculas, acentos, guiones y espacios»: es parte de la regla y se
 * guarda, pero SOLO cuando está activada (un «Igual a» de antes, sin ella, se guarda exactamente como antes).
 *
 * «Fechas con tolerancia» (NEX-646, 2026-12-10) lleva `tolerancia`: los días que pueden llevarse sus dos fechas. Es parte de la regla y se guarda siempre.
 * «Números con tolerancia» (NEX-648, 2026-12-10) usa la misma llave, pero en porcentaje de la referencia (de 0 a 100, con dos decimales como mucho).
 *
 * «Alguna fila coincide» (NEX-651, 2026-12-10) lleva `columnaB` y `columnaC`: con qué columna del grupo se compara el valor de «Valor» (`b`) y el de
 * «Y también» (`c`). Son el nombre del subcampo en la biblioteca; se guardan solo si se eligieron. También lleva la casilla de «Igual a».
 */
export type DatosNodoOperador = {
	operador: ClaveOperador;
	a: string;
	b: string;
	c?: string;
	minimo?: number;
	maximo?: number;
	unidad?: UnidadDeTiempo;
	hoy?: string;
	tolerancia?: number;
	ignorarEscritura?: boolean;
	columnaB?: string;
	columnaC?: string;
	/** NEX-613: el nombre de negocio de la regla («Vigencia de la INE»). Opcional: sin él, la regla se llama por su operador y su número. */
	nombre?: string;
};

/** La casilla de «Igual a» (NEX-579), con las palabras del ticket. */
export const TEXTO_IGNORAR_ESCRITURA = 'Ignorar mayúsculas, acentos, guiones y espacios';

/**
 * ¿Este nodo es un «Igual a» (o un «Alguna fila coincide», NEX-651) con la casilla activada? Solo cuenta un `true` de verdad: cualquier otra cosa es la
 * casilla apagada.
 */
export function ignoraEscritura(datos: { operador?: unknown; ignorarEscritura?: unknown } | null | undefined): boolean {
	return (datos?.operador === 'igual' || datos?.operador === 'fila_coincide') && datos.ignorarEscritura === true;
}

/** «Alguna fila coincide» (NEX-651): la columna elegida para una de sus entradas de valor (`b` o `c`); vacía si no se eligió. */
export function columnaDeFila(datos: { columnaB?: unknown; columnaC?: unknown } | null | undefined, entrada: 'b' | 'c'): string {
	const v = entrada === 'b' ? datos?.columnaB : datos?.columnaC;
	return typeof v === 'string' && v.trim() ? v : '';
}

/**
 * Cómo se escriben las filas de ejemplo de «Alguna fila coincide» (NEX-651): una por renglón, con lo que trae en la columna de «Valor» y, si hay, en la de
 * «Y también», separado por esta barra («LUIS PÉREZ | cónyuge»). Una ejecución escribe así las filas reales.
 */
export const SEPARADOR_DE_COLUMNAS = '|';

/** Las filas de un ejemplo de «Alguna fila coincide»: un renglón por fila, partido por `SEPARADOR_DE_COLUMNAS` (cada celda sin espacios de más). */
export const filasDeEjemplo = (texto: string): string[][] => lineasDeEjemplo(texto).map((l) => l.split(SEPARADOR_DE_COLUMNAS).map((c) => c.trim()));

/**
 * Un texto reducido a lo que DICE, sin cómo está escrito (NEX-579): sin acentos (ni la tilde de la ñ, como en «Parecido a»), en minúsculas y sin
 * guiones (de cualquier largo: -, ‐, –, —, el signo menos y el guion invisible) ni espacios. Así «ABC-123-D» y «abc 123 d» son el mismo «abc123d».
 */
export function textoSinEscritura(texto: string): string {
	return texto
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLocaleLowerCase('es')
		.replace(/[\s\p{Pd}−­]+/gu, '');
}

/** «Parecido a» (2026-11-10): el porcentaje mínimo de parecido para que pase, cuando el nodo no trae otro. El back usa el mismo (`MINIMO_PARECIDO`). */
export const MINIMO_PARECIDO = 90;

/** Lo que dice un «Parecido a» ya medido: «Pasa: se parecen 96 %» o «No pasa: se parecen 40 % (mínimo 90 %)». Lo usan el nodo y el historial de ejecuciones. */
export function textoDeParecido(estado: 'pasa' | 'no_pasa', medida: { porcentaje: number; minimo: number }): string {
	return estado === 'pasa' ? `Pasa: se parecen ${medida.porcentaje} %` : `No pasa: se parecen ${medida.porcentaje} % (mínimo ${medida.minimo} %)`;
}

/** El mínimo de un nodo «Parecido a»: un entero de 1 a 100; cualquier otra cosa es el de siempre. */
export function minimoDeParecido(datos: { minimo?: unknown } | null | undefined): number {
	const m = datos?.minimo;
	return typeof m === 'number' && Number.isInteger(m) && m >= 1 && m <= 100 ? m : MINIMO_PARECIDO;
}

/** En qué se cuenta el máximo de «Antigüedad contra hoy». La llave va sin ñ (`anios`) porque es lo que se guarda; la persona lee `plural`. */
export type UnidadDeTiempo = 'dias' | 'meses' | 'anios';
export const UNIDADES_DE_TIEMPO: readonly { valor: UnidadDeTiempo; singular: string; plural: string }[] = [
	{ valor: 'dias', singular: 'día', plural: 'días' },
	{ valor: 'meses', singular: 'mes', plural: 'meses' },
	{ valor: 'anios', singular: 'año', plural: 'años' }
];
/** Lo que trae un nodo nuevo de «Antigüedad contra hoy»: 3 meses, como el comprobante «no mayor a tres meses» del diseño. El back usa los mismos. */
export const MAXIMO_ANTIGUEDAD = 3;
export const UNIDAD_ANTIGUEDAD: UnidadDeTiempo = 'meses';
/** El tope del máximo (el back pone el mismo): 9999 de cualquier unidad ya es más de lo que pide una regla. */
export const TOPE_MAXIMO_ANTIGUEDAD = 9999;

/** El máximo de un nodo «Antigüedad contra hoy»: un entero de 1 a 9999; cualquier otra cosa es el de siempre. */
export function maximoDeAntiguedad(datos: { maximo?: unknown } | null | undefined): number {
	const m = datos?.maximo;
	return typeof m === 'number' && Number.isInteger(m) && m >= 1 && m <= TOPE_MAXIMO_ANTIGUEDAD ? m : MAXIMO_ANTIGUEDAD;
}

/** La unidad de un nodo «Antigüedad contra hoy»: días, meses o años; cualquier otra cosa es la de siempre. */
export function unidadDeAntiguedad(datos: { unidad?: unknown } | null | undefined): UnidadDeTiempo {
	const u = datos?.unidad;
	return UNIDADES_DE_TIEMPO.some((x) => x.valor === u) ? (u as UnidadDeTiempo) : UNIDAD_ANTIGUEDAD;
}

/** «1 mes», «3 meses», «1 año», «12 días». */
export function cuantoTiempo(n: number, unidad: UnidadDeTiempo): string {
	const u = UNIDADES_DE_TIEMPO.find((x) => x.valor === unidad) ?? UNIDADES_DE_TIEMPO[1];
	return `${n} ${n === 1 ? u.singular : u.plural}`;
}

/**
 * «Fechas con tolerancia» (NEX-646 «BS-21», 2026-12-10): cuántos días pueden llevarse las dos fechas para que la regla pase. Un nodo nuevo trae 0 —el
 * mismo día, lo más estricto— y la organización escribe los que acepte: así una regla a la que se le olvidó la tolerancia falla a la vista en vez de
 * dejar pasar de más. El back usa los mismos (`TOLERANCIA_FECHAS` y `TOPE_TOLERANCIA_FECHAS` en `servicios/procesos.py`).
 */
export const TOLERANCIA_FECHAS = 0;
export const TOPE_TOLERANCIA_FECHAS = 9999;

/** La tolerancia de un nodo «Fechas con tolerancia»: un entero de 0 a 9999 días; cualquier otra cosa es la de siempre (0). */
export function toleranciaDeFechas(datos: { tolerancia?: unknown } | null | undefined): number {
	const t = datos?.tolerancia;
	return typeof t === 'number' && Number.isInteger(t) && t >= 0 && t <= TOPE_TOLERANCIA_FECHAS ? t : TOLERANCIA_FECHAS;
}

/**
 * Lo que salió de un «Fechas con tolerancia» que ya recibió sus dos fechas: con qué `tolerancia` se decidió y cuántos `dias` hay entre las dos (sin
 * signo: no importa cuál va primero), o por qué no se pudo medir (`motivo`: cuál de las dos no se entiende, o no existe en el calendario).
 */
export type MedidaDeTolerancia = { tolerancia: number; dias?: number; motivo?: 'a_ilegible' | 'b_ilegible' };

/**
 * Lo que dice un «Fechas con tolerancia» ya decidido: «Pasa: es la misma fecha», «Pasa: hay 2 días de diferencia (tolerancia 3 días)» o «No pasa: hay
 * 5 días de diferencia (tolerancia 3 días)». La tolerancia se dice también cuando pasa: «pasa con 2 días de diferencia» sin ella parecería un error.
 * Lo usan el nodo y el historial.
 */
export function textoDeTolerancia(estado: 'pasa' | 'no_pasa', m: MedidaDeTolerancia): string {
	if (m.motivo === 'a_ilegible') return 'No pasa: la fecha de «Fecha A» no se entiende';
	if (m.motivo === 'b_ilegible') return 'No pasa: la fecha de «Fecha B» no se entiende';
	const dias = m.dias ?? 0;
	if (dias === 0) return 'Pasa: es la misma fecha';
	return `${estado === 'pasa' ? 'Pasa' : 'No pasa'}: hay ${cuantoTiempo(dias, 'dias')} de diferencia (tolerancia ${cuantoTiempo(m.tolerancia, 'dias')})`;
}

/**
 * «Números con tolerancia» (NEX-648 «BS-23», 2026-12-10): cuánto puede alejarse el valor de la referencia, en porcentaje DE LA REFERENCIA, para que la
 * regla pase: con 5, un valor de 95 a 105 pasa contra una referencia de 100. Como en «Fechas con tolerancia», un nodo nuevo trae 0 —el mismo número, lo
 * más estricto— y la organización escribe el que acepte. Va de 0 a 100 con dos decimales como mucho (2.5 %). El back usa los mismos
 * (`TOLERANCIA_NUMEROS` y `TOPE_TOLERANCIA_NUMEROS` en `servicios/procesos.py`).
 */
export const TOLERANCIA_NUMEROS = 0;
export const TOPE_TOLERANCIA_NUMEROS = 100;

/** ¿Es una tolerancia en porcentaje que se puede guardar? Un número de 0 a 100 con dos decimales como mucho. */
export function esToleranciaDeNumeros(t: unknown): t is number {
	return typeof t === 'number' && Number.isFinite(t) && t >= 0 && t <= TOPE_TOLERANCIA_NUMEROS && Math.abs(t * 100 - Math.round(t * 100)) < 1e-6;
}

/** La tolerancia de un nodo «Números con tolerancia»: un porcentaje de 0 a 100 con dos decimales como mucho; cualquier otra cosa es la de siempre (0). */
export function toleranciaDeNumeros(datos: { tolerancia?: unknown } | null | undefined): number {
	const t = datos?.tolerancia;
	return esToleranciaDeNumeros(t) ? Math.round(t * 100) / 100 : TOLERANCIA_NUMEROS;
}

/**
 * Lo que escribe la persona en la caja de tolerancia, ya como porcentaje: «5», «2.5», «2,5» o «5 %». `null` si no es uno que se pueda guardar
 * (vacío, letras, negativo, más de 100 o más de dos decimales): la caja vuelve entonces a la que tenía.
 */
export function leerToleranciaDeNumeros(escrito: string): number | null {
	const m = /^(\d{1,3})(?:[.,](\d{1,2}))?\s*%?$/.exec(escrito.trim());
	if (!m) return null;
	const n = Number(`${m[1]}.${m[2] ?? '0'}`);
	return esToleranciaDeNumeros(n) ? n : null;
}

/** «5 %», «2.5 %». */
export const comoPorcentaje = (n: number): string => `${n} %`;

/**
 * Lo que salió de un «Números con tolerancia» que ya recibió sus dos números: con qué `tolerancia` se decidió y cuánto se aleja el valor de la
 * referencia, en porcentaje de ella (`porcentaje`, sin signo), o por qué no se pudo medir (`motivo`): uno de los dos no es un número, o la referencia
 * es 0 y el valor no (no hay porcentaje de 0 que mida esa distancia).
 */
export type MedidaDeToleranciaNumerica = { tolerancia: number; porcentaje?: number; motivo?: 'a_no_es_numero' | 'b_no_es_numero' | 'referencia_cero' };

/**
 * La diferencia en porcentaje como se lee: con dos decimales, salvo que con dos se vea mal. Una diferencia mínima pero real no se dice «0 %» (sería
 * «son el mismo número») y una que no pasa no se dice igual a la tolerancia («difieren 5 % (tolerancia 5 %)» y no pasa parecería un error): en esos
 * casos lleva los decimales que hagan falta, hasta 10.
 */
function porcentajeComoTexto(p: number, tolerancia: number, pasa: boolean): string {
	let decimales = 2;
	const corto = () => Number(numeroComoTexto(p, decimales));
	while (decimales < 10 && ((p > 0 && corto() === 0) || (!pasa && corto() <= tolerancia))) decimales++;
	return numeroComoTexto(p, decimales);
}

/**
 * Lo que dice un «Números con tolerancia» ya decidido: «Pasa: son el mismo número», «Pasa: difieren 1.8 % de la referencia (tolerancia 5 %)» o «No pasa:
 * difieren 18.77 % de la referencia (tolerancia 5 %)». Como en las fechas, la tolerancia se dice también cuando pasa. Lo usan el nodo y el historial.
 */
export function textoDeToleranciaNumerica(estado: 'pasa' | 'no_pasa', m: MedidaDeToleranciaNumerica): string {
	if (m.motivo === 'a_no_es_numero') return 'No pasa: «Valor» no es un número';
	if (m.motivo === 'b_no_es_numero') return 'No pasa: «Referencia» no es un número';
	if (m.motivo === 'referencia_cero') return 'No pasa: la referencia es 0, y entonces el valor también tendría que ser 0';
	const p = m.porcentaje ?? 0;
	if (p === 0) return 'Pasa: son el mismo número';
	const pasa = estado === 'pasa';
	const cuanto = porcentajeComoTexto(p, m.tolerancia, pasa);
	return `${pasa ? 'Pasa' : 'No pasa'}: difieren ${cuanto === '0' ? 'menos de 0.0000000001' : cuanto} % de la referencia (tolerancia ${comoPorcentaje(m.tolerancia)})`;
}

/** La zona en la que se cuenta «hoy»: las organizaciones de Biblioratum están en México, y el servidor no necesariamente lo está. */
export const ZONA_DE_HOY = 'America/Mexico_City';

/** La fecha de hoy (aaaa-mm-dd) en `ZONA_DE_HOY`: a las 7 de la noche en México ya es mañana en UTC, y eso no debe cambiar una antigüedad. */
export function fechaDeHoy(ahora: Date = new Date(), zona: string = ZONA_DE_HOY): string {
	const partes = new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(ahora);
	const de = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? '';
	return `${de('year')}-${de('month')}-${de('day')}`;
}

/**
 * Lo que salió de una «Antigüedad contra hoy» ya decidida: con qué hoy, máximo y unidad se decidió y cuánto tiene la fecha (`edad`: «tiene 1 mes»,
 * «tiene 3 meses y 4 días», «es de hoy»). Si no hubo edad que medir, `motivo` dice por qué no pasó: la fecha (o el hoy de ejemplo) no se entiende, o la
 * fecha es posterior a hoy.
 */
export type MedidaDeAntiguedad = {
	hoy: string;
	maximo: number;
	unidad: UnidadDeTiempo;
	edad?: string;
	motivo?: 'fecha_ilegible' | 'hoy_ilegible' | 'futura';
};

/** Lo que dice una «Antigüedad contra hoy» ya decidida: «Pasa: tiene 1 mes» o «No pasa: tiene 4 meses y 2 días (máximo 3 meses)». Lo usan el nodo y el historial. */
export function textoDeAntiguedad(estado: 'pasa' | 'no_pasa', m: MedidaDeAntiguedad): string {
	if (m.motivo === 'futura') return 'No pasa: la fecha es posterior a hoy';
	if (m.motivo === 'fecha_ilegible') return 'No pasa: la fecha no se entiende';
	if (m.motivo === 'hoy_ilegible') return 'No pasa: la fecha de hoy no se entiende';
	return estado === 'pasa' ? `Pasa: ${m.edad ?? ''}` : `No pasa: ${m.edad ?? ''} (máximo ${cuantoTiempo(m.maximo, m.unidad)})`;
}

/**
 * Lo que dijo la IA de un par de textos (`POST /procesos/parecido` de nexus_back): `porcentaje` de 0 a 100 y la `razon` en una frase. Se guardan por
 * `llaveDeParecido`, la misma llave que usa el back. `sinIA` marca la medida que no vino de la IA (`MISMO_TEXTO`): ahí la pantalla no dice «IA:».
 */
export type MedidaDeParecido = { porcentaje: number; razon: string; sinIA?: true };
export type Parecidos = Readonly<Record<string, MedidaDeParecido>>;

/**
 * Cómo se comparan los textos de un «Parecido a»: en mayúsculas, sin acentos (ni la tilde de la ñ) y sin espacios de más. «Pérez  lópez» → «PEREZ LOPEZ».
 * Existe porque la forma de escribir le cambiaba la respuesta a la IA (2026-11-10, Moibe: «KEYSI» contra «KEISY» no pasaba y «Keysi» contra «KEISY»
 * sí): el back le pregunta SIEMPRE con los textos así (`parecido.comparable`, la misma regla), y aquí sirve para que las variantes compartan la medida.
 */
export function textoComparable(texto: string): string {
	return texto.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().split(/\s+/).filter(Boolean).join(' ');
}

/** El par visto como se compara: simétrico («A ~ B» es «B ~ A») y sin importar mayúsculas, acentos ni espacios. */
export function llaveDeParecido(a: string, b: string): string {
	const x = textoComparable(a);
	const y = textoComparable(b);
	return JSON.stringify(x <= y ? [x, y] : [y, x]);
}

/** Dos textos que solo se escriben distinto (mayúsculas, acentos, espacios) son el mismo texto: 100 sin preguntarle a la IA. El back contesta igual. */
export const MISMO_TEXTO: MedidaDeParecido = { porcentaje: 100, razon: 'Es el mismo texto: solo cambian mayúsculas, acentos o espacios.', sinIA: true };

/** Lo que lleva un nodo de valor fijo: de qué clase es y el valor. A diferencia de un ejemplo, éste es parte de la regla. */
export type DatosNodoConstante = { familia: Familia; valor: string };

/**
 * Lo que lleva un nodo «Valor final»: el nombre con el que entra a la lista de valores finales de la corrida (vacío = el que el lienzo le da por
 * su número, ver `nombreDeValorFinal`) y, como un operador, el valor de EJEMPLO con que se prueba (`a`; solo se escribe cuando lo que le llega es
 * un campo: un valor fijo o una regla ya traen el suyo).
 */
export type DatosNodoValorFinal = { nombre: string; a: string };

/**
 * Los casos con que puede terminar un proceso: la regla que decide pasa (`si`), no pasa (`no`) o no se puede saber por falta de datos (`sin`). Desde el
 * 2026-12-10 (NEX-650 «BS-25»: «no hay niveles como Alerta») hay un cuarto, `alerta`: la regla que decide pasa, pero la que se conecta a la segunda
 * entrada del Resultado («Alerta») no pasa o le faltan datos. Solo puede salir si esa entrada tiene cable.
 */
export type CasoDelResultado = 'si' | 'no' | 'sin' | 'alerta';

/** Las palabras de los cuatro casos, ya completas (las que la organización no escribió, las de siempre). */
export type PalabrasDelResultado = Record<CasoDelResultado, string>;

/**
 * Lo que lleva el nodo «Resultado»: la palabra de cada caso, escrita por la organización («Aprobado», «Certificado»…). La de `alerta` es opcional al
 * guardar: solo la traen los procesos que la usan (`serializarDibujo`), así un Resultado de antes se guarda igual.
 */
export type DatosNodoResultado = Record<'si' | 'no' | 'sin', string> & { alerta?: string; decidir?: CasoDelResultado[] };

/**
 * HU 7 de HITL (NEX-624, 2026-12-14): las salidas del Resultado marcadas «Requiere decisión humana», tal como se guardan: solo casos que existen, en el
 * orden de los casos y sin repetir; la de `alerta` solo si el proceso la usa. Una ejecución que termina en una de ellas deja el expediente «Por decidir».
 */
export function salidasPorDecidir(marcadas: unknown, usaAlerta = true): CasoDelResultado[] {
	if (!Array.isArray(marcadas)) return [];
	return (['si', 'no', 'sin', 'alerta'] as const).filter((c) => marcadas.includes(c) && (c !== 'alerta' || usaAlerta));
}

// ── «Consultar API» (2026-12-04, Moibe: «haz que el motor de reglas pueda consultar un conector») ─────────────────────────────
//
// Un nodo que llama a una operación de un CONECTOR de la organización (una API de un tercero dada de alta en Configuración › Conectores) con los
// valores que le llegan por sus entradas —una por parámetro de la operación: un campo de un documento, un valor fijo, lo que calculó una regla o el
// dato de otra consulta— y entrega UN dato de la respuesta (`campo`: una ruta con puntos, «datos.0.estatus»; `$estatus`: el código con que respondió)
// de la clase que se diga (`familia`), para compararlo en cualquier regla como si fuera un campo. Así se valida un RFC contra un padrón, o se compara el
// nombre que da un registro con el de la INE.
//
// Como «Parecido a», `evaluar` NO llama a nadie: recibe las respuestas ya pedidas (`Consultas`, por `llaveDeConsulta`) y, si a una consulta le falta la
// suya, la deja «sin valores» y la pone en `consultasPendientes`. Quien llama la pide y vuelve a evaluar: el lienzo (con los valores de ejemplo) y la
// ejecución (con los reales, en el servidor del front). Del conector y la operación el nodo guarda una FOTO (nombres y parámetros), así el lienzo se lee
// aunque el conector cambie o se borre.

/**
 * Un parámetro de la operación, como lo guarda el nodo: su nombre (el del punto de entrada, `p:<nombre>`), si es obligatorio y, solo cuando lo es,
 * si pide un ARCHIVO (NEX-680: el de una operación POST). A uno de archivo se le conecta el punto «Documento» de un tipo documental, y su valor es el id
 * de ese documento: los bytes los manda nexus_back.
 */
export type ParametroDeConsulta = { nombre: string; requerido: boolean; archivo?: true };

/** Lo que lleva un nodo «Consultar API». Los ejemplos de los parámetros que llegan de un campo van en `p:<nombre>` (como `a` y `b` de un operador). */
export type DatosNodoConsulta = {
	conectorId: string;
	conector: string;
	operacionId: string;
	operacion: string;
	parametros: ParametroDeConsulta[];
	campo: string;
	familia: Familia;
	[ejemplo: `p:${string}`]: string;
};

/** El punto de entrada de un parámetro. */
export const handleDeParametro = (nombre: string) => `p:${nombre}`;
/** El «dato» especial de una respuesta: el código HTTP con que respondió la API (200, 404…). */
export const CAMPO_ESTATUS = '$estatus';
/** Hasta cuánto se toma de un dato que es un objeto o una lista entera (se entrega como JSON). */
export const TOPE_VALOR_DE_CONSULTA = 2000;

/** Lo que respondió una API a una consulta (lo que devuelve `/conectores/<id>/consultar`, sin lo que no hace falta). */
export type RespuestaDeConsulta = {
	ok: boolean;
	/** El código con que respondió; `null` si no hubo respuesta (no se le pudo llamar, tardó de más, su credencial venció): `error` dice por qué. */
	estatus: number | null;
	json?: unknown;
	error: string | null;
	/** La llamada no se hizo, o no sirvió, por la credencial del conector: su fecha pasó, no se consiguió el token o la API respondió 401 (NEX-679). */
	credencialVencida?: boolean;
	/** No se llegó a llamar a la API por los valores que llevaba: uno falta, no es del tipo que pide o su archivo no se pudo leer (NEX-680). */
	sinLlamar?: boolean;
	/** Para el historial (NEX-678): con qué método y a qué ruta se llamó, y lo que respondió si no era JSON. */
	metodo?: 'GET' | 'POST';
	ruta?: string;
	cuerpo?: string;
};
/** Las respuestas ya pedidas, por `llaveDeConsulta`. */
export type Consultas = Readonly<Record<string, RespuestaDeConsulta>>;
/** Una consulta que falta pedir. */
export type PedidoDeConsulta = { llave: string; conectorId: string; operacionId: string; parametros: Record<string, string> };

/** La llave de una consulta: el conector, la operación y los parámetros (en orden de nombre). Dos nodos que piden lo mismo comparten respuesta. */
export function llaveDeConsulta(conectorId: string, operacionId: string, parametros: Record<string, string>): string {
	return JSON.stringify([conectorId, operacionId, Object.entries(parametros).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))]);
}

/**
 * El dato que está en `ruta` dentro de una respuesta JSON, como texto: «nombre», «datos.0.estatus» o «datos[0].estatus»; vacía, la respuesta entera.
 * Un número o un sí/no se entregan como se escriben («21.5», «true»); un objeto o una lista, como JSON (recortado). `null` si ahí no hay nada.
 */
export function valorEnRuta(json: unknown, ruta: string): string | null {
	let actual: unknown = json;
	const partes = ruta.replace(/\[(\d+)\]/g, '.$1').split('.').map((p) => p.trim()).filter(Boolean);
	for (const parte of partes) {
		if (Array.isArray(actual) && /^\d+$/.test(parte)) actual = actual[Number(parte)];
		else if (actual !== null && typeof actual === 'object' && !Array.isArray(actual)) actual = (actual as Record<string, unknown>)[parte];
		else return null;
	}
	if (actual === null || actual === undefined) return null;
	if (typeof actual === 'string') return actual;
	if (typeof actual === 'number' || typeof actual === 'boolean') return String(actual);
	return JSON.stringify(actual).slice(0, TOPE_VALOR_DE_CONSULTA);
}

/**
 * Las rutas de los datos sueltos (texto, número, sí/no) de una respuesta JSON, para sugerirlas en el nodo: «nombre», «datos.0.estatus». De una lista
 * solo se mira el primer elemento; hasta `tope` rutas y 6 niveles.
 */
export function rutasDeRespuesta(json: unknown, tope = 40): string[] {
	const rutas: string[] = [];
	const recorrer = (v: unknown, prefijo: string, nivel: number) => {
		if (rutas.length >= tope || nivel > 6) return;
		if (Array.isArray(v)) {
			if (v.length > 0) recorrer(v[0], prefijo ? `${prefijo}.0` : '0', nivel + 1);
		} else if (v !== null && typeof v === 'object') {
			for (const [k, hijo] of Object.entries(v as Record<string, unknown>)) recorrer(hijo, prefijo ? `${prefijo}.${k}` : k, nivel + 1);
		} else if (v !== null && v !== undefined && prefijo) rutas.push(prefijo);
	};
	recorrer(json, '', 0);
	return rutas.slice(0, tope);
}

/**
 * Por qué una consulta no entregó su dato: le faltó un parámetro o el que llevaba no servía, así que la API no se llamó (`parametro`, NEX-680); la credencial
 * del conector no sirve (`credencial`, NEX-679); la API no contestó o no pudo (`sin_respuesta`: no respondió, tardó de más, 5xx, 408 o 429; NEX-678), o
 * contestó y ese dato no venía (`sin_dato`).
 */
export type PorQueSinDato = 'parametro' | 'credencial' | 'sin_respuesta' | 'sin_dato';

/** Cómo salió un nodo «Consultar API» al evaluar: `listo` (con su dato), `sin_valores` (falta un valor, la respuesta o el dato en ella; `motivo`) o `sin_conexion`. */
export type EvaluacionDeConsulta = {
	estado: 'listo' | 'sin_valores' | 'sin_conexion';
	valor?: string;
	/** Por qué no hay dato, en palabras (cuando se sabe), y de qué clase es ese porqué. */
	motivo?: string;
	porQue?: PorQueSinDato;
	/** La llave y los parámetros con que se pidió (o se pediría). */
	llave?: string;
	parametros?: Record<string, string>;
	respuesta?: RespuestaDeConsulta;
};

/** «Consultar API #2» o, con conector, «Padrón SAT #2»: cómo se habla de un nodo de consulta en avisos y en el historial. */
export const nombreDeConsulta = (nodoId: string, datos: { conector?: unknown } | null | undefined): string => {
	const conector = typeof datos?.conector === 'string' ? datos.conector.trim() : '';
	return `${conector ? `Consulta a «${conector}»` : 'Consultar API'} #${numeroDeOperador(nodoId)}`;
};

/** Los parámetros guardados en un nodo, ya limpios (lo que no se entiende se deja fuera). */
export function parametrosDeConsulta(datos: { parametros?: unknown } | null | undefined): ParametroDeConsulta[] {
	const crudos = Array.isArray(datos?.parametros) ? datos.parametros : [];
	return crudos.flatMap((p): ParametroDeConsulta[] =>
		p && typeof p === 'object' && typeof (p as { nombre?: unknown }).nombre === 'string'
			? [
					{
						nombre: (p as { nombre: string }).nombre,
						requerido: (p as { requerido?: unknown }).requerido === true,
						// Solo si lo es: un proceso de antes de NEX-680 se guarda igual (y su huella no cambia).
						...((p as { archivo?: unknown }).archivo === true ? { archivo: true as const } : {})
					}
				]
			: []
	);
}

/** Lo que vale un parámetro de archivo cuando el expediente no trae el documento (al ejecutar) o cuando el ejemplo dice que no lo trae (en el lienzo). */
export const SIN_ARCHIVO = 'no';
/** El valor de un parámetro de archivo al ejecutar es el id de un documento; en el lienzo es solo «el expediente lo trae» o nada: no hay qué mandar. */
const esIdDeDocumento = (valor: string) => valor.startsWith('documento-');
/** Lo que dice en el lienzo una consulta que manda un archivo: ahí no hay documento, así que se consulta al ejecutar. */
export const SE_CONSULTA_AL_EJECUTAR = 'Se consulta al ejecutar el proceso, con el archivo del documento.';

/** Una API que contestó esto no pudo atender la llamada (se cayó, tardó de más o pidió esperar): no es un dato sobre el documento (NEX-678). */
const noPudoContestar = (estatus: number) => estatus >= 500 || estatus === 408 || estatus === 429;

/**
 * Por qué una respuesta no sirve para tomar NINGÚN dato de ella (ni su código): la API no se llamó o no contestó, la credencial del conector no sirve o la
 * API no pudo atenderla. `null` si sirve: que la API conteste 404 a un RFC que no conoce sí es un dato. Lo dicen igual el lienzo y el historial.
 */
export function respuestaInservible(r: RespuestaDeConsulta): { porQue: PorQueSinDato; motivo: string } | null {
	if (r.estatus === null) {
		const error = r.error?.trim() || 'La API no respondió.';
		if (r.credencialVencida) return { porQue: 'credencial', motivo: `Credencial vencida. ${error}` };
		return { porQue: r.sinLlamar ? 'parametro' : 'sin_respuesta', motivo: error };
	}
	if (r.credencialVencida) return { porQue: 'credencial', motivo: `Credencial vencida o rechazada: la API respondió ${r.estatus} con la credencial del conector.` };
	if (noPudoContestar(r.estatus)) return { porQue: 'sin_respuesta', motivo: `La API no pudo contestar: respondió ${r.estatus}.` };
	return null;
}

/** Los tipos de nodo que registra el lienzo (`nodeTypes`). */
export const NODO_TIPO = 'tipo-documental';
export const NODO_OPERADOR = 'operador';
export const NODO_CONSTANTE = 'constante';
export const NODO_VALOR_FINAL = 'valor-final';
export const NODO_RESULTADO = 'resultado-final';
export const NODO_CONSULTA = 'consulta';

/** Con qué se arrastra algo desde la paleta hasta el lienzo (`DataTransfer`). */
export const MIME_TIPO_DOCUMENTAL = 'application/x-nexusdoc-tipo-documental';
export const MIME_OPERADOR = 'application/x-nexusdoc-operador';
export const MIME_CONSTANTE = 'application/x-nexusdoc-constante';
export const MIME_VALOR_FINAL = 'application/x-nexusdoc-valor-final';
export const MIME_RESULTADO = 'application/x-nexusdoc-resultado-final';
export const MIME_CONSULTA = 'application/x-nexusdoc-consulta';

/** Los dos nodos finales reciben UN cable, por este punto, y no entregan nada. */
export const ENTRADA_FINAL = 'a';
/**
 * La segunda entrada del Resultado, opcional (NEX-650 «BS-25»): una regla que, si NO pasa (o le faltan datos) cuando la condición sí se cumple, hace que
 * el proceso termine con la palabra de `alerta` en lugar de la de `si`. Para lo que pide atención sin rechazar (RF-15: ingresos que difieren más de 5 %).
 */
export const ENTRADA_ALERTA = 'alerta';
/** Un proceso termina con UNA palabra, así que el nodo del resultado es único y su id es fijo (como el de un tipo documental, que sale del tipo). */
export const ID_NODO_RESULTADO = 'resultado-final';

/** Lo que dice cada caso del resultado mientras la organización no escriba otra cosa. */
export const TEXTOS_DEL_RESULTADO: Readonly<PalabrasDelResultado> = { si: 'Aprobado', no: 'Rechazado', sin: 'Sin datos', alerta: 'Alerta' };
/** Los casos del resultado, en el orden en que se muestran, con cómo se le llama a cada uno. «Con alerta» va junto a «se cumple»: es un «sí, pero». */
export const CASOS_DEL_RESULTADO: readonly { caso: CasoDelResultado; etiqueta: string }[] = [
	{ caso: 'si', etiqueta: 'Si se cumple' },
	{ caso: 'alerta', etiqueta: 'Si se cumple, con alerta' },
	{ caso: 'no', etiqueta: 'Si no se cumple' },
	{ caso: 'sin', etiqueta: 'Si faltan datos' }
];
/** Lo que cabe en el nombre de un valor final y en cada palabra del resultado (el back pone los mismos topes). */
export const MAX_NOMBRE_FINAL = 80;
export const MAX_TEXTO_RESULTADO = 60;

/** El punto por el que un operador entrega su resultado (un veredicto o un valor, según el operador). */
export const SALIDA_RESULTADO = 'resultado';
/** El punto por el que un valor fijo entrega su valor. */
export const SALIDA_VALOR = 'valor';
/**
 * El punto por el que un tipo documental entrega el DOCUMENTO entero (no un campo). Comparte nodo con los puntos de los campos, que
 * se llaman como el campo, así que su id tiene que ser uno que ningún campo se ponga: lleva una arroba. (Como con «grupo.subcampo»,
 * un campo que se llamara exactamente así chocaría; el nombre de un campo no se restringe, pero nadie escribe eso.)
 */
export const HANDLE_DOCUMENTO = '@documento';

/**
 * Lo que un ARCHIVO dice de sí mismo, para usarlo en una regla (NEX-694, 2026-12-29): cuándo se creó, cuándo se modificó y con qué programa. Son puntos del
 * nodo de un tipo documental, como sus campos, y entregan un valor suelto; llevan arroba por lo mismo que `HANDLE_DOCUMENTO`. Son iguales para todos los
 * tipos: no están en la biblioteca, los trae el archivo. Espejo de `metadatos_archivo.SALIDAS` de nexus_back.
 *
 * Los metadatos siguen sin marcar nada por sí solos (Moibe, 2026-12-26): qué alertar lo decide quien arma la regla. Las fechas se comparan por DÍA, como
 * todas las del motor: lo modificado el mismo día en que se creó no cuenta como un cambio.
 */
export const METADATOS_DEL_ARCHIVO = [
	{ punto: '@archivo.creadoEn', llave: 'creadoEn', etiqueta: 'Fecha de creación', campo: 'Fecha de creación del archivo', tipoDato: 'fecha' },
	{ punto: '@archivo.modificadoEn', llave: 'modificadoEn', etiqueta: 'Fecha de modificación', campo: 'Fecha de modificación del archivo', tipoDato: 'fecha' },
	{ punto: '@archivo.programa', llave: 'programa', etiqueta: 'Programa o equipo', campo: 'Programa o equipo del archivo', tipoDato: 'texto' }
] as const;

/** El metadato del archivo que sale por ese punto; `undefined` si el punto es de un campo o del documento entero. */
export const metadatoDe = (punto: string | null | undefined) => METADATOS_DEL_ARCHIVO.find((m) => m.punto === punto);

/** Con qué llave el lienzo le ofrece a sus nodos lo que evaluó (`getContext`). */
export const CLAVE_VEREDICTOS = 'nexusdoc-veredictos';

/**
 * Un proceso corre sobre un expediente, o sea un conjunto de documentos, así que cada tipo documental aparece UNA vez: el nodo
 * «Acta constitutiva» es el acta de ESTE expediente. De ahí que el id del nodo salga del tipo y no se pueda repetir.
 */
export const idNodoDeTipo = (tipoId: string) => `tipo-${tipoId}`;

/** El número con el que se distingue un operador, un valor fijo o un valor final de otro del mismo tipo («Igual a #2», «Valor fijo #1», «Valor final #3»). */
export const numeroDeOperador = (nodoId: string) => nodoId.replace(/^(operador|constante|valor-final|consulta)-/, '');

/**
 * Las palabras de un resultado tal como se guardan: sin espacios de más y, si una quedó vacía o no es texto, la de siempre (`TEXTOS_DEL_RESULTADO`).
 * Un resultado sin palabra para algún caso no diría nada cuando le tocara.
 */
export function textosDelResultado(datos: Partial<Record<CasoDelResultado, unknown>> | null | undefined): PalabrasDelResultado {
	const de = (caso: CasoDelResultado) => {
		const texto = datos?.[caso];
		return typeof texto === 'string' && texto.trim() ? texto.trim().slice(0, MAX_TEXTO_RESULTADO) : TEXTOS_DEL_RESULTADO[caso];
	};
	return { si: de('si'), no: de('no'), sin: de('sin'), alerta: de('alerta') };
}

// ── El nombre de una regla (NEX-613, 2026-11-26) ───────────────────────────────

/** Tope del nombre propio de una regla (igual que nexus_back, `procesos.MAX_NOMBRE_REGLA`). */
export const MAX_NOMBRE_REGLA = 80;

/** El nombre propio de una regla, sin espacios de más; vacío o de puros espacios cuenta como sin nombre (''). */
export const nombrePropioDeRegla = (datos: { nombre?: unknown } | null | undefined): string =>
	typeof datos?.nombre === 'string' ? datos.nombre.split(/\s+/).filter(Boolean).join(' ') : '';

/** «Igual a #2»: cómo se llama una regla por su operador y su número (lo de siempre, y lo que se lee si no tiene nombre propio). */
export const tipoDeRegla = (nodoId: string, datos: { operador?: unknown } | null | undefined): string =>
	`${operadorDe(String(datos?.operador ?? ''))?.etiqueta ?? 'Regla'} #${numeroDeOperador(nodoId)}`;

/**
 * El nombre con que se habla de una regla en el lienzo, en sus avisos, en el detalle de una ejecución y en la búsqueda: el que le pusieron
 * («Vigencia de la INE») o, sin nombre, el de siempre («Igual a #2»).
 */
export const nombreDeRegla = (nodoId: string, datos: { nombre?: unknown; operador?: unknown } | null | undefined): string =>
	nombrePropioDeRegla(datos) || tipoDeRegla(nodoId, datos);

/** Las reglas cuyo nombre propio choca con el de otra del mismo proceso (sin distinguir mayúsculas ni espacios de más). Las que no tienen nombre no chocan. */
export function reglasRepetidas(nodos: readonly NodoMinimo[]): Set<string> {
	const porNombre = new Map<string, string[]>();
	for (const n of nodos) {
		if (n.type !== NODO_OPERADOR) continue;
		const nombre = nombrePropioDeRegla(n.data as { nombre?: unknown }).toLocaleLowerCase('es');
		if (!nombre) continue;
		porNombre.set(nombre, [...(porNombre.get(nombre) ?? []), n.id]);
	}
	return new Set([...porNombre.values()].flatMap((ids) => (ids.length > 1 ? ids : [])));
}

/** El nombre con el que un valor final entra a la lista de la corrida: el que se escribió o, sin nombre, «Valor final #N» (su número). */
export const nombreDeValorFinal = (nodoId: string, datos: { nombre?: unknown } | null | undefined): string =>
	(typeof datos?.nombre === 'string' ? datos.nombre.trim() : '') || `Valor final #${numeroDeOperador(nodoId)}`;

// ── Dónde cabe un nodo nuevo ─────────────────────────────────────────────────

/** Un rectángulo del lienzo, en sus coordenadas: esquina de arriba a la izquierda y tamaño. */
export type Caja = { x: number; y: number; ancho: number; alto: number };

/** El aire que se deja entre dos tarjetas, en píxeles del lienzo. */
export const MARGEN_ENTRE_NODOS = 24;

const seTocan = (a: Caja, b: Caja, margen: number) =>
	a.x < b.x + b.ancho + margen && b.x < a.x + a.ancho + margen && a.y < b.y + b.alto + margen && b.y < a.y + a.alto + margen;

/**
 * Dónde poner un nodo nuevo para que no tape a otro (2026-11-04, NEX-540). Se parte de donde se soltó (o del centro, si se pulsó en la paleta): si ahí
 * no estorba a nadie, se queda; si no, se corre a la derecha de lo que tapaba, y así hasta que quepa. Solo avanza hacia la derecha, así que siempre
 * termina. Mover una tarjeta que ya está puesta no pasa por aquí: se puede dejar donde se quiera.
 */
export function posicionLibre(deseada: { x: number; y: number }, tamano: { ancho: number; alto: number }, ocupadas: readonly Caja[], margen = MARGEN_ENTRE_NODOS): { x: number; y: number } {
	let x = deseada.x;
	for (let vuelta = 0; vuelta <= ocupadas.length; vuelta++) {
		const mia: Caja = { x, y: deseada.y, ...tamano };
		const estorba = ocupadas.filter((o) => seTocan(mia, o, margen));
		if (estorba.length === 0) return { x, y: deseada.y };
		x = Math.max(...estorba.map((o) => o.x + o.ancho)) + margen;
	}
	return { x, y: deseada.y };
}

/** Una tarjeta del lienzo, y si la dejó ahí una persona (la soltó o la movió) o la puso el lienzo (un clic en la paleta, el alta del proceso). */
export type Tarjeta = Caja & { id: string; aMano: boolean };

/**
 * Qué tarjetas se corren, y a dónde, cuando `id` creció (se eligió la operación de «Consultar API», se agregaron campos) y tapó a otra (2026-12-26).
 * Se corre la que creció; si la puso ahí una persona, se corren las tapadas que puso el lienzo. Lo que alguien colocó a mano no se mueve nunca. Las que
 * ya se tocaban antes de crecer (`antes` es lo que medía) se quedan como están: así las dejó la persona.
 */
export function acomodarAlCrecer(id: string, antes: { ancho: number; alto: number }, tarjetas: readonly Tarjeta[]): Map<string, { x: number; y: number }> {
	const movidas = new Map<string, { x: number; y: number }>();
	const yo = tarjetas.find((t) => t.id === id);
	if (!yo) return movidas;
	const tapadas = tarjetas.filter((t) => t.id !== id && seTocan(yo, t, 0) && !seTocan({ ...yo, ...antes }, t, 0));
	if (tapadas.length === 0) return movidas;
	let cajas = [...tarjetas];
	for (const t of yo.aMano ? tapadas.filter((x) => !x.aMano) : [yo]) {
		const lugar = posicionLibre(t, { ancho: t.ancho, alto: t.alto }, cajas.filter((o) => o.id !== t.id));
		movidas.set(t.id, lugar);
		cajas = cajas.map((o) => (o.id === t.id ? { ...o, ...lugar } : o));
	}
	return movidas;
}

/** A qué se conecta un nodo: cada cable que sale de él, con el nombre del nodo de destino y de su entrada («Igual a #1», «Entrada A»). */
export type UsoDeNodo = { destino: string; entrada: string | null };

/**
 * Los usos de un nodo: lo que se desconecta si se quita (2026-11-04, NEX-543). Sirve para avisar antes de quitar un tipo documental que ya está
 * en uso, diciendo qué reglas se quedan sin esa entrada.
 */
export function usosDeNodo(nodoId: string, nodes: readonly NodoMinimo[], edges: readonly Conexion[]): UsoDeNodo[] {
	const nombreDe = (n: NodoMinimo): string => {
		if (n.type === NODO_OPERADOR) return nombreDeRegla(n.id, n.data as { nombre?: unknown; operador?: unknown });
		if (n.type === NODO_CONSTANTE) return `Valor fijo #${numeroDeOperador(n.id)}`;
		if (n.type === NODO_VALOR_FINAL) return `Valor final «${nombreDeValorFinal(n.id, n.data)}»`;
		if (n.type === NODO_RESULTADO) return 'Resultado';
		if (n.type === NODO_CONSULTA) return nombreDeConsulta(n.id, n.data);
		return n.id;
	};
	const usos: UsoDeNodo[] = [];
	for (const e of edges) {
		if (e.source !== nodoId) continue;
		const destino = nodes.find((n) => n.id === e.target);
		if (!destino) continue;
		const entrada =
			destino.type === NODO_CONSULTA && e.targetHandle?.startsWith('p:')
				? e.targetHandle.slice(2)
				: (operadorDelNodo(destino)?.entradas.find((x) => x.id === e.targetHandle)?.etiqueta ?? null);
		usos.push({ destino: nombreDe(destino), entrada });
	}
	return usos;
}

// ── Qué es comparable con qué ────────────────────────────────────────────────

/** Dos campos se pueden comparar si son de la misma familia: un número con una moneda sí, un texto con una fecha no. */
export type Familia = 'texto' | 'numero' | 'fecha' | 'booleano';

/** Las clases que se le pueden dar a un valor fijo, para el desplegable. */
export const FAMILIAS_DE_VALOR_FIJO: readonly { valor: Familia; etiqueta: string }[] = [
	{ valor: 'texto', etiqueta: 'Texto' },
	{ valor: 'numero', etiqueta: 'Número' },
	{ valor: 'fecha', etiqueta: 'Fecha' },
	{ valor: 'booleano', etiqueta: 'Sí / no' }
];

/** `null` para lo que no es UN valor (el grupo de campos). */
export function familiaDe(tipoDato: string): Familia | null {
	switch (tipoDato) {
		case 'texto':
		case 'lista':
			return 'texto';
		case 'numero':
		case 'moneda':
			return 'numero';
		case 'fecha':
			return 'fecha';
		case 'booleano':
			return 'booleano';
		default:
			return null;
	}
}

const esFamilia = (v: unknown): v is Familia => v === 'texto' || v === 'numero' || v === 'fecha' || v === 'booleano';

const NOMBRE_DE_FAMILIA: Record<Familia, string> = { texto: 'un texto', numero: 'un número', fecha: 'una fecha', booleano: 'un sí/no' };
const PLURAL_DE_FAMILIA: Record<Familia, string> = { texto: 'textos', numero: 'números', fecha: 'fechas', booleano: 'valores sí/no' };

// ── Los operadores ───────────────────────────────────────────────────────────

export type ClaveOperador =
	| 'igual'
	| 'distinto'
	| 'contiene'
	| 'parecido'
	| 'mayor'
	| 'mayor_igual'
	| 'menor'
	| 'menor_igual'
	| 'entre'
	| 'numeros_tolerancia'
	| 'antiguedad'
	| 'dias_entre'
	| 'fechas_tolerancia'
	| 'sumar'
	| 'restar'
	| 'multiplicar'
	| 'dividir'
	| 'porcentaje'
	| 'cantidad'
	| 'suma'
	| 'alguno'
	| 'fila_coincide'
	| 'todos'
	| 'unicos'
	| 'existe'
	| 'tiene_valor'
	| 'clabe'
	| 'y'
	| 'o'
	| 'no'
	| 'implica';
export type Entrada = 'a' | 'b' | 'c';

/**
 * Lo que una entrada acepta que le llegue: un valor suelto, una lista de valores, el veredicto de otra regla, un documento entero o (NEX-651, solo
 * «Alguna fila coincide») las filas de un grupo que se repite.
 */
export type Acepta = 'valor' | 'lista' | 'veredicto' | 'documento' | 'filas';

export type DefOperador = {
	clave: ClaveOperador;
	etiqueta: string;
	/** Lo que dice la paleta y, si no trae `descripcionEnNodo`, también el nodo. */
	descripcion: string;
	/** Una descripción más corta para el nodo, cuando el nodo ya enseña lo que la de la paleta explica (la unidad de «Antigüedad contra hoy»). */
	descripcionEnNodo?: string;
	/** Lo que se dibuja en el nodo y en la paleta (si el operador no tiene ícono propio, ver `SimboloDeOperador.svelte`). */
	simbolo: string;
	grupo: 'comparacion' | 'calculo' | 'fecha' | 'lista' | 'documento' | 'logico';
	/** Lo que entrega: un pasa / no pasa, o un VALOR (un número) que otra regla puede comparar. */
	salida: 'veredicto' | 'valor';
	/** `opcional`: la regla se decide aunque esa entrada no tenga cable (hoy solo «Y también» de «Alguna fila coincide», NEX-651). */
	entradas: readonly { id: Entrada; etiqueta: string; acepta: Acepta; opcional?: boolean }[];
	/** Con qué familias de dato trabaja (en las entradas de valores y de listas). */
	familias: readonly Familia[];
	/** Solo «Cantidad»: además de una lista, cuenta las FILAS de un grupo que se repite. */
	aceptaFilas?: boolean;
	/** Lo que dice el nodo según le salga (solo los que entregan un veredicto). */
	textoPasa: string;
	textoNoPasa: string;
	/**
	 * Solo «Implica»: lo que dice cuando pasa PORQUE la condición no se cumple (la primera regla no pasa y entonces no hay nada que
	 * exigir). Sin esto, una regla que «pasa» cuando la regla de entrada no pasa parece un error.
	 */
	textoPasaSinCondicion?: string;
};

const TODAS: readonly Familia[] = ['texto', 'numero', 'fecha', 'booleano'];
const ENTRADAS_AB = [
	{ id: 'a', etiqueta: 'Entrada A', acepta: 'valor' },
	{ id: 'b', etiqueta: 'Entrada B', acepta: 'valor' }
] as const;
const REGLAS_AB = [
	{ id: 'a', etiqueta: 'Regla A', acepta: 'veredicto' },
	{ id: 'b', etiqueta: 'Regla B', acepta: 'veredicto' }
] as const;
const UNA_LISTA = [{ id: 'a', etiqueta: 'Lista', acepta: 'lista' }] as const;
const UN_DOCUMENTO = [{ id: 'a', etiqueta: 'Documento', acepta: 'documento' }] as const;
const SI_ENTONCES = [
	{ id: 'a', etiqueta: 'Si (condición)', acepta: 'veredicto' },
	{ id: 'b', etiqueta: 'Entonces (debe pasar)', acepta: 'veredicto' }
] as const;
/** Lo que dicen en el nodo todas las cuentas (NEX-647) después de su operación: su número no decide nada por sí mismo. */
const CONECTA_LA_CUENTA = 'Conecta su resultado a una comparación o a otra cuenta.';

/** Los operadores que ofrece la paleta, en el orden en que se muestran. */
export const OPERADORES: readonly DefOperador[] = [
	{ clave: 'igual', etiqueta: 'Igual a', simbolo: '=', grupo: 'comparacion', salida: 'veredicto', descripcion: 'Pasa si los dos valores son iguales.', entradas: ENTRADAS_AB, familias: TODAS, textoPasa: 'Pasa: los dos valores son iguales', textoNoPasa: 'No pasa: los valores son distintos' },
	{ clave: 'distinto', etiqueta: 'Distinto de', simbolo: '≠', grupo: 'comparacion', salida: 'veredicto', descripcion: 'Pasa si los dos valores son distintos.', entradas: ENTRADAS_AB, familias: TODAS, textoPasa: 'Pasa: los valores son distintos', textoNoPasa: 'No pasa: los dos valores son iguales' },
	{
		clave: 'contiene',
		etiqueta: 'Contiene',
		simbolo: '∋',
		grupo: 'comparacion',
		salida: 'veredicto',
		descripcion: 'Pasa si el texto contiene al fragmento.',
		entradas: [
			{ id: 'a', etiqueta: 'Texto', acepta: 'valor' },
			{ id: 'b', etiqueta: 'Debe contener', acepta: 'valor' }
		],
		familias: ['texto'],
		textoPasa: 'Pasa: el texto contiene el fragmento',
		textoNoPasa: 'No pasa: el texto no contiene el fragmento'
	},
	{
		// «Parecido a» (2026-11-10, Moibe: «vamos directo con la 3», la IA): pasa si los dos textos se parecen al menos el mínimo del nodo. Quien mide
		// el parecido es Gemini (vía nexus_back), porque una distancia entre letras no sabe que «S.A. de C.V.» es «Sociedad Anónima de Capital Variable».
		// `evaluar` NO pregunta: recibe los parecidos ya medidos (`Parecidos`) y dice cuáles le faltan (`pendientes`); quien llama los pide y vuelve a evaluar.
		clave: 'parecido',
		etiqueta: 'Parecido a',
		simbolo: '≈',
		grupo: 'comparacion',
		salida: 'veredicto',
		descripcion: 'Pasa si los dos textos se parecen al menos el porcentaje indicado.',
		entradas: ENTRADAS_AB,
		familias: ['texto'],
		textoPasa: 'Pasa: los textos se parecen',
		textoNoPasa: 'No pasa: los textos no se parecen lo suficiente'
	},
	{
		clave: 'mayor',
		etiqueta: 'Mayor que',
		simbolo: '>',
		grupo: 'comparacion',
		salida: 'veredicto',
		descripcion: 'Pasa si el primer valor es mayor que el segundo.',
		entradas: [
			{ id: 'a', etiqueta: 'Valor', acepta: 'valor' },
			{ id: 'b', etiqueta: 'Mayor que', acepta: 'valor' }
		],
		familias: ['numero', 'fecha'],
		textoPasa: 'Pasa: el primer valor es mayor',
		textoNoPasa: 'No pasa: el primer valor no es mayor'
	},
	{
		// Las inclusivas (2026-11-10, Moibe: «también necesito los inclusivos, que son Mayor o igual y Menor o igual»).
		clave: 'mayor_igual',
		etiqueta: 'Mayor o igual',
		simbolo: '≥',
		grupo: 'comparacion',
		salida: 'veredicto',
		descripcion: 'Pasa si el primer valor es mayor o igual que el segundo.',
		entradas: [
			{ id: 'a', etiqueta: 'Valor', acepta: 'valor' },
			{ id: 'b', etiqueta: 'Mayor o igual que', acepta: 'valor' }
		],
		familias: ['numero', 'fecha'],
		textoPasa: 'Pasa: el primer valor es mayor o igual',
		textoNoPasa: 'No pasa: el primer valor es menor'
	},
	{
		clave: 'menor',
		etiqueta: 'Menor que',
		simbolo: '<',
		grupo: 'comparacion',
		salida: 'veredicto',
		descripcion: 'Pasa si el primer valor es menor que el segundo.',
		entradas: [
			{ id: 'a', etiqueta: 'Valor', acepta: 'valor' },
			{ id: 'b', etiqueta: 'Menor que', acepta: 'valor' }
		],
		familias: ['numero', 'fecha'],
		textoPasa: 'Pasa: el primer valor es menor',
		textoNoPasa: 'No pasa: el primer valor no es menor'
	},
	{
		clave: 'menor_igual',
		etiqueta: 'Menor o igual',
		simbolo: '≤',
		grupo: 'comparacion',
		salida: 'veredicto',
		descripcion: 'Pasa si el primer valor es menor o igual que el segundo.',
		entradas: [
			{ id: 'a', etiqueta: 'Valor', acepta: 'valor' },
			{ id: 'b', etiqueta: 'Menor o igual que', acepta: 'valor' }
		],
		familias: ['numero', 'fecha'],
		textoPasa: 'Pasa: el primer valor es menor o igual',
		textoNoPasa: 'No pasa: el primer valor es mayor'
	},
	{
		// «Entre» (2026-11-10, Moibe): el valor y sus dos límites, los dos incluidos. Es la única regla con TRES entradas: la tercera es `c`, y su
		// ejemplo se guarda en `c` (ver `usaTerceraEntrada`). Se decide en `evaluarEntre`.
		clave: 'entre',
		etiqueta: 'Entre',
		simbolo: '↔',
		grupo: 'comparacion',
		salida: 'veredicto',
		descripcion: 'Pasa si un valor o fecha está entre dos límites, incluyéndolos.',
		entradas: [
			{ id: 'a', etiqueta: 'Valor', acepta: 'valor' },
			{ id: 'b', etiqueta: 'Desde', acepta: 'valor' },
			{ id: 'c', etiqueta: 'Hasta', acepta: 'valor' }
		],
		familias: ['numero', 'fecha'],
		textoPasa: 'Pasa: está dentro del rango',
		textoNoPasa: 'No pasa: está fuera del rango'
	},
	{
		// «Números con tolerancia» (NEX-648 «BS-23», Moibe, 2026-12-10: «ahora sigue con BS-23»). En el reporte de Alexis la regla RF-15 de Fianzas no
		// se podía armar: no había cómo decir que un número está «dentro de ±5 %» de otro, y «Entre» pide límites fijos. Recibe el valor y la referencia
		// y pasa si el valor se aleja de ella, como máximo, el porcentaje de `tolerancia`, que vive en el nodo (como los días de «Fechas con
		// tolerancia») y se guarda con la regla. El porcentaje se mide sobre la REFERENCIA: ±5 % de 100 es de 95 a 105. Se decide en
		// `evaluarNumerosConTolerancia`.
		clave: 'numeros_tolerancia',
		etiqueta: 'Números con tolerancia',
		simbolo: '±%',
		grupo: 'comparacion',
		salida: 'veredicto',
		descripcion: 'Pasa si un número queda dentro de un porcentaje de otro: ±5 % de 100 es de 95 a 105.',
		descripcionEnNodo: 'Pasa si el valor queda dentro de la tolerancia, en porcentaje de la referencia: ±5 % de 100 es de 95 a 105.',
		entradas: [
			{ id: 'a', etiqueta: 'Valor', acepta: 'valor' },
			{ id: 'b', etiqueta: 'Referencia', acepta: 'valor' }
		],
		familias: ['numero'],
		textoPasa: 'Pasa: el valor está dentro de la tolerancia',
		textoNoPasa: 'No pasa: el valor se aleja más que la tolerancia'
	},
	{
		// «Antigüedad contra hoy» (2026-11-10, Moibe, con su diseño): ¿la fecha tiene como máximo N días, meses o años, contados hasta hoy? El caso
		// de siempre es el comprobante «no mayor a tres meses». Recibe UNA fecha; el máximo y la unidad viven en el nodo (como el mínimo de «Parecido
		// a») y «hoy» es el día en que se ejecuta. Se decide en `evaluarAntiguedad`.
		clave: 'antiguedad',
		etiqueta: 'Antigüedad contra hoy',
		simbolo: '◷',
		grupo: 'fecha',
		salida: 'veredicto',
		descripcion: 'Pasa si la fecha tiene como máximo los días, meses o años indicados, contados hasta hoy.',
		descripcionEnNodo: 'Pasa si la fecha tiene como máximo el tiempo indicado, contado hasta hoy.',
		entradas: [{ id: 'a', etiqueta: 'Fecha', acepta: 'valor' }],
		familias: ['fecha'],
		textoPasa: 'Pasa: la fecha no rebasa la antigüedad máxima',
		textoNoPasa: 'No pasa: la fecha rebasa la antigüedad máxima'
	},
	{
		// «Días entre fechas» (NEX-645 «BS-20», Moibe, 2026-12-10: «ahora empieza con BS-20»). En el reporte de Alexis las reglas de plazos legales
		// (V-05, V-08 y V-10) no se podían armar: dos fechas solo se comparaban entre sí (antes, después, entre), y no había cómo decir «no más de 30
		// días después». Este operador no decide nada: ENTREGA el número de días que hay de «Desde» a «Hasta» (como `Cantidad` y `Suma` entregan el
		// suyo) y otra regla lo compara con un valor fijo o con un campo («Menor o igual», «Entre»…). El número lleva signo: si «Hasta» va antes que
		// «Desde» sale negativo, para que un plazo al revés se note en vez de pasar por bueno. Se calcula en `evaluarDiasEntre`.
		clave: 'dias_entre',
		etiqueta: 'Días entre fechas',
		simbolo: 'Δ',
		grupo: 'fecha',
		salida: 'valor',
		descripcion: 'Cuenta los días que hay de una fecha a otra.',
		descripcionEnNodo: 'Cuenta los días de «Desde» a «Hasta». Conecta su resultado a una comparación.',
		entradas: [
			{ id: 'a', etiqueta: 'Desde', acepta: 'valor' },
			{ id: 'b', etiqueta: 'Hasta', acepta: 'valor' }
		],
		familias: ['fecha'],
		textoPasa: '',
		textoNoPasa: ''
	},
	{
		// «Fechas con tolerancia» (NEX-646 «BS-21», Moibe, 2026-12-10: «ahora sigue con BS-21»). En el reporte de Alexis la regla V-07 —la fecha
		// declarada contra la del documento, «con unos días de diferencia permitidos»— no se podía armar: «Igual a» exige el mismo día. Recibe DOS
		// fechas y pasa si se llevan, como máximo, los días de `tolerancia`, que viven en el nodo (como el máximo de «Antigüedad contra hoy») y se
		// guardan con la regla. No importa cuál va primero; para exigir además un orden está «Días entre fechas» con «Entre». Se decide en
		// `evaluarFechasConTolerancia`.
		clave: 'fechas_tolerancia',
		etiqueta: 'Fechas con tolerancia',
		simbolo: '±',
		grupo: 'fecha',
		salida: 'veredicto',
		descripcion: 'Pasa si dos fechas coinciden o difieren, como máximo, los días de tolerancia.',
		descripcionEnNodo: 'Pasa si las dos fechas coinciden o difieren, como máximo, la tolerancia. No importa cuál va primero.',
		entradas: [
			{ id: 'a', etiqueta: 'Fecha A', acepta: 'valor' },
			{ id: 'b', etiqueta: 'Fecha B', acepta: 'valor' }
		],
		familias: ['fecha'],
		textoPasa: 'Pasa: las fechas coinciden dentro de la tolerancia',
		textoNoPasa: 'No pasa: las fechas difieren más que la tolerancia'
	},
	// Las CUENTAS (NEX-647 «BS-22», Moibe, 2026-12-10: «ahora sigue con BS-22»). En el reporte de Alexis las reglas RF-14 y RF-16 de Fianzas no se
	// podían armar: el motor no sabía operar dos campos entre sí (sumar, restar, sacar un porcentaje) para comparar lo que sale; «Suma» solo suma los
	// valores de UNA lista. Cada una recibe dos números (un campo de número o de moneda, un valor fijo de número o lo que entregó otra regla) y no
	// decide nada: ENTREGA su resultado, como «Días entre fechas», para que lo compare otra regla, entre a otra cuenta o quede en un «Valor final».
	// Así se arman «Activo total − Pasivo total = Capital contable» o «el capital debe ser al menos el 10 % del monto». Se calculan en `evaluarCuenta`.
	{
		clave: 'sumar',
		etiqueta: 'Sumar',
		simbolo: '+',
		grupo: 'calculo',
		salida: 'valor',
		descripcion: 'Suma dos números.',
		descripcionEnNodo: `Suma los dos números. ${CONECTA_LA_CUENTA}`,
		entradas: [
			{ id: 'a', etiqueta: 'Valor', acepta: 'valor' },
			{ id: 'b', etiqueta: 'Más', acepta: 'valor' }
		],
		familias: ['numero'],
		textoPasa: '',
		textoNoPasa: ''
	},
	{
		clave: 'restar',
		etiqueta: 'Restar',
		simbolo: '−',
		grupo: 'calculo',
		salida: 'valor',
		descripcion: 'Resta un número a otro.',
		descripcionEnNodo: `Le resta el segundo número al primero. ${CONECTA_LA_CUENTA}`,
		entradas: [
			{ id: 'a', etiqueta: 'Valor', acepta: 'valor' },
			{ id: 'b', etiqueta: 'Menos', acepta: 'valor' }
		],
		familias: ['numero'],
		textoPasa: '',
		textoNoPasa: ''
	},
	{
		clave: 'multiplicar',
		etiqueta: 'Multiplicar',
		simbolo: '×',
		grupo: 'calculo',
		salida: 'valor',
		descripcion: 'Multiplica dos números.',
		descripcionEnNodo: `Multiplica los dos números. ${CONECTA_LA_CUENTA}`,
		entradas: [
			{ id: 'a', etiqueta: 'Valor', acepta: 'valor' },
			{ id: 'b', etiqueta: 'Por', acepta: 'valor' }
		],
		familias: ['numero'],
		textoPasa: '',
		textoNoPasa: ''
	},
	{
		clave: 'dividir',
		etiqueta: 'Dividir',
		simbolo: '÷',
		grupo: 'calculo',
		salida: 'valor',
		descripcion: 'Divide un número entre otro.',
		descripcionEnNodo: `Divide el primer número entre el segundo. ${CONECTA_LA_CUENTA}`,
		entradas: [
			{ id: 'a', etiqueta: 'Valor', acepta: 'valor' },
			{ id: 'b', etiqueta: 'Dividido entre', acepta: 'valor' }
		],
		familias: ['numero'],
		textoPasa: '',
		textoNoPasa: ''
	},
	{
		clave: 'porcentaje',
		etiqueta: 'Porcentaje de',
		simbolo: '%',
		grupo: 'calculo',
		salida: 'valor',
		descripcion: 'Saca un porcentaje de un número: el 10 % de 1000 es 100.',
		descripcionEnNodo: `Saca el porcentaje indicado del valor: el 10 % de 1000 es 100. ${CONECTA_LA_CUENTA}`,
		entradas: [
			{ id: 'a', etiqueta: 'Porcentaje', acepta: 'valor' },
			{ id: 'b', etiqueta: 'Del valor', acepta: 'valor' }
		],
		familias: ['numero'],
		textoPasa: '',
		textoNoPasa: ''
	},
	{
		clave: 'cantidad',
		etiqueta: 'Cantidad',
		simbolo: '#',
		grupo: 'lista',
		salida: 'valor',
		descripcion: 'Cuántos elementos o filas trae la lista.',
		entradas: UNA_LISTA,
		familias: TODAS,
		aceptaFilas: true,
		textoPasa: '',
		textoNoPasa: ''
	},
	{
		clave: 'suma',
		etiqueta: 'Suma',
		simbolo: 'Σ',
		grupo: 'lista',
		salida: 'valor',
		descripcion: 'Suma los números de la lista.',
		entradas: [{ id: 'a', etiqueta: 'Lista de números', acepta: 'lista' }],
		familias: ['numero'],
		textoPasa: '',
		textoNoPasa: ''
	},
	{
		clave: 'alguno',
		etiqueta: 'Alguno es igual a',
		simbolo: '∃',
		grupo: 'lista',
		salida: 'veredicto',
		descripcion: 'Pasa si algún elemento de la lista es igual al valor.',
		entradas: [
			{ id: 'a', etiqueta: 'Lista', acepta: 'lista' },
			{ id: 'b', etiqueta: 'Valor', acepta: 'valor' }
		],
		familias: TODAS,
		textoPasa: 'Pasa: algún elemento es igual',
		textoNoPasa: 'No pasa: ningún elemento es igual'
	},
	{
		// «Alguna fila coincide» (NEX-651 «BS-26», Moibe, 2026-12-10: «ahora sigue con BS-26», y de las tres opciones eligió ésta). En la demo de Vida (V-03)
		// no había cómo preguntar si el reclamante está en la lista de beneficiarios con su parentesco: un grupo entero solo se podía contar, y sus
		// columnas, como listas, pierden de qué fila es cada valor. Recibe el GRUPO (sus filas) y en el nodo se elige con qué columna se compara cada
		// valor; pasa si una MISMA fila coincide en todas. Compara como «Igual a», con su casilla. Se decide en `evaluarFilas`.
		clave: 'fila_coincide',
		etiqueta: 'Alguna fila coincide',
		// En pantalla se dibujan las filas de lucide (`SimboloDeOperador.svelte`); el carácter solo distingue al operador de los demás.
		simbolo: '≣',
		grupo: 'lista',
		salida: 'veredicto',
		descripcion: 'Pasa si una fila del grupo trae los valores en las columnas que elijas.',
		entradas: [
			{ id: 'a', etiqueta: 'Filas', acepta: 'filas' },
			{ id: 'b', etiqueta: 'Valor', acepta: 'valor' },
			{ id: 'c', etiqueta: 'Y también', acepta: 'valor', opcional: true }
		],
		familias: TODAS,
		textoPasa: 'Pasa: una fila coincide',
		textoNoPasa: 'No pasa: ninguna fila coincide'
	},
	{
		clave: 'todos',
		etiqueta: 'Todos son iguales a',
		simbolo: '∀',
		grupo: 'lista',
		salida: 'veredicto',
		descripcion: 'Pasa si todos los elementos de la lista son iguales al valor.',
		entradas: [
			{ id: 'a', etiqueta: 'Lista', acepta: 'lista' },
			{ id: 'b', etiqueta: 'Valor', acepta: 'valor' }
		],
		familias: TODAS,
		textoPasa: 'Pasa: todos son iguales',
		textoNoPasa: 'No pasa: alguno es distinto'
	},
	{
		clave: 'unicos',
		etiqueta: 'Sin repetidos',
		simbolo: '⊘',
		grupo: 'lista',
		salida: 'veredicto',
		descripcion: 'Pasa si la lista no repite ningún valor.',
		entradas: UNA_LISTA,
		familias: TODAS,
		textoPasa: 'Pasa: no hay repetidos',
		textoNoPasa: 'No pasa: hay valores repetidos'
	},
	{
		clave: 'existe',
		etiqueta: 'Existe documento',
		simbolo: '◇',
		grupo: 'documento',
		salida: 'veredicto',
		descripcion: 'Pasa si el expediente trae un documento de este tipo.',
		entradas: UN_DOCUMENTO,
		familias: [],
		textoPasa: 'Pasa: el expediente trae el documento',
		textoNoPasa: 'No pasa: el expediente no trae el documento'
	},
	{
		// «Tiene valor» (NEX-643 «BS-18», Moibe, 2026-12-08: «agrega el operador Tiene valor»). Antes no había cómo pedir «este campo viene lleno»: en el
		// reporte de Alexis, RF-10 usaba «Distinto de» contra un valor fijo vacío y salía «Sin datos», porque una comparación con un lado vacío no se
		// decide. Aquí lo vacío ES la respuesta: no pasa (también si el expediente no trae el documento). Solo da «Sin valores» si el dato viene de otra
		// regla o de una consulta que todavía no lo tiene. Se decide en `evaluarTieneValor`.
		clave: 'tiene_valor',
		etiqueta: 'Tiene valor',
		simbolo: '◉',
		grupo: 'documento',
		salida: 'veredicto',
		descripcion: 'Pasa si el dato viene lleno; no pasa si viene vacío.',
		entradas: [{ id: 'a', etiqueta: 'Dato', acepta: 'valor' }],
		familias: TODAS,
		textoPasa: 'Pasa: el dato tiene valor',
		textoNoPasa: 'No pasa: el dato viene vacío'
	},
	{
		// «CLABE válida» (NEX-649 «BS-24», Moibe, 2026-12-10: «ahora sigue con BS-24»). En la demo de Vida (V-09) solo se podía comparar el titular de la
		// cuenta: no había cómo saber si la CLABE misma es buena. Aquí pasa si son 18 dígitos y el último es el dígito verificador que sale de los otros 17
		// (el cálculo de Banxico). No revisa que el banco o la plaza existan. Recibe TEXTO: como número se perderían los ceros del principio. Se decide en
		// `evaluarClabe`.
		clave: 'clabe',
		etiqueta: 'CLABE válida',
		// En pantalla se dibuja el edificio de banco de lucide (`SimboloDeOperador.svelte`); el carácter solo distingue al operador de los demás.
		simbolo: '⌗',
		grupo: 'documento',
		salida: 'veredicto',
		descripcion: 'Pasa si el dato es una CLABE de 18 dígitos con su dígito verificador correcto.',
		entradas: [{ id: 'a', etiqueta: 'CLABE', acepta: 'valor' }],
		familias: ['texto'],
		textoPasa: 'Pasa: la CLABE es válida',
		textoNoPasa: 'No pasa: la CLABE no es válida'
	},
	{ clave: 'y', etiqueta: 'Y', simbolo: 'Y', grupo: 'logico', salida: 'veredicto', descripcion: 'Pasa si las dos reglas conectadas pasan.', entradas: REGLAS_AB, familias: [], textoPasa: 'Pasa: las dos reglas pasan', textoNoPasa: 'No pasa: alguna regla no pasa' },
	{ clave: 'o', etiqueta: 'O', simbolo: 'O', grupo: 'logico', salida: 'veredicto', descripcion: 'Pasa si al menos una de las reglas pasa.', entradas: REGLAS_AB, familias: [], textoPasa: 'Pasa: alguna regla pasa', textoNoPasa: 'No pasa: ninguna regla pasa' },
	{
		clave: 'no',
		etiqueta: 'No',
		simbolo: '¬',
		grupo: 'logico',
		salida: 'veredicto',
		descripcion: 'Pasa si la regla conectada NO pasa.',
		entradas: [{ id: 'a', etiqueta: 'Regla', acepta: 'veredicto' }],
		familias: [],
		textoPasa: 'Pasa: la regla no pasa',
		textoNoPasa: 'No pasa: la regla pasa'
	},
	{
		clave: 'implica',
		etiqueta: 'Implica',
		simbolo: '→',
		grupo: 'logico',
		salida: 'veredicto',
		descripcion: 'Si la primera regla pasa, la segunda también debe pasar.',
		entradas: SI_ENTONCES,
		familias: [],
		textoPasa: 'Pasa: se cumple lo que se exigía',
		textoNoPasa: 'No pasa: se cumple la condición y lo que se exigía no',
		textoPasaSinCondicion: 'Pasa: la condición no se cumple, no hay nada que exigir'
	}
];

/** Los grupos de la paleta, en orden. */
export const GRUPOS_DE_OPERADORES = [
	{ clave: 'comparacion', titulo: 'Comparan valores' },
	{ clave: 'calculo', titulo: 'Hacen cuentas' },
	{ clave: 'fecha', titulo: 'Fechas' },
	{ clave: 'lista', titulo: 'Operan listas' },
	{ clave: 'documento', titulo: 'Revisan el expediente' },
	{ clave: 'logico', titulo: 'Combinan reglas' }
] as const;

export const operadorDe = (clave: string): DefOperador | undefined => OPERADORES.find((o) => o.clave === clave);

/**
 * ¿El operador tiene una TERCERA entrada (`c`)? «Entre» y, desde NEX-651, «Alguna fila coincide» (opcional ahí). Solo esos guardan el ejemplo `c`: los demás
 * siguen guardándose como siempre.
 */
export const usaTerceraEntrada = (clave: string): boolean => operadorDe(clave)?.entradas.some((e) => e.id === 'c') ?? false;

// ── De dónde sale un dato: la salida de un campo ─────────────────────────────

/**
 * Qué clase de cosa sale por el punto de un campo:
 *   · `valor`: un dato suelto (un campo, o una columna de un grupo que NO se repite);
 *   · `lista`: varios datos (un campo «1 a N», o una columna de un grupo que se repite);
 *   · `filas`: las filas de un grupo que se repite: se cuentan, o (NEX-651) se busca en ellas una fila con «Alguna fila coincide»;
 *   · `nada`: un grupo que no se repite no entrega ningún dato por sí mismo (sus columnas, sí);
 *   · `documento`: el documento entero (el punto `HANDLE_DOCUMENTO`), que no es un dato: solo se le puede preguntar si existe.
 */
export type FormaDeSalida = 'valor' | 'lista' | 'filas' | 'nada' | 'documento';

/** Lo que sale por el punto de un campo: de qué documento, cuál campo y de qué tipo. */
export type Salida = {
	/** El nombre del tipo documental. */
	tipo: string;
	/** El nombre del campo; `grupo.subcampo` si es de dentro de un grupo. */
	campo: string;
	tipoDato: string;
	/** Trae VARIOS valores (cardinalidad 1 a N, o un subcampo de un grupo que se repite). */
	seRepite: boolean;
	forma: FormaDeSalida;
	/** `null` para las filas de un grupo y para lo que el lienzo todavía no sabe comparar. */
	familia: Familia | null;
	/** Solo en las filas de un grupo (forma `filas`): sus columnas, en el orden de la biblioteca, para elegir con cuál compara «Alguna fila coincide». */
	columnas?: ColumnaDeFilas[];
};

/** Una columna de un grupo que se repite: su nombre en la biblioteca (como llega en cada fila de una ejecución), su tipo de dato y su familia. */
export type ColumnaDeFilas = { nombre: string; tipoDato: string; familia: Familia | null };

type CampoDeTipo = TipoDocumentalGuardado['campos'][number];

/** La salida del campo `campo`, o del subcampo `sub` de un grupo. */
export function salidaDe(nombreTipo: string, campo: CampoDeTipo, sub?: CampoDeTipo['subcampos'][number]): Salida {
	const seRepite = campo.cardinalidad === 'multiple';
	const tipoDato = sub ? sub.tipoDato : campo.tipoDato;
	const esGrupoEntero = !sub && campo.tipoDato === 'grupo';
	const forma: FormaDeSalida = esGrupoEntero ? (seRepite ? 'filas' : 'nada') : seRepite ? 'lista' : 'valor';
	const salida: Salida = {
		tipo: nombreTipo,
		campo: sub ? `${campo.nombre}.${sub.nombre}` : campo.nombre,
		tipoDato,
		seRepite,
		forma,
		familia: esGrupoEntero ? null : familiaDe(tipoDato)
	};
	if (forma === 'filas') {
		salida.columnas = (campo.subcampos ?? []).map((s) => ({ nombre: s.nombre, tipoDato: s.tipoDato, familia: familiaDe(s.tipoDato) }));
	}
	return salida;
}

/** La salida de un metadato del archivo (NEX-694): un valor suelto. */
export const salidaDeMetadato = (nombreTipo: string, m: (typeof METADATOS_DEL_ARCHIVO)[number]): Salida => ({
	tipo: nombreTipo,
	campo: m.campo,
	tipoDato: m.tipoDato,
	seRepite: false,
	forma: 'valor',
	familia: familiaDe(m.tipoDato)
});

/** La salida a la que apunta el punto `handleId` de un nodo de tipo. Se compara por nombre completo, sin partirlo por el punto: un campo puede llamarse «no. de folio». */
export function salidaDeCampo(tipos: readonly TipoDocumentalGuardado[], tipoId: string, handleId: string): Salida | null {
	const tipo = tipos.find((t) => t.id === tipoId);
	if (!tipo) return null;
	if (handleId === HANDLE_DOCUMENTO) {
		return { tipo: tipo.nombre, campo: 'Documento', tipoDato: 'documento', seRepite: false, forma: 'documento', familia: null };
	}
	const metadato = metadatoDe(handleId);
	if (metadato) return salidaDeMetadato(tipo.nombre, metadato);
	for (const c of tipo.campos) {
		if (c.nombre === handleId) return salidaDe(tipo.nombre, c);
		if (c.tipoDato === 'grupo') {
			for (const s of c.subcampos) if (`${c.nombre}.${s.nombre}` === handleId) return salidaDe(tipo.nombre, c, s);
		}
	}
	return null;
}

/** Por qué esta salida NO se puede conectar a NINGÚN operador; `null` si se puede (aunque solo sirva a algunos). */
export function porQueNoSeConecta(s: Salida): string | null {
	if (s.forma === 'nada') return 'Un grupo de campos que no se repite no trae ningún dato por sí mismo: conecta alguno de sus subcampos.';
	if (s.forma !== 'filas' && s.forma !== 'documento' && s.familia === null) return 'Este tipo de dato todavía no se puede usar en una regla.';
	return null;
}

// ── Qué conexiones se aceptan ────────────────────────────────────────────────

type NodoMinimo = { id: string; type?: string; data: Record<string, unknown> };
export type Conexion = { source: string; sourceHandle?: string | null; target: string; targetHandle?: string | null };

const operadorDelNodo = (n: NodoMinimo | undefined): DefOperador | undefined =>
	n?.type === NODO_OPERADOR ? operadorDe(String((n.data as DatosNodoOperador).operador)) : undefined;

/** ¿Llega `desde` hasta `hasta` siguiendo los cables hacia adelante? Sirve para no cerrar un ciclo. */
function alcanza(desde: string, hasta: string, aristas: readonly Conexion[]): boolean {
	const vistos = new Set<string>();
	const pendientes = [desde];
	while (pendientes.length) {
		const actual = pendientes.pop() as string;
		if (actual === hasta) return true;
		if (vistos.has(actual)) continue;
		vistos.add(actual);
		for (const e of aristas) if (e.source === actual) pendientes.push(e.target);
	}
	return false;
}

/** Lo que entrega el origen de un cable, para saber si le sirve a la entrada a la que llega. */
export type Fuente = { forma: 'valor' | 'lista' | 'filas' | 'veredicto' | 'documento'; familia: Familia | null };

/** Lo que entrega el origen de un cable; o, si no es algo que se pueda conectar, por qué. */
function fuenteDeConexion(c: Conexion, nodos: readonly NodoMinimo[], tipos: readonly TipoDocumentalGuardado[]): Fuente | string {
	const origen = nodos.find((n) => n.id === c.source);
	if (!origen) return 'No se puede conectar eso.';
	if (origen.type === NODO_TIPO) {
		const salida = salidaDeCampo(tipos, (origen.data as DatosNodoTipo).tipoId, c.sourceHandle ?? '');
		if (!salida) return 'Ese campo ya no existe en el tipo documental.';
		const noSePuede = porQueNoSeConecta(salida);
		if (noSePuede) return noSePuede;
		return { forma: salida.forma as Exclude<FormaDeSalida, 'nada'>, familia: salida.familia };
	}
	if (origen.type === NODO_CONSTANTE) {
		if (c.sourceHandle !== SALIDA_VALOR) return 'De un valor fijo solo sale su valor.';
		const familia = (origen.data as DatosNodoConstante).familia;
		return { forma: 'valor', familia: esFamilia(familia) ? familia : 'texto' };
	}
	if (origen.type === NODO_CONSULTA) {
		if (c.sourceHandle !== SALIDA_VALOR) return 'De una consulta solo sale su dato.';
		const familia = (origen.data as DatosNodoConsulta).familia;
		return { forma: 'valor', familia: esFamilia(familia) ? familia : 'texto' };
	}
	const def = operadorDelNodo(origen);
	if (def) {
		if (c.sourceHandle !== SALIDA_RESULTADO) return 'De un operador solo sale su resultado.';
		return def.salida === 'veredicto' ? { forma: 'veredicto', familia: null } : { forma: 'valor', familia: 'numero' };
	}
	return 'No se puede conectar eso.';
}

/** Los operadores de fechas con dos entradas: cada una recibe UNA fecha (un campo de fecha, un valor fijo de fecha o el dato de una consulta). */
const RECIBEN_FECHAS: ReadonlySet<ClaveOperador> = new Set<ClaveOperador>(['dias_entre', 'fechas_tolerancia']);

/** Por qué lo que entrega `fuente` no le sirve a la `entrada` de `def`; `null` si le sirve. */
function noLeSirve(fuente: Fuente, acepta: Acepta, def: DefOperador): string | null {
	// El documento entero no es un dato: solo le sirve a quien pregunta por un documento, y a éste solo le sirve un documento.
	if (acepta === 'documento') {
		return fuente.forma === 'documento'
			? null
			: `«${def.etiqueta}» revisa un documento entero, no un campo ni una regla: conecta el punto «Documento» de un tipo documental.`;
	}
	// «Filas» de «Alguna fila coincide» (NEX-651) recibe el grupo ENTERO: sus columnas se eligen en el nodo, para que cada valor se compare en la misma fila.
	if (acepta === 'filas') {
		switch (fuente.forma) {
			case 'filas':
				return null;
			case 'lista':
				return `«${def.etiqueta}» recibe el grupo entero (su punto cuadrado) y aquí eliges las columnas: conecta el grupo, no una de sus columnas.`;
			case 'documento':
				return `«${def.etiqueta}» busca en las filas de un grupo, no en un documento entero: conecta el punto cuadrado de su grupo que se repite.`;
			case 'veredicto':
				return `«${def.etiqueta}» busca en las filas de un grupo, no en el pasa / no pasa de una regla: conecta el punto cuadrado de un grupo que se repite.`;
			default:
				return `«${def.etiqueta}» busca en las filas de un grupo que se repite: a «Filas» conecta el punto cuadrado del grupo; un valor suelto va en «Valor».`;
		}
	}
	if (fuente.forma === 'documento') {
		if (def.clave === 'tiene_valor') return '«Tiene valor» revisa un campo, no un documento entero: para saber si el expediente lo trae, usa «Existe documento».';
		if (def.clave === 'clabe') return '«CLABE válida» revisa un campo, no un documento entero: conecta el campo de la CLABE.';
		// «Días entre fechas» y «Fechas con tolerancia» solo reciben fechas sueltas: sus rechazos propios (éste y los de más abajo) lo dicen con sus palabras.
		if (RECIBEN_FECHAS.has(def.clave)) return `«${def.etiqueta}» recibe fechas, no un documento entero: conecta uno de sus campos de fecha.`;
		if (def.grupo === 'calculo') return `«${def.etiqueta}» hace cuentas con números, no con un documento entero: conecta uno de sus campos de número o de moneda.`;
		return acepta === 'veredicto'
			? `«${def.etiqueta}» combina resultados de otras reglas, no documentos: conecta antes el documento a «Existe documento».`
			: acepta === 'lista'
				? `«${def.etiqueta}» trabaja con listas de valores, no con un documento entero: conecta uno de sus campos que se repite.`
				: `«${def.etiqueta}» compara campos y valores, no un documento entero: conecta uno de sus campos.`;
	}
	if (acepta === 'veredicto') {
		return fuente.forma === 'veredicto'
			? null
			: `«${def.etiqueta}» combina resultados de otras reglas, no campos ni valores: conecta antes ese dato a una regla.`;
	}
	if (acepta === 'valor') {
		if (RECIBEN_FECHAS.has(def.clave) && fuente.forma !== 'valor') {
			// A estos dos no les sirve lo que los otros rechazos aconsejan (un operador lógico, o el número de «Cantidad»): solo una fecha.
			if (fuente.forma === 'veredicto') return `«${def.etiqueta}» recibe fechas, no el pasa / no pasa de una regla: conecta un campo de fecha o un valor fijo.`;
			return `Es ${fuente.forma === 'lista' ? 'una lista de valores' : 'un grupo de filas'} y «${def.etiqueta}» necesita una sola fecha en cada entrada: conecta un campo de fecha que no se repita o un valor fijo.`;
		}
		if (def.clave === 'clabe' && fuente.forma !== 'valor') {
			// «CLABE válida» (NEX-649) revisa UNA CLABE: lo que aconsejan los rechazos de abajo (un operador lógico, uno de listas) no le sirve.
			if (fuente.forma === 'veredicto') return '«CLABE válida» revisa una CLABE, no el pasa / no pasa de una regla: conecta el campo de la CLABE o un valor fijo.';
			return `Es ${fuente.forma === 'lista' ? 'una lista de valores' : 'un grupo de filas'} y «CLABE válida» revisa una sola CLABE: conecta un campo que no se repita o un valor fijo.`;
		}
		if (def.grupo === 'calculo' && fuente.forma !== 'valor') {
			// Las cuentas (NEX-647) operan dos números sueltos: lo que se le puede sacar a una lista o a un grupo es su total o cuántos son.
			if (fuente.forma === 'veredicto') return `«${def.etiqueta}» hace cuentas con números, no con el pasa / no pasa de una regla: conecta un campo de número, un valor fijo o el número que calculó otra regla.`;
			if (fuente.forma === 'lista') return `Es una lista de valores y «${def.etiqueta}» necesita un solo número en cada entrada: pásala antes por «Suma» o «Cantidad».`;
			return `Es un grupo de filas y «${def.etiqueta}» necesita un solo número en cada entrada: cuéntalas con «Cantidad» o suma una de sus columnas con «Suma».`;
		}
		if (def.clave === 'fila_coincide' && fuente.forma !== 'valor') {
			// «Valor» e «Y también» (NEX-651) son lo que se busca en UNA fila: el grupo va en «Filas» y una lista no dice qué valor buscar.
			if (fuente.forma === 'veredicto') return '«Alguna fila coincide» busca un valor en las filas, no el pasa / no pasa de una regla: conecta un campo, un valor fijo o el dato de una consulta.';
			if (fuente.forma === 'filas') return 'Las filas del grupo van en la entrada «Filas»; aquí va el valor que se busca en ellas: un campo que no se repita o un valor fijo.';
			return 'Es una lista de valores y «Alguna fila coincide» busca un solo valor en las filas: conecta un campo que no se repita o un valor fijo (para buscar en una lista está «Alguno es igual a»).';
		}
		switch (fuente.forma) {
			case 'valor':
				return null;
			case 'veredicto':
				return `«${def.etiqueta}» compara campos y valores: un resultado se conecta a un operador lógico (Y, O, No o Implica).`;
			case 'lista':
				return `Es una lista de valores y «${def.etiqueta}» necesita uno solo: pásala por un operador de listas (Cantidad, Suma, Alguno es igual a…).`;
			default:
				return `Es un grupo de filas y «${def.etiqueta}» necesita un solo valor: cuéntalas con «Cantidad», busca una fila con «Alguna fila coincide» o conecta una de sus columnas a un operador de listas.`;
		}
	}
	// acepta === 'lista'
	switch (fuente.forma) {
		case 'lista':
			return null;
		case 'filas':
			return def.aceptaFilas
				? null
				: `«${def.etiqueta}» trabaja con los valores de una lista y un grupo trae filas: conecta una de sus columnas (o cuéntalas con «Cantidad», o busca una fila con «Alguna fila coincide»).`;
		case 'veredicto':
			return `«${def.etiqueta}» trabaja con listas de valores, no con el resultado de una regla.`;
		default:
			return `«${def.etiqueta}» trabaja con listas y esto trae un solo valor.`;
	}
}

/**
 * Por qué un nodo FINAL no acepta este cable; `null` si lo acepta. Los dos reciben por un solo punto y no entregan nada, así que no hay ciclos ni
 * «el otro lado» que comparar: solo importa QUÉ llega.
 *   · «Valor final» entrega un dato a la lista de la corrida: sirve un valor, una lista de valores o el pasa / no pasa de una regla. No sirve
 *     el documento entero (no es un dato) ni las filas de un grupo (hay que contarlas o elegir una columna).
 *   · «Resultado» se decide por una regla: solo sirve su pasa / no pasa. Tiene una segunda entrada, «Alerta» (NEX-650), que también recibe una
 *     regla, y no puede ser la misma que decide la condición (si la condición pasa, ella también: nunca daría alerta).
 */
function motivoDeRechazoFinal(
	c: Conexion,
	destino: NodoMinimo,
	nodos: readonly NodoMinimo[],
	aristas: readonly Conexion[],
	tipos: readonly TipoDocumentalGuardado[]
): string | null {
	const esAlerta = destino.type === NODO_RESULTADO && c.targetHandle === ENTRADA_ALERTA;
	if (c.targetHandle !== ENTRADA_FINAL && !esAlerta) return 'Un campo, un valor o un resultado se conecta al punto de entrada del nodo.';
	const fuente = fuenteDeConexion(c, nodos, tipos);
	if (typeof fuente === 'string') return fuente;
	if (destino.type === NODO_RESULTADO) {
		if (fuente.forma !== 'veredicto') {
			return esAlerta
				? '«Alerta» recibe una regla que pasa o no pasa (si no pasa, el proceso termina con alerta): conecta el resultado de una regla, no un campo ni un valor.'
				: '«Resultado» se decide por una regla que pasa o no pasa: conecta el resultado de una regla (una comparación, Y, O…), no un campo ni un valor.';
		}
		const otra = aristas.find((a) => a.target === destino.id && a.targetHandle === (esAlerta ? ENTRADA_FINAL : ENTRADA_ALERTA));
		if (otra && otra.source === c.source) {
			return esAlerta
				? 'Esa regla ya decide la «Condición» del Resultado: a «Alerta» conecta otra, la que pide atención si no pasa.'
				: 'Esa regla ya está en «Alerta»: la «Condición» del Resultado lleva otra regla.';
		}
		return null;
	}
	switch (fuente.forma) {
		case 'documento':
			return '«Valor final» entrega un dato, no un documento entero: conecta uno de sus campos, o el documento a «Existe documento» para entregar si está.';
		case 'filas':
			return '«Valor final» entrega un dato y un grupo trae filas: cuéntalas con «Cantidad» o conecta una de sus columnas.';
		default:
			return null;
	}
}

/**
 * Por qué un nodo «Consultar API» no acepta este cable; `null` si lo acepta. Cada parámetro recibe UN valor suelto (un campo, un valor fijo, lo que
 * calculó una regla o el dato de otra consulta): se manda como texto, así que la clase no importa. Una lista, las filas de un grupo, el documento
 * entero o el pasa / no pasa de una regla no son un valor. El que pide un archivo es al revés: solo recibe el documento entero (NEX-680).
 */
function motivoDeRechazoConsulta(
	c: Conexion,
	origen: NodoMinimo,
	destino: NodoMinimo,
	nodos: readonly NodoMinimo[],
	aristas: readonly Conexion[],
	tipos: readonly TipoDocumentalGuardado[]
): string | null {
	const parametros = parametrosDeConsulta(destino.data);
	const parametro = parametros.find((p) => handleDeParametro(p.nombre) === c.targetHandle);
	if (!parametro) {
		return parametros.length
			? 'Un campo o un valor se conecta a uno de los parámetros de la consulta.'
			: 'Elige primero el conector y la operación de la consulta: sus parámetros son los puntos de entrada.';
	}
	const fuente = fuenteDeConexion(c, nodos, tipos);
	if (typeof fuente === 'string') return fuente;
	// NEX-680: el parámetro que pide un archivo lleva el documento entero, y nada más.
	if (parametro.archivo) {
		return fuente.forma === 'documento' ? null : `«${parametro.nombre}» lleva un archivo, no un valor: conecta el punto «Documento» de un tipo documental.`;
	}
	switch (fuente.forma) {
		case 'documento':
			return 'Un parámetro lleva un valor, no un documento entero: conecta uno de sus campos.';
		case 'veredicto':
			return 'Un parámetro lleva un valor, no el pasa / no pasa de una regla.';
		case 'lista':
			return 'Un parámetro lleva un solo valor y esto es una lista: pásala antes por un operador de listas.';
		case 'filas':
			return 'Un parámetro lleva un solo valor y un grupo trae filas: conecta una de sus columnas.';
	}
	if (origen.id === destino.id) return 'Una consulta no puede usar su propio dato.';
	if ((origen.type === NODO_OPERADOR || origen.type === NODO_CONSULTA) && alcanza(destino.id, origen.id, aristas)) {
		return 'Eso cerraría un ciclo: la consulta acabaría dependiendo de sí misma.';
	}
	return null;
}

/**
 * Por qué NO se acepta esta conexión; `null` si se acepta. La razón se le dice a la persona: soltar un cable y que no pase nada,
 * sin decir por qué, es lo peor de un lienzo.
 */
export function motivoDeRechazo(
	c: Conexion,
	nodos: readonly NodoMinimo[],
	aristas: readonly Conexion[],
	tipos: readonly TipoDocumentalGuardado[]
): string | null {
	const origen = nodos.find((n) => n.id === c.source);
	const destino = nodos.find((n) => n.id === c.target);
	if (!origen || !destino) return 'No se puede conectar eso.';
	if (destino.type === NODO_VALOR_FINAL || destino.type === NODO_RESULTADO) return motivoDeRechazoFinal(c, destino, nodos, aristas, tipos);
	if (destino.type === NODO_CONSULTA) return motivoDeRechazoConsulta(c, origen, destino, nodos, aristas, tipos);
	const def = operadorDelNodo(destino);
	const entrada = def?.entradas.find((e) => e.id === c.targetHandle);
	if (!def || !entrada) return 'Un campo, un valor o un resultado se conecta a una de las entradas de un operador.';

	// 1 · qué es lo que sale, y si le sirve a ESTA entrada.
	const fuente = fuenteDeConexion(c, nodos, tipos);
	if (typeof fuente === 'string') return fuente;
	const noServe = noLeSirve(fuente, entrada.acepta, def);
	if (noServe) return noServe;
	if (fuente.forma !== 'veredicto' && fuente.forma !== 'filas' && fuente.familia && !def.familias.includes(fuente.familia)) {
		if (def.grupo === 'calculo') {
			return `«${def.etiqueta}» hace cuentas con números y esto es ${NOMBRE_DE_FAMILIA[fuente.familia]}: conecta un campo de número o de moneda, un valor fijo de número o el número que calculó otra regla.`;
		}
		if (def.clave === 'numeros_tolerancia') {
			return `«${def.etiqueta}» compara números y esto es ${NOMBRE_DE_FAMILIA[fuente.familia]}: conecta un campo de número o de moneda, un valor fijo de número o el número que calculó otra regla.`;
		}
		if (def.clave === 'clabe') {
			// Un número no sirve aunque traiga los 18 dígitos: como número se pierden los ceros del principio, y muchas CLABE empiezan con 0 (002, 012, 014…).
			return fuente.familia === 'numero'
				? '«CLABE válida» revisa un texto y esto es un número: como número se pierden los ceros del principio, y muchas CLABE empiezan con 0. Usa un campo de texto o un valor fijo de «Texto».'
				: `«CLABE válida» revisa un texto de 18 dígitos y esto es ${NOMBRE_DE_FAMILIA[fuente.familia]}: conecta el campo de la CLABE o un valor fijo de «Texto».`;
		}
		return `«${def.etiqueta}» solo trabaja con ${def.familias.map((f) => PLURAL_DE_FAMILIA[f]).join(' y ')}.`;
	}

	// 2 · lo que ya llega a las OTRAS entradas del operador manda sobre lo que se puede poner en ésta (todas: «Entre» tiene tres).
	for (const otroLado of def.entradas) {
		if (otroLado.id === c.targetHandle) continue;
		const aristaOtra = aristas.find((e) => e.target === c.target && e.targetHandle === otroLado.id);
		if (!aristaOtra) continue;
		const suya = fuenteDeConexion(aristaOtra, nodos, tipos);
		if (typeof suya === 'string') continue;
		if (aristaOtra.source === c.source && (aristaOtra.sourceHandle ?? '') === (c.sourceHandle ?? '')) {
			// Una cuenta (NEX-647) con el mismo dato en las dos entradas tampoco sirve: para el doble de algo está «Multiplicar» por un valor fijo.
			const que = def.grupo === 'calculo' ? 'calcular' : 'comparar';
			if (origen.type === NODO_TIPO) return `Las dos entradas serían el mismo campo: no habría nada que ${que}.`;
			if (origen.type === NODO_CONSTANTE) return `Las dos entradas serían el mismo valor fijo: no habría nada que ${que}.`;
			if (origen.type === NODO_CONSULTA) return `Las dos entradas serían el mismo dato de la misma consulta: no habría nada que ${que}.`;
			return def.grupo === 'calculo' ? 'Las dos entradas serían la misma regla: no habría nada que calcular.' : 'Las dos entradas serían la misma regla: no habría nada que combinar.';
		}
		// En «Alguna fila coincide» (NEX-651) cada valor se compara con SU columna, no con el otro valor: un nombre y un porcentaje pueden ir juntos.
		if (def.clave === 'fila_coincide') continue;
		if (fuente.familia && suya.familia && fuente.familia !== suya.familia) {
			return `No se puede comparar ${NOMBRE_DE_FAMILIA[fuente.familia]} con ${NOMBRE_DE_FAMILIA[suya.familia]}.`;
		}
	}

	// 3 · un resultado no puede acabar dependiendo de sí mismo (tampoco a través de una consulta).
	if (origen.type === NODO_OPERADOR || origen.type === NODO_CONSULTA) {
		if (origen.id === destino.id) return 'Una regla no puede depender de sí misma.';
		if (alcanza(destino.id, origen.id, aristas)) return 'Eso cerraría un ciclo: una regla acabaría dependiendo de sí misma.';
	}
	return null;
}

// ── Cuándo dos valores son iguales, y cuál es mayor ──────────────────────────

const textoLimpio = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('es');

/** «$1,250.50», «1.250,50» y «1250.5» son el mismo número. `null` si no hay un número ahí. */
function aNumero(s: string): number | null {
	let t = s.replace(/[^\d.,-]/g, '');
	if (!/\d/.test(t)) return null;
	if (t.includes('.') && t.includes(',')) {
		// Con los dos separadores, el decimal es el que va al final: «1,250.50» y «1.250,50» son lo mismo.
		const decimal = t.lastIndexOf(',') > t.lastIndexOf('.') ? ',' : '.';
		t = t.split(decimal === ',' ? '.' : ',').join('').replace(decimal, '.');
	} else if (/^-?\d{1,3}(,\d{3})+$/.test(t)) t = t.replace(/,/g, '');
	else t = t.replace(',', '.');
	const n = Number(t);
	return Number.isFinite(n) ? n : null;
}

/** ¿Hay un número en este texto? Para avisar de la línea de una lista que no lo es. */
export const esNumero = (s: string): boolean => aNumero(s) !== null;

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const dosCifras = (n: number | string) => String(n).padStart(2, '0');

/** `2020-03-15`, `15/03/2020` y «15 de marzo de 2020» son la misma fecha. `null` si no se reconoce. */
/**
 * La hora al final de una fecha (ya en minúsculas), con su zona si la trae: «T12:00», « 12:00:05», « 12:00 h», « 3:15 p.m.», « 12:00 hrs»,
 * «Z», «-06:00», « (UTC-06:00)», « UTC-6», « GMT+1». La misma que entiende el back (`transformaciones._HORA_AL_FINAL`).
 */
const HORA_AL_FINAL =
	/[t ]\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?(?: ?(?:[ap]\.? ?m\.?|hrs?\.?|h\.?))?(?: ?(?:z|\(? ?(?:utc|gmt)? ?[+-]\d{1,2}(?::?\d{2})? ?\)?|\(? ?(?:utc|gmt) ?\)?))?$/;

function aFecha(s: string): string | null {
	// INC-01 (reporte de Alexis del 3-dic): «29/04/2023 12:00 h (UTC-06:00)» no se entendía y «Entre» lo daba fuera de rango. Se queda el día como
	// lo dice el documento: la hora y la zona no cuentan.
	const t = textoLimpio(s).replace(HORA_AL_FINAL, '').trim();
	let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
	if (m) return `${m[1]}-${dosCifras(m[2])}-${dosCifras(m[3])}`;
	m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(t);
	if (m) return `${m[3]}-${dosCifras(m[2])}-${dosCifras(m[1])}`;
	m = /^(\d{1,2}) de ([a-záéíóú]+) de (\d{4})$/.exec(t);
	const mes = m ? MESES.indexOf(m[2]) : -1;
	if (m && mes >= 0) return `${m[3]}-${dosCifras(mes + 1)}-${dosCifras(m[1])}`;
	return null;
}

function aBooleano(s: string): boolean | null {
	const t = textoLimpio(s);
	if (['si', 'sí', 'true', 'verdadero', '1'].includes(t)) return true;
	if (['no', 'false', 'falso', '0'].includes(t)) return false;
	return null;
}

/**
 * ¿Son iguales los dos valores? Se comparan por lo que SIGNIFICAN, no por cómo se escribieron:
 *   · texto: sin importar mayúsculas ni espacios de más;
 *   · número: por su valor (el símbolo de moneda y los separadores de miles no cuentan);
 *   · fecha: por el día, venga como venga escrita;
 *   · sí/no: «sí» y «true» son lo mismo.
 * Un valor que no se entiende (un número que no es número) no es igual a nada.
 *
 * `ignorarEscritura` (la casilla de «Igual a», NEX-579) hace que los TEXTOS se comparen además sin acentos, sin guiones y sin ningún espacio
 * (`textoSinEscritura`): «ABC-123-D» = «abc123d». Toca solo lo que se compara como texto (también una fecha que no se reconoce): los números, las
 * fechas y los sí/no ya se comparan por lo que valen.
 */
export function sonIguales(familia: Familia, a: string, b: string, ignorarEscritura = false): boolean {
	const comoTexto = (x: string, y: string) => (ignorarEscritura ? textoSinEscritura(x) === textoSinEscritura(y) : textoLimpio(x) === textoLimpio(y));
	switch (familia) {
		case 'numero': {
			const x = aNumero(a);
			const y = aNumero(b);
			return x !== null && y !== null && Math.abs(x - y) < 1e-9;
		}
		case 'fecha': {
			const x = aFecha(a);
			const y = aFecha(b);
			return x !== null && y !== null ? x === y : comoTexto(a, b);
		}
		case 'booleano': {
			const x = aBooleano(a);
			const y = aBooleano(b);
			return x !== null && y !== null && x === y;
		}
		default:
			return comoTexto(a, b);
	}
}

/** Negativo si `a` va antes que `b`, 0 si son el mismo, positivo si va después; `null` si alguno no se entiende. Solo números y fechas. */
export function ordenar(familia: Familia, a: string, b: string): number | null {
	if (familia === 'numero') {
		const x = aNumero(a);
		const y = aNumero(b);
		return x === null || y === null ? null : x - y;
	}
	if (familia === 'fecha') {
		const x = aFecha(a);
		const y = aFecha(b);
		return x === null || y === null ? null : x < y ? -1 : x > y ? 1 : 0;
	}
	return null;
}

/** Lo que identifica a un valor para saber si dos son «el mismo»: lo mismo que `sonIguales`, pero como una llave para agrupar. */
function llaveDeComparacion(familia: Familia, s: string): string {
	switch (familia) {
		case 'numero': {
			const n = aNumero(s);
			return n === null ? `?${textoLimpio(s)}` : String(n);
		}
		case 'fecha':
			return aFecha(s) ?? `?${textoLimpio(s)}`;
		case 'booleano': {
			const b = aBooleano(s);
			return b === null ? `?${textoLimpio(s)}` : String(b);
		}
		default:
			return textoLimpio(s);
	}
}

// ── El veredicto de cada regla ───────────────────────────────────────────────

/**
 * Qué dice una regla: `sin_conexion` (le falta algo conectado), `sin_valores` (está conectada pero faltan valores de ejemplo, o
 * una regla de la que depende todavía no tiene veredicto), `pasa` o `no_pasa`.
 */
export type Veredicto = 'pasa' | 'no_pasa' | 'sin_valores' | 'sin_conexion';

/** Lo mismo, más `listo`: una regla que entrega un VALOR (Cantidad, Suma, Días entre fechas, las cuentas) no «pasa», ya calculó su número. */
export type Estado = Veredicto | 'listo';

/**
 * El veredicto de una COMPARACIÓN con los valores de ejemplo. Un valor que no se entiende no cumple ninguna comparación. `ignorarEscritura` es la
 * casilla de «Igual a» (NEX-579); los demás operadores no la tienen y no la miran.
 */
export function evaluarComparacion(clave: ClaveOperador, familia: Familia, a: string, b: string, ignorarEscritura = false): Veredicto {
	if (!a.trim() || !b.trim()) return 'sin_valores';
	const si = (ok: boolean): Veredicto => (ok ? 'pasa' : 'no_pasa');
	switch (clave) {
		case 'igual':
			return si(sonIguales(familia, a, b, ignorarEscritura));
		case 'distinto':
			return si(!sonIguales(familia, a, b));
		case 'contiene':
			return si(textoLimpio(a).includes(textoLimpio(b)));
		case 'mayor': {
			const o = ordenar(familia, a, b);
			return si(o !== null && o > 0);
		}
		case 'menor': {
			const o = ordenar(familia, a, b);
			return si(o !== null && o < 0);
		}
		case 'mayor_igual': {
			const o = ordenar(familia, a, b);
			return si(o !== null && o >= 0);
		}
		case 'menor_igual': {
			const o = ordenar(familia, a, b);
			return si(o !== null && o <= 0);
		}
		default:
			return 'sin_conexion';
	}
}

/**
 * El veredicto de «Entre»: pasa si `valor` queda entre `desde` y `hasta`, los dos incluidos. Los límites van en su orden: si «Desde» queda después
 * de «Hasta» no hay nada entre ellos y no pasa (no se voltean solos: un rango al revés en los datos es un error que conviene que se vea). Como en
 * las demás comparaciones, un valor que no se entiende no está dentro de nada.
 */
export function evaluarEntre(familia: Familia, valor: string, desde: string, hasta: string): Veredicto {
	if (!valor.trim() || !desde.trim() || !hasta.trim()) return 'sin_valores';
	const conDesde = ordenar(familia, valor, desde);
	const conHasta = ordenar(familia, valor, hasta);
	return conDesde !== null && conHasta !== null && conDesde >= 0 && conHasta <= 0 ? 'pasa' : 'no_pasa';
}

/** Un día del calendario: año, mes (1 a 12) y día. */
type Dia = { a: number; m: number; d: number };

/** El día que dice un texto (como `aFecha`: ISO, dd/mm/aaaa o «15 de marzo de 2020»), si existe en el calendario: el 31 de abril no. */
function diaDe(s: string): Dia | null {
	const iso = aFecha(s);
	if (!iso) return null;
	const [a, m, d] = iso.split('-').map(Number);
	const t = new Date(Date.UTC(a, m - 1, d));
	return t.getUTCFullYear() === a && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? { a, m, d } : null;
}

const MS_POR_DIA = 86_400_000;
const numeroDeDia = (x: Dia) => Date.UTC(x.a, x.m - 1, x.d) / MS_POR_DIA;
const diasDelMes = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate();

/** `x` más `n` meses. Si ese día no existe en el mes al que se llega, el último de ese mes: 31 de enero + 1 mes = 28 (o 29) de febrero. */
function sumarMeses(x: Dia, n: number): Dia {
	const total = x.a * 12 + (x.m - 1) + n;
	const a = Math.floor(total / 12);
	const m = total - a * 12 + 1;
	return { a, m, d: Math.min(x.d, diasDelMes(a, m)) };
}

/** Cuántos meses COMPLETOS hay de `desde` a `hasta` (que no va antes): los que se le pueden sumar a `desde` sin pasarse de `hasta`. */
function mesesCompletos(desde: Dia, hasta: Dia): number {
	let n = (hasta.a - desde.a) * 12 + (hasta.m - desde.m);
	while (n > 0 && numeroDeDia(sumarMeses(desde, n)) > numeroDeDia(hasta)) n--;
	return n;
}

/**
 * Cuánto tiene una fecha a la fecha `hoy`, en palabras y en la unidad de la regla: «tiene 1 mes», «tiene 2 años», «tiene 12 días» (menos de una
 * unidad se dice en días; menos de un año, en meses), «es de hoy». Se cuentan unidades COMPLETAS: del 10 de septiembre al 4 de noviembre «tiene 1 mes».
 * Con `preciso` (cuando no pasa) se dice también lo que sobra, porque «tiene 3 meses (máximo 3 meses)» no explicaría por qué no pasó: «tiene 3 meses y 4 días».
 */
function edadEnPalabras(fecha: Dia, hoy: Dia, unidad: UnidadDeTiempo, preciso: boolean): string {
	const dias = numeroDeDia(hoy) - numeroDeDia(fecha);
	if (dias === 0) return 'es de hoy';
	if (unidad === 'dias') return `tiene ${cuantoTiempo(dias, 'dias')}`;
	const meses = mesesCompletos(fecha, hoy);
	const diasDeMas = numeroDeDia(hoy) - numeroDeDia(sumarMeses(fecha, meses));
	const conResto = (base: string, resto: string | null) => `tiene ${base}${preciso && resto ? ` y ${resto}` : ''}`;
	if (unidad === 'anios' && meses >= 12) {
		const anios = Math.floor(meses / 12);
		const mesesDeMas = meses - anios * 12;
		return conResto(cuantoTiempo(anios, 'anios'), mesesDeMas > 0 ? cuantoTiempo(mesesDeMas, 'meses') : diasDeMas > 0 ? cuantoTiempo(diasDeMas, 'dias') : null);
	}
	if (meses >= 1) return conResto(cuantoTiempo(meses, 'meses'), diasDeMas > 0 ? cuantoTiempo(diasDeMas, 'dias') : null);
	return `tiene ${cuantoTiempo(dias, 'dias')}`;
}

/**
 * El veredicto de «Antigüedad contra hoy»: pasa si de `fecha` a `hoy` no han pasado más de `maximo` días, meses o años. El límite se incluye (una
 * fecha de hace exactamente 3 meses pasa con «máximo 3 meses») y los meses y años son de calendario, no de 30 o 365 días: se le suma el máximo a la
 * fecha y pasa si `hoy` no va después.
 *
 * Una fecha POSTERIOR a hoy no pasa: no tiene antigüedad, y un documento fechado en el futuro es un dato que conviene que se vea (como los límites al
 * revés de «Entre»). Como en las demás comparaciones, una fecha que no se entiende no cumple. Sin fecha (o sin hoy), `sin_valores`.
 */
export function evaluarAntiguedad(fecha: string, maximo: number, unidad: UnidadDeTiempo, hoy: string): { estado: Veredicto; medida?: MedidaDeAntiguedad } {
	if (!fecha.trim() || !hoy.trim()) return { estado: 'sin_valores' };
	const base = { hoy: hoy.trim(), maximo, unidad };
	const f = diaDe(fecha);
	const h = diaDe(hoy);
	if (!f) return { estado: 'no_pasa', medida: { ...base, motivo: 'fecha_ilegible' } };
	if (!h) return { estado: 'no_pasa', medida: { ...base, motivo: 'hoy_ilegible' } };
	if (numeroDeDia(f) > numeroDeDia(h)) return { estado: 'no_pasa', medida: { ...base, motivo: 'futura' } };
	const limite = unidad === 'dias' ? numeroDeDia(f) + maximo : numeroDeDia(sumarMeses(f, unidad === 'anios' ? maximo * 12 : maximo));
	const estado: Veredicto = numeroDeDia(h) <= limite ? 'pasa' : 'no_pasa';
	return { estado, medida: { ...base, edad: edadEnPalabras(f, h, unidad, estado === 'no_pasa') } };
}

/**
 * Lo que salió de un «Días entre fechas» (NEX-645) que ya recibió sus dos fechas: los `dias` que contó, con su signo, o por qué no pudo contarlos
 * (`motivo`: cuál de las dos no se entiende, o no existe en el calendario).
 */
export type MedidaDeDias = { dias?: number; motivo?: 'desde_ilegible' | 'hasta_ilegible' };

/**
 * Lo que dice un «Días entre fechas»: «Resultado: 12 días»; con una aclaración cuando el número puede sorprender («0 días (es la misma fecha)»,
 * «-3 días («Hasta» es anterior a «Desde»)»); o cuál de las dos fechas no se entiende. Lo usan el nodo y el historial.
 */
export function textoDeDiasEntre(m: MedidaDeDias): string {
	if (m.motivo === 'desde_ilegible') return 'No se pudo contar: la fecha de «Desde» no se entiende';
	if (m.motivo === 'hasta_ilegible') return 'No se pudo contar: la fecha de «Hasta» no se entiende';
	const dias = m.dias ?? 0;
	const cuantos = `${dias} ${Math.abs(dias) === 1 ? 'día' : 'días'}`;
	if (dias < 0) return `Resultado: ${cuantos} («Hasta» es anterior a «Desde»)`;
	return dias === 0 ? `Resultado: ${cuantos} (es la misma fecha)` : `Resultado: ${cuantos}`;
}

/**
 * «Días entre fechas» (NEX-645): cuántos días de calendario hay de `desde` a `hasta`. Del 1 al 31 de marzo hay 30; de una fecha a ella misma, 0; y
 * si `hasta` va ANTES que `desde` el número sale negativo (no se voltea solo: un plazo al revés en los datos conviene que se vea, como los límites
 * al revés de «Entre»). Son días NATURALES: no se quitan fines de semana ni días festivos. La hora que traiga una fecha no cuenta (ver `aFecha`).
 *
 * Entrega un VALOR (`listo`, con el número como texto: «12», «-3»), no un veredicto: lo compara otra regla. Sin alguna de las dos fechas no hay qué
 * contar (`sin_valores`); con una que no se entiende o no existe (el 31 de abril) tampoco, y la `medida` dice cuál fue. No se inventa un número: la
 * regla que lo esperaba se queda sin valores, igual que con una `Suma` a la que le llega algo que no es un número.
 */
export function evaluarDiasEntre(desde: string, hasta: string): { estado: Estado; valor?: string; medida?: MedidaDeDias } {
	if (!desde.trim() || !hasta.trim()) return { estado: 'sin_valores' };
	const d = diaDe(desde);
	const h = diaDe(hasta);
	if (!d) return { estado: 'sin_valores', medida: { motivo: 'desde_ilegible' } };
	if (!h) return { estado: 'sin_valores', medida: { motivo: 'hasta_ilegible' } };
	const dias = numeroDeDia(h) - numeroDeDia(d);
	return { estado: 'listo', valor: String(dias), medida: { dias } };
}

/**
 * El veredicto de «Fechas con tolerancia» (NEX-646): pasa si entre las dos fechas hay, como máximo, `tolerancia` días de calendario. No importa cuál
 * va primero (el 10 contra el 13 es lo mismo que el 13 contra el 10: 3 días) y el límite se incluye; con tolerancia 0 solo pasa el mismo día. Son días
 * NATURALES y la hora no cuenta, como en «Días entre fechas».
 *
 * Como en las demás comparaciones (y en «Antigüedad contra hoy»), una fecha que no se entiende o que no existe (el 31 de abril) no cumple, y la
 * `medida` dice cuál fue. Sin alguna de las dos, `sin_valores`.
 */
export function evaluarFechasConTolerancia(a: string, b: string, tolerancia: number): { estado: Veredicto; medida?: MedidaDeTolerancia } {
	if (!a.trim() || !b.trim()) return { estado: 'sin_valores' };
	const x = diaDe(a);
	const y = diaDe(b);
	if (!x) return { estado: 'no_pasa', medida: { tolerancia, motivo: 'a_ilegible' } };
	if (!y) return { estado: 'no_pasa', medida: { tolerancia, motivo: 'b_ilegible' } };
	const dias = Math.abs(numeroDeDia(x) - numeroDeDia(y));
	return { estado: dias <= tolerancia ? 'pasa' : 'no_pasa', medida: { tolerancia, dias } };
}

/**
 * El veredicto de «Números con tolerancia» (NEX-648): pasa si el valor `a` se aleja de la referencia `b`, como máximo, el `tolerancia` % DE LA
 * REFERENCIA (|a − b| ≤ tolerancia × |b| / 100), con el límite incluido: ±5 % de 100 deja pasar de 95 a 105, y con 0 solo pasa el mismo número. Los
 * números se leen como en las demás comparaciones («$1,250.50», «1.250,50», «15 %»). Con negativos cuenta la distancia: −104 está a 4 % de −100.
 *
 * Una referencia de 0 no tiene porcentaje que mida nada: solo pasa si el valor también es 0, y si no, la `medida` lo dice. Como en las demás
 * comparaciones, un número que no se entiende no cumple, y la `medida` dice cuál fue. Sin alguno de los dos, `sin_valores`.
 *
 * La computadora no guarda exactos los decimales (1.05 − 1 da 0.050000000000000044), así que la frontera se mide con una holgura de unas cuantas
 * unidades de su última cifra: 1.05 contra 1 con 5 % pasa, como en papel, y 105.0000000001 contra 100 ya no.
 */
export function evaluarNumerosConTolerancia(a: string, b: string, tolerancia: number): { estado: Veredicto; medida?: MedidaDeToleranciaNumerica } {
	if (!a.trim() || !b.trim()) return { estado: 'sin_valores' };
	const x = aNumero(a);
	const y = aNumero(b);
	if (x === null) return { estado: 'no_pasa', medida: { tolerancia, motivo: 'a_no_es_numero' } };
	if (y === null) return { estado: 'no_pasa', medida: { tolerancia, motivo: 'b_no_es_numero' } };
	const diferencia = Math.abs(x - y);
	const holgura = 4 * Number.EPSILON * Math.max(Math.abs(x), Math.abs(y));
	if (diferencia <= holgura) return { estado: 'pasa', medida: { tolerancia, porcentaje: 0 } };
	if (y === 0) return { estado: 'no_pasa', medida: { tolerancia, motivo: 'referencia_cero' } };
	const pasa = diferencia <= (tolerancia * Math.abs(y)) / 100 + holgura;
	// Lo que se dice: cuánto se aleja, en porcentaje de la referencia. Si pasa justo en la frontera (1.05 contra 1), es la tolerancia, sin ruido.
	const porcentaje = Math.min((diferencia / Math.abs(y)) * 100, pasa ? tolerancia : Infinity);
	return { estado: pasa ? 'pasa' : 'no_pasa', medida: { tolerancia, porcentaje } };
}

/** Cuántos dígitos lleva una CLABE: 3 del banco, 3 de la plaza, 11 de la cuenta y el dígito verificador. */
export const DIGITOS_CLABE = 18;

/** Los pesos con los que Banxico saca el dígito verificador: 3, 7 y 1, repetidos sobre los primeros 17 dígitos. */
const PESOS_CLABE = [3, 7, 1] as const;

/**
 * El dígito verificador que les toca a los primeros 17 dígitos de una CLABE (el cálculo de Banxico): cada dígito por su peso (3, 7, 1, 3, 7, 1…), de
 * cada producto solo las unidades, se suman, y el verificador es lo que le falta a esa suma para llegar a la siguiente decena (0 si ya cae en una).
 * Con 03218000011835971 da 9.
 */
export function digitoVerificadorDeClabe(diecisiete: string): string {
	let suma = 0;
	for (let i = 0; i < DIGITOS_CLABE - 1; i++) suma += (Number(diecisiete[i]) * PESOS_CLABE[i % 3]) % 10;
	return String((10 - (suma % 10)) % 10);
}

/**
 * Lo que salió de un «CLABE válida» que ya recibió su dato: el verificador con el que pasó, o por qué no pasa: trae algo que no es un dígito (cuál), no
 * son 18 dígitos (cuántos son), o el último dígito no es el verificador que les toca a los otros 17 (cuál trae y cuál debería).
 */
export type MedidaDeClabe =
	| { motivo?: undefined; verificador: string }
	| { motivo: 'no_son_digitos'; caracter: string }
	| { motivo: 'longitud'; digitos: number }
	| { motivo: 'verificador'; trae: string; esperado: string };

/** Lo que se le quita a una CLABE antes de revisarla: los espacios y los guiones con que suele escribirse en grupos («032 180 00011835971 9»). */
const SEPARADORES_DE_CLABE = /[\s\-‐-―]/g;

/**
 * «CLABE válida» (NEX-649): pasa si el dato, sin espacios ni guiones, son 18 dígitos y el último es el verificador de los otros 17. Sin dato, `sin_valores`
 * (como las comparaciones: para pedir que venga lleno está «Tiene valor»). No revisa que el banco o la plaza existan: eso pide el catálogo de Banxico.
 */
export function evaluarClabe(dato: string): { estado: Veredicto; medida?: MedidaDeClabe } {
	const limpio = dato.replace(SEPARADORES_DE_CLABE, '');
	if (!limpio) return { estado: 'sin_valores' };
	for (const caracter of limpio) if (caracter < '0' || caracter > '9') return { estado: 'no_pasa', medida: { motivo: 'no_son_digitos', caracter } };
	if (limpio.length !== DIGITOS_CLABE) return { estado: 'no_pasa', medida: { motivo: 'longitud', digitos: limpio.length } };
	const esperado = digitoVerificadorDeClabe(limpio);
	const trae = limpio[DIGITOS_CLABE - 1];
	return trae === esperado ? { estado: 'pasa', medida: { verificador: esperado } } : { estado: 'no_pasa', medida: { motivo: 'verificador', trae, esperado } };
}

/**
 * Lo que dice un «CLABE válida» ya decidido: «Pasa: 18 dígitos y su dígito verificador (9) es correcto», «No pasa: tiene 17 dígitos y una CLABE lleva 18»,
 * «No pasa: una CLABE lleva solo dígitos y aquí viene «O»» o «No pasa: termina en 3 y su dígito verificador debería ser 9». Lo usan el nodo y el historial.
 */
export function textoDeClabe(m: MedidaDeClabe): string {
	switch (m.motivo) {
		case 'no_son_digitos':
			return `No pasa: una CLABE lleva solo dígitos y aquí viene «${m.caracter}»`;
		case 'longitud':
			return `No pasa: tiene ${m.digitos} ${m.digitos === 1 ? 'dígito' : 'dígitos'} y una CLABE lleva ${DIGITOS_CLABE}`;
		case 'verificador':
			return `No pasa: termina en ${m.trae} y su dígito verificador debería ser ${m.esperado}`;
		default:
			return `Pasa: ${DIGITOS_CLABE} dígitos y su dígito verificador (${m.verificador}) es correcto`;
	}
}

/**
 * Lo que salió de una cuenta (NEX-647) que ya recibió sus dos números: el resultado (`valor`, el mismo texto que entrega a quien lo lea) o por qué no
 * hubo (`motivo`): una de las dos entradas no es un número, se quiso dividir entre cero o el resultado no cabe.
 */
export type MedidaDeCuenta = { valor?: string; motivo?: 'a_no_es_numero' | 'b_no_es_numero' | 'entre_cero' | 'demasiado_grande' };

/** El tope de lo que entrega una cuenta (mil billones): más allá ya no se llevan los centavos exactos, y ninguna regla de negocio llega ahí. */
export const TOPE_DE_CUENTA = 1e15;

/**
 * Un resultado como texto, para entregárselo a la siguiente regla: sin el ruido de los decimales de la computadora (0.1 + 0.2 da 0.30000000000000004;
 * aquí, «0.3»), sin ceros de más y sin notación científica («1e-7» no lo entendería `aNumero`). Lleva `decimales` como mucho (10 si no se dice), y
 * nunca más de 15 cifras en total: es lo que un número de la computadora guarda sin ruido (con 10 decimales, el 70 % de 12,500,000.50 salía
 * 8750000.3499999996).
 */
export function numeroComoTexto(n: number, decimales = 10): string {
	const enteras = Math.abs(n) < 1 ? 0 : String(Math.trunc(Math.abs(n))).length;
	const texto = n.toFixed(Math.max(0, Math.min(decimales, 10, 15 - enteras)));
	const sinCeros = texto.includes('.') ? texto.replace(/0+$/, '').replace(/\.$/, '') : texto;
	return sinCeros === '-0' ? '0' : sinCeros;
}

/** Cuántos decimales trae un número tal como se escribe: 1250.5 trae 1, 8250000.25 trae 2, 1e-7 trae 7 y 1000 ninguno. */
function decimalesDe(x: number): number {
	const [mantisa, exponente] = String(Math.abs(x)).split('e');
	return Math.max(0, (mantisa.split('.')[1]?.length ?? 0) - Number(exponente ?? 0));
}

/** Lo que dice una cuenta: «Resultado: 1250.5», o por qué no hubo número («No se pudo calcular: «Menos» no es un número»). Lo usan el nodo y el historial. */
export function textoDeCuenta(clave: string, m: MedidaDeCuenta): string {
	const nombre = (id: Entrada) => operadorDe(clave)?.entradas.find((e) => e.id === id)?.etiqueta ?? id;
	switch (m.motivo) {
		case 'a_no_es_numero':
			return `No se pudo calcular: «${nombre('a')}» no es un número`;
		case 'b_no_es_numero':
			return `No se pudo calcular: «${nombre('b')}» no es un número`;
		case 'entre_cero':
			return 'No se pudo calcular: no se puede dividir entre cero';
		case 'demasiado_grande':
			return 'No se pudo calcular: el resultado es demasiado grande';
		default:
			return `Resultado: ${m.valor ?? ''}`;
	}
}

/**
 * Las cuentas (NEX-647): `a` más, menos, por o entre `b`, o el `a` % de `b`. Los números se leen como en las comparaciones («$1,250.50», «1.250,50» y
 * «1250.5» son el mismo; «15 %» es 15). Entregan un VALOR (`listo`, con el número como texto), no un veredicto: lo compara otra regla.
 *
 * El resultado lleva los decimales que la cuenta puede dar de verdad: sumar o restar montos con centavos da centavos, multiplicar suma los decimales
 * de los dos (1.1 × 1.1 = 1.21) y el porcentaje dos más; solo dividir puede no acabar, y se corta en 10. Así el ruido de la computadora nunca llega a
 * la siguiente regla: con millones, 627733.12 − 9340695.04 + 9340695.04 daba 627733.119999999 y «Igual a 627733.12» no pasaba.
 *
 * Sin alguna de las dos entradas no hay cuenta (`sin_valores`). Con una que no es un número, al dividir entre cero o con un resultado que no cabe,
 * tampoco, y la `medida` dice por qué: no se inventa un número (como «Días entre fechas» con una fecha que no se entiende). La regla que lo esperaba
 * se queda sin valores y el Resultado del proceso termina en «faltan datos».
 */
export function evaluarCuenta(clave: ClaveOperador, a: string, b: string): { estado: Estado; valor?: string; medida?: MedidaDeCuenta } {
	if (!a.trim() || !b.trim()) return { estado: 'sin_valores' };
	const x = aNumero(a);
	const y = aNumero(b);
	if (x === null) return { estado: 'sin_valores', medida: { motivo: 'a_no_es_numero' } };
	if (y === null) return { estado: 'sin_valores', medida: { motivo: 'b_no_es_numero' } };
	const dx = decimalesDe(x);
	const dy = decimalesDe(y);
	let r: number;
	let decimales: number;
	switch (clave) {
		case 'sumar':
			r = x + y;
			decimales = Math.max(dx, dy);
			break;
		case 'restar':
			r = x - y;
			decimales = Math.max(dx, dy);
			break;
		case 'multiplicar':
			r = x * y;
			decimales = dx + dy;
			break;
		case 'dividir':
			if (y === 0) return { estado: 'sin_valores', medida: { motivo: 'entre_cero' } };
			r = x / y;
			decimales = 10;
			break;
		case 'porcentaje':
			r = (x * y) / 100;
			decimales = dx + dy + 2;
			break;
		default:
			return { estado: 'sin_conexion' };
	}
	if (!Number.isFinite(r) || Math.abs(r) >= TOPE_DE_CUENTA) return { estado: 'sin_valores', medida: { motivo: 'demasiado_grande' } };
	const valor = numeroComoTexto(r, decimales);
	return { estado: 'listo', valor, medida: { valor } };
}

/**
 * El veredicto de un operador LÓGICO a partir del de las reglas que le llegan (ya todas conectadas). Si alguna no tiene veredicto,
 * Y y O solo se atreven a decidir cuando lo que ya se sabe basta: un «no pasa» hunde a Y, un «pasa» salva a O.
 *
 * «Implica» (`entradas` = [condición, consecuencia]) es «no condición, o consecuencia», con la misma prudencia que O: si la
 * condición NO se cumple pasa, sea cual sea la consecuencia (no hay nada que exigir), y si la consecuencia pasa también; solo
 * falla cuando la condición pasa y la consecuencia no. Si la condición no se sabe, no se atreve a decir que falla.
 */
export function evaluarLogico(clave: ClaveOperador, entradas: readonly Veredicto[]): Veredicto {
	const sabe = (v: Veredicto) => v === 'pasa' || v === 'no_pasa';
	switch (clave) {
		case 'implica': {
			const [condicion, consecuencia] = entradas;
			if (condicion === 'no_pasa' || consecuencia === 'pasa') return 'pasa';
			return condicion === 'pasa' && consecuencia === 'no_pasa' ? 'no_pasa' : 'sin_valores';
		}
		case 'y':
			if (entradas.includes('no_pasa')) return 'no_pasa';
			return entradas.every((v) => v === 'pasa') ? 'pasa' : 'sin_valores';
		case 'o':
			if (entradas.includes('pasa')) return 'pasa';
			return entradas.every((v) => v === 'no_pasa') ? 'no_pasa' : 'sin_valores';
		case 'no': {
			const v = entradas[0];
			return !sabe(v) ? 'sin_valores' : v === 'pasa' ? 'no_pasa' : 'pasa';
		}
		default:
			return 'sin_conexion';
	}
}

/**
 * El veredicto de «Existe documento» con el ejemplo que se eligió en el nodo: «sí» (el expediente de ejemplo trae el documento)
 * pasa y «no» no pasa. Sin elegir nada —o con algo que no se entiende— no se sabe: `sin_valores`.
 */
export function evaluarExistencia(ejemplo: string): Veredicto {
	const hay = aBooleano(ejemplo);
	return hay === null ? 'sin_valores' : hay ? 'pasa' : 'no_pasa';
}

/** «Tiene valor» (NEX-643): pasa si el dato trae algo que no sean espacios. Vacío no es «sin valores»: es justo lo que la regla pregunta. */
export function evaluarTieneValor(dato: string): Veredicto {
	return dato.trim() ? 'pasa' : 'no_pasa';
}

/** Los elementos de una lista de ejemplo: uno por renglón, sin renglones vacíos. */
export const lineasDeEjemplo = (texto: string): string[] =>
	texto
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean);

/**
 * Lo que da un operador de LISTAS con los elementos de ejemplo. `b` es el valor con el que se compara (Alguno, Todos). Sin
 * elementos no hay de qué sacar nada: `sin_valores` (el lienzo no distingue «lista vacía» de «todavía no escribí nada»).
 */
export function evaluarLista(clave: ClaveOperador, familia: Familia, elementos: readonly string[], b = ''): { estado: Estado; valor?: string } {
	if (elementos.length === 0) return { estado: 'sin_valores' };
	const si = (ok: boolean): { estado: Estado } => ({ estado: ok ? 'pasa' : 'no_pasa' });
	switch (clave) {
		case 'cantidad':
			return { estado: 'listo', valor: String(elementos.length) };
		case 'suma': {
			const numeros = elementos.map(aNumero);
			if (numeros.some((n) => n === null)) return { estado: 'sin_valores' };
			const total = (numeros as number[]).reduce((s, n) => s + n, 0);
			return { estado: 'listo', valor: String(Math.round(total * 100) / 100) };
		}
		case 'alguno':
			return b.trim() ? si(elementos.some((e) => sonIguales(familia, e, b))) : { estado: 'sin_valores' };
		case 'todos':
			return b.trim() ? si(elementos.every((e) => sonIguales(familia, e, b))) : { estado: 'sin_valores' };
		case 'unicos':
			return si(new Set(elementos.map((e) => llaveDeComparacion(familia, e))).size === elementos.length);
		default:
			return { estado: 'sin_conexion' };
	}
}

/**
 * Lo que salió de un «Alguna fila coincide» (NEX-651) ya decidido: cuántas filas trae el grupo, con qué columnas se comparó (la de «Valor» y, si hay, la
 * de «Y también») y la fila que importa: la que coincidió (pasa) o, si no pasa, la primera que coincidió en la primera columna pero no en la segunda,
 * con lo que trae en ésa (`encontrado`, vacío si no trae nada).
 */
export type MedidaDeFilas = { total: number; columnas: string[]; fila?: number; encontrado?: string };

/** Una columna con la que «Alguna fila coincide» compara: su nombre (para decirlo) y cómo se comparan sus valores. */
export type ColumnaComparada = { nombre: string; familia: Familia };

/**
 * «Alguna fila coincide» (NEX-651): pasa si UNA MISMA fila trae, en cada columna elegida, el valor que le llega a su entrada. `filas` son las celdas de
 * cada fila en el orden de `columnas`; `buscados`, los valores, en el mismo orden. Compara como «Igual a» (`sonIguales`, con su casilla). Sin filas o
 * sin alguno de los valores, `sin_valores`; una celda vacía no coincide con nada.
 */
export function evaluarFilas(
	filas: readonly (readonly string[])[],
	columnas: readonly ColumnaComparada[],
	buscados: readonly string[],
	ignorarEscritura = false
): { estado: Veredicto; medida?: MedidaDeFilas } {
	if (filas.length === 0 || buscados.length === 0 || buscados.some((b) => !b.trim())) return { estado: 'sin_valores' };
	const nombres = columnas.map((c) => c.nombre);
	const coincide = (fila: readonly string[], k: number) => sonIguales(columnas[k].familia, fila[k] ?? '', buscados[k], ignorarEscritura);
	const buena = filas.findIndex((f) => columnas.every((_, k) => coincide(f, k)));
	if (buena !== -1) return { estado: 'pasa', medida: { total: filas.length, columnas: nombres, fila: buena + 1 } };
	if (columnas.length > 1) {
		const aMedias = filas.findIndex((f) => coincide(f, 0));
		if (aMedias !== -1) {
			return { estado: 'no_pasa', medida: { total: filas.length, columnas: nombres, fila: aMedias + 1, encontrado: (filas[aMedias][1] ?? '').trim() } };
		}
	}
	return { estado: 'no_pasa', medida: { total: filas.length, columnas: nombres } };
}

/**
 * Lo que dice un «Alguna fila coincide» ya decidido: «Pasa: la fila 1 de 2 tiene ese Nombre completo», «Pasa: la fila 2 de 2 coincide en Nombre completo
 * y Parentesco», «No pasa: la fila 1 tiene ese Nombre completo, pero su Parentesco es «hijo»» (o «…pero no trae Parentesco») o «No pasa: ninguna de las
 * 2 filas tiene ese Nombre completo». Con una sola fila dice «la única fila». Lo usan el nodo y el historial.
 */
export function textoDeFilas(estado: 'pasa' | 'no_pasa', m: MedidaDeFilas): string {
	const [primera, segunda] = m.columnas;
	const cual = (fila: number) => (m.total === 1 ? 'la única fila' : `la fila ${fila}`);
	if (estado === 'pasa') {
		const donde = m.total === 1 ? 'la única fila' : `la fila ${m.fila} de ${m.total}`;
		return segunda ? `Pasa: ${donde} coincide en ${primera} y ${segunda}` : `Pasa: ${donde} tiene ese ${primera}`;
	}
	if (segunda && m.fila !== undefined) {
		return m.encontrado
			? `No pasa: ${cual(m.fila)} tiene ese ${primera}, pero su ${segunda} es «${m.encontrado}»`
			: `No pasa: ${cual(m.fila)} tiene ese ${primera}, pero no trae ${segunda}`;
	}
	return m.total === 1 ? `No pasa: la única fila no tiene ese ${primera}` : `No pasa: ninguna de las ${m.total} filas tiene ese ${primera}`;
}

/**
 * Las columnas del grupo que llega por un cable a «Filas» (NEX-651); `null` si lo que llega no son las filas de un grupo de un tipo documental. Solo las
 * que se pueden comparar (con familia): las demás no se ofrecen en el nodo.
 */
export function columnasDeFilas(cable: Conexion | undefined, nodos: readonly NodoMinimo[], tipos: readonly TipoDocumentalGuardado[]): ColumnaDeFilas[] | null {
	const origen = cable && nodos.find((n) => n.id === cable.source);
	if (!cable || origen?.type !== NODO_TIPO) return null;
	const salida = salidaDeCampo(tipos, (origen.data as DatosNodoTipo).tipoId, cable.sourceHandle ?? '');
	return salida?.forma === 'filas' ? (salida.columnas ?? []).filter((c) => c.familia !== null) : null;
}

/** Una columna elegida en «Alguna fila coincide» que el grupo recién conectado no tiene: dónde se guarda, a qué entrada pertenece y cómo se llamaba. */
export type ColumnaSobrante = { llave: 'columnaB' | 'columnaC'; entrada: 'b' | 'c'; columna: string };

/**
 * Al conectar `cable` a «Filas» de «Alguna fila coincide», las columnas ya elegidas que ese grupo NO tiene (NEX-663): eran del grupo de antes y hay que
 * elegirlas de nuevo. Las que también existen en el nuevo se quedan. El servidor no guarda una columna que el grupo no tiene, así que dejarlas impediría
 * guardar el proceso. Vacío si el cable llega a otro lado.
 */
export function columnasDeOtroGrupo(cable: Conexion, nodos: readonly NodoMinimo[], tipos: readonly TipoDocumentalGuardado[]): ColumnaSobrante[] {
	const regla = nodos.find((n) => n.id === cable.target);
	if (cable.targetHandle !== 'a' || operadorDelNodo(regla)?.clave !== 'fila_coincide') return [];
	const columnas = columnasDeFilas(cable, nodos, tipos);
	if (!columnas) return [];
	return (['b', 'c'] as const).flatMap((entrada): ColumnaSobrante[] => {
		const columna = columnaDeFila(regla?.data, entrada);
		return columna && !columnas.some((c) => c.nombre === columna) ? [{ llave: entrada === 'b' ? 'columnaB' : 'columnaC', entrada, columna }] : [];
	});
}

/**
 * Lo que entrega un nodo «Valor final» con los valores de ejemplo: `listo` (ya tiene su valor), `sin_valores` (está conectado pero falta el
 * ejemplo de un campo, o la regla de la que viene no lo tiene) o `sin_conexion` (no tiene nada conectado, o lo conectado ya no sirve).
 */
export type EvaluacionDeValorFinal = {
	estado: 'listo' | 'sin_valores' | 'sin_conexion';
	valor?: string;
	/**
	 * Qué entrega (2026-11-03, para guardarlo en el historial de Ejecuciones): `valor` (un dato), `lista` (varios, en `elementos`) o `veredicto` (el pasa /
	 * no pasa de una regla, que se entrega como «Pasa» o «No pasa»). Con `sin_conexion` no se sabe: no está.
	 */
	forma?: 'valor' | 'lista' | 'veredicto';
	/** De qué clase es el dato (`null` para un veredicto); ausente con `sin_conexion`. */
	familia?: Familia | null;
	/** Los elementos de una lista que ya tiene valor. */
	elementos?: string[];
};

/**
 * Con qué palabra terminaría el proceso con los valores de ejemplo. `condicion` es el veredicto de la regla conectada (`sin_conexion` si no hay
 * ninguna, o está incompleta) y `caso` y `texto` salen de él: pasa → `si`, no pasa → `no`, sin valores → `sin`; sin conexión no dice nada (`null`).
 */
export type EvaluacionDelResultado = {
	condicion: Veredicto;
	/**
	 * NEX-650 «BS-25»: el veredicto de la regla conectada a «Alerta»; `null` si esa entrada no tiene cable. Solo cuenta cuando la condición pasa: si
	 * no pasa o faltan datos, manda la condición. Con la condición en «pasa», esta regla en «no pasa» o «sin valores» da el caso `alerta`, y con una
	 * regla incompleta (`sin_conexion`) no se sabe cómo termina (`caso` null), igual que si la incompleta fuera la de la condición. Si a esta regla SOLO
	 * le faltan metadatos que el archivo no trae (NEX-694, `soloFaltanMetadatos`), no da alerta: no traerlos es lo normal, no una señal de nada.
	 */
	alerta: Veredicto | null;
	caso: CasoDelResultado | null;
	texto: string | null;
	/**
	 * Por qué terminó así, en los nombres de las reglas (NEX-650: «Rechazada con motivo»): con `no`, las que no pasaron; con `sin`, las que se quedaron
	 * sin datos; con `alerta`, las de la rama de «Alerta» que no pasaron (o sin datos). Se sigue el pasa / no pasa por Y, O e «Implica» hasta las
	 * reglas que lo causaron; «No» se nombra a sí misma. Vacío con `si` (y sin caso). En el orden de los nodos, sin repetir.
	 */
	motivos: string[];
};

/** Lo que evaluó el lienzo: el estado de CADA regla y el valor de las que entregan uno, lo que entrega cada valor final y cómo termina el proceso. */
export type Evaluacion = {
	estados: Record<string, Estado>;
	valores: Record<string, string>;
	finales: Record<string, EvaluacionDeValorFinal>;
	/** `null` si el lienzo no tiene nodo de resultado. */
	resultado: EvaluacionDelResultado | null;
	/** Por cada «Parecido a» que ya tiene su medida: el porcentaje, la razón de la IA y el mínimo con que se decidió. */
	parecidos: Record<string, MedidaDeParecido & { minimo: number }>;
	/** Los pares de textos que algún «Parecido a» necesita medir y todavía no tiene (sin repetir): quien llama los pide y vuelve a evaluar. */
	pendientes: { a: string; b: string }[];
	/** Qué par (su `llaveDeParecido`) le toca a cada «Parecido a» que ya tiene sus dos textos: así el nodo sabe si el suyo se está midiendo o falló. */
	llavesDeParecido: Record<string, string>;
	/** Por cada «Antigüedad contra hoy» ya decidida: con qué hoy, máximo y unidad, y cuánto tiene la fecha (o por qué no se pudo medir). */
	antiguedades: Record<string, MedidaDeAntiguedad>;
	/** Por cada «Días entre fechas» (NEX-645) que ya recibió sus dos fechas: los días que contó, o cuál de las dos no se entiende. */
	diasEntre: Record<string, MedidaDeDias>;
	/** Por cada «Fechas con tolerancia» (NEX-646) ya decidida: con qué tolerancia y cuántos días hay entre las dos (o cuál no se entiende). */
	tolerancias: Record<string, MedidaDeTolerancia>;
	/** Por cada «Números con tolerancia» (NEX-648) ya decidida: con qué tolerancia y cuánto se aleja el valor de la referencia (o por qué no se midió). */
	toleranciasNumericas: Record<string, MedidaDeToleranciaNumerica>;
	/** Por cada «CLABE válida» (NEX-649) ya decidida: con qué verificador pasó, o por qué no (letras, cuántos dígitos, qué verificador le tocaba). */
	clabes: Record<string, MedidaDeClabe>;
	/** Por cada cuenta (NEX-647: Sumar, Restar, Multiplicar, Dividir, Porcentaje de) con sus dos números: lo que dio, o por qué no se pudo calcular. */
	cuentas: Record<string, MedidaDeCuenta>;
	/** Por cada «Alguna fila coincide» (NEX-651) ya decidido: cuántas filas, con qué columnas y qué fila coincidió (o cuál casi). */
	filas: Record<string, MedidaDeFilas>;
	/** «Consultar API» (2026-12-04): cómo salió cada nodo de consulta. */
	consultas: Record<string, EvaluacionDeConsulta>;
	/** Las consultas que algún nodo necesita y todavía no tienen respuesta (sin repetir): quien llama las pide y vuelve a evaluar. */
	consultasPendientes: PedidoDeConsulta[];
};

/** Lo que el lienzo les ofrece a sus nodos por contexto (`CLAVE_VEREDICTOS`): lo evaluado para todo el grafo. */
export type EvaluadoDelLienzo = {
	readonly todos: Record<string, Estado>;
	readonly valores: Record<string, string>;
	readonly finales: Record<string, EvaluacionDeValorFinal>;
	readonly resultado: EvaluacionDelResultado | null;
	readonly parecidos: Record<string, MedidaDeParecido & { minimo: number }>;
	/** Los «Parecido a» cuyo par se está midiendo AHORA (el lienzo lo pidió y no ha vuelto), y los que no se pudieron medir, con el porqué. */
	readonly llavesDeParecido: Record<string, string>;
	readonly midiendo: ReadonlySet<string>;
	readonly erroresDeParecido: Readonly<Record<string, string>>;
	/** Olvida el fallo de un par (su llave) para que el lienzo lo vuelva a pedir. */
	reintentarParecido(llave: string): void;
	readonly antiguedades: Record<string, MedidaDeAntiguedad>;
	readonly diasEntre: Record<string, MedidaDeDias>;
	readonly tolerancias: Record<string, MedidaDeTolerancia>;
	readonly toleranciasNumericas: Record<string, MedidaDeToleranciaNumerica>;
	readonly clabes: Record<string, MedidaDeClabe>;
	readonly cuentas: Record<string, MedidaDeCuenta>;
	readonly filas: Record<string, MedidaDeFilas>;
	/** La fecha de hoy con la que el lienzo prueba «Antigüedad contra hoy» mientras el nodo no traiga otra escrita. */
	readonly hoy: string;
	/** «Consultar API»: cómo salió cada nodo, las llaves que se están pidiendo AHORA, las que fallaron (con el porqué) y volver a pedir una. */
	readonly consultas: Record<string, EvaluacionDeConsulta>;
	readonly consultando: ReadonlySet<string>;
	readonly erroresDeConsulta: Readonly<Record<string, string>>;
	reintentarConsulta(llave: string): void;
	/** Las que ENVÍAN información a la API (una operación POST, NEX-680): con los ejemplos no se piden solas, las pide la persona. Al ejecutar el proceso, sí. */
	readonly consultasAMano: ReadonlySet<string>;
	consultarAhora(llave: string): void;
};

/** Lo que llega a una entrada de un nodo: un campo, un valor fijo o la regla de la que viene. */
export type OrigenDeEntrada =
	| { clase: 'campo'; salida: Salida }
	| { clase: 'fijo'; numero: string; valor: string }
	| { clase: 'regla'; nombre: string; estado: Estado; valor: string | undefined; entrega: 'veredicto' | 'valor' };

/** Los ids de los valores finales cuyo nombre (el escrito o el que les da su número) lo lleva también otro: en la lista de la corrida se confundirían. */
export function valoresFinalesRepetidos(nodos: readonly NodoMinimo[]): Set<string> {
	const porNombre = new Map<string, string[]>();
	for (const n of nodos) {
		if (n.type !== NODO_VALOR_FINAL) continue;
		const nombre = nombreDeValorFinal(n.id, n.data).toLocaleLowerCase('es');
		porNombre.set(nombre, [...(porNombre.get(nombre) ?? []), n.id]);
	}
	return new Set([...porNombre.values()].flatMap((ids) => (ids.length > 1 ? ids : [])));
}

/**
 * Las reglas que causaron un veredicto (NEX-650 «BS-25», el «motivo» del Resultado). Desde la regla `desde`, que salió `buscado` («no_pasa» o
 * «sin_valores»), se baja por Y y O a las reglas que les llegan con ese mismo veredicto, y por un «Implica» que no pasa, a su consecuencia (la que no se
 * cumplió). Cualquier otra regla (una comparación, «No») es la causa y se nombra. Si una Y u O no tiene de dónde bajar, se nombra ella. Devuelve los
 * nombres (`nombreDeRegla`) en el orden de los nodos, sin repetir; vacío con otro veredicto o sin regla.
 */
export function causasDelVeredicto(
	desde: string | null,
	buscado: Veredicto,
	nodos: readonly NodoMinimo[],
	aristas: readonly Conexion[],
	estados: Readonly<Record<string, Estado>>
): string[] {
	if (!desde || (buscado !== 'no_pasa' && buscado !== 'sin_valores')) return [];
	const causas = new Set<string>();
	const vistos = new Set<string>();
	const esRegla = (id: string) => nodos.some((n) => n.id === id && operadorDelNodo(n));
	const bajar = (id: string) => {
		if (vistos.has(id)) return;
		vistos.add(id);
		const nodo = nodos.find((n) => n.id === id);
		const def = nodo && operadorDelNodo(nodo);
		if (!nodo || !def) return;
		if (def.clave === 'y' || def.clave === 'o' || def.clave === 'implica') {
			const puntos: string[] = def.clave === 'implica' && buscado === 'no_pasa' ? [def.entradas[1]?.id ?? ''] : def.entradas.map((e) => e.id);
			const hijos = aristas.filter((a) => a.target === id && puntos.includes(a.targetHandle ?? '') && estados[a.source] === buscado && esRegla(a.source));
			if (hijos.length) {
				for (const a of hijos) bajar(a.source);
				return;
			}
		}
		causas.add(id);
	};
	bajar(desde);
	return nodos.filter((n) => causas.has(n.id)).map((n) => nombreDeRegla(n.id, n.data as DatosNodoOperador));
}

/**
 * ¿La regla `id` se quedó sin valores SOLO porque el archivo no trae los metadatos que usa (NEX-694)? Se siguen sus cables hacia atrás por las reglas que
 * también quedaron sin valores: todo lo que falta tiene que ser un metadato. Si falta además otra cosa (un campo, un valor fijo, una consulta) o ninguna
 * entrada está vacía (falta medir un «Parecido a»), no. Así un archivo sin metadatos, que es de lo más normal (WhatsApp y las capturas no los traen), no
 * sale con alerta como si se hubiera alterado.
 */
export function soloFaltanMetadatos(
	id: string,
	nodos: readonly NodoMinimo[],
	aristas: readonly Conexion[],
	estados: Readonly<Record<string, Estado>>,
	consultas: Readonly<Record<string, Pick<EvaluacionDeConsulta, 'estado'>>>
): boolean {
	const vistas = new Set<string>();
	let faltaUno = false;
	const revisar = (reglaId: string): boolean => {
		if (vistas.has(reglaId)) return true;
		vistas.add(reglaId);
		const regla = nodos.find((n) => n.id === reglaId);
		return aristas
			.filter((a) => a.target === reglaId)
			.every((a) => {
				const origen = nodos.find((n) => n.id === a.source);
				if (origen?.type === NODO_OPERADOR) return estados[origen.id] !== 'sin_valores' || revisar(origen.id);
				if (origen?.type === NODO_CONSULTA) return consultas[origen.id]?.estado === 'listo';
				const valor = origen?.type === NODO_CONSTANTE ? (origen.data as DatosNodoConstante).valor : regla?.data[a.targetHandle ?? ''];
				if (String(valor ?? '').trim()) return true;
				if (origen?.type !== NODO_TIPO || !metadatoDe(a.sourceHandle)) return false;
				faltaUno = true;
				return true;
			});
	};
	return estados[id] === 'sin_valores' && revisar(id) && faltaUno;
}

/**
 * El estado de CADA operador del lienzo, siguiendo los cables: las comparaciones y las listas leen sus campos con sus valores de
 * ejemplo, los valores fijos y lo que entregan `Cantidad`, `Suma`, `Días entre fechas` y las cuentas (NEX-647); las lógicas leen a las reglas que les
 * llegan.
 *
 * `hoy` es la fecha contra la que se cuenta «Antigüedad contra hoy» cuando el nodo no trae una de ejemplo (`datos.hoy`): la del día en México, si no
 * se dice otra. Una ejecución no la pasa y así usa la del día en que corre (el dibujo guardado nunca trae `datos.hoy`).
 */
export function evaluar(
	nodos: readonly NodoMinimo[],
	aristas: readonly Conexion[],
	tipos: readonly TipoDocumentalGuardado[],
	medidos: Parecidos = {},
	hoy: string = fechaDeHoy(),
	respuestas: Consultas = {}
): Evaluacion {
	const estados: Record<string, Estado> = {};
	const valores: Record<string, string> = {};
	const parecidos: Record<string, MedidaDeParecido & { minimo: number }> = {};
	const pendientes = new Map<string, { a: string; b: string }>();
	const llavesDeParecido: Record<string, string> = {};
	const antiguedades: Record<string, MedidaDeAntiguedad> = {};
	const diasEntre: Record<string, MedidaDeDias> = {};
	const tolerancias: Record<string, MedidaDeTolerancia> = {};
	const toleranciasNumericas: Record<string, MedidaDeToleranciaNumerica> = {};
	const clabes: Record<string, MedidaDeClabe> = {};
	const cuentas: Record<string, MedidaDeCuenta> = {};
	const filas: Record<string, MedidaDeFilas> = {};
	const consultas: Record<string, EvaluacionDeConsulta> = {};
	const consultasPendientes = new Map<string, PedidoDeConsulta>();

	/** Lo que entrega un nodo de consulta (y el estado que le pasa a quien lo lee), como el de una regla: `listo` con su dato o por qué no. */
	const consultaDe = (id: string, enCurso: ReadonlySet<string>): EvaluacionDeConsulta => {
		if (id in consultas) return consultas[id];
		const nodo = nodos.find((n) => n.id === id);
		if (!nodo || nodo.type !== NODO_CONSULTA) return { estado: 'sin_conexion' };
		if (enCurso.has(id)) return { estado: 'sin_valores' };
		const dentro = new Set(enCurso).add(id);
		const datos = nodo.data as DatosNodoConsulta;
		const guardar = (e: EvaluacionDeConsulta) => (consultas[id] = e);
		if (!datos.conectorId || !datos.operacionId) return guardar({ estado: 'sin_conexion', motivo: 'Elige el conector y la operación.' });
		const parametros: Record<string, string> = {};
		let falta: string | null = null;
		/** En el lienzo no hay documento que mandar: la consulta que lleva un archivo se hace al ejecutar (NEX-680). */
		let alEjecutar = false;
		for (const p of parametrosDeConsulta(datos)) {
			const handle = handleDeParametro(p.nombre);
			const cable = aristas.find((a) => a.target === id && a.targetHandle === handle);
			if (!cable) {
				if (p.requerido) return guardar({ estado: 'sin_conexion', motivo: `Conecta el parámetro obligatorio «${p.nombre}».` });
				continue;
			}
			const fuente = fuenteDeConexion(cable, nodos, tipos);
			if (p.archivo) {
				if (typeof fuente === 'string' || fuente.forma !== 'documento') return guardar({ estado: 'sin_conexion', motivo: `Lo conectado a «${p.nombre}» no es un documento.` });
				const documento = String(datos[handle as `p:${string}`] ?? '').trim();
				if (esIdDeDocumento(documento)) parametros[p.nombre] = documento;
				else if (documento !== SIN_ARCHIVO) alEjecutar = true;
				else if (p.requerido) falta ??= `el archivo de «${p.nombre}»`;
				continue;
			}
			if (typeof fuente === 'string' || fuente.forma !== 'valor') return guardar({ estado: 'sin_conexion', motivo: `Lo conectado a «${p.nombre}» no es un valor.` });
			const origen = nodos.find((n) => n.id === cable.source);
			let valor = '';
			if (origen?.type === NODO_CONSTANTE) valor = String((origen.data as DatosNodoConstante).valor ?? '');
			else if (origen?.type === NODO_OPERADOR) {
				const estado = de(origen.id, dentro);
				if (estado === 'sin_conexion') return guardar({ estado: 'sin_conexion', motivo: `La regla conectada a «${p.nombre}» está incompleta.` });
				valor = estado === 'listo' ? (valores[origen.id] ?? '') : '';
			} else if (origen?.type === NODO_CONSULTA) {
				const otra = consultaDe(origen.id, dentro);
				if (otra.estado === 'sin_conexion') return guardar({ estado: 'sin_conexion', motivo: `La consulta conectada a «${p.nombre}» está incompleta.` });
				valor = otra.valor ?? '';
			} else valor = String(datos[handle as `p:${string}`] ?? '');
			valor = valor.trim();
			if (!valor) {
				if (p.requerido) falta ??= `el valor de «${p.nombre}»`;
				continue;
			}
			parametros[p.nombre] = valor;
		}
		// Sin un obligatorio la API no se llama (NEX-680): se dice cuál faltó.
		if (falta !== null) return guardar({ estado: 'sin_valores', motivo: `Falta ${falta}.`, porQue: 'parametro', parametros });
		if (alEjecutar) return guardar({ estado: 'sin_valores', motivo: SE_CONSULTA_AL_EJECUTAR, parametros });
		const llave = llaveDeConsulta(datos.conectorId, datos.operacionId, parametros);
		const respuesta = respuestas[llave];
		if (!respuesta) {
			consultasPendientes.set(llave, { llave, conectorId: datos.conectorId, operacionId: datos.operacionId, parametros });
			return guardar({ estado: 'sin_valores', llave, parametros });
		}
		// La API no contestó, no pudo o no aceptó la credencial: no hay NINGÚN dato que tomar, tampoco su código. Decidir con un 503 o un 401 culparía al
		// documento de algo que no es suyo (NEX-678 y 679).
		const inservible = respuestaInservible(respuesta);
		if (inservible) return guardar({ estado: 'sin_valores', ...inservible, llave, parametros, respuesta });
		const campo = String(datos.campo ?? '').trim();
		const valor = campo === CAMPO_ESTATUS ? String(respuesta.estatus) : valorEnRuta(respuesta.json, campo);
		if (valor === null || !valor.trim()) {
			const motivo = !respuesta.ok
				? (respuesta.error?.trim() || `La API respondió ${respuesta.estatus}.`)
				: respuesta.json === undefined || respuesta.json === null
					? 'La respuesta no es JSON: elige «Código de respuesta» o revisa la operación.'
					: campo
						? `La respuesta no trae «${campo}».`
						: 'La respuesta vino vacía.';
			return guardar({ estado: 'sin_valores', motivo, porQue: 'sin_dato', llave, parametros, respuesta });
		}
		return guardar({ estado: 'listo', valor, llave, parametros, respuesta });
	};

	/**
	 * Lo que llega por una entrada: qué es, el texto de ejemplo y —si viene de otra regla— el estado de ésa. `ausente`: una entrada opcional sin cable
	 * («Y también» de «Alguna fila coincide», NEX-651), que no deja la regla incompleta.
	 */
	type Llega = { fuente: Fuente | null; muestra: string; estadoOrigen?: Estado; ausente?: true };

	const de = (id: string, enCurso: ReadonlySet<string>): Estado => {
		if (id in estados) return estados[id];
		const nodo = nodos.find((n) => n.id === id);
		const def = operadorDelNodo(nodo);
		if (!nodo || !def) return 'sin_conexion';
		// Un ciclo no debería existir (la conexión se rechaza), pero un lienzo guardado a mano no debe colgar la pantalla.
		if (enCurso.has(id)) return 'sin_valores';
		const dentro = new Set(enCurso).add(id);
		const datos = nodo.data as DatosNodoOperador;

		const cables = def.entradas.map((e) => aristas.find((a) => a.target === id && a.targetHandle === e.id));
		let estado: Estado;
		if (cables.some((c, i) => !c && !def.entradas[i].opcional)) {
			estado = 'sin_conexion';
		} else {
			const llegan = def.entradas.map((e, i): Llega => {
				const cable = cables[i];
				if (!cable) return { fuente: null, muestra: '', ausente: true };
				const origen = nodos.find((n) => n.id === cable.source);
				const fuente = fuenteDeConexion(cable, nodos, tipos);
				if (typeof fuente === 'string') return { fuente: null, muestra: '' };
				if (origen?.type === NODO_CONSTANTE) return { fuente, muestra: String((origen.data as DatosNodoConstante).valor ?? '') };
				if (origen?.type === NODO_OPERADOR) {
					const estadoOrigen = de(origen.id, dentro);
					return { fuente, muestra: valores[origen.id] ?? '', estadoOrigen };
				}
				if (origen?.type === NODO_CONSULTA) {
					// El dato de una consulta llega como el valor de una regla: «listo» con su valor, o lo que le falte.
					const c = consultaDe(origen.id, dentro);
					return { fuente, muestra: c.valor ?? '', estadoOrigen: c.estado };
				}
				return { fuente, muestra: String(datos[e.id] ?? '') };
			});

			if (llegan.some((l) => !l.fuente && !l.ausente)) estado = 'sin_conexion';
			else if (llegan.some((l) => l.estadoOrigen === 'sin_conexion')) estado = 'sin_conexion';
			else if (def.grupo === 'logico') {
				estado = evaluarLogico(def.clave, llegan.map((l) => l.estadoOrigen as Veredicto));
			} else if (llegan.some((l) => l.estadoOrigen !== undefined && l.estadoOrigen !== 'listo')) {
				// Un valor que viene de otra regla que todavía no lo tiene.
				estado = 'sin_valores';
			} else if (def.clave === 'parecido') {
				const [a, b] = [llegan[0].muestra.trim(), llegan[1].muestra.trim()];
				// Escritos igual salvo mayúsculas, acentos o espacios: el mismo texto, sin preguntar (y sin esperar a la red, también al ejecutar).
				const medida = a && b ? (textoComparable(a) === textoComparable(b) ? MISMO_TEXTO : medidos[llaveDeParecido(a, b)]) : undefined;
				if (a && b) llavesDeParecido[id] = llaveDeParecido(a, b);
				if (!a || !b) estado = 'sin_valores';
				else if (!medida) {
					// Falta medirlo: no se sabe todavía. Quien llama lo pide a la IA y vuelve a evaluar.
					pendientes.set(llaveDeParecido(a, b), { a, b });
					estado = 'sin_valores';
				} else {
					const minimo = minimoDeParecido(datos);
					parecidos[id] = { ...medida, minimo };
					estado = medida.porcentaje >= minimo ? 'pasa' : 'no_pasa';
				}
			} else if (def.clave === 'entre') {
				const familia = (llegan[0].fuente as Fuente).familia;
				estado = familia ? evaluarEntre(familia, llegan[0].muestra, llegan[1].muestra, llegan[2].muestra) : 'sin_conexion';
			} else if (def.clave === 'tiene_valor') {
				estado = evaluarTieneValor(llegan[0].muestra);
			} else if (def.clave === 'clabe') {
				const r = evaluarClabe(llegan[0].muestra);
				estado = r.estado;
				if (r.medida) clabes[id] = r.medida;
			} else if (def.clave === 'antiguedad') {
				const r = evaluarAntiguedad(llegan[0].muestra, maximoDeAntiguedad(datos), unidadDeAntiguedad(datos), typeof datos.hoy === 'string' ? datos.hoy : hoy);
				estado = r.estado;
				if (r.medida) antiguedades[id] = r.medida;
			} else if (def.clave === 'dias_entre') {
				// Entrega su número (como `Cantidad` y `Suma`): quien lo lea lo encuentra en `valores`.
				const r = evaluarDiasEntre(llegan[0].muestra, llegan[1].muestra);
				estado = r.estado;
				if (r.valor !== undefined) valores[id] = r.valor;
				if (r.medida) diasEntre[id] = r.medida;
			} else if (def.clave === 'fechas_tolerancia') {
				const r = evaluarFechasConTolerancia(llegan[0].muestra, llegan[1].muestra, toleranciaDeFechas(datos));
				estado = r.estado;
				if (r.medida) tolerancias[id] = r.medida;
			} else if (def.clave === 'numeros_tolerancia') {
				const r = evaluarNumerosConTolerancia(llegan[0].muestra, llegan[1].muestra, toleranciaDeNumeros(datos));
				estado = r.estado;
				if (r.medida) toleranciasNumericas[id] = r.medida;
			} else if (def.grupo === 'calculo') {
				// Las cuentas (NEX-647) entregan su número como «Días entre fechas»: quien lo lea lo encuentra en `valores`.
				const r = evaluarCuenta(def.clave, llegan[0].muestra, llegan[1].muestra);
				estado = r.estado;
				if (r.valor !== undefined) valores[id] = r.valor;
				if (r.medida) cuentas[id] = r.medida;
			} else if (def.grupo === 'comparacion') {
				const familia = (llegan[0].fuente as Fuente).familia;
				estado = familia ? evaluarComparacion(def.clave, familia, llegan[0].muestra, llegan[1].muestra, ignoraEscritura(datos)) : 'sin_conexion';
			} else if (def.grupo === 'documento') {
				estado = evaluarExistencia(llegan[0].muestra);
			} else if (def.clave === 'fila_coincide') {
				// NEX-651: cada valor que llega se compara con SU columna (la elegida en el nodo), en la misma fila. «Y también» sin cable no cuenta.
				const columnas = columnasDeFilas(cables[0], nodos, tipos);
				const usadas = (['b', 'c'] as const).filter((_, k) => !llegan[k + 1].ausente);
				const elegidas = usadas.map((e) => columnas?.find((c) => c.nombre === columnaDeFila(datos, e)));
				// NEX-663: un grupo, una lista o un documento entero en «Valor» no es un valor que buscar. El lienzo no deja conectarlo, pero el campo pudo
				// cambiar después en la biblioteca: la regla queda incompleta, en vez de buscar ese texto y responder «No pasa».
				const sueltos = usadas.every((_, k) => llegan[k + 1].fuente?.forma === 'valor');
				if (!columnas || !sueltos || elegidas.some((c) => !c)) estado = 'sin_conexion';
				else {
					// Se compara como la columna; si la columna es texto, como lo que llega (una fecha escrita en un campo de texto sigue siendo esa fecha).
					const comparadas = (elegidas as ColumnaDeFilas[]).map((c, k): ColumnaComparada => {
						const delValor = llegan[k + 1].fuente?.familia ?? null;
						return { nombre: c.nombre, familia: c.familia && c.familia !== 'texto' ? c.familia : (delValor ?? 'texto') };
					});
					const r = evaluarFilas(filasDeEjemplo(llegan[0].muestra), comparadas, usadas.map((_, k) => llegan[k + 1].muestra), ignoraEscritura(datos));
					estado = r.estado;
					if (r.medida) filas[id] = r.medida;
				}
			} else {
				const familia = (llegan[0].fuente as Fuente).familia ?? 'texto';
				const r = evaluarLista(def.clave, familia, lineasDeEjemplo(llegan[0].muestra), llegan[1]?.muestra ?? '');
				estado = r.estado;
				if (r.valor !== undefined) valores[id] = r.valor;
			}
		}
		estados[id] = estado;
		return estado;
	};

	for (const n of nodos) if (operadorDelNodo(n)) de(n.id, new Set());
	for (const n of nodos) if (n.type === NODO_CONSULTA) consultaDe(n.id, new Set());

	// Los nodos finales leen lo que ya se evaluó: no entregan nada a nadie, así que no hay dependencias entre ellos.
	const cableDe = (id: string) => aristas.find((a) => a.target === id && a.targetHandle === ENTRADA_FINAL);

	/** Lo que entrega un valor final: el valor del campo (el ejemplo del propio nodo), del valor fijo o de la regla; el pasa / no pasa de una regla se entrega como «Pasa» o «No pasa». */
	const valorFinal = (n: NodoMinimo): EvaluacionDeValorFinal => {
		const cable = cableDe(n.id);
		const fuente = cable ? fuenteDeConexion(cable, nodos, tipos) : null;
		if (!cable || fuente === null || typeof fuente === 'string' || fuente.forma === 'filas' || fuente.forma === 'documento') return { estado: 'sin_conexion' };
		const origen = nodos.find((o) => o.id === cable.source);
		if (origen?.type === NODO_CONSULTA) {
			const c = consultas[origen.id] ?? { estado: 'sin_conexion' };
			if (c.estado === 'sin_conexion') return { estado: 'sin_conexion' };
			return c.estado === 'listo' ? { estado: 'listo', valor: c.valor ?? '', forma: 'valor', familia: fuente.familia } : { estado: 'sin_valores', forma: 'valor', familia: fuente.familia };
		}
		if (origen?.type === NODO_OPERADOR) {
			const estado = estados[origen.id] ?? 'sin_conexion';
			if (estado === 'sin_conexion') return { estado };
			// Lo que una regla entrega es un veredicto (pasa / no pasa) o un número (Cantidad, Suma, Días entre fechas y las cuentas).
			const forma = fuente.forma === 'veredicto' ? 'veredicto' : 'valor';
			const familia = forma === 'veredicto' ? null : fuente.familia;
			if (estado === 'sin_valores') return { estado, forma, familia };
			return { estado: 'listo', valor: estado === 'listo' ? (valores[origen.id] ?? '') : estado === 'pasa' ? 'Pasa' : 'No pasa', forma, familia };
		}
		const muestra = origen?.type === NODO_CONSTANTE ? String((origen.data as DatosNodoConstante).valor ?? '') : String((n.data as DatosNodoValorFinal).a ?? '');
		const forma = fuente.forma === 'lista' ? 'lista' : 'valor';
		const elementos = forma === 'lista' ? lineasDeEjemplo(muestra) : [];
		const texto = forma === 'lista' ? elementos.join(', ') : muestra.trim();
		return texto
			? { estado: 'listo', valor: texto, forma, familia: fuente.familia, ...(forma === 'lista' ? { elementos } : {}) }
			: { estado: 'sin_valores', forma, familia: fuente.familia };
	};
	const finales: Record<string, EvaluacionDeValorFinal> = {};
	for (const n of nodos) if (n.type === NODO_VALOR_FINAL) finales[n.id] = valorFinal(n);

	/**
	 * Con qué palabra termina el proceso: la de su nodo de resultado según el veredicto de la regla conectada y, si la condición pasa, el de la regla de
	 * «Alerta» (NEX-650). Con dos nodos (no debería haberlos), manda el primero.
	 */
	let resultado: EvaluacionDelResultado | null = null;
	const nodoResultado = nodos.find((n) => n.type === NODO_RESULTADO);
	if (nodoResultado) {
		/** La regla que llega a una entrada del Resultado y su veredicto (`sin_conexion` si no hay, o lo que llega no es el pasa / no pasa de una regla). */
		const entradaDelResultado = (punto: string): { cable: Conexion | undefined; origen: string | null; veredicto: Veredicto } => {
			const cable = aristas.find((a) => a.target === nodoResultado.id && a.targetHandle === punto);
			const fuente = cable ? fuenteDeConexion(cable, nodos, tipos) : null;
			const origen = cable && nodos.find((o) => o.id === cable.source);
			const estado = origen && operadorDelNodo(origen) && fuente && typeof fuente !== 'string' && fuente.forma === 'veredicto' ? estados[origen.id] : undefined;
			const veredicto: Veredicto = estado === 'pasa' || estado === 'no_pasa' || estado === 'sin_valores' ? estado : 'sin_conexion';
			return { cable, origen: origen && veredicto !== 'sin_conexion' ? origen.id : null, veredicto };
		};
		const principal = entradaDelResultado(ENTRADA_FINAL);
		const deAlerta = entradaDelResultado(ENTRADA_ALERTA);
		const condicion = principal.veredicto;
		const alerta: Veredicto | null = deAlerta.cable ? deAlerta.veredicto : null;
		let caso: CasoDelResultado | null = condicion === 'pasa' ? 'si' : condicion === 'no_pasa' ? 'no' : condicion === 'sin_valores' ? 'sin' : null;
		if (caso === 'si' && alerta !== null && alerta !== 'pasa' && !(deAlerta.origen && soloFaltanMetadatos(deAlerta.origen, nodos, aristas, estados, consultas)))
			caso = alerta === 'sin_conexion' ? null : 'alerta';
		const motivos =
			caso === 'no' || caso === 'sin'
				? causasDelVeredicto(principal.origen, condicion, nodos, aristas, estados)
				: caso === 'alerta'
					? causasDelVeredicto(deAlerta.origen, alerta as Veredicto, nodos, aristas, estados)
					: [];
		resultado = { condicion, alerta, caso, texto: caso ? textosDelResultado(nodoResultado.data)[caso] : null, motivos };
	}
	return { estados, valores, finales, resultado, parecidos, pendientes: [...pendientes.values()], llavesDeParecido, antiguedades, diasEntre, tolerancias, toleranciasNumericas, clabes, cuentas, filas, consultas, consultasPendientes: [...consultasPendientes.values()] };
}

// ── Guardar el dibujo y volver a abrirlo ─────────────────────────────────────

/** Un nodo tal como se guarda: solo lo que el lienzo necesita (la librería le suma medidas y banderas de selección que no van). */
export type NodoGuardado = {
	id: string;
	type: typeof NODO_TIPO | typeof NODO_OPERADOR | typeof NODO_CONSTANTE | typeof NODO_VALOR_FINAL | typeof NODO_RESULTADO | typeof NODO_CONSULTA;
	position: { x: number; y: number };
	data: DatosNodoTipo | DatosNodoOperador | DatosNodoConstante | DatosNodoValorFinal | DatosNodoResultado | DatosNodoConsulta;
};
/** Un cable tal como se guarda. */
export type AristaGuardada = { id: string; source: string; sourceHandle: string | null; target: string; targetHandle: string | null };
export type DibujoGuardado = { nodos: NodoGuardado[]; aristas: AristaGuardada[] };

type NodoDeLienzo = NodoMinimo & { position: { x: number; y: number } };

/** Las posiciones se guardan sin decimales: medio píxel de arrastre no es un cambio que valga un «cambios sin guardar». */
const entero = (n: number) => Math.round(n);

/** Las columnas de un «Alguna fila coincide» (NEX-651) como se guardan y se abren: solo las elegidas, tal cual; ningún otro operador las lleva. */
function columnasGuardadas(d: { operador?: unknown; columnaB?: unknown; columnaC?: unknown }): { columnaB?: string; columnaC?: string } {
	if (d.operador !== 'fila_coincide') return {};
	const b = columnaDeFila(d, 'b');
	const c = columnaDeFila(d, 'c');
	return { ...(b ? { columnaB: b } : {}), ...(c ? { columnaC: c } : {}) };
}

/**
 * El dibujo del lienzo como se guarda. Es DETERMINISTA —mismo lienzo, mismo resultado— porque de ahí sale la huella con la que se
 * sabe si hay cambios sin guardar: los cables se renumeran (`cable-1`, `cable-2`…) en vez de guardar los ids que inventa la librería,
 * que llevan los nombres de los campos y pueden salir larguísimos.
 */
export function serializarDibujo(nodes: readonly NodoDeLienzo[], edges: readonly Conexion[]): DibujoGuardado {
	const nodos: NodoGuardado[] = [];
	for (const n of nodes) {
		const position = { x: entero(n.position.x), y: entero(n.position.y) };
		if (n.type === NODO_TIPO) {
			const version = (n.data as DatosNodoTipo).version;
			nodos.push({
				id: n.id,
				type: NODO_TIPO,
				position,
				data: { tipoId: String((n.data as DatosNodoTipo).tipoId), ...(Number.isInteger(version) && (version as number) >= 0 ? { version } : {}) }
			});
		} else if (n.type === NODO_OPERADOR) {
			const d = n.data as DatosNodoOperador;
			nodos.push({
				id: n.id,
				type: NODO_OPERADOR,
				position,
				data: {
					operador: d.operador,
					a: d.a ?? '',
					b: d.b ?? '',
					...(usaTerceraEntrada(d.operador) ? { c: d.c ?? '' } : {}),
					...(d.operador === 'parecido' ? { minimo: minimoDeParecido(d) } : {}),
					// «Antigüedad contra hoy»: el máximo y su unidad son parte de la regla. Su `hoy` de ejemplo NO se guarda.
					...(d.operador === 'antiguedad' ? { maximo: maximoDeAntiguedad(d), unidad: unidadDeAntiguedad(d) } : {}),
					// «Fechas con tolerancia» (NEX-646): sus días de tolerancia son parte de la regla.
					...(d.operador === 'fechas_tolerancia' ? { tolerancia: toleranciaDeFechas(d) } : {}),
					// «Números con tolerancia» (NEX-648): su porcentaje de tolerancia, también.
					...(d.operador === 'numeros_tolerancia' ? { tolerancia: toleranciaDeNumeros(d) } : {}),
					// «Igual a» (NEX-579): su casilla, solo si está activada; apagada se guarda como siempre (y la huella de lo de antes no cambia).
					...(ignoraEscritura(d) ? { ignorarEscritura: true } : {}),
					// «Alguna fila coincide» (NEX-651): las columnas elegidas, solo las que tienen algo.
					...columnasGuardadas(d),
					// NEX-613: el nombre propio, solo si tiene algo (sin espacios de más): una regla sin nombre se guarda igual que antes.
					...(nombrePropioDeRegla(d) ? { nombre: nombrePropioDeRegla(d) } : {})
				}
			});
		} else if (n.type === NODO_CONSTANTE) {
			const d = n.data as DatosNodoConstante;
			nodos.push({ id: n.id, type: NODO_CONSTANTE, position, data: { familia: esFamilia(d.familia) ? d.familia : 'texto', valor: d.valor ?? '' } });
		} else if (n.type === NODO_VALOR_FINAL) {
			const d = n.data as DatosNodoValorFinal;
			// El nombre se guarda sin espacios de más: «RFC » y «RFC» son el mismo nombre y escribirle un espacio no es un cambio por guardar.
			nodos.push({ id: n.id, type: NODO_VALOR_FINAL, position, data: { nombre: (d.nombre ?? '').trim(), a: d.a ?? '' } });
		} else if (n.type === NODO_RESULTADO) {
			const { si, no, sin, alerta } = textosDelResultado(n.data as Partial<DatosNodoResultado>);
			// NEX-650: la palabra de «alerta» se guarda solo si la usa (su entrada tiene cable) o si se escribió otra que la de siempre; así un Resultado
			// de antes, que no la tiene, se guarda exactamente igual (y su huella no cambia al abrirlo).
			const usaAlerta = edges.some((e) => e.target === n.id && e.targetHandle === ENTRADA_ALERTA) || alerta !== TEXTOS_DEL_RESULTADO.alerta;
			// HU 7 de HITL: las salidas que «Requieren decisión humana», solo si marca alguna (un Resultado sin marcas se guarda como antes).
			const decidir = salidasPorDecidir((n.data as Partial<DatosNodoResultado>).decidir, usaAlerta);
			nodos.push({ id: n.id, type: NODO_RESULTADO, position, data: { si, no, sin, ...(usaAlerta ? { alerta } : {}), ...(decidir.length ? { decidir } : {}) } });
		} else if (n.type === NODO_CONSULTA) {
			nodos.push({ id: n.id, type: NODO_CONSULTA, position, data: datosDeConsultaLimpios(n.data) });
		}
	}
	const existentes = new Set(nodos.map((n) => n.id));
	const aristas = edges
		.filter((e) => existentes.has(e.source) && existentes.has(e.target))
		.map((e, i): AristaGuardada => ({
			id: `cable-${i + 1}`,
			source: e.source,
			sourceHandle: e.sourceHandle ?? null,
			target: e.target,
			targetHandle: e.targetHandle ?? null
		}));
	return { nodos, aristas };
}

/**
 * Lo que se guarda (y se abre) de un nodo «Consultar API», siempre con las mismas llaves y en el mismo orden (la huella no debe cambiar por abrir y
 * guardar): la foto del conector y la operación, sus parámetros, el dato que entrega y su clase, y los ejemplos de los parámetros (solo de los que
 * tiene la operación).
 */
function datosDeConsultaLimpios(datos: Record<string, unknown>): DatosNodoConsulta {
	const texto = (v: unknown) => (typeof v === 'string' ? v : '');
	const parametros = parametrosDeConsulta(datos);
	const limpio: DatosNodoConsulta = {
		conectorId: texto(datos.conectorId),
		conector: texto(datos.conector),
		operacionId: texto(datos.operacionId),
		operacion: texto(datos.operacion),
		parametros,
		campo: texto(datos.campo).trim(),
		familia: esFamilia(datos.familia) ? datos.familia : 'texto'
	};
	for (const p of parametros) {
		const clave = handleDeParametro(p.nombre) as `p:${string}`;
		if (typeof datos[clave] === 'string' && datos[clave]) limpio[clave] = datos[clave] as string;
	}
	return limpio;
}

/** Lo que identifica a un dibujo: dos lienzos con la misma huella son el mismo. */
export const huellaDelDibujo = (d: DibujoGuardado): string => JSON.stringify(d);

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const esNumeroFinito = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Lo guardado, de vuelta a nodos y cables del lienzo. Lo que no se entiende se deja fuera en vez de reventar la pantalla (un nodo
 * de un tipo que ya no existe, un cable a un nodo que no está, un operador que el catálogo ya no tiene): el servidor valida lo que
 * recibe, pero el catálogo de operadores puede cambiar entre versiones. `operadoresPuestos`, `constantesPuestas` y `valoresFinalesPuestos` son
 * por dónde sigue la numeración, para que un nodo nuevo no se llame igual que uno ya guardado.
 */
export function hidratarDibujo(guardado: { nodos?: unknown; aristas?: unknown }): {
	nodes: { id: string; type: string; position: { x: number; y: number }; data: Record<string, unknown> }[];
	edges: { id: string; source: string; sourceHandle: string | null; target: string; targetHandle: string | null }[];
	operadoresPuestos: number;
	constantesPuestas: number;
	valoresFinalesPuestos: number;
	consultasPuestas: number;
} {
	const nodes: ReturnType<typeof hidratarDibujo>['nodes'] = [];
	for (const n of Array.isArray(guardado.nodos) ? guardado.nodos : []) {
		if (!esObjeto(n) || typeof n.id !== 'string' || !esObjeto(n.position) || !esObjeto(n.data)) continue;
		if (!esNumeroFinito(n.position.x) || !esNumeroFinito(n.position.y)) continue;
		const position = { x: n.position.x, y: n.position.y };
		if (n.type === NODO_TIPO && typeof n.data.tipoId === 'string') {
			const version = n.data.version;
			nodes.push({
				id: n.id,
				type: NODO_TIPO,
				position,
				data: { tipoId: n.data.tipoId, ...(Number.isInteger(version) && (version as number) >= 0 ? { version } : {}) }
			});
		} else if (n.type === NODO_OPERADOR && typeof n.data.operador === 'string' && operadorDe(n.data.operador)) {
			nodes.push({
				id: n.id,
				type: NODO_OPERADOR,
				position,
				data: {
					operador: n.data.operador,
					a: typeof n.data.a === 'string' ? n.data.a : '',
					b: typeof n.data.b === 'string' ? n.data.b : '',
					...(usaTerceraEntrada(n.data.operador) ? { c: typeof n.data.c === 'string' ? n.data.c : '' } : {}),
					...(n.data.operador === 'parecido' ? { minimo: minimoDeParecido(n.data) } : {}),
					...(n.data.operador === 'antiguedad' ? { maximo: maximoDeAntiguedad(n.data), unidad: unidadDeAntiguedad(n.data) } : {}),
					...(n.data.operador === 'fechas_tolerancia' ? { tolerancia: toleranciaDeFechas(n.data) } : {}),
					...(n.data.operador === 'numeros_tolerancia' ? { tolerancia: toleranciaDeNumeros(n.data) } : {}),
					...(ignoraEscritura(n.data) ? { ignorarEscritura: true } : {}),
					...columnasGuardadas(n.data),
					// NEX-613: el nombre propio de la regla, si tiene.
					...(nombrePropioDeRegla(n.data) ? { nombre: nombrePropioDeRegla(n.data) } : {})
				}
			});
		} else if (n.type === NODO_CONSTANTE && esFamilia(n.data.familia)) {
			nodes.push({ id: n.id, type: NODO_CONSTANTE, position, data: { familia: n.data.familia, valor: typeof n.data.valor === 'string' ? n.data.valor : '' } });
		} else if (n.type === NODO_VALOR_FINAL) {
			nodes.push({ id: n.id, type: NODO_VALOR_FINAL, position, data: { nombre: typeof n.data.nombre === 'string' ? n.data.nombre : '', a: typeof n.data.a === 'string' ? n.data.a : '' } });
		} else if (n.type === NODO_CONSULTA) {
			nodes.push({ id: n.id, type: NODO_CONSULTA, position, data: datosDeConsultaLimpios(n.data) });
		} else if (n.type === NODO_RESULTADO && !nodes.some((o) => o.type === NODO_RESULTADO)) {
			// Un proceso termina con UNA palabra: si lo guardado trae más de un nodo de resultado (a mano), solo se abre el primero.
			const decidir = salidasPorDecidir((n.data as { decidir?: unknown }).decidir);
			nodes.push({
				id: n.id,
				type: NODO_RESULTADO,
				position,
				data: { ...textosDelResultado(n.data as Partial<Record<CasoDelResultado, unknown>>), ...(decidir.length ? { decidir } : {}) }
			});
		}
	}
	const existentes = new Set(nodes.map((n) => n.id));
	const edges: ReturnType<typeof hidratarDibujo>['edges'] = [];
	for (const a of Array.isArray(guardado.aristas) ? guardado.aristas : []) {
		if (!esObjeto(a) || typeof a.id !== 'string' || typeof a.source !== 'string' || typeof a.target !== 'string') continue;
		if (!existentes.has(a.source) || !existentes.has(a.target)) continue;
		edges.push({
			id: a.id,
			source: a.source,
			sourceHandle: typeof a.sourceHandle === 'string' ? a.sourceHandle : null,
			target: a.target,
			targetHandle: typeof a.targetHandle === 'string' ? a.targetHandle : null
		});
	}
	// Un nodo de tipo muestra los campos que tienen cable (lo único que un proceso guardado usa); los demás se eligen del menú del nodo.
	for (const n of nodes) {
		if (n.type !== NODO_TIPO) continue;
		const usados = edges.flatMap((e) => (e.source === n.id && e.sourceHandle && e.sourceHandle !== HANDLE_DOCUMENTO ? [e.sourceHandle] : []));
		n.data = { ...n.data, campos: [...new Set(usados)] };
	}
	let operadoresPuestos = 0;
	let constantesPuestas = 0;
	let valoresFinalesPuestos = 0;
	let consultasPuestas = 0;
	for (const n of nodes) {
		const op = n.type === NODO_OPERADOR ? /^operador-(\d+)$/.exec(n.id) : null;
		if (op) operadoresPuestos = Math.max(operadoresPuestos, Number(op[1]));
		const k = n.type === NODO_CONSTANTE ? /^constante-(\d+)$/.exec(n.id) : null;
		if (k) constantesPuestas = Math.max(constantesPuestas, Number(k[1]));
		const vf = n.type === NODO_VALOR_FINAL ? /^valor-final-(\d+)$/.exec(n.id) : null;
		if (vf) valoresFinalesPuestos = Math.max(valoresFinalesPuestos, Number(vf[1]));
		const cq = n.type === NODO_CONSULTA ? /^consulta-(\d+)$/.exec(n.id) : null;
		if (cq) consultasPuestas = Math.max(consultasPuestas, Number(cq[1]));
	}
	return { nodes, edges, operadoresPuestos, constantesPuestas, valoresFinalesPuestos, consultasPuestas };
}

// ── Abrir, guardar y saber si hay cambios por guardar ────────────────────────

/**
 * Lo que se recuerda de un proceso al abrirlo o guardarlo para saber si hay cambios sin guardar: la huella de su dibujo y su nombre sin espacios
 * de más. NADA MÁS. Un proceso guardado antes del 2026-11-05 trae además `tipoExpedienteVirtualId` en sus `datos` (el tipo de expediente virtual
 * sobre el que corría); desde que se quitaron los expedientes virtuales (Moibe) ese campo se IGNORA: no entra aquí, así que abrir uno de esos
 * procesos no lo deja con «cambios sin guardar», y tampoco se reenvía al guardar (`guardarProceso`).
 */
export type FotoDeProceso = { huella: string; nombre: string };

/**
 * Lo que sale de abrir un proceso del servidor: su dibujo, para el lienzo (`hidratarDibujo`), y la foto con la que se sabrá si después hay cambios.
 * La foto se saca de lo que QUEDÓ en el lienzo y no de lo que mandó el servidor: si algo no se pudo abrir (un operador que ya no existe), el proceso
 * no debe aparecer con cambios sin que nadie los haya hecho.
 */
export function abrirProceso(datos: { nombre?: unknown; nodos?: unknown; aristas?: unknown }): { dibujo: ReturnType<typeof hidratarDibujo>; foto: FotoDeProceso } {
	const dibujo = hidratarDibujo(datos);
	const nombre = typeof datos.nombre === 'string' ? datos.nombre.trim() : '';
	return { dibujo, foto: { huella: huellaDelDibujo(serializarDibujo(dibujo.nodes, dibujo.edges)), nombre } };
}

/**
 * ¿Hay algo que guardar? De un proceso que ya existe en el servidor, si su dibujo o su nombre difieren de la foto (mover un nodo y devolverlo, o
 * escribir un valor y borrarlo, deja el proceso como estaba); de uno que todavía no existe, si la persona ya puso algo: un nodo, un cable o un nombre.
 */
export function hayCambiosSinGuardar(existe: boolean, ahora: { huella: string; nombre: string; hayDibujo: boolean }, foto: FotoDeProceso): boolean {
	return existe ? ahora.huella !== foto.huella || ahora.nombre.trim() !== foto.nombre : ahora.hayDibujo || ahora.nombre.trim() !== '';
}

/**
 * Qué le falta a un proceso para poder guardarse; `null` si nada (sin contar si hay cambios). Desde el 2026-11-20 SOLO el NOMBRE (Moibe: «quiero poder
 * guardar aún sin tipo documental u otras restricciones que tengamos»): lo demás que antes se exigía —al menos un tipo documental (NEX-529), que todos
 * estén activos (2026-11-05) y el nodo del Resultado (2026-11-03)— ya no impide guardar: hace que el proceso quede INACTIVO (`motivosDeInactividad`).
 * El nombre sigue, porque es como se reconoce el proceso en la lista y el servidor lo exige (y lo pide único en la organización).
 */
export type FaltaParaGuardar = 'nombre';
export function faltaParaGuardar(proceso: { nombre: string }): FaltaParaGuardar | null {
	return proceso.nombre.trim() === '' ? 'nombre' : null;
}

/**
 * Por qué un proceso NO puede estar activo (2026-11-20, Moibe: «lo que cambiará es que se le advertirá al usuario que ya no estará Activo ese proceso,
 * y efectivamente esa será la restricción»). Son las condiciones que antes impedían guardar, más la que impedía ejecutarlo:
 *   · `documento`: no tiene ningún tipo documental (sus entradas);
 *   · `inactivos`: usa tipos documentales que existen pero ya no están activos (borrador o archivado), con sus nombres;
 *   · `borrados`: usa tipos documentales que ya no existen (cuántos: su nombre ya no se sabe);
 *   · `resultado`: no tiene el nodo «Resultado»;
 *   · `resultado_sin_regla`: lo tiene, pero ninguna regla llega a él (antes se guardaba «activo» pero Ejecuciones no lo podía correr).
 * Sin motivos, puede estar activo; CON motivos el proceso está INACTIVO aunque lo guardado diga `activo` (2026-11-20, Moibe: «cuando no se pueda ejecutar
 * entonces pasa a Inactivo»). nexus_back tiene el espejo exacto (`procesos.motivos_de_inactividad`) para lo que ofrece ejecutar. `tipos` es la biblioteca de la organización; `null` mientras no se ha leído (entonces no se juzga `inactivos`, porque
 * no se sabe). La lista y el lienzo usan esta MISMA función: lo que el lienzo avisa al guardar es lo que la lista dice junto a «Inactivo».
 */
export type MotivoDeInactividad =
	| { clave: 'documento' }
	| { clave: 'inactivos'; tipos: string[] }
	| { clave: 'borrados'; cantidad: number }
	| { clave: 'resultado' }
	| { clave: 'resultado_sin_regla' };

export function motivosDeInactividad(
	dibujo: { nodos: readonly unknown[]; aristas: readonly unknown[] },
	tipos: readonly Pick<TipoDocumentalGuardado, 'id' | 'estado' | 'nombre'>[] | null
): MotivoDeInactividad[] {
	const nodos = dibujo.nodos.filter((n): n is { type?: unknown; data?: unknown } => !!n && typeof n === 'object');
	const deTipo = nodos.filter((n) => n.type === NODO_TIPO);
	const motivos: MotivoDeInactividad[] = [];
	if (deTipo.length === 0) motivos.push({ clave: 'documento' });
	if (tipos) {
		const noActivos = new Set<string>();
		const borrados = new Set<string>();
		for (const n of deTipo) {
			const tipoId = String((n.data as { tipoId?: unknown } | undefined)?.tipoId ?? '');
			const tipo = tipos.find((t) => t.id === tipoId);
			if (!tipo) borrados.add(tipoId);
			else if (tipo.estado !== 'activo') noActivos.add(tipo.nombre);
		}
		if (noActivos.size > 0) motivos.push({ clave: 'inactivos', tipos: [...noActivos] });
		if (borrados.size > 0) motivos.push({ clave: 'borrados', cantidad: borrados.size });
	}
	if (!nodos.some((n) => n.type === NODO_RESULTADO)) motivos.push({ clave: 'resultado' });
	else if (!resultadoConectado(dibujo)) motivos.push({ clave: 'resultado_sin_regla' });
	return motivos;
}

/** Cómo se dice un motivo: «No tiene tipos documentales», «Usa tipos documentales que ya no están activos: «INE»»… */
export function textoDeMotivo(m: MotivoDeInactividad): string {
	switch (m.clave) {
		case 'documento':
			return 'No tiene tipos documentales';
		case 'inactivos':
			return `Usa ${m.tipos.length === 1 ? 'un tipo documental que ya no está activo' : 'tipos documentales que ya no están activos'}: ${m.tipos.map((t) => `«${t}»`).join(', ')}`;
		case 'borrados':
			// Sin nombre (ya no se sabe) y sin dos puntos (2026-11-20, Moibe: «que solo diga: … Usa un tipo documental que ya no está activo.»).
			return m.cantidad === 1 ? 'Usa un tipo documental que ya no está activo' : 'Usa tipos documentales que ya no están activos';
		case 'resultado':
			return 'No tiene el nodo «Resultado»';
		case 'resultado_sin_regla':
			return 'Su «Resultado» no tiene ninguna regla conectada';
	}
}

// ─────────────────────────────────────────────────────────────────────────────────────────── el alta de un proceso (2026-11-06)

/**
 * ¿Su Resultado tiene una regla conectada? Es lo que hace EJECUTABLE a un proceso (espejo de `procesos.resultado_conectado` de nexus_back): un nodo de
 * Resultado cuya entrada «a» viene de un operador. Guardar solo exige que el nodo exista; con el alta nueva (que deja el Resultado suelto hasta que se
 * conecta) es fácil guardar uno que todavía no se puede ejecutar, y la pantalla lo dice (2026-11-06).
 */
export function resultadoConectado(dibujo: { nodos: readonly unknown[]; aristas: readonly unknown[] }): boolean {
	const tipos = new Map<unknown, unknown>();
	for (const n of dibujo.nodos) if (n && typeof n === 'object') tipos.set((n as { id?: unknown }).id, (n as { type?: unknown }).type);
	return dibujo.aristas.some((a) => {
		if (!a || typeof a !== 'object') return false;
		const { source, target, targetHandle } = a as { source?: unknown; target?: unknown; targetHandle?: unknown };
		return tipos.get(target) === NODO_RESULTADO && targetHandle === 'a' && tipos.get(source) === NODO_OPERADOR;
	});
}

/** El tope del nombre de un proceso: el del campo del lienzo y el que impone nexus_back. */
export const MAX_NOMBRE_PROCESO = 200;
/** Cuántos tipos documentales se aceptan de la dirección del alta (la biblioteca de una organización no llega ni cerca; es solo un tope contra direcciones absurdas). */
const MAX_TIPOS_DEL_ALTA = 50;

/**
 * La dirección del lienzo de un proceso NUEVO con lo que se eligió en el alta (Moibe, 2026-11-06, Figma HUN5 «Crear proceso»: antes de llegar al lienzo se
 * pone el nombre y se eligen los TIPOS DOCUMENTALES del proceso; los campos de cada uno se eligen ya en el lienzo). Va en la dirección y no en un estado
 * guardado aparte para que recargar la página no pierda el borrador. Sin nombre ni tipos es la de siempre: un lienzo en blanco.
 */
export function direccionDeProcesoNuevo(nombre: string, tipos: readonly string[]): string {
	const p = new URLSearchParams();
	const limpio = nombre.trim().slice(0, MAX_NOMBRE_PROCESO);
	if (limpio) p.set('nombre', limpio);
	for (const t of new Set(tipos)) if (t) p.append('tipo', t);
	const consulta = p.toString();
	return consulta ? `/motor-de-reglas/nuevo?${consulta}` : '/motor-de-reglas/nuevo';
}

/**
 * Lo que el lienzo de un proceso nuevo lee de su dirección (lo contrario de `direccionDeProcesoNuevo`): el nombre sin espacios de más y los ids de los
 * tipos documentales, sin repetir y en el orden en que vienen. Es lo que viene de la barra de direcciones, así que se desconfía: lo que no es un id
 * razonable se descarta (el lienzo igual los comprueba contra la biblioteca antes de ponerlos).
 */
export function entradasDeProcesoNuevo(params: URLSearchParams): { nombre: string; tipos: string[] } {
	const nombre = (params.get('nombre') ?? '').trim().slice(0, MAX_NOMBRE_PROCESO);
	const tipos: string[] = [];
	for (const crudo of params.getAll('tipo')) {
		const id = crudo.trim();
		if (id && id.length <= 100 && !tipos.includes(id)) tipos.push(id);
	}
	return { nombre, tipos: tipos.slice(0, MAX_TIPOS_DEL_ALTA) };
}
