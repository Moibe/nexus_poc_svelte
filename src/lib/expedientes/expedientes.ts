/**
 * Un expediente como lo devuelve nexus_back (`/expedientes`): la carpeta de un cliente o de un caso, un RECEPTÁCULO de documentos. No tiene
 * tipo (desde el 2026-10-29) ni nada que lo subdivida: el 2026-11-05 Moibe quitó los expedientes virtuales («ahora podremos meter el
 * expediente completo a la ejecución de un proceso»), así que el motor de reglas corre sobre el expediente entero y encuentra cada documento
 * por su tipo documental. Tampoco lo agrupa nada: los grupos de expedientes (2026-11-03) se quitaron el 2026-11-06 «en aras de la
 * simplicidad». Se llama por su `nombre`; no tiene folio. Aquí solo viven los campos que las pantallas usan, más los
 * formateadores de lo que se muestra de ellos (peso, fecha, formato del archivo): sin dependencias, para poder probarlos sueltos
 * (`node --experimental-strip-types`).
 */

import { leerFormato, textoDeFormato, type FormatoDeDocumento } from '$lib/documentos/formatoDelDocumento';
import { confianzaCorta } from './clasificador';
import type { VerificacionAlCargar } from './veredicto';

/** Lo que dice la lista de cada expediente. */
export type Expediente = {
	id: string;
	nombre: string;
	creadoPor: string | null;
	creadoEn: string | null;
	/** Cuántos documentos tiene. */
	totalDocumentos: number;
	/** Cuánto pesan en total, en bytes. Puede faltar si el servidor es anterior a este campo. */
	tamanoBytes?: number;
	/** HU 7 de HITL (NEX-624): cuántas ejecuciones lo dejan «Por decidir» (la más reciente de su proceso, en una salida que pide decisión, sin decidir). */
	porDecidir?: number;
	/**
	 * «Listo» o «Con dudas · N» en el listado (NEX-668). Lo calcula nexus_back con la MISMA regla que pinta el expediente abierto (`estadoDeExpediente`):
	 * si cambia una, cambia la otra. `estado` nulo = de ninguno de sus documentos se ha intentado nada. Falta si no se pidió o el servidor es anterior.
	 */
	revision?: { estado: 'listo' | 'con_dudas' | null; porRevisar: number };
};

/** HU 7 de HITL: una ejecución que deja el expediente «Por decidir». `documento`: el que se verificaba, si es la verificación de uno (NEX-678). */
export type PorDecidir = { ejecucionId: string; proceso: string; resultado: string; documento?: { id: string; nombre: string | null } | null };

/** «Por decidir · 2», con quién lo pide en el título. `null` si no hay nada por decidir. */
export function textoPorDecidir(lista: PorDecidir[] | null | undefined): { etiqueta: string; ayuda: string } | null {
	if (!lista?.length) return null;
	const cuales = lista.map((x) => `«${x.proceso}» terminó en «${x.resultado}»${x.documento?.nombre ? ` con «${x.documento.nombre}»` : ''}`).join('; ');
	return { etiqueta: 'Por decidir', ayuda: `${cuales}: requiere decisión humana. Se decide en el detalle de la ejecución (pestaña «Procesos»).` };
}

/** Un documento tal como lo guarda nexus_back al entrar al sistema. */
export type DocumentoDeExpediente = {
	id: string;
	nombreOriginal: string;
	mime: string;
	tamanoBytes: number;
	/** Por dónde entró: la API o la carga manual. */
	canal: 'API' | 'MANUAL';
	recibidoEn: string | null;
	/** La huella SHA-256 de sus bytes, la que guarda nexus_back. Sirve para avisar de duplicados al subir (2026-11-02). */
	sha256?: string;
	/** Dónde está el archivo en el almacén (`{organización}/{aa}/{bb}/{sha256}`): con ella se pide a `/api/archivos/<ruta>`. La tarjeta del expediente ya no ofrece verlo (2026-11-06: se quiere el PDF de los resultados, no el archivo); queda por si se necesita. Puede faltar en un servidor anterior. */
	rutaRelativa?: string;
	/** Qué tipo documental es, según lo que se guardó al procesarlo (migración 0007): el de su última extracción o, si no se extrajo, el
	 *  de su última clasificación. `null` si nunca se procesó desde que se guarda o el clasificador dijo «otro». */
	tipoDocumental?: TipoDeDocumento | null;
	/**
	 * **TIPO DOCUMENTAL REPETIDO** (en pantalla; en el contrato con nexus_back se sigue llamando `duplicado`, y no es el archivo repetido: eso es
	 * `archivosRepetidos`). Solo al ver UN expediente (2026-11-03; desde el 2026-11-05 la marca es del expediente entero): hay otro documento del
	 * MISMO tipo documental en él, así que no se sabe cuál es «el INE» y un proceso que usa ese tipo no se puede ejecutar sobre el expediente
	 * (Moibe). Se calcula al leer, no se guarda: sacar uno quita la marca de los dos. La lista de todos los documentos de la organización no la trae.
	 *
	 * Moibe, 2026-11-06: «el concepto de duplicado debería ser "Tipo Documental Repetido" porque el duplicado es cuando está duplicado por ser archivo
	 * idéntico por hash, debe de poder marcar las dos cosas». Por eso el nombre del cable no se tocó (renombrarlo obligaría a cambiar el back y las
	 * pruebas de los dos lados por una palabra): lo que cambió son los textos, y «Duplicado» ahora dice otra cosa (ver `archivosRepetidos`).
	 */
	duplicado?: boolean;
	/** Solo al ver UN expediente: su estado (la columna «Estado»; 0027, Moibe, 2026-12-08). `null` si nunca se intentó extraer; falta en un servidor anterior. */
	verificacion?: VerificacionDeDocumento | null;
	/** La última clasificación (HU 4 de HITL, 0031). `dudosa` = del modelo con menos de 75 %. Falta en un servidor anterior. */
	clasificacion?: ClasificacionDeDocumento | null;
	/** Lo detectado en un documento SIN tipo (HU 4 de HITL, 0032), y si se aceptó como genérico. Solo en el detalle de un expediente (ver `DocumentoEnLista`). */
	generico?: GenericoDeDocumento | null;
	/** Su VEREDICTO en este expediente (NEX-678), si su tipo documental se verifica al cargar o alguna vez se verificó. Solo en el detalle de un expediente; falta en un servidor anterior o si no se pudo leer. */
	verificacionAlCargar?: VerificacionAlCargar | null;
};

/**
 * Un documento como viene en las listas de la organización («Archivos procesados» y el Pipeline de la pantalla de inicio): trae lo mismo para saber en qué
 * estado está, y de lo detectado en uno sin tipo, solo si se aceptó.
 */
export type DocumentoEnLista = Omit<DocumentoDeExpediente, 'generico'> & { generico?: Pick<GenericoDeDocumento, 'aceptado'> | null };

/** Los pares «campo: valor» que Gemini detectó en un documento sin tipo, y si alguien los aceptó como genéricos (quién y cuándo). */
export type GenericoDeDocumento = {
	campos: { nombre: string; valor: string; pagina: number | null }[];
	modelo: string | null;
	detectadoEn: string | null;
	aceptado: boolean;
	aceptadoEn: string | null;
	aceptadoPorNombre: string | null;
};

/** Un documento SIN tipo documental que nadie ha resuelto (HU 4 de HITL, criterio 1): ni aceptado como genérico. Solo cuenta si ya se intentó clasificar. */
export const sinTipoPorResolver = (d: Pick<DocumentoEnLista, 'tipoDocumental' | 'generico' | 'clasificacion'>): boolean =>
	!d.tipoDocumental && d.clasificacion !== undefined && d.clasificacion !== null && d.generico?.aceptado !== true;

/** Lo que hace falta de un documento para saber si pide revisión. */
type ParaRevisar = Pick<DocumentoEnLista, 'verificacion' | 'duplicado' | 'clasificacion' | 'tipoDocumental' | 'generico'>;

/** La ayuda del estado de un documento sin procesar. */
export const AYUDA_SIN_PROCESAR = 'Todavía no se ha procesado: no tiene datos extraídos. En Detalle puedes procesarlo.';

