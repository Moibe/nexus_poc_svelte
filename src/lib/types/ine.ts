/**
 * Forma de la respuesta de `POST /ia/ine` en nexus_back.
 *
 * Está escrita a mano contra `servicios/ia.py` y `servicios/ocr.py` de ese
 * proyecto, no generada. Si el back cambia la forma, esto NO truena solo —
 * revísalo cuando toques `_campo()` o `extraer_capa_ocr()` allá.
 *
 * Los nombres en snake_case se conservan tal cual llegan a propósito: son los
 * del diccionario de datos v0.4 (`entity_fact`, `ocr_block`), y renombrarlos a
 * camelCase aquí obligaría a traducir de ida y vuelta el día que estos mismos
 * objetos se manden a guardar a SQL Server.
 */

import type { FormatoLeido } from '$lib/documentos/formatoDelDocumento';
import type { MetadatosDeArchivo } from '$lib/documentos/metadatosDeArchivo';

/** Caja normalizada 0-1 sobre el ancho/alto de la página: se puede pasar a CSS
 *  multiplicando por 100 y poniendo `%`. */
export type Caja = {
	x: number;
	y: number;
	ancho: number;
	alto: number;
};

/** Un campo hoja extraído. Corresponde a una fila futura de `entity_fact`. */
export type CampoExtraido = {
	/** El texto tal como lo leyó el OCR, sin limpiar. */
	value_raw: string | null;
	/** El valor después de aplicar la regla del campo (fechas a ISO, etc.). */
	value_normalized: string | null;
	/** Escala 0-100 (el diccionario la define como `numeric(5,2)`). */
	confianza: number | null;
	/** La misma confianza en la escala 0-1 en que la reporta Google. */
	confianza_cruda: number | null;
	metodo_confianza: string;
	page_number: number | null;
	/** Índice dentro de `ocr.bloques` del que salió el valor. */
	bloque_indice: number | null;
	posicion: Caja | null;
};

export type BloqueOcr = {
	indice: number;
	page_number: number;
	block_type: string;
	texto: string;
	bbox: Caja;
	confianza: number | null;
	orientacion: string | null;
	orientacion_grados: number | null;
};

export type CapaOcr = {
	engine: string;
	engine_version: string | null;
	page_count: number;
	/** Idioma de la primera página donde se detectó alguno; `null` si ninguna. */
	language: string | null;
	paginas: Array<{
		page_number: number;
		ancho: number | null;
		alto: number | null;
		unidad: string | null;
		idioma: string | null;
	}>;
	bloques: BloqueOcr[];
};

export type MetadataExtraccion = {
	/** ISO-8601 en UTC: cuándo terminó la llamada a Document AI. */
	procesado_en: string;
	/** `true` cuando la imagen no se reconoció como INE. Ahí no vienen campos. */
	quality_alert: boolean;
	engine: string;
	/** `null` cuando la versión del modelo no se fijó en el .env del back. */
	engine_version: string | null;
	/** Solo presente cuando `quality_alert` es `true`. */
	motivo?: string;
	/**
	 * Lo OBLIGATORIO que el esquema del tipo documental pide y la extracción no trajo, como rutas: `capital_social` (un campo
	 * que faltó), `accionistas` (un grupo obligatorio sin ninguna fila) o `accionistas[2].nombre` (la fila 2 salió sin ese
	 * subcampo). Lista vacía = se revisó y no faltó nada. AUSENTE (`undefined`) = no se pudo leer el esquema, y no se sabe: no
	 * es lo mismo que «no faltó nada».
	 */
	campos_ausentes?: string[];
	/**
	 * NEX-594 (2026-11-30): qué tan bien se leyó cada página. `poco_legibles` trae las páginas cuyas líneas se leyeron con
	 * confianza promedio menor a 80 % (`baja_confianza`) o que casi no tienen texto (`sin_texto`). AUSENTE = un servidor o una
	 * extracción de antes: no se sabe.
	 */
	lectura?: LecturaDelDocumento;
	/**
	 * NEX-677 (2026-12-25): si su formato coincide con los ejemplos de referencia de su tipo documental. AUSENTE = no se comparó (un servidor anterior, o una
	 * extracción que no se guarda con ningún documento).
	 */
	formato?: FormatoLeido;
	/**
	 * NEX-681 (2026-12-26): lo que el archivo dice de sí mismo (cuándo se creó, cuándo se modificó y con qué programa). `null` = no se pudieron leer. AUSENTE = un
	 * servidor anterior.
	 */
	archivo?: MetadatosDeArchivo | null;
};

