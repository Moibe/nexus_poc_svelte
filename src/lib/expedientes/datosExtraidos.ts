/**
 * Los DATOS EXTRAÍDOS de un documento tal como los devuelve nexus_back (`GET /documentos/{id}/datos`, migración 0007) y el INFORME en PDF que
 * se arma con ellos (2026-11-06).
 *
 * Moibe, 2026-11-06: «"Ver JPG" no va, o sea no es que quiera ver el archivo, quiero ver los resultados de extracción pero en pdf, como lo
 * hacíamos en las bandejas». Las bandejas bajan un PDF del resultado del procesamiento (`informeDocumento.ts` → `descargar.ts`); aquí se arma el
 * MISMO informe —las secciones «Información», «Procesamiento OCR», «Campos extraídos» y «Metadatos del archivo» y los recuadros de aviso al final— pero a partir de los
 * datos que el servidor guardó, que es lo único que un documento de un expediente tiene (no es un `DocumentoEnPipeline`). Lo que se descarga
 * sigue siendo `descargarPdf`, que recibe un `Informe` ya formateado y no sabe qué es un documento.
 *
 * Sin dependencias de Svelte (solo `expedientes.ts` y `types/ine.ts`, ambos puros) para poder probarlo suelto con `node --experimental-strip-types`.
 */
import type { Informe } from '$lib/documentos/descargar';
import { renglonDeFormato, textoDeFormato } from '$lib/documentos/formatoDelDocumento';
import { seccionDeMetadatos, type MetadatosDeArchivo } from '$lib/documentos/metadatosDeArchivo';
import {
	fechaCorta,
	formatearTamano,
	formatoDe,
	formatoPorConfirmar,
	motivoDeEstado,
	textoDeTipoElegido,
	tipoPorConfirmar,
	type DocumentoDeExpediente,
	type VerificacionDeDocumento
} from '$lib/expedientes/expedientes';
import { calidadDe, textoDeAusentes } from '$lib/types/ine';

export type Campo = {
	ruta: string;
	nombre: string;
	registro: number | null;
	valor: string | null;
	valorCrudo: string | null;
	motivoSinValor: string | null;
	confianza: number | null;
	pagina: number | null;
	corregido: boolean;
	/** Lo que dice la extracción vigente, aunque una persona lo haya corregido (NEX-614). Los datos de antes no lo traen. */
	valorExtraido?: string | null;
	/** La extracción de la que viene la corrección, si se hizo antes y se conservó al volver a extraer (NEX-614). */
	correccionTrasladadaDe?: string | null;
	/** Cuándo y quién la corrigió (el nombre; el guid no se enseña) y por qué (HU073, 2026-11-26). Los servidores de antes no mandan nombre ni motivo. */
	corregidoEn?: string | null;
	corregidoPorNombre?: string | null;
	motivoCorreccion?: string | null;
	/** El «Umbral de confianza» del campo en su tipo documental (paso 3), 0-100; sin él (servidores de antes, campos sin umbral) se usa {@link CONFIANZA_PARA_REVISAR}. */
	umbral?: number | null;
	/** De qué parte del documento salió el valor (HU 1 de HITL, NEX-618): la página y la caja de su línea, en fracciones 0-1 desde la esquina superior izquierda. */
	zona?: ZonaDeCampo | null;
	/**
	 * HU 3 de HITL (NEX-620): por qué pide revisión según lo que LEYÓ la extracción (`sin_valor`, `dato_invalido`, `confianza_baja`) o `null` si no la
	 * pide; y, si ya se revisó desde la última reapertura del documento, cómo (corregido o «Está bien»), cuándo y quién. Pendiente = lo primero sin lo
	 * segundo. Los servidores de antes no mandan ninguno de los dos (`undefined`): entonces se decide como antes, con el valor y la confianza.
	 */
	pideRevision?: MotivoDeRevision | null;
	revision?: RevisionDeCampo | null;
	/**
	 * NEX-675: lo que el dato tiene de imposible, con una frase que cita el valor («El RFC «XXX000000XX0» lleva dentro una fecha que no existe»). Es
	 * aparte de la confianza: un dato puede leerse al 100 % y no ser posible. Sigue ahí mientras el valor de hoy sea imposible, aunque alguien le
	 * haya dicho «Está bien»; corregirlo a un valor posible la quita. Los servidores de antes no la mandan.
	 */
	alerta?: AlertaDeCampo | null;
};