/** Al pasar el cursor por «Sin clasificar»: por qué no tiene tipo. Que no se haya podido leer, o que nadie lo haya procesado, no es «no se reconoció» (NEX-664). */
export function ayudaSinClasificar(d: Pick<DocumentoDeExpediente, 'verificacion' | 'clasificacion'>): string {
	if (d.verificacion?.estado === 'no_se_pudo_leer') return 'No se pudo leer, así que no se sabe de qué tipo documental es.';
	if (d.clasificacion === null && !d.verificacion) return 'Todavía no se ha clasificado.';
	if (d.clasificacion?.motivo) return d.clasificacion.motivo;
	return 'Al subirlo no se reconoció como ninguno de los tipos documentales de tu organización.';
}

/**
 * Desde dónde se ve el estado de un documento: cambia dónde se resuelve la duda de su tipo documental, que solo se puede en el Detalle de un expediente.
 * `expediente`: ahí mismo; `fuera`: en una lista de la organización, y está en alguno; `sin_expediente`: no está en ninguno.
 */
export type DondeSeVe = 'expediente' | 'fuera' | 'sin_expediente';

/** Quita el punto final de un motivo y le pone minúscula al inicio, para seguir una frase con él. */
function enMedioDeFrase(motivo: string): string {
	return motivo.trim().replace(/[.\s]+$/, '').replace(/^./, (c) => c.toLowerCase());
}

/** La ayuda del estado de un documento sin tipo; con `motivo` (2026-12-21), por qué no se tomó el tipo que el clasificador sí reconoció. */
export function ayudaSinTipo(motivo?: string | null, donde: DondeSeVe = 'expediente'): string {
	const porQue = `Sin tipo documental: ${motivo?.trim() ? enMedioDeFrase(motivo) : 'no corresponde a ninguno de los tipos activos'}.`;
	if (donde === 'fuera') return `${porQue} En el Detalle de su expediente puedes elegirle un tipo, detectar sus campos o descartarlo.`;
	if (donde === 'sin_expediente') return `${porQue} Agrégalo a un expediente para elegirle un tipo, detectar sus campos o descartarlo.`;
	return motivo?.trim()
		? `${porQue} En Detalle puedes elegirle el tipo si sí es el documento, detectar sus campos o descartarlo.`
		: `${porQue} En Detalle puedes detectar sus campos y aceptarlos como genéricos, elegirle un tipo o descartarlo.`;
}

/** Lo que dijo el clasificador de un documento, o quien decidió su tipo a mano (`porPersona`). `alternativas`: los tipos cercanos, del más al menos. */
export type ClasificacionDeDocumento = {
	tipoId: string | null;
	tipoNombre: string | null;
	confianza: number | null;
	porPersona: boolean;
	alternativas: { id: string; nombre: string; confianza: number | null }[];
	dudosa: boolean;
	/**
	 * Por qué quedó sin tipo aunque el clasificador reconoció uno (desde el 2026-12-21): el archivo parece una hoja que solo transcribe los datos de ese
	 * tipo (el PDF del «Registro de OT» de un pasaporte, por ejemplo), no el documento mismo; o él mismo dice que es una muestra o una prueba, o que no tiene
	 * validez (2026-12-27). El tipo reconocido va primero en `alternativas`. `null`, o ausente con un servidor anterior, en todos los demás casos.
	 */
	motivo?: string | null;
};

/** La ayuda del estado de un documento con clasificación dudosa: qué tan seguro estaba el clasificador y dónde se decide. */
export function ayudaDeClasificacionDudosa(c: Pick<ClasificacionDeDocumento, 'tipoNombre' | 'confianza'>, donde: DondeSeVe = 'expediente'): string {
	return `Clasificación dudosa: ${enMedioDeFrase(textoDeClasificacionDudosa(c, donde))}.`;
}

/** Lo mismo sin el título, para el aviso del detalle: «Se reconoció como «INE» con 62 % de confianza. Confirma el tipo o elige otro en…». */
export function textoDeClasificacionDudosa(c: Pick<ClasificacionDeDocumento, 'tipoNombre' | 'confianza'>, donde: DondeSeVe): string {
	const conf = c.confianza !== null ? ` con ${confianzaCorta(c.confianza)} % de confianza` : '';
	const quehacer =
		donde === 'sin_expediente'
			? 'Agrégalo a un expediente para confirmar el tipo o elegir otro.'
			: `Confirma el tipo o elige otro en ${donde === 'fuera' ? 'el Detalle de su expediente' : 'Detalle'}.`;
	return `Se reconoció como «${c.tipoNombre ?? 'un tipo'}»${conf}. ${quehacer}`;
}

/**
 * El ESTADO de un documento, como lo calcula nexus_back al leer el expediente (la verificación de 0027; Moibe, 2026-12-08). Desde el 2026-12-11 la
 * pantalla lo dice con los nombres de la HU 1 de HITL (NEX-618; Moibe: «sí, dale a las 4 así»). Un campo PIDE revisión si vino sin valor o con
 * confianza menor a su umbral (75 si no tiene), igual que en «Revisar campos».
 *  - `requiere_verificacion` → «En duda»: hay campos que la piden y nadie la ha dado (`pendientes` dice cuántos);
 *  - `verificado` → «Revisado»: alguien lo verificó y la extracción lo pedía, o se corrigió todo lo que lo pedía (`porCorrecciones`);
 *  - `verificado_sin_solicitud` → «Revisado» también (la ayuda dice que nada lo pedía);
 *  - `sin_pendientes` → «Procesado»: nada lo pide y nadie lo ha verificado;
 *  - `no_se_pudo_leer` → «No se pudo leer»: se intentó extraer y no quedó ningún dato (`motivo`, si la extracción falló y lo dijo).
 * Sin ningún intento de extracción viene `null` y la pantalla pone una raya. «Descartado» (HU 4 de HITL) no es un estado de aquí: un descartado ya no está
 * entre los documentos del expediente, va aparte (`descartados`). Volver a extraer el documento lo deja sin verificar.
 */
export type EstadoDeVerificacion = 'requiere_verificacion' | 'verificado' | 'verificado_sin_solicitud' | 'sin_pendientes' | 'no_se_pudo_leer';

/**
 * Un documento que se leyó con un tipo documental que eligió una PERSONA y que el clasificador no había dicho (NEX-676). También pide revisión, aunque todos
 * sus campos vengan bien: está «En duda» hasta que alguien confirme que sí es de ese tipo, o marque el documento como verificado.
 */
export type TipoElegidoAMano = {
	/** Nadie ha confirmado que sí es. Al marcar el documento como verificado se queda en `true`: manda el `estado` (ver `tipoPorConfirmar`). */
	pendiente: boolean;
	elegidoEn: string | null;
	elegidoPorNombre: string | null;
	/** Lo que se había reconocido al clasificarlo: `null` si nunca se pudo clasificar; `tipoNombre` nulo si no era de ninguno, o de uno que ya se borró (`tipoBorrado`). */
	clasificador: { tipoNombre: string | null; confianza: number | null; tipoBorrado: boolean } | null;
	/** Por qué dudar, si la comprobación del documento encontró algo («Parece una hoja que solo transcribe los datos de un «INE»…»). */
	motivo: string | null;
	confirmadoEn: string | null;
	confirmadoPorNombre: string | null;
};

export type VerificacionDeDocumento = {
	estado: EstadoDeVerificacion;
	/** Cuántos campos siguen pidiendo revisión sin corregir. Puede ser 0 con el documento «En duda»: lo que falta es confirmar su tipo (`tipoAMano`, `formato`). */
	pendientes: number;
	/** Cuántos la pidieron en esta extracción, abiertos o ya corregidos. */
	solicitados: number;
	verificadoEn: string | null;
	verificadoPorNombre: string | null;
	porCorrecciones: boolean;
	/** Solo en `no_se_pudo_leer`: lo que dejó dicho la extracción que falló. */
	motivo?: string | null;
	/** De los campos que SIGUEN pidiendo revisión, cuántos vinieron sin valor y cuántos con confianza menor a su umbral (HU 2 de HITL). Falta en un servidor anterior. */
	sinValor?: number;
	confianzaBaja?: number;
	/** …y cuántos traen un dato que no puede ser, aunque se haya leído con toda la confianza (NEX-675). Falta en un servidor anterior. */
	datoInvalido?: number;
	/** Si se reabrió en su extracción vigente (HU 3 de HITL), cuándo y quién. Falta en un servidor anterior. */
	reabiertoEn?: string | null;
	reabiertoPorNombre?: string | null;
	/** HU 4 de HITL (0032): «Revisado» porque se aceptó como GENÉRICO lo que se detectó (un documento sin tipo). */
	generico?: boolean;
	/** NEX-676: su tipo documental lo eligió una persona y no el clasificador. `null` en los demás; falta en un servidor anterior. */
	tipoAMano?: TipoElegidoAMano | null;
	/**
	 * NEX-677: si tiene la forma de los ejemplos de referencia de su tipo documental. Uno `distinto` está «En duda» hasta que alguien confirme que sí es de ese
	 * tipo, aunque todos sus campos vengan bien. `null` si se leyó antes de que se comparara; falta en un servidor anterior.
	 */
	formato?: FormatoDeDocumento | null;
};

