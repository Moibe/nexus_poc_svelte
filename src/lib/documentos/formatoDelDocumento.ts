/**
 * ¿El documento tiene la FORMA de su tipo documental? (NEX-677, 2026-12-25). Al leerlo, nexus_back compara su formato con los ejemplos de referencia del tipo
 * («Ejemplo documental» en Configuración) y lo que salió viaja con el documento. Aquí vive cómo se dice, igual en las bandejas, en el expediente, en «Archivos
 * procesados» y en los informes en PDF. No confundir con el formato del ARCHIVO (PDF, JPG…): por eso siempre se dice «de los ejemplos» o «verificado».
 */
export type AspectoDeFormato = 'encabezado' | 'distribucion' | 'rotulos' | 'graficos' | 'diseno';

/** Cómo salió la comparación al leerlo (`_metadata.formato` y `extraccion.formato`). */
export type FormatoLeido = {
	/** `distinto` pide que alguien confirme que sí es de ese tipo; `sin_verificar` no pide nada. */
	estado: 'verificado' | 'distinto' | 'sin_verificar';
	/** Por qué no se comparó, con `sin_verificar`. */
	causa: 'sin_ejemplos' | 'ejemplos_apagados' | 'no_comparable' | 'no_disponible' | null;
	/** De 0 a 100, y la mínima que se pedía ese día: cambiarla después no mueve lo ya leído. */
	coincidencia: number | null;
	umbral: number | null;
	ejemplos: number;
	/** En qué no se parece. */
	distintos: AspectoDeFormato[];
};

/** …y, en un documento guardado (`verificacion.formato`), si alguien ya dijo que sí es. */
export type FormatoDeDocumento = FormatoLeido & {
	/** Nadie ha confirmado que sí es. Al marcar el documento como verificado se queda en `true`: manda el `estado` (ver `formatoPorConfirmar`). */
	pendiente: boolean;
	confirmadoEn: string | null;
	confirmadoPorNombre: string | null;
};

const ASPECTOS: Record<AspectoDeFormato, string> = {
	encabezado: 'el encabezado',
	distribucion: 'la distribución',
	rotulos: 'los rótulos',
	graficos: 'los elementos gráficos',
	diseno: 'el diseño'
};

const CAUSAS: Record<NonNullable<FormatoLeido['causa']>, string> = {
	sin_ejemplos: 'su tipo documental no tiene ejemplos de referencia',
	ejemplos_apagados: 'su tipo documental tiene ejemplos, pero «Ejemplo documental» está apagado',
	no_comparable: 'este archivo no se puede comparar con los ejemplos de su tipo (tiene que ser PDF, JPG o PNG, y no muy pesado)',
	no_disponible: 'no se pudo hacer la comparación en ese momento'
};

const juntar = (partes: string[]): string => (partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}` : (partes[0] ?? ''));

/** La etiqueta, corta: «Formato verificado», «Formato distinto» o «Formato sin verificar». */
export function etiquetaDeFormato(f: Pick<FormatoLeido, 'estado'>): string {
	return f.estado === 'verificado' ? 'Formato verificado' : f.estado === 'distinto' ? 'Formato distinto' : 'Formato sin verificar';
}

/**
 * Lo mismo en frases, para la persona: «Su formato no coincide con los ejemplos de referencia de «INE»: 14 % de coincidencia y el mínimo es 60 %. No se parece en
 * el encabezado, la distribución y los elementos gráficos.»
 */
export function textoDeFormato(f: FormatoLeido, tipo?: string | null): string {
	if (f.estado === 'sin_verificar') return `Su formato no se verificó: ${CAUSAS[f.causa ?? 'no_disponible'] ?? CAUSAS.no_disponible}.`;
	const cuanto = f.coincidencia !== null ? `: ${f.coincidencia} % de coincidencia${f.umbral !== null ? ` y el mínimo es ${f.umbral} %` : ''}` : '';
	const conCuales = `con los ejemplos de referencia ${tipo ? `de «${tipo}»` : 'de su tipo documental'}`;
	if (f.estado === 'verificado') return `Su formato coincide ${conCuales}${cuanto}.`;
	const enQue = juntar(f.distintos.map((a) => ASPECTOS[a]).filter(Boolean));
	return `Su formato no coincide ${conCuales}${cuanto}.${enQue ? ` No se parece en ${enQue}.` : ''}`;
}

/** El renglón «Verificación de formato» de los detalles y los informes: «Verificado · 96 % de coincidencia (mínimo 60 %)», «Sin verificar · su tipo documental…». */
export function renglonDeFormato(f: FormatoLeido): string {
	if (f.estado === 'sin_verificar') return `Sin verificar · ${CAUSAS[f.causa ?? 'no_disponible'] ?? CAUSAS.no_disponible}`;
	const cuanto = f.coincidencia !== null ? ` · ${f.coincidencia} % de coincidencia${f.umbral !== null ? ` (mínimo ${f.umbral} %)` : ''}` : '';
	return `${f.estado === 'verificado' ? 'Verificado' : 'Distinto al de los ejemplos'}${cuanto}`;
}

/** El aviso de un documento cuyo formato no coincide con los ejemplos de su tipo, recién leído en las bandejas; `null` si no es el caso. */
export function avisoDeFormatoLeido(f: FormatoLeido | null | undefined, tipo: string | null | undefined): { titulo: string; texto: string } | null {
	if (f?.estado !== 'distinto') return null;
	return {
		titulo: 'En duda: formato distinto',
		texto: `${textoDeFormato(f, tipo)} Puede ser otro documento que trae los mismos datos: revísalo antes de darlo por bueno.`
	};
}

const ESTADOS: readonly string[] = ['verificado', 'distinto', 'sin_verificar'];
const numero = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Lee el `formato` de una respuesta sin fiarse de su forma: un servidor anterior (o uno que no compara) da `null` y la pantalla no dice nada. */
export function leerFormato(valor: unknown): FormatoLeido | null {
	if (typeof valor !== 'object' || valor === null) return null;
	const v = valor as Record<string, unknown>;
	if (typeof v.estado !== 'string' || !ESTADOS.includes(v.estado)) return null;
	return {
		estado: v.estado as FormatoLeido['estado'],
		causa: typeof v.causa === 'string' && v.causa in CAUSAS ? (v.causa as FormatoLeido['causa']) : null,
		coincidencia: numero(v.coincidencia),
		umbral: numero(v.umbral),
		ejemplos: numero(v.ejemplos) ?? 0,
		distintos: Array.isArray(v.distintos) ? (v.distintos.filter((a) => typeof a === 'string' && a in ASPECTOS) as AspectoDeFormato[]) : []
	};
}