/** `dato_invalido` (NEX-675): trae un valor que no puede ser (un RFC, CURP, folio fiscal, clave de elector o fecha imposibles, o un total que no cuadra). */
export type MotivoDeRevision = 'sin_valor' | 'confianza_baja' | 'dato_invalido';
/** `regla`: `rfc`, `curp`, `curp_digito`, `folio_fiscal`, `clave_elector`, `fecha` o `total`. `detalle`: la frase para la persona. */
export type AlertaDeCampo = { regla: string; detalle: string };
export type RevisionDeCampo = { como: 'corregido' | 'esta_bien'; en: string | null; porNombre: string | null };

export type ZonaDeCampo = { pagina: number; x: number; y: number; ancho: number; alto: number };

/** La zona de un campo si es usable: página entera ≥ 1 y una caja con área dentro de la página. Lo demás, `null`. */
export function zonaDe(c: Pick<Campo, 'zona'> | null | undefined): ZonaDeCampo | null {
	const z = c?.zona;
	if (!z || !Number.isInteger(z.pagina) || z.pagina < 1) return null;
	const n = [z.x, z.y, z.ancho, z.alto];
	if (!n.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1) || z.ancho <= 0 || z.alto <= 0) return null;
	return z;
}

// ── Revisar y corregir (HU073, 2026-11-26) ──────────────────────────────────────────────────────────────────────────────

/**
 * Desde el 2026-11-26 (Moibe: «usa el umbral de cada campo en revisar campos») un campo se pide revisar cuando su confianza queda DEBAJO del «Umbral de
 * confianza» que se le puso en el paso 3 (`Campo.umbral`, que manda el servidor). Esta es solo la de respaldo, para un campo sin umbral: la misma que el
 * umbral por omisión de un campo nuevo (75, desde el 2026-11-26; antes 85).
 */
export const CONFIANZA_PARA_REVISAR = 75;

/** El umbral con que se juzga un campo: el suyo, o el de respaldo. */
export const umbralDe = (c: Pick<Campo, 'umbral'>): number =>
	typeof c.umbral === 'number' && Number.isFinite(c.umbral) ? c.umbral : CONFIANZA_PARA_REVISAR;
export const MAX_VALOR_CORREGIDO = 4000;
export const MAX_MOTIVO_CORRECCION = 500;

export type CampoPorRevisar = { campo: Campo; motivo: string };

/** Cómo se le dice a la persona que un campo pide revisión porque su dato no puede ser (NEX-675). */
export const MOTIVO_DATO_INVALIDO = 'Dato no válido';

/** Lo que el dato de un campo tiene de imposible, en una frase; `null` si nada (o si el servidor no lo dice). */
export function alertaDe(c: Pick<Campo, 'alerta'> | null | undefined): string | null {
	const detalle = c?.alerta?.detalle;
	return typeof detalle === 'string' && detalle.trim() ? detalle.trim() : null;
}

/** Cuántos campos traen HOY un dato que no puede ser, estén revisados o no (el aviso del detalle y del informe). */
export const datosInvalidos = (campos: Campo[] | null | undefined): number => (Array.isArray(campos) ? campos.filter((c) => alertaDe(c) !== null).length : 0);

/** «Un dato no válido» / «4 datos no válidos». */
export const cuantosDatosInvalidos = (n: number): string => (n === 1 ? 'Un dato no válido' : `${n} datos no válidos`);