/** ¿Está «En duda» porque su tipo documental se eligió a mano y nadie ha confirmado que sí es? (NEX-676) */
export const tipoPorConfirmar = (v: VerificacionDeDocumento | null | undefined): boolean => v?.estado === 'requiere_verificacion' && v.tipoAMano?.pendiente === true;

/** ¿Está «En duda» porque su formato no coincide con los ejemplos de su tipo y nadie ha confirmado que sí es? (NEX-677) */
export const formatoPorConfirmar = (v: VerificacionDeDocumento | null | undefined): boolean => v?.estado === 'requiere_verificacion' && v.formato?.pendiente === true;

/** Las dos se resuelven con el mismo acto: decir que sí es de ese tipo documental. */
export const faltaConfirmarTipo = (v: VerificacionDeDocumento | null | undefined): boolean => tipoPorConfirmar(v) || formatoPorConfirmar(v);

/**
 * Quién eligió el tipo a mano y cuándo, qué se había reconocido al clasificarlo y el motivo para dudar, si lo hay. En frases, para la persona: «Dora Delta
 * eligió «INE» el 25/12/2026. Al clasificarlo no se reconoció como ninguno de los tipos documentales activos.»
 */
export function textoDeTipoElegido(t: TipoElegidoAMano, tipo: string | null | undefined): string {
	const quien = `${t.elegidoPorNombre ?? 'Una persona'} ${tipo ? `eligió «${tipo}»` : 'le eligió el tipo documental a mano'}${t.elegidoEn ? ` el ${fechaCorta(t.elegidoEn)}` : ''}.`;
	return [quien, reconocidoAntes(t), t.motivo?.trim()].filter(Boolean).join(' ');
}

/** Lo que se había reconocido antes de que una persona eligiera el tipo. Con motivo no se dice «no se reconoció»: a veces sí, y no se tomó por ese motivo. */
function reconocidoAntes(t: TipoElegidoAMano): string {
	const c = t.clasificador;
	if (!c) return 'No se había podido clasificar.';
	if (c.tipoNombre) return `Al clasificarlo se reconoció como «${c.tipoNombre}»${c.confianza !== null ? ` con ${confianzaCorta(c.confianza)} % de confianza` : ''}.`;
	if (c.tipoBorrado) return 'Al clasificarlo se reconoció como un tipo documental que ya no existe.';
	return t.motivo?.trim() ? 'Al clasificarlo quedó sin tipo documental.' : 'Al clasificarlo no se reconoció como ninguno de los tipos documentales activos.';
}

/** Lo que dice una extracción que falló, si se puede enseñar: el motivo crudo de un proveedor no (igual que `motivoDeFalla` de datosExtraidos.ts). */
function motivoDecible(v: VerificacionDeDocumento): string {
	const motivo = (v.motivo ?? '').trim().replace(/[.\s]+$/, '');
	return motivo && !/document\s*ai|google|respondi[óo]\s+\d{3}/i.test(motivo) && !/^fall[óo] la extracci[óo]n$/i.test(motivo) ? motivo : '';
}

/** ¿El documento necesita que alguien lo atienda? «En duda» o «No se pudo leer» (HU 2 de HITL, NEX-619). */
export const requiereRevision = (v: VerificacionDeDocumento | null | undefined): boolean =>
	v?.estado === 'requiere_verificacion' || v?.estado === 'no_se_pudo_leer';

/** ¿Ya lo revisó alguien? Las dos formas de «Revisado». */
export const estaRevisado = (v: VerificacionDeDocumento | null | undefined): boolean => v?.estado === 'verificado' || v?.estado === 'verificado_sin_solicitud';

/**
 * El MOTIVO de un estado, en corto (la columna «Motivo» de «Archivos procesados»; HU 2 de HITL, NEX-619):
 *  - «En duda»: «2 sin valor · 4 con dato no válido · 1 con confianza baja» (con un servidor anterior, «3 campos en duda»), y antes «Tipo elegido a mano» si
 *    falta confirmarlo (NEX-676) y «Formato distinto» si no se parece a los ejemplos de su tipo (NEX-677);
 *  - «No se pudo leer»: lo que dijo la extracción, o «La extracción no dejó datos»;
 *  - «Revisado»: lo que pedía cuando se revisó, «Pedía revisar 3 campos», «Pedía confirmar su tipo», «Pedía confirmar su formato» o «Nada pedía revisión»;
 *  - «Procesado» o sin estado: `''`.
 */
export function motivoDeEstado(v: VerificacionDeDocumento | null | undefined): string {
	if (!v) return '';
	const campos = (n: number) => (n === 1 ? '1 campo' : `${n} campos`);
	switch (v.estado) {
		case 'requiere_verificacion': {
			if (typeof v.sinValor !== 'number' || typeof v.confianzaBaja !== 'number') return `${campos(v.pendientes)} en duda`;
			return (
				[
					tipoPorConfirmar(v) ? 'Tipo elegido a mano' : '',
					formatoPorConfirmar(v) ? 'Formato distinto' : '',
					v.sinValor ? `${v.sinValor} sin valor` : '',
					v.datoInvalido ? `${v.datoInvalido} con dato no válido` : '',
					v.confianzaBaja ? `${v.confianzaBaja} con confianza baja` : ''
				]
					.filter(Boolean)
					.join(' · ') || `${campos(v.pendientes)} en duda`
			);
		}
		case 'no_se_pudo_leer':
			return motivoDecible(v) || 'La extracción no dejó datos';
		case 'verificado':
			if (v.tipoAMano || v.formato?.estado === 'distinto')
				return `Pedía confirmar su ${[v.tipoAMano ? 'tipo' : '', v.formato?.estado === 'distinto' ? 'formato' : ''].filter(Boolean).join(' y su ')}${v.solicitados > 0 ? `${v.tipoAMano && v.formato?.estado === 'distinto' ? ',' : ''} y revisar ${campos(v.solicitados)}` : ''}`;
			return v.solicitados > 0 ? `Pedía revisar ${campos(v.solicitados)}` : 'Pedía revisión';
		case 'verificado_sin_solicitud':
			return 'Nada pedía revisión';
		default:
			return '';
	}
}

/**
 * El MOTIVO de un documento donde se dice en una columna o en un renglón («Archivos procesados», el Pipeline de la pantalla de inicio): el de su estado
 * (`motivoDeEstado`) y, antes, la duda de su tipo documental: «Sin tipo documental» (o por qué quedó sin él) y «Clasificación dudosa (62 %)». Sin esto, uno sin
 * tipo salía en la lista sin estado ni motivo, y en su expediente «En duda» (QA, 2026-12-28).
 */
export function motivoDelDocumento(d: ParaRevisar): string {
	const c = d.clasificacion;
	const deSuTipo = c?.dudosa
		? `Clasificación dudosa${c.confianza !== null ? ` (${confianzaCorta(c.confianza)} %)` : ''}`
		: sinTipoPorResolver(d)
			? (c?.motivo ?? '').trim().replace(/[.\s]+$/, '') || 'Sin tipo documental'
			: '';
	if (!deSuTipo) return motivoDeEstado(d.verificacion);
	// Con la duda de su tipo, lo que ya se revisó de sus campos no es el motivo.
	return [deSuTipo, requiereRevision(d.verificacion) ? motivoDeEstado(d.verificacion) : ''].filter(Boolean).join(' · ');
}