export type PaginaPocoLegible = {
	pagina: number;
	caracteres: number;
	/** 0-100, o `null` si el modelo no mandó confianzas. */
	confianza_promedio: number | null;
	motivo: 'sin_texto' | 'baja_confianza';
};

export type LecturaDelDocumento = { paginas: number; poco_legibles: PaginaPocoLegible[] };

/**
 * La respuesta completa. Los campos del documento llegan como llaves sueltas en
 * la raíz (`nombre`, `curp`, `clave_elector`…), por eso el index signature: el
 * procesador puede agregar campos sin que haya que tocar este archivo.
 *
 * `domicilio` es un grupo ÚNICO — Document AI lo devuelve como entidad
 * compuesta, y el back conserva esa jerarquía a propósito porque `estado` y
 * `localidad` existen a la vez en la raíz y dentro de domicilio con
 * significados distintos.
 *
 * Lo que se REPITE (2026-10-16): un campo que el esquema declara múltiple llega SIEMPRE como lista, aunque haya salido una
 * sola vez (`CampoExtraido[]`), y un grupo múltiple —accionistas, cargos— como lista de FILAS (`FilaDeGrupo[]`), cada una con
 * sus subcampos juntos. Antes de eso, de varias apariciones solo sobrevivía la última.
 */
/** Una fila de un grupo repetible: sus subcampos, ya extraídos, por nombre. */
export type FilaDeGrupo = Record<string, CampoExtraido>;

export type ResultadoIne = {
	/** Promedio de la confianza de todos los campos. Es lo que la interfaz
	 *  muestra como "Nivel de confianza obtenida" desde el 2026-09-10. */
	confianza_promedio: number | null;
	/** La del PEOR campo. Ya no se muestra, pero sigue llegando: es justo lo
	 *  que el promedio esconde cuando un solo dato salió mal leído. */
	confianza_minima: number | null;
	_metadata: MetadataExtraccion;
	ocr?: CapaOcr;
	domicilio?: Record<string, CampoExtraido>;
	[campo: string]:
		| CampoExtraido
		| CampoExtraido[]
		| FilaDeGrupo
		| FilaDeGrupo[]
		| CapaOcr
		| MetadataExtraccion
		| number
		| null
		| undefined;
};

/** Discrimina un campo hoja de los objetos especiales (`ocr`, `_metadata`…). */
export function esCampoExtraido(valor: unknown): valor is CampoExtraido {
	return (
		typeof valor === 'object' &&
		valor !== null &&
		'value_normalized' in valor &&
		'metodo_confianza' in valor
	);
}

/**
 * Los campos del documento, en orden, ya separados del ruido de la respuesta.
 * Aplana `domicilio` a `domicilio.estado`, etc., que es la misma notación
 * punteada que usa `extractor_field_map.source_path` en el diccionario.
 *
 * Lo repetido lleva su posición (desde 1) entre corchetes, en el orden del documento: `socios_nombre[2]` para el segundo
 * valor de un campo múltiple y `accionistas[1].nombre` para un subcampo de la primera fila de un grupo. Es la misma ruta que
 * usa `_metadata.campos_ausentes`, así que se pueden cruzar. Cada ruta es única, que es lo que piden las pantallas que usan
 * este helper como llave de sus listas.
 */
export function camposDe(resultado: ResultadoIne): Array<[string, CampoExtraido]> {
	const salida: Array<[string, CampoExtraido]> = [];
	for (const [llave, valor] of Object.entries(resultado)) {
		if (
			llave.startsWith('_') ||
			llave === 'ocr' ||
			llave === 'confianza_minima' ||
			llave === 'confianza_promedio'
		)
			continue;
		if (esCampoExtraido(valor)) {
			salida.push([llave, valor]);
		} else if (Array.isArray(valor)) {
			valor.forEach((elemento, i) => {
				const ruta = `${llave}[${i + 1}]`;
				if (esCampoExtraido(elemento)) {
					salida.push([ruta, elemento]);
				} else if (typeof elemento === 'object' && elemento !== null) {
					for (const [sub, campo] of Object.entries(elemento)) {
						if (esCampoExtraido(campo)) salida.push([`${ruta}.${sub}`, campo]);
					}
				}
			});
		} else if (typeof valor === 'object' && valor !== null) {
			for (const [sub, campo] of Object.entries(valor)) {
				if (esCampoExtraido(campo)) salida.push([`${llave}.${sub}`, campo]);
			}
		}
	}
	return salida;
}

/**
 * El texto del aviso «faltaron campos obligatorios»: las primeras rutas y cuántas más hay, o `null` si no faltó nada (o si no se
 * sabe, que es `undefined`). Un grupo ruidoso puede traer decenas de filas incompletas; el aviso las resume en vez de volverse
 * una pared.
 */