/**
 * El recuadro de los datos que no pueden ser (NEX-675), o `null` si no hay: la confianza de la lectura y lo posible del dato son dos cosas, y se dice cuando no
 * coinciden. Con `nombrar` dice además cuáles son, por su ruta (el Pipeline, NEX-689: ahí los campos se enseñan con ella).
 */
export function avisoDeDatosInvalidos(campos: Campo[], { nombrar = false } = {}): { titulo: string; texto: string } | null {
	const invalidos = campos.filter((c) => alertaDe(c) !== null);
	const n = invalidos.length;
	if (n === 0) return null;
	// Los que nadie ha mirado todavía: ni «Está bien» ni una corrección (un valor imposible que escribió una persona ya pasó por alguien).
	const sinRevisar = invalidos.filter((c) => c.pideRevision && !c.revision).length;
	const cierre =
		sinRevisar === 0
			? `Una persona ya ${n === 1 ? 'lo' : 'los'} revisó.`
			: sinRevisar === n
				? `Hay que revisar${n === 1 ? 'lo' : 'los'} contra el documento.`
				: `${sinRevisar === 1 ? 'Falta revisar uno' : `Faltan por revisar ${sinRevisar}`} contra el documento.`;
	const cuales = nombrar ? `: ${textoDeAusentes(invalidos.map((c) => c.ruta))}` : '';
	return {
		titulo: cuantosDatosInvalidos(n),
		texto: `La confianza dice qué tan bien se leyó el documento, no si lo leído puede ser cierto. ${n === 1 ? 'Un dato se leyó, pero no es posible: está marcado' : `${n} datos se leyeron, pero no son posibles: están marcados`} en «Campos extraídos» con su motivo${cuales}. ${cierre}`
	};
}

/** Por qué pide revisión un campo, en palabras, según lo que dijo el servidor. */
function motivoEnPalabras(c: Campo): string {
	if (c.pideRevision === 'sin_valor') return MOTIVOS_SIN_VALOR[c.motivoSinValor ?? ''] ?? 'Sin valor';
	return c.pideRevision === 'dato_invalido' ? MOTIVO_DATO_INVALIDO : 'Confianza insuficiente';
}

/**
 * Qué campos pedirle a la persona que revise y cuáles no. Pendiente: el que no trae valor (con su motivo: «No apareció», «Ilegible»…), el que trae un dato
 * que no puede ser («Dato no válido», NEX-675) o el que lo trae con confianza menor a su umbral ({@link umbralDe}: «Confianza insuficiente»). Uno ya
 * corregido a mano ya lo revisó alguien: va con los demás. El orden es el del documento.
 *
 * Con un servidor de la HU 3 de HITL lo decide él (`pideRevision` y `revision`): así cuentan el «Está bien» y la reapertura del documento (tras
 * reabrir, un campo ya corregido vuelve a pedir revisión, con su valor corregido).
 */
export function revisionDeCampos(campos: Campo[] | null | undefined): { pendientes: CampoPorRevisar[]; demas: Campo[] } {
	const pendientes: CampoPorRevisar[] = [];
	const demas: Campo[] = [];
	for (const c of Array.isArray(campos) ? campos : []) {
		if (!c || typeof c.ruta !== 'string') continue;
		if (c.pideRevision !== undefined) {
			if (c.pideRevision && !c.revision) pendientes.push({ campo: c, motivo: motivoEnPalabras(c) });
			else demas.push(c);
			continue;
		}
		const sinValor = c.valor === null || c.valor === undefined || c.valor === '';
		if (!c.corregido && sinValor) pendientes.push({ campo: c, motivo: MOTIVOS_SIN_VALOR[c.motivoSinValor ?? ''] ?? 'Sin valor' });
		else if (!c.corregido && typeof c.confianza === 'number' && c.confianza < umbralDe(c)) pendientes.push({ campo: c, motivo: 'Confianza insuficiente' });
		else demas.push(c);
	}
	return { pendientes, demas };
}