/**
 * El estado de un documento en UN renglón, con su motivo («En duda: 2 sin valor · 1 con confianza baja»), para donde no hay dos columnas: el Pipeline de la
 * pantalla de inicio. Son las reglas y las palabras de «Archivos procesados». `null` si nunca se intentó extraer y su tipo no está en duda.
 */
export function estadoEnUnRenglon(d: Omit<ParaRevisar, 'duplicado'>): { texto: string; tono: TonoDeEstado } | null {
	const dicho = d.clasificacion?.dudosa || sinTipoPorResolver(d) ? { etiqueta: 'En duda', tono: 'duda' as const } : textoDeVerificacion(d.verificacion);
	if (!dicho) return null;
	const motivo = dicho.tono === 'duda' || dicho.tono === 'sin_leer' ? motivoDelDocumento(d) : '';
	return { texto: motivo ? `${dicho.etiqueta}: ${enMedioDeFrase(motivo)}` : dicho.etiqueta, tono: dicho.tono };
}

/** Qué documentos enseña «Archivos procesados» (HU 2 de HITL): todos, los que requieren revisión o los ya revisados. */
export type FiltroDeRevision = 'todos' | 'revision' | 'revisados';
export const FILTROS_DE_REVISION: { valor: FiltroDeRevision; etiqueta: string }[] = [
	{ valor: 'todos', etiqueta: 'Todos' },
	{ valor: 'revision', etiqueta: 'Requieren revisión' },
	{ valor: 'revisados', etiqueta: 'Revisados' }
];
/** Uno «En duda» por su tipo documental requiere revisión aunque sus datos ya se hayan revisado: no sale entre los «Revisados». */
export function filtrarPorRevision<T extends ParaRevisar>(lista: T[], filtro: FiltroDeRevision): T[] {
	if (filtro === 'revision') return lista.filter(requiereRevisionEnExpediente);
	if (filtro === 'revisados') return lista.filter((d) => estaRevisado(d.verificacion) && !requiereRevisionEnExpediente(d));
	return lista;
}

/** Cómo se pinta cada estado: `duda` ámbar, `revisado` verde, `procesado` gris, `sin_leer` rojo. */
export type TonoDeEstado = 'duda' | 'revisado' | 'procesado' | 'sin_leer';

/** Lo que dice la columna «Estado» de un documento, su tono y su ayuda al pasar el cursor. Sin intento de extracción, `null`. */
export function textoDeVerificacion(v: VerificacionDeDocumento | null | undefined): { etiqueta: string; ayuda: string; tono: TonoDeEstado } | null {
	if (!v) return null;
	const quien = (pre: string) => [v.verificadoPorNombre && `${pre} ${v.verificadoPorNombre}`, v.verificadoEn && `el ${fechaCorta(v.verificadoEn)}`].filter(Boolean).join(' ');
	const campos = (n: number) => (n === 1 ? '1 campo' : `${n} campos`);
	switch (v.estado) {
		case 'requiere_verificacion': {
			// HU 3 de HITL: si alguien lo reabrió, se dice (por eso volvió a pedir revisión).
			const reabierto = v.reabiertoEn
				? ` Lo reabrió ${[v.reabiertoPorNombre, `el ${fechaCorta(v.reabiertoEn)}`].filter(Boolean).join(' ')}.`
				: '';
			// NEX-675: si alguno es por un dato que no puede ser, se dice aparte: no es que se haya leído mal.
			const invalidos = v.datoInvalido ?? 0;
			const porQue =
				invalidos === 0
					? `${campos(v.pendientes)} sin valor o con confianza menor a su umbral.`
					: invalidos === v.pendientes
						? `${campos(v.pendientes)} con un dato que no puede ser, aunque se haya leído bien (un RFC o una fecha imposibles, un total que no cuadra…).`
						: `${campos(v.pendientes)} por revisar: ${invalidos === 1 ? '1 con un dato' : `${invalidos} con datos`} que no puede${invalidos === 1 ? '' : 'n'} ser, aunque se haya${invalidos === 1 ? '' : 'n'} leído bien, y ${campos(v.pendientes - invalidos)} sin valor o con confianza menor a su umbral.`;
			const deLosCampos = `${porQue} Revísalos en Detalle › Revisar campos.`;
			// NEX-676 y NEX-677: el tipo lo eligió una persona, o su formato no coincide con los ejemplos. Puede ser lo único que falta: entonces no hay campos que contar.
			if (faltaConfirmarTipo(v)) {
				const porTipo = tipoPorConfirmar(v) && v.tipoAMano ? textoDeTipoElegido(v.tipoAMano, null) : '';
				const porFormato = formatoPorConfirmar(v) && v.formato ? textoDeFormato(v.formato) : '';
				return {
					etiqueta: 'En duda',
					tono: 'duda',
					ayuda: `${[porTipo, porFormato].filter(Boolean).join(' ')} Falta confirmar en Detalle que sí es de ese tipo.${v.pendientes > 0 ? ` Además, ${deLosCampos}` : ''}${reabierto}`
				};
			}
			return {
				etiqueta: 'En duda',
				tono: 'duda',
				ayuda: `${deLosCampos}${reabierto}`
			};
		}
		case 'verificado':
			// NEX-676 y NEX-677: su tipo se eligió a mano o su formato no coincidía, así que eso también pedía revisión (o era lo único).
			if (v.tipoAMano || v.formato?.estado === 'distinto') {
				const distinto = v.formato?.estado === 'distinto';
				const porque = [v.tipoAMano ? 'se eligió a mano' : '', distinto ? 'su formato no coincide con los ejemplos de referencia' : ''].filter(Boolean).join(' y ');
				const pedia = `confirmar su tipo documental, porque ${porque}${v.solicitados > 0 ? `, y revisar ${campos(v.solicitados)}` : ''}`;
				return {
					etiqueta: 'Revisado',
					tono: 'revisado',
					ayuda: !v.porCorrecciones
						? `Pedía ${pedia}. Revisado ${quien('por')}.`.replace(' .', '.')
						: v.solicitados > 0
							? `Pedía ${pedia}, y todo se resolvió${quien('por') ? `: lo último, ${quien('por')}` : ''}.`
							: `${v.tipoAMano ? `Su tipo documental se eligió a mano${distinto ? ' y su formato no coincide con los ejemplos de referencia' : ''}` : 'Su formato no coincide con los ejemplos de referencia de su tipo documental'}, y ${v.verificadoPorNombre ?? 'una persona'} confirmó${v.verificadoEn ? ` el ${fechaCorta(v.verificadoEn)}` : ''} que sí es de ese tipo.`
				};
			}
			return {
				etiqueta: 'Revisado',
				tono: 'revisado',
				ayuda: v.porCorrecciones
					? `Se resolvió campo por campo todo lo que pedía revisión${quien('por') ? `: lo último, ${quien('por')}` : ''}.`
					: `Pedía revisión (${campos(v.solicitados)}). Revisado ${quien('por')}.`.replace(' .', '.')
			};
		case 'verificado_sin_solicitud':
			if (v.generico)
				return {
					etiqueta: 'Revisado · Genérico',
					tono: 'revisado',
					ayuda: `Sin tipo documental: se aceptaron como genéricos los campos detectados ${quien('por')}. Sus valores no se editan y no entran a los procesos.`.replace(' .', '.')
				};
			return { etiqueta: 'Revisado', tono: 'revisado', ayuda: `Nada pedía revisión y se revisó igual. Revisado ${quien('por')}.`.replace(' .', '.') };
		case 'sin_pendientes':
			return { etiqueta: 'Procesado', tono: 'procesado', ayuda: `Todos sus campos traen valor con confianza suficiente: no pide ninguna acción.${v.formato ? ` ${textoDeFormato(v.formato)}` : ''}` };
		case 'no_se_pudo_leer': {
			const motivo = motivoDecible(v);
			return { etiqueta: 'No se pudo leer', tono: 'sin_leer', ayuda: `Se intentó extraer y no quedó ningún dato${motivo ? `: ${motivo}` : ''}.` };
		}
		default:
			return null;
	}
}

/** ¿De este documento ya se intentó algo? Se clasificó, se extrajo, falló al leerse o pide que alguien decida. */
const seIntento = (d: ParaRevisar): boolean => Boolean(d.verificacion || d.tipoDocumental) || requiereRevisionEnExpediente(d);