export function textoDeAusentes(ausentes: string[] | undefined, maximo = 6): string | null {
	if (!ausentes || ausentes.length === 0) return null;
	const primeras = ausentes.slice(0, maximo).join(', ');
	const resto = ausentes.length - maximo;
	return resto > 0 ? `${primeras} y ${resto} más` : primeras;
}

/** «la página 2», «las páginas 2 y 5», «las páginas 2, 5 y 7». */
function paginasEnTexto(numeros: number[]): string {
	if (numeros.length === 1) return `la página ${numeros[0]}`;
	return `las páginas ${numeros.slice(0, -1).join(', ')} y ${numeros[numeros.length - 1]}`;
}

/**
 * El aviso «Faltan campos obligatorios» completo (NEX-594, 2026-11-30): qué no se encontró y, cuando el servidor lo sabe, si es
 * cosa de la LECTURA o no. El extractor no dice por qué falta un dato; lo que sí se sabe es qué tan bien se leyó cada página:
 *   · ninguna página mal leída: el documento se leyó bien, así que no es la imagen (puede que el dato no venga, o que el
 *     extractor no lo reconociera);
 *   · alguna leída con dificultad o casi sin texto: se dice cuál, porque puede que el dato esté ahí y no se haya podido leer;
 *   · sin `lectura` (un servidor o una extracción de antes): el texto de siempre, sin suponer nada.
 * `null` si no faltó nada.
 */
export function avisoDeAusentes(metadata: MetadataExtraccion | undefined | null): { titulo: string; texto: string } | null {
	const lista = textoDeAusentes(metadata?.campos_ausentes);
	if (!lista) return null;
	const titulo = 'Faltan campos obligatorios';
	const base = `El extractor no encontró: ${lista}.`;
	const lectura = metadata?.lectura;
	if (!lectura || !Array.isArray(lectura.poco_legibles)) return { titulo, texto: base };
	const poco = lectura.poco_legibles;
	if (poco.length === 0) {
		return {
			titulo,
			texto: `${base} El documento se leyó bien: puede que no venga en él o que el extractor no lo haya reconocido; revísalo en el documento.`
		};
	}
	if (lectura.paginas <= 1) {
		const p = poco[0];
		const como =
			p.motivo === 'sin_texto'
				? 'El documento casi no tiene texto legible'
				: `El documento se leyó con dificultad${p.confianza_promedio !== null ? ` (confianza de lectura ${Math.round(p.confianza_promedio)} %)` : ''}`;
		return { titulo, texto: `${base} ${como}: puede que sí venga y no se haya podido leer; conviene una copia más clara.` };
	}
	const baja = poco.filter((p) => p.motivo === 'baja_confianza').map((p) => p.pagina);
	const sinTexto = poco.filter((p) => p.motivo === 'sin_texto').map((p) => p.pagina);
	const partes: string[] = [];
	if (baja.length) partes.push(`${paginasEnTexto(baja)} se ${baja.length === 1 ? 'leyó' : 'leyeron'} con dificultad`);
	if (sinTexto.length) partes.push(`${paginasEnTexto(sinTexto)} casi no ${sinTexto.length === 1 ? 'tiene' : 'tienen'} texto`);
	const frase = partes.join(' y ');
	const esas = poco.length === 1 ? 'esa página' : 'esas páginas';
	return {
		titulo,
		texto: `${base} ${frase[0].toUpperCase()}${frase.slice(1)}: si el dato venía en ${esas}, no se pudo leer; conviene una copia más clara.`
	};
}

/**
 * Etiqueta cualitativa de la confianza, que es lo que Figma muestra en el
 * modal de detalle ("Buena") junto al porcentaje.
 *
 * Los cortes son NUESTROS, no del diccionario: ahí los umbrales viven en
 * `field_definition` por campo y todavía no existen. Cuando existan, esto se
 * reemplaza por lo que diga la configuración activa.
 *
 * Ojo con leer demasiado en la frontera: está medido que dos corridas del mismo
 * documento con la MISMA versión de modelo dan confianzas ligeramente distintas
 * (98.74 vs 97.18 en campos idénticos). Un documento pegado a un corte puede
 * cambiar de etiqueta entre corridas sin que nada haya cambiado de verdad.
 */
export function calidadDe(confianza: number | null): 'Buena' | 'Media' | 'Baja' | null {
	if (confianza === null) return null;
	if (confianza >= 85) return 'Buena';
	if (confianza >= 60) return 'Media';
	return 'Baja';
}