/** El nombre de un campo para la pantalla: `socios[2].nombre` → «Socios 2 · nombre». */
export const nombreDeCampo = (ruta: string): string => primeraMayuscula(legible(ruta));

/**
 * ¿Se puede guardar lo escrito como corrección del campo? Hace falta un valor (sin espacios sueltos) distinto del vigente, y que quepa; el motivo es opcional pero
 * también tiene tope. Devuelve el problema en palabras, o `null` si se puede.
 */
export function problemaDeCorreccion(campo: Pick<Campo, 'valor'>, valor: string, motivo = ''): string | null {
	const v = valor.trim();
	if (!v) return 'Escribe el valor como aparece en el documento.';
	if (v.length > MAX_VALOR_CORREGIDO) return `El valor no puede pasar de ${MAX_VALOR_CORREGIDO} caracteres.`;
	if (motivo.trim().length > MAX_MOTIVO_CORRECCION) return `El motivo no puede pasar de ${MAX_MOTIVO_CORRECCION} caracteres.`;
	if (v === (campo.valor ?? '').trim()) return 'Es el mismo valor que ya tiene.';
	return null;
}

/** «Corregido por Dora Delta el 26/11/2026 · 15:40 h: la CURP traía una letra cambiada». Sin nombre (un servidor de antes), «Corregido a mano». */
export function quienCorrigio(c: Pick<Campo, 'corregido' | 'corregidoEn' | 'corregidoPorNombre' | 'motivoCorreccion'>): string | null {
	if (!c.corregido) return null;
	const quien = c.corregidoPorNombre ? `Corregido por ${c.corregidoPorNombre}` : 'Corregido a mano';
	const cuando = c.corregidoEn ? ` el ${fechaHoraDe(c.corregidoEn)}` : '';
	const motivo = c.motivoCorreccion?.trim() ? `: ${c.motivoCorreccion.trim()}` : '';
	return `${quien}${cuando}${motivo}`;
}

/** «Está bien según Dora Delta el 14/12/2026 · 10:20 h» (HU 3 de HITL), o `null` si lo último que lo revisó no fue un «Está bien». */
export function quienDijoEstaBien(c: Pick<Campo, 'revision'>): string | null {
	if (c.revision?.como !== 'esta_bien') return null;
	const quien = c.revision.porNombre ? `según ${c.revision.porNombre}` : '';
	const cuando = c.revision.en ? `el ${fechaHoraDe(c.revision.en)}` : '';
	return ['Está bien', quien, cuando].filter(Boolean).join(' ');
}

/** Un renglón del historial de la revisión del documento (HU 3 de HITL: «conserva el historial de lo anterior»). */
export type EventoDeRevision = {
	/** `tipo_elegido` y `tipo_confirmado` (NEX-676): una persona dijo de qué tipo documental es; `valor` es el nombre del tipo, nulo si ya se borró. */
	accion: 'verificado' | 'reabierto' | 'corregido' | 'esta_bien' | 'tipo_elegido' | 'tipo_confirmado';
	en: string | null;
	porNombre: string | null;
	campo: string | null;
	valor: string | null;
	/** En «corregido», lo que escribió la persona. En «tipo_elegido», lo que encontró la comprobación del documento, si encontró algo. */
	motivo: string | null;
	/** En «verificado»: cuántos campos pedían revisión cuando se marcó. */
	pedia: number | null;
};