/**
 * Los documentos SIN PROCESAR de un expediente (NEX-665): nunca se intentó extraerlos. Solo cuentan si de algún otro del expediente sí se intentó algo: en
 * una organización que nada más guarda archivos no se ha procesado ninguno, y eso no es una duda.
 */
export function documentosSinProcesar<T extends ParaRevisar>(documentos: readonly T[]): T[] {
	if (!documentos.some(seIntento)) return [];
	return documentos.filter((d) => d.verificacion === null && !requiereRevisionEnExpediente(d));
}

/**
 * Los documentos del expediente que alguien tiene que atender, en el orden en que vienen: los que piden revisión y los que se quedaron sin procesar. Son los
 * que cuentan «Con dudas · N», el aviso «N documentos necesitan revisión», el filtro «Requieren revisión» y el aviso antes de ejecutar. nexus_back hace la
 * misma cuenta para el listado (`revision` en `servicios/expedientes.py`): si cambia una, cambia la otra.
 */
export function documentosPorRevisar<T extends ParaRevisar>(documentos: readonly T[]): T[] {
	const sinProcesar = new Set(documentosSinProcesar(documentos));
	return documentos.filter((d) => requiereRevisionEnExpediente(d) || sinProcesar.has(d));
}

/**
 * El estado del EXPEDIENTE (HU 1 de HITL): «Con dudas» si algún documento pide revisión o se quedó sin procesar (NEX-665); si no, «Listo», que quiere decir
 * que no falta ninguno. Un expediente sin documentos, o sin ninguno del que se haya intentado algo, no dice nada (`null`).
 */
export function estadoDeExpediente(documentos: ParaRevisar[]): { etiqueta: 'Listo' | 'Con dudas'; conDudas: number; ayuda: string } | null {
	if (!Array.isArray(documentos) || !documentos.some(seIntento)) return null;
	const conDudas = documentosPorRevisar(documentos).length;
	if (conDudas === 0) {
		// Sin `verificacion` es que no se pudo leer de la base: con lo que falte no se afirma «Listo».
		if (documentos.some((d) => d.verificacion === undefined)) return null;
		return { etiqueta: 'Listo', conDudas: 0, ayuda: 'Ningún documento está en duda, quedó sin leer ni falta por procesar.' };
	}
	return {
		etiqueta: 'Con dudas',
		conDudas,
		ayuda: `${conDudas === 1 ? 'Un documento necesita' : `${conDudas} documentos necesitan`} revisión: ${desgloseDeRevision(documentos).join(' y ')}.`
	};
}

/**
 * ¿El documento necesita que alguien lo atienda DENTRO del expediente? Lo de `requiereRevision` y, además (HU 4 de HITL, NEX-621), ser de un tipo documental
 * repetido: el tipo admite uno solo y el expediente trae más de uno, así que alguien tiene que elegir cuál se usa. En las listas de la organización vale igual
 * (2026-12-28), sin lo del tipo repetido, que es de UN expediente y ahí no viene.
 */
export const requiereRevisionEnExpediente = (d: ParaRevisar): boolean =>
	d.duplicado === true || d.clasificacion?.dudosa === true || sinTipoPorResolver(d) || requiereRevision(d.verificacion);

/**
 * Las partes del aviso «N documentos necesitan revisión», cada documento contado una vez: primero el tipo repetido (es lo que hay que decidir antes), luego
 * las demás dudas de su tipo (dudoso, ninguno, elegido a mano: NEX-676, o con formato distinto al de los ejemplos: NEX-677), los que están en duda por sus campos, los que no se pudieron leer y los que se
 * quedaron sin procesar. Ej.: `['2 con tipo documental repetido', '1 en duda']`.
 * Recibe los documentos del expediente ENTERO: los que faltan por procesar solo se cuentan si de otro sí se intentó algo.
 */
export function desgloseDeRevision(documentos: ParaRevisar[]): string[] {
	const repetidos = documentos.filter((d) => d.duplicado === true).length;
	const dudosas = documentos.filter((d) => d.duplicado !== true && d.clasificacion?.dudosa === true).length;
	const sinTipo = documentos.filter((d) => d.duplicado !== true && d.clasificacion?.dudosa !== true && sinTipoPorResolver(d)).length;
	const resto = documentos.filter((d) => d.duplicado !== true && d.clasificacion?.dudosa !== true && !sinTipoPorResolver(d));
	const sinLeer = resto.filter((d) => d.verificacion?.estado === 'no_se_pudo_leer').length;
	const aMano = resto.filter((d) => tipoPorConfirmar(d.verificacion)).length;
	const formato = resto.filter((d) => !tipoPorConfirmar(d.verificacion) && formatoPorConfirmar(d.verificacion)).length;
	const enDuda = resto.filter((d) => d.verificacion?.estado === 'requiere_verificacion').length - aMano - formato;
	const sinProcesar = documentosSinProcesar(documentos).length;
	return [
		repetidos ? `${repetidos} con tipo documental repetido` : '',
		dudosas ? `${dudosas} con clasificación dudosa` : '',
		sinTipo ? `${sinTipo} sin tipo documental` : '',
		aMano ? `${aMano} con tipo documental elegido a mano` : '',
		formato ? `${formato} con formato distinto al de los ejemplos de su tipo` : '',
		enDuda ? `${enDuda} en duda` : '',
		sinLeer ? `${sinLeer} que no se ${sinLeer === 1 ? 'pudo' : 'pudieron'} leer` : '',
		sinProcesar ? `${sinProcesar} sin procesar` : ''
	].filter(Boolean);
}

/** La ayuda del estado de un documento de tipo repetido: qué pasa y dónde se decide. */
export function ayudaDeTipoRepetido(tipo: string | null | undefined): string {
	return `Tipo documental repetido: el expediente trae más de un documento${tipo ? ` de «${tipo}»` : ' de este tipo'} y ese tipo admite uno solo. Elige cuál se usa en Detalle; los demás quedan descartados.`;
}

// ── Descartados (HU 4 de HITL, NEX-621; migración 0030 del back) ─────────────────────────────────────────────────────────────────────

/** Por qué salió un documento del expediente: alguien lo descartó, se eligió otro de su mismo tipo, o se subió otro archivo en su lugar. */
export type TipoDeDescarte = 'manual' | 'otro_elegido' | 'reemplazado' | 'separado';
export type Descarte = {
	tipo: TipoDeDescarte;
	motivo: string | null;
	descartadoEn: string | null;
	descartadoPor: string | null;
	descartadoPorNombre: string | null;
	/** Con `otro_elegido`, el que se usa; con `reemplazado`, el archivo nuevo. */
	aFavorDe: { id: string; nombre: string | null } | null;
};
/** Un documento que SALIÓ del expediente y sigue a la vista: no cuenta para el estado, los procesos ni el tipo repetido, y se puede devolver. */
export type DocumentoDescartado = DocumentoDeExpediente & { descarte: Descarte };

/** El tope del motivo de un descarte: el mismo que impone nexus_back. */
export const MAX_MOTIVO_DESCARTE = 500;

/** Lo que dice el renglón de un descartado: por qué salió y quién lo decidió, cuándo. */
export function textoDeDescarte(d: Pick<DocumentoDescartado, 'descarte'>): { porque: string; quien: string } {
	const x = d.descarte;
	const otro = x.aFavorDe?.nombre ? `«${x.aFavorDe.nombre}»` : 'otro documento';
	const porque =
		x.tipo === 'otro_elegido'
			? `Se usa ${otro} en su lugar`
			: x.tipo === 'reemplazado'
				? `Se reemplazó por ${otro}`
				: x.tipo === 'separado'
					? `${x.motivo ?? 'Se separó por páginas'} (el primero, ${otro})`
					: x.motivo
						? `Motivo: ${x.motivo}`
						: 'Se descartó sin motivo';
	const quien = ['Descartado', x.descartadoPorNombre && `por ${x.descartadoPorNombre}`, x.descartadoEn && `el ${fechaCorta(x.descartadoEn)}`].filter(Boolean).join(' ');
	return { porque, quien };
}

/** Lo que se agrega al aviso de un documento que se acaba de leer si su formato no coincidió con los ejemplos de su tipo (NEX-677); `''` si no es el caso. */
export function avisoTrasLeer(formato: unknown): string {
	return leerFormato(formato)?.estado === 'distinto' ? ' Queda «En duda»: su formato no coincide con los ejemplos de referencia; confirma en Detalle que sí es de ese tipo.' : '';
}

/** El aviso verde tras volver a procesar un documento (`clasificacion` y `extraccion` como los devuelve nexus_back). */
export function avisoDeReproceso(nombre: string, r: { clasificacion?: { estado?: string; motivo?: string | null; tipo?: { nombre?: string | null } | null } | null; extraccion?: { estado?: string; formato?: unknown } | null }): { titulo: string; cuerpo: string; bien: boolean } {
	const tipo = r.clasificacion?.tipo?.nombre;
	// NEX-664: ni siquiera se pudo clasificar (un archivo dañado, con contraseña, o el servicio no contestó). No es lo mismo que «no es de ningún tipo».
	if (r.clasificacion?.estado === 'no_clasificado') {
		const motivo = (r.clasificacion.motivo ?? '').trim().replace(/[.\s]+$/, '');
		return { titulo: 'No se pudo leer', cuerpo: `«${nombre}» se volvió a procesar y no se pudo leer${motivo ? `: ${motivo.replace(/^./, (c) => c.toLowerCase())}` : ''}. Puedes reemplazar el archivo o descartarlo.`, bien: false };
	}
	switch (r.extraccion?.estado) {
		case 'extraido':
			return { titulo: 'Documento procesado', cuerpo: `«${nombre}» se volvió a procesar${tipo ? ` como «${tipo}»` : ''} y ya tiene sus datos.${avisoTrasLeer(r.extraccion.formato)}`, bien: true };
		case 'no_reconocido':
			return { titulo: 'Procesado, sin datos reconocidos', cuerpo: `«${nombre}» se volvió a procesar, pero no se reconocieron sus campos. Puedes reemplazar el archivo o descartarlo.`, bien: false };
		case 'sin_tipo':
			// 2026-12-21: el clasificador reconoció un tipo, pero no se tomó: el motivo dice por qué.
			if (r.clasificacion?.motivo?.trim())
				return { titulo: 'Sigue sin tipo documental', cuerpo: `«${nombre}» se volvió a clasificar y quedó sin tipo: ${enMedioDeFrase(r.clasificacion.motivo)}. Si sí es el documento, elígele el tipo.`, bien: false };
			return { titulo: 'Sigue sin tipo documental', cuerpo: `«${nombre}» se volvió a clasificar y no corresponde a ninguno de los tipos documentales activos de tu organización.`, bien: false };
		case 'tipo_no_activo':
			return { titulo: 'El tipo no está activo', cuerpo: `«${nombre}» es${tipo ? ` «${tipo}»` : ' de un tipo'} que está desactivado o en edición. Actívalo en Configuración y vuelve a intentarlo.`, bien: false };
		case 'sin_procesador':
			return { titulo: 'Al tipo le falta configuración', cuerpo: `${tipo ? `«${tipo}»` : 'Su tipo documental'} todavía no tiene con qué extraer datos. Revísalo en Configuración.`, bien: false };
		default:
			return { titulo: 'No se pudo leer otra vez', cuerpo: `«${nombre}» se volvió a procesar y la extracción no dejó datos. Puedes reemplazar el archivo o descartarlo.`, bien: false };
	}
}

/** Un tipo documental del que un expediente trae DOS O MÁS documentos, con esos documentos (nexus_back lo llama `duplicados`; en pantalla, «tipo documental repetido»). */
export type DuplicadoDeTipo = { tipoId: string; tipoNombre: string | null; documentos: { id: string; nombre: string | null }[] };

/** Un archivo que está DOS O MÁS veces en un expediente: mismos bytes, misma huella SHA-256 (aunque se llamen distinto). Es el «Duplicado» de verdad. */
export type ArchivoRepetido = { sha256: string; documentos: { id: string; nombre: string | null }[] };

/**
 * Los archivos que el expediente trae más de una vez, por su CONTENIDO (SHA-256) y no por su nombre ni su tipo: «acta.pdf» y «copia.pdf» con los
 * mismos bytes son un duplicado, y dos INE distintos (otro contenido) no lo son aunque sean del mismo tipo (eso es un tipo documental repetido).
 * Un documento sin huella (un servidor anterior no la mandaba) no cuenta. Se calcula al leer: sacar una copia quita la marca de las demás.
 *
 * Devuelve un grupo por huella repetida, en el orden en que aparece su primer documento, con los documentos en el orden en que vienen.
 */
export function archivosRepetidos(documentos: readonly Pick<DocumentoDeExpediente, 'id' | 'nombreOriginal' | 'sha256'>[]): ArchivoRepetido[] {
	const porHuella = new Map<string, ArchivoRepetido>();
	for (const d of documentos) {
		const huella = typeof d.sha256 === 'string' ? d.sha256.trim().toLowerCase() : '';
		if (!huella) continue;
		const grupo = porHuella.get(huella) ?? { sha256: huella, documentos: [] };
		grupo.documentos.push({ id: d.id, nombre: d.nombreOriginal ?? null });
		porHuella.set(huella, grupo);
	}
	return [...porHuella.values()].filter((g) => g.documentos.length >= 2);
}

/** Cómo se dice un archivo repetido: «INE.jpg — 2 copias» si todas se llaman igual; si no, los nombres juntos, porque lo que cuenta es que son el mismo contenido. */
export function textoDeArchivoRepetido(g: ArchivoRepetido): { nombre: string; detalle: string } {
	const nombres = g.documentos.map((d) => d.nombre ?? 'sin nombre');
	const distintos = [...new Set(nombres)];
	if (distintos.length === 1) return { nombre: distintos[0], detalle: `${g.documentos.length} copias` };
	return { nombre: nombres.join(', '), detalle: 'mismo contenido con distinto nombre' };
}

export type TipoDeDocumento = {
	id: string;
	nombre: string;
	origen: 'extraccion' | 'clasificacion';
	/** De la extracción: `ok` o `no_reconocido` (sus campos no se reconocieron). */
	estado: 'ok' | 'no_reconocido' | null;
	confianza: number | null;
};

/**
 * El expediente abierto: lo mismo que en la lista, sus documentos (en el orden en que se agregaron) y los tipos documentales de los que trae
 * DOS O MÁS (`duplicados` en el cable; vacío si ninguno; en pantalla, «tipos documentales repetidos»). Los documentos de esos tipos llevan además `duplicado`.
 */
export type ExpedienteConDocumentos = Omit<Expediente, 'porDecidir'> & {
	/** HU 7 de HITL: las ejecuciones que lo dejan «Por decidir». Vacío con un servidor anterior. */
	porDecidir?: PorDecidir[];
	documentos: DocumentoDeExpediente[];
	duplicados: DuplicadoDeTipo[];
	/** Los que salieron del expediente y siguen a la vista (HU 4 de HITL), del más reciente al más viejo. Vacío con un servidor anterior. */
	descartados?: DocumentoDescartado[];
};

/** El tope del nombre: el mismo que impone nexus_back (`servicios/expedientes.py`). */
export const MAX_NOMBRE_EXPEDIENTE = 200;

const UNIDADES = ['B', 'KB', 'MB', 'GB'];

/**
 * El peso como lo escribe el diseño: «4.8 MB», «0.5 MB». Base 1024, un decimal y sin «.0» de relleno. Sin peso (o sin dato) dice
 * «0 MB», que es lo que el diseño muestra en un expediente vacío.
 */
export function formatearTamano(bytes: number | null | undefined): string {
	if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '0 MB';
	let valor = bytes;
	let i = 0;
	// Se compara ya redondeado: 1 048 575 B redondea a «1024 KB» y debe decir «1 MB».
	while (i < UNIDADES.length - 1 && Math.round(valor * 10) / 10 >= 1024) {
		valor /= 1024;
		i++;
	}
	return i === 0 ? `${bytes} B` : `${Math.round(valor * 10) / 10} ${UNIDADES[i]}`;
}