/** El historial en palabras: «Dora Delta reabrió el documento», «corrigió Curp: «LORA850315…»», «dijo que Vigencia está bien (sin valor)», «eligió a mano el tipo «INE»». */
export function textoDeEvento(e: EventoDeRevision): string {
	const quien = e.porNombre ?? 'Alguien';
	const campo = e.campo ? nombreDeCampo(e.campo) : '';
	const valor = e.valor === null || e.valor === '' ? 'sin valor' : `«${e.valor}»`;
	switch (e.accion) {
		case 'tipo_elegido': {
			const aviso = e.motivo?.trim().replace(/[.\s]+$/, '');
			return `${quien} eligió a mano ${e.valor ? `el tipo ${valor}` : 'un tipo documental que ya no existe'}${aviso ? `. Aviso: ${aviso.replace(/^./, (c) => c.toLowerCase())}` : ''}`;
		}
		case 'tipo_confirmado':
			return `${quien} confirmó que es ${e.valor ? valor : 'de un tipo documental que ya no existe'}`;
		case 'verificado':
			return `${quien} marcó el documento como revisado${e.pedia ? ` (${e.pedia === 1 ? 'pedía revisar 1 campo' : `pedían revisión ${e.pedia} campos`})` : ''}`;
		case 'reabierto':
			return `${quien} reabrió el documento`;
		case 'corregido':
			return `${quien} corrigió ${campo}: ${valor}${e.motivo?.trim() ? ` (${e.motivo.trim()})` : ''}`;
		case 'esta_bien':
			return `${quien} dijo que ${campo} está bien (${valor})`;
		default:
			return quien;
	}
}

/** Una corrección a mano de la extracción anterior que NO pasó a la vigente (NEX-614), con su motivo. */
export type CorreccionSinTrasladar = { ruta: string; valor: string | null; motivo: string; deExtraccion?: string | null };

/** Por qué una corrección no se conservó, en palabras. */
export const MOTIVOS_SIN_TRASLADAR: Record<string, string> = {
	campo_ausente: 'la nueva extracción ya no trae ese campo',
	fila_distinta: 'en la nueva extracción esa fila trae otro dato',
	otro_tipo: 'el documento se volvió a extraer como otro tipo documental'
};

export type Datos = {
	clasificacion: { categoria: string | null; tipoDocumental: { id: string; nombre: string } | null; confianza: number | null } | null;
	extraccion: {
		tipoDocumental: { id: string; nombre: string | null; revision: number | null };
		estado: 'ok' | 'no_reconocido' | 'error';
		error: string | null;
		confianzaPromedio: number | null;
		terminadaEn: string | null;
		totalCorridas: number;
	} | null;
	campos: Campo[];
	/** NEX-614: lo corregido a mano que no pasó a la extracción vigente. Los servidores de antes no lo mandan. */
	correccionesSinTrasladar?: CorreccionSinTrasladar[];
	/** NEX-681: lo que el archivo dice de sí mismo; `null` si no se pudieron leer. Los servidores de antes no lo mandan. */
	metadatosArchivo?: MetadatosDeArchivo | null;
	/** HU 3 de HITL: el estado del documento (el mismo de las listas) y lo que ha pasado con su revisión. Los servidores de antes no los mandan. */
	verificacion?: VerificacionDeDocumento | null;
	historialRevision?: EventoDeRevision[];
};

/**
 * El aviso de las correcciones que dejaron de aplicarse al volver a extraer el documento (NEX-614, criterio 4: «no se aplica, y se avisa»), o `null` si no hay.
 * Una por renglón: «Campo: «valor» (motivo)».
 */
export function avisoDeCorreccionesSinTrasladar(datos: Pick<Datos, 'correccionesSinTrasladar'>): { titulo: string; texto: string } | null {
	const lista = Array.isArray(datos.correccionesSinTrasladar) ? datos.correccionesSinTrasladar.filter((c) => c && typeof c.ruta === 'string') : [];
	if (lista.length === 0) return null;
	const renglones = lista.map((c) => {
		const valor = c.valor === null || c.valor === undefined || c.valor === '' ? '' : ` «${c.valor}»`;
		const motivo = MOTIVOS_SIN_TRASLADAR[c.motivo] ?? 'ya no corresponde a la nueva extracción';
		return `${primeraMayuscula(legible(c.ruta))}${valor}: ${motivo}.`;
	});
	return {
		titulo: lista.length === 1 ? 'Una corrección ya no se aplica' : `${lista.length} correcciones ya no se aplican`,
		texto: `El documento se volvió a extraer y ${lista.length === 1 ? 'esta corrección hecha a mano no pasó' : 'estas correcciones hechas a mano no pasaron'} a la nueva extracción; hay que revisar ${lista.length === 1 ? 'ese dato' : 'esos datos'}. ${renglones.join(' ')}`
	};
}

/**
 * El aviso de un documento cuyo tipo documental eligió una persona y no el clasificador (NEX-676), o `null` si no es el caso: quién lo eligió, qué se había
 * reconocido, por qué dudar si algo lo dice, y si alguien ya confirmó que sí es.
 */
export function avisoDeTipoElegido(v: VerificacionDeDocumento | null | undefined, tipo: string | null | undefined): { titulo: string; texto: string } | null {
	const t = v?.tipoAMano;
	if (!t) return null;
	const cierre = t.confirmadoEn
		? `${t.confirmadoPorNombre ?? 'Una persona'} confirmó el ${fechaCorta(t.confirmadoEn)} que sí es de ese tipo.`
		: tipoPorConfirmar(v)
			? 'Falta que alguien confirme que sí es de ese tipo.'
			: 'El documento ya se marcó como revisado.';
	return { titulo: 'Tipo documental elegido a mano', texto: `${textoDeTipoElegido(t, tipo)} ${cierre}` };
}

/**
 * El aviso de un documento cuyo formato no coincide con los ejemplos de referencia de su tipo (NEX-677), o `null` si no es el caso: cuánto se parece, en qué no,
 * y si alguien ya confirmó que sí es de ese tipo.
 */
export function avisoDeFormatoDistinto(v: VerificacionDeDocumento | null | undefined, tipo: string | null | undefined): { titulo: string; texto: string } | null {
	const f = v?.formato;
	if (f?.estado !== 'distinto') return null;
	const cierre = f.confirmadoEn
		? `${f.confirmadoPorNombre ?? 'Una persona'} confirmó el ${fechaCorta(f.confirmadoEn)} que sí es de ese tipo.`
		: formatoPorConfirmar(v)
			? 'Puede ser otro documento con los mismos datos: falta que alguien confirme que sí es de ese tipo.'
			: 'El documento ya se marcó como revisado.';
	return { titulo: 'Formato distinto al de los ejemplos', texto: `${textoDeFormato(f, tipo)} ${cierre}` };
}

/**
 * El motivo de una extracción fallida, para decírselo a la persona; `null` si no hay nada que valga la pena decir. Hasta el 2026-11-07 el servidor guardaba
 * el texto CRUDO de la excepción («Document AI respondió 400: …», con lo que contestó Google): eso no se enseña (Moibe: Document AI debe ser transparente para el
 * cliente final), así que un motivo que nombre al proveedor o traiga un código HTTP se calla; el servidor ya solo guarda el texto para la persona. El genérico
 * «Falló la extracción» tampoco se repite detrás de «falló».
 */
export function motivoDeFalla(error: string | null | undefined): string | null {
	const texto = (error ?? '').trim().replace(/[.\s]+$/, '');
	if (!texto || /^fall[óo] la extracci[óo]n$/i.test(texto) || /document\s*ai|google|respondi[óo]\s+\d{3}/i.test(texto)) return null;
	return texto;
}

/** Lo que se dice de un campo que no trae valor. */
export const MOTIVOS_SIN_VALOR: Record<string, string> = {
	not_present: 'No apareció',
	illegible: 'Ilegible',
	below_threshold: 'Confianza insuficiente',
	extraction_error: 'Falló la extracción'
};

/** `socios[2].nombre` → «socios 2 · nombre»: la ruta se lee mejor sin corchetes. */
export const legible = (ruta: string): string => ruta.replace(/\[(\d+)\]/g, ' $1').replaceAll('.', ' · ').replaceAll('_', ' ');

/** «06/11/2026 · 14:05 h», en la hora de quien mira (la misma forma que el informe de las bandejas). Sin fecha, o ilegible, «—». */
export function fechaHoraDe(iso: string | null | undefined): string {
	if (!iso) return '—';
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return '—';
	const dos = (n: number) => String(n).padStart(2, '0');
	return `${fechaCorta(iso)} · ${dos(d.getHours())}:${dos(d.getMinutes())} h`;
}