/** «12/05/2026», en la hora de quien mira. Una fecha ausente o ilegible es «—». */
export function fechaCorta(iso: string | null | undefined): string {
	if (!iso) return '—';
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return '—';
	return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

const FORMATO_POR_MIME: Record<string, string> = {
	'application/pdf': 'PDF',
	'image/jpeg': 'JPG',
	'image/png': 'PNG',
	'image/tiff': 'TIFF'
};

/** El formato del archivo en una palabra («PDF», «JPG»): el tipo MIME si lo conocemos, si no la extensión del nombre. */
export function formatoDe(documento: Pick<DocumentoDeExpediente, 'nombreOriginal' | 'mime'>): string {
	const porMime = FORMATO_POR_MIME[(documento.mime ?? '').toLowerCase()];
	if (porMime) return porMime;
	const extension = /\.([a-z0-9]{1,5})$/i.exec(documento.nombreOriginal ?? '')?.[1];
	if (extension) return extension.toUpperCase();
	const subtipo = (documento.mime ?? '').split('/')[1];
	return subtipo ? subtipo.toUpperCase() : 'Archivo';
}

/** «1 Archivo», «2 Archivos» (con la mayúscula del diseño). */
export function etiquetaDeArchivos(n: number): string {
	return `${n} ${n === 1 ? 'Archivo' : 'Archivos'}`;
}

/** Para buscar sin que importen mayúsculas ni acentos: «perez» encuentra «Juan Pérez». */
export function normalizar(texto: string): string {
	return texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

// ---------------------------------------------------------------------------------------------------------------- cómo se ve el listado

/**
 * Cómo se muestra el listado de expedientes (2026-10-25, pedido de Moibe): una LISTA, con una fila por expediente y sus columnas, o un
 * MOSAICO, con una carpeta por expediente. La elección se recuerda en una cookie (`COOKIE_VISTA_EXPEDIENTES`) y no en el navegador a
 * secas: la lee el servidor al pintar la página, así que quien eligió el mosaico no ve un destello de lista antes de que cargue.
 */
export type VistaExpedientes = 'lista' | 'mosaico';

export const COOKIE_VISTA_EXPEDIENTES = 'exp_vista';

/** La vista que dice la cookie. Cualquier otra cosa —o ninguna— es la lista, que es la de siempre. */
export function vistaDe(valor: string | null | undefined): VistaExpedientes {
	return valor === 'mosaico' ? 'mosaico' : 'lista';
}

/**
 * Lo mismo para los documentos de UN expediente abierto (Moibe, 2026-12-08: «en expedientes también quiero vista de lista, no solo de mosaico»). Cookie
 * aparte de la del listado: cada pantalla recuerda la suya. Aquí la de siempre es el MOSAICO (las tarjetas), así que sin cookie sigue igual que antes.
 */
export const COOKIE_VISTA_DOCUMENTOS = 'exp_docs_vista';

export function vistaDeDocumentos(valor: string | null | undefined): VistaExpedientes {
	return valor === 'lista' ? 'lista' : 'mosaico';
}

// -------------------------------------------------------------------------------------------------------------------------- el orden

export type OrdenExpedientes =
	| 'recientes'
	| 'antiguos'
	| 'nombre'
	| 'nombre-desc'
	| 'archivos'
	| 'archivos-asc'
	| 'peso'
	| 'peso-asc';
export type OrdenDocumentos = 'recientes' | 'antiguos' | 'nombre' | 'tamano' | 'motivo' | 'confianza';

/** Lo que ofrece el menú «Ordenar» del mosaico. En la lista se ordena picando el encabezado de cada columna: son los mismos órdenes. */
export const OPCIONES_ORDEN_EXPEDIENTES: { valor: OrdenExpedientes; etiqueta: string }[] = [
	{ valor: 'recientes', etiqueta: 'Más recientes primero' },
	{ valor: 'antiguos', etiqueta: 'Más antiguos primero' },
	{ valor: 'nombre', etiqueta: 'Nombre (A-Z)' },
	{ valor: 'nombre-desc', etiqueta: 'Nombre (Z-A)' },
	{ valor: 'archivos', etiqueta: 'Más archivos primero' },
	{ valor: 'archivos-asc', etiqueta: 'Menos archivos primero' },
	{ valor: 'peso', etiqueta: 'Más pesados primero' },
	{ valor: 'peso-asc', etiqueta: 'Menos pesados primero' }
];

export const OPCIONES_ORDEN_DOCUMENTOS: { valor: OrdenDocumentos; etiqueta: string }[] = [
	{ valor: 'recientes', etiqueta: 'Más recientes primero' },
	{ valor: 'antiguos', etiqueta: 'Más antiguos primero' },
	{ valor: 'nombre', etiqueta: 'Nombre (A-Z)' },
	{ valor: 'tamano', etiqueta: 'Tamaño (mayor primero)' },
	// HU 2 de HITL (NEX-619): para atender primero lo que más lo necesita.
	{ valor: 'motivo', etiqueta: 'Motivo (sin leer y más dudas primero)' },
	{ valor: 'confianza', etiqueta: 'Confianza (menor primero)' }
];

/**
 * Qué tan urgente es un documento para el orden «Motivo» (menor = antes): primero los que no se pudieron leer, luego los que piden revisión (más campos en
 * duda antes; después los que la piden por otra cosa: su tipo repetido, dudoso o ninguno, o que falta procesarlos), luego los revisados, los procesados y al
 * final los que nunca se intentaron extraer. `pide`: pide revisión aunque su extracción no lo diga (NEX-667).
 */
function urgencia(v: VerificacionDeDocumento | null | undefined, pide: boolean): [number, number] {
	if (v?.estado === 'no_se_pudo_leer') return [0, 0];
	// Confirmar el tipo (elegido a mano, NEX-676, o con formato distinto, NEX-677) cuenta como una cosa más por revisar.
	if (pide || v?.estado === 'requiere_verificacion') return [1, v?.estado === 'requiere_verificacion' ? -(v.pendientes + (faltaConfirmarTipo(v) ? 1 : 0)) : 0];
	switch (v?.estado) {
		case 'verificado':
		case 'verificado_sin_solicitud':
			return [2, 0];
		case 'sin_pendientes':
			return [3, 0];
		default:
			return [4, 0];
	}
}

/** La confianza con que se extrajo el documento (la de su última extracción, la que dice el detalle), o `null` si no se ha extraído. */
const confianzaDe = (d: DocumentoEnLista): number | null =>
	d.tipoDocumental?.origen === 'extraccion' && typeof d.tipoDocumental.confianza === 'number' ? d.tipoDocumental.confianza : null;

const porNombre = (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base', numeric: true });
const comparar = (a: number, b: number) => (a < b ? -1 : a > b ? 1 : 0);

/** Lo mínimo que hace falta de un expediente para ordenarlo (un `Expediente` de verdad lo cumple). */
type Ordenable = {
	nombre: string;
	totalDocumentos?: number;
	tamanoBytes?: number;
	creadoEn?: string | null;
};

/** Cuándo se creó, en milisegundos; sin fecha (o ilegible) cuenta como el más antiguo de todos. */
function cuando(e: Ordenable): number {
	const t = Date.parse(e.creadoEn ?? '');
	return Number.isNaN(t) ? -Infinity : t;
}

/**
 * Ordena sin tocar la lista recibida. Todo empate se desempata igual en cada orden, para que dos corridas den lo mismo y la lista no
 * «baile» al cambiar de columna:
 *   · por fecha, el que llegó antes a la lista (el servidor las trae en el orden en que se crearon; «recientes» es el mismo orden al
 *     revés, así que a un segundo de resolución, donde las fechas empatan, sigue mandando el orden de llegada);
 *   · por archivos y por peso, el nombre de A a Z.
 */
export function ordenarExpedientes<T extends Ordenable>(lista: T[], orden: OrdenExpedientes): T[] {
	const filas = lista.map((e, i) => ({ e, i }));
	type Fila = (typeof filas)[number];
	const nombre = (a: Fila, b: Fila) => porNombre(a.e.nombre, b.e.nombre) || a.i - b.i;
	const archivos = (a: Fila) => a.e.totalDocumentos ?? 0;
	const peso = (a: Fila) => a.e.tamanoBytes ?? 0;
	const criterios: Record<OrdenExpedientes, (a: Fila, b: Fila) => number> = {
		recientes: (a, b) => comparar(cuando(b.e), cuando(a.e)) || b.i - a.i,
		antiguos: (a, b) => comparar(cuando(a.e), cuando(b.e)) || a.i - b.i,
		nombre,
		'nombre-desc': (a, b) => porNombre(b.e.nombre, a.e.nombre) || a.i - b.i,
		archivos: (a, b) => comparar(archivos(b), archivos(a)) || nombre(a, b),
		'archivos-asc': (a, b) => comparar(archivos(a), archivos(b)) || nombre(a, b),
		peso: (a, b) => comparar(peso(b), peso(a)) || nombre(a, b),
		'peso-asc': (a, b) => comparar(peso(a), peso(b)) || nombre(a, b)
	};
	return filas.sort(criterios[orden]).map((f) => f.e);
}

/** Las columnas de la lista, de izquierda a derecha, y el orden de cada una en cada dirección. */
export type ColumnaExpedientes = 'nombre' | 'archivos' | 'peso' | 'creado';

export const COLUMNAS_EXPEDIENTES: {
	columna: ColumnaExpedientes;
	etiqueta: string;
	asc: OrdenExpedientes;
	desc: OrdenExpedientes;
	/** Hacia dónde ordena el PRIMER clic: los textos de la A a la Z; las cantidades y las fechas, lo más grande y lo más reciente primero. */
	primera: 'asc' | 'desc';
}[] = [
	{ columna: 'nombre', etiqueta: 'Expediente', asc: 'nombre', desc: 'nombre-desc', primera: 'asc' },
	{ columna: 'archivos', etiqueta: 'Archivos', asc: 'archivos-asc', desc: 'archivos', primera: 'desc' },
	{ columna: 'peso', etiqueta: 'Peso', asc: 'peso-asc', desc: 'peso', primera: 'desc' },
	{ columna: 'creado', etiqueta: 'Fecha de creación', asc: 'antiguos', desc: 'recientes', primera: 'desc' }
];

/** Por qué columna y en qué dirección ordena un orden. */
export function columnaDeOrden(orden: OrdenExpedientes): { columna: ColumnaExpedientes; direccion: 'asc' | 'desc' } {
	for (const c of COLUMNAS_EXPEDIENTES) {
		if (c.asc === orden) return { columna: c.columna, direccion: 'asc' };
		if (c.desc === orden) return { columna: c.columna, direccion: 'desc' };
	}
	return { columna: 'creado', direccion: 'desc' };
}

/** El orden que sale al picar el encabezado de una columna: si la lista ya iba por ella, se invierte; si no, arranca por su primera dirección. */
export function ordenAlPicar(actual: OrdenExpedientes, columna: ColumnaExpedientes): OrdenExpedientes {
	const c = COLUMNAS_EXPEDIENTES.find((x) => x.columna === columna)!;
	const ahora = columnaDeOrden(actual);
	if (ahora.columna !== columna) return c[c.primera];
	return ahora.direccion === 'asc' ? c.desc : c.asc;
}

// ------------------------------------------------------------------------------------------------------------------------ los filtros

/** «Con documentos» y «Sin documentos» (vacíos). Elegir los dos es no filtrar. */
export type FiltroDocumentos = 'con' | 'sin';

export const OPCIONES_FILTRO_DOCUMENTOS: { valor: FiltroDocumentos; etiqueta: string }[] = [
	{ valor: 'con', etiqueta: 'Con documentos' },
	{ valor: 'sin', etiqueta: 'Sin documentos' }
];

/**
 * Lo que el listado puede filtrar: el texto (el nombre, sin importar mayúsculas ni acentos), si requieren revisión, si tienen o no documentos y el rango de
 * fechas en que se crearon (extremos incluidos, en la hora de quien mira; solo se aplica con los dos extremos, como el calendario del
 * resto de la app). Desde el 2026-10-29 el expediente no tiene tipo, así que ya no se filtra por tipo; del 2026-11-03 al 2026-11-06 se
 * filtró por grupo, y los grupos se quitaron.
 */
export type FiltrosExpedientes = {
	texto: string;
	/** Solo los que «Requieren revisión»: los «Con dudas» (NEX-668). */
	soloRevision: boolean;
	documentos: FiltroDocumentos[];
	desde: Date | null;
	hasta: Date | null;
};

export const SIN_FILTROS: FiltrosExpedientes = { texto: '', soloRevision: false, documentos: [], desde: null, hasta: null };

type Filtrable = Ordenable & Pick<Expediente, 'revision'>;

/** ¿El expediente tiene documentos que alguien tiene que atender? Lo que dice el servidor en el listado. */
export const expedienteRequiereRevision = (e: Pick<Expediente, 'revision'>): boolean => e.revision?.estado === 'con_dudas';

const inicioDelDia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const finDelDia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();

/** ¿Hay algún filtro puesto, además del texto? Los dos «con/sin documentos» juntos o un rango a medias no filtran nada. */
function hayFiltrosAparte(f: FiltrosExpedientes): boolean {
	return f.soloRevision || filtraDocumentos(f) !== null || (f.desde !== null && f.hasta !== null);
}

/** ¿Hay algo filtrando? Un texto de solo espacios cuenta como ningún texto. */
export function hayFiltros(f: FiltrosExpedientes): boolean {
	return f.texto.trim() !== '' || hayFiltrosAparte(f);
}

/** «con» o «sin» si se eligió SOLO uno de los dos; `null` si no se filtra por documentos. */
function filtraDocumentos(f: FiltrosExpedientes): FiltroDocumentos | null {
	const unico = new Set(f.documentos);
	return unico.size === 1 ? [...unico][0] : null;
}

/** Lo que se le dice a quien filtró y no le quedó ningún expediente: dice qué se buscó, para que no parezca un error. */
export function mensajeSinResultados(f: FiltrosExpedientes): string {
	const texto = f.texto.trim();
	if (!hayFiltrosAparte(f)) return `No encontramos expedientes con «${texto}». Revisa el nombre e intenta de nuevo.`;
	if (f.soloRevision && !texto && !hayFiltrosAparte({ ...f, soloRevision: false })) return 'Ningún expediente requiere revisión: no hay documentos en duda, sin leer ni sin procesar.';
	const busqueda = texto ? `con «${texto}» que cumplan` : 'que cumplan';
	return `No encontramos expedientes ${busqueda} los filtros elegidos. Quita o cambia alguno e intenta de nuevo.`;
}

/** Los expedientes que cumplen TODOS los filtros puestos. No toca la lista recibida y respeta su orden. */
export function filtrarExpedientes<T extends Filtrable>(lista: T[], f: FiltrosExpedientes): T[] {
	const q = normalizar(f.texto);
	const documentos = filtraDocumentos(f);
	const rango = f.desde && f.hasta ? { de: inicioDelDia(f.desde), a: finDelDia(f.hasta) } : null;
	return lista.filter((e) => {
		if (q && !normalizar(e.nombre).includes(q)) return false;
		if (f.soloRevision && !expedienteRequiereRevision(e)) return false;
		if (documentos === 'con' && !((e.totalDocumentos ?? 0) > 0)) return false;
		if (documentos === 'sin' && (e.totalDocumentos ?? 0) > 0) return false;
		if (rango) {
			const t = cuando(e);
			if (t < rango.de || t > rango.a) return false;
		}
		return true;
	});
}

/**
 * Lo mismo para los documentos, que se llaman `nombreOriginal`; con «tamano», el más grande primero. «motivo» y «confianza» (HU 2 de HITL): ver
 * `urgencia`; la confianza de menor a mayor, y los que no tienen (sin extraer) al final. En un empate se queda el orden en que entraron.
 * `piden`: los ids de los que piden revisión (`documentosPorRevisar` en un expediente), que en «motivo» van antes que los que no.
 */
export function ordenarDocumentos<T extends DocumentoEnLista>(lista: T[], orden: OrdenDocumentos, piden?: ReadonlySet<string>): T[] {
	if (orden === 'tamano') return [...lista].sort((a, b) => b.tamanoBytes - a.tamanoBytes);
	if (orden === 'motivo')
		return [...lista].sort((a, b) => {
			const [x, y] = [urgencia(a.verificacion, piden?.has(a.id) === true), urgencia(b.verificacion, piden?.has(b.id) === true)];
			return x[0] - y[0] || x[1] - y[1];
		});
	if (orden === 'confianza')
		return [...lista].sort((a, b) => {
			const [x, y] = [confianzaDe(a), confianzaDe(b)];
			if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
			return x - y;
		});
	if (orden === 'nombre') return [...lista].sort((a, b) => porNombre(a.nombreOriginal, b.nombreOriginal));
	return orden === 'recientes' ? [...lista].reverse() : [...lista];
}