/** Cómo entró el documento, en palabras. */
const CANAL: Record<string, string> = { API: 'API', MANUAL: 'Carga manual' };

/** El estado de la extracción, en palabras. */
export function estadoDeExtraccion(datos: Datos): string {
	const e = datos.extraccion;
	if (e) return e.estado === 'ok' ? 'Datos extraídos' : e.estado === 'no_reconocido' ? 'No se reconocieron sus campos' : 'Falló la extracción';
	// Sin extracción porque ni siquiera se pudo abrir (NEX-664): no es que falte procesarlo.
	if (datos.verificacion?.estado === 'no_se_pudo_leer') return 'No se pudo leer';
	return datos.clasificacion?.tipoDocumental ? 'Clasificado, sin datos extraídos' : 'Sin procesar';
}

const primeraMayuscula = (t: string) => (t ? t[0].toUpperCase() + t.slice(1) : t);

/**
 * Un campo, en un renglón del informe: el valor (o por qué no lo hay), su confianza con la calidad de la lectura, lo que leyó el extractor si
 * el valor se normalizó o se corrigió, y la página. La confianza se omite cuando es nula en vez de imprimir «0 %»: «no lo sé» no es «cero».
 */
function filaDeCampo(c: Campo): { etiqueta: string; valor: string; nota?: string } {
	const partes: string[] = [c.valor === null || c.valor === '' ? (MOTIVOS_SIN_VALOR[c.motivoSinValor ?? ''] ?? 'Sin valor') : c.valor];
	if (c.valor !== null && c.corregido) partes[0] += c.correccionTrasladadaDe ? ' (corregido; se conservó al volver a extraer)' : ' (corregido)';
	if (c.corregido && c.valorExtraido && c.valorExtraido !== c.valor) partes.push(`la extracción dice: ${c.valorExtraido}`);
	if (c.confianza !== null && c.confianza !== undefined) {
		const cal = calidadDe(c.confianza);
		// El umbral del campo va junto a su confianza (HU 1 de HITL, NEX-618): es contra lo que se juzga si pide revisión.
		partes.push(`${c.confianza.toFixed(2)} %${cal ? ` · ${cal}` : ''} · umbral ${umbralDe(c)} %`);
	}
	if (c.valorCrudo && c.valorCrudo !== c.valor) partes.push(`leído como: ${c.valorCrudo}`);
	if (c.pagina !== null && c.pagina !== undefined) partes.push(`pág. ${c.pagina}`);
	// NEX-675: lo que el dato tiene de imposible va en su propio renglón, aparte de la confianza con que se leyó.
	const alerta = alertaDe(c);
	return { etiqueta: primeraMayuscula(legible(c.ruta)), valor: partes.join('  —  '), ...(alerta ? { nota: `${MOTIVO_DATO_INVALIDO}: ${alerta}` } : {}) };
}

/**
 * El informe de los resultados de extracción de UN documento de un expediente. `expediente` es el nombre del expediente donde vive, si se mira desde uno (sale en el
 * subtítulo). Tolera una respuesta a medias (sin `campos`, sin `extraccion`): cuenta lo que haya y dice que lo demás no hay.
 */
export function construirInformeDeDatos(documento: DocumentoDeExpediente, datos: Datos, expediente: string | null = null): Informe {
	const campos = Array.isArray(datos.campos) ? datos.campos : [];
	const e = datos.extraccion ?? null;
	const tipo = e ? (e.tipoDocumental.nombre ?? 'Tipo documental eliminado') : (datos.clasificacion?.tipoDocumental?.nombre ?? null);
	const confianza = e?.confianzaPromedio ?? null;
	const calidad = calidadDe(confianza);

	const avisos: Informe['avisos'] = [];
	if (e?.estado === 'error') {
		avisos.push({
			titulo: 'No se pudo procesar',
			texto: `El último intento de extracción falló${motivoDeFalla(e.error) ? `: ${motivoDeFalla(e.error)}` : ''}.${campos.length ? ' Los campos de abajo son los de la extracción anterior.' : ''}`
		});
	} else if (e?.estado === 'no_reconocido') {
		avisos.push({ titulo: 'No se reconocieron sus campos', texto: 'El extractor no reconoció los campos de este documento.' });
	} else if (!e && datos.verificacion?.estado === 'no_se_pudo_leer') {
		avisos.push({ titulo: 'No se pudo leer', texto: `${motivoDeEstado(datos.verificacion)}.` });
	}
	const sinTrasladar = avisoDeCorreccionesSinTrasladar(datos);
	if (sinTrasladar) avisos.push(sinTrasladar);
	const aMano = avisoDeTipoElegido(datos.verificacion, tipo);
	if (aMano) avisos.push(aMano);
	const formato = datos.verificacion?.formato ?? null;
	const distinto = avisoDeFormatoDistinto(datos.verificacion, tipo);
	if (distinto) avisos.push(distinto);
	const invalidos = avisoDeDatosInvalidos(campos);
	if (invalidos) avisos.push(invalidos);

	return {
		titulo: 'Resultados de la extracción',
		subtitulo: `${documento.nombreOriginal} — ${formatoDe(documento)} • ${formatearTamano(documento.tamanoBytes)}${expediente ? ` • Expediente «${expediente}»` : ''}`,
		secciones: [
			{
				titulo: 'Información',
				filas: [
					{ etiqueta: 'Nombre de archivo', valor: documento.nombreOriginal },
					...(expediente ? [{ etiqueta: 'Expediente', valor: expediente }] : []),
					...(tipo ? [{ etiqueta: 'Tipo documental', valor: tipo }] : []),
					{ etiqueta: 'Estado de la extracción', valor: estadoDeExtraccion(datos) },
					{ etiqueta: 'Fecha y hora de ingesta', valor: fechaHoraDe(documento.recibidoEn) },
					{ etiqueta: 'Fuente de ingesta', valor: CANAL[documento.canal] ?? documento.canal ?? '—' },
					{ etiqueta: 'Tamaño del archivo', valor: formatearTamano(documento.tamanoBytes) },
					{ etiqueta: 'Formato', valor: formatoDe(documento) },
					{ etiqueta: 'Hash SHA-256', valor: documento.sha256 ?? '—' }
				]
			},
			{
				titulo: 'Procesamiento OCR',
				filas: [
					{ etiqueta: 'Fecha y hora de ejecución', valor: fechaHoraDe(e?.terminadaEn) },
					{ etiqueta: 'Nivel de confianza obtenida', valor: confianza === null ? '—' : `${confianza.toFixed(2)} %` },
					{ etiqueta: 'Calidad de la lectura', valor: calidad ?? '—' },
					// NEX-677: solo si se leyó cuando ya se comparaba con los ejemplos de su tipo.
					...(formato ? [{ etiqueta: 'Verificación de formato', valor: renglonDeFormato(formato) }] : []),
					{ etiqueta: 'Revisión del tipo documental', valor: e?.tipoDocumental.revision != null ? String(e.tipoDocumental.revision) : '—' },
					{ etiqueta: 'Veces procesado', valor: e ? String(e.totalCorridas) : '0' }
				]
			},
			{
				titulo: campos.length > 0 ? `Campos extraídos (${campos.length})` : 'Campos extraídos',
				filas: campos.length > 0 ? campos.map(filaDeCampo) : [{ etiqueta: 'Campos', valor: 'No se extrajo ningún campo de este documento.' }]
			},
			// Siempre DESPUÉS de los campos: el detalle sabe cuáles son los campos porque son la tercera sección.
			...seccionDeMetadatos(datos.metadatosArchivo)
		],
		avisos
	};
}
