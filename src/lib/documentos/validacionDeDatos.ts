/**
 * «Validación del dato» de un campo (NEX-675, 2026-12-23): lo que se le revisa a un dato leído de un documento para decir «esto no puede ser»
 * aunque se haya leído con toda la confianza (un RFC con una fecha que no existe, un folio fiscal de puros ceros, un total que no cuadra).
 *
 * Las reglas viven en nexus_back (`servicios/validaciones.py`), que es quien juzga. Aquí está solo lo que el paso 3 del tipo documental necesita
 * para enseñarlas: el catálogo del desplegable y un ESPEJO de cómo el servidor decide, por el NOMBRE del campo, qué regla le toca cuando no se le
 * elige ninguna (`regla_de_campo`, `_papel_en_el_total` y la condición de la cuenta en `plan_de`). Si eso cambia allá, cambia aquí.
 *
 * En el tipo documental viaja como `validacion` en el campo: una regla, `ninguna` para apagarla, o nada (decide el nombre).
 */

/** Las reglas que se le pueden elegir a un campo. `ayuda` es lo que se lee bajo el desplegable. */
export const VALIDACIONES = [
	{
		value: 'rfc',
		label: 'RFC',
		ayuda: 'Pide revisión si no tiene la forma de un RFC o lleva dentro una fecha que no existe («XXX000000XX0»).'
	},
	{
		value: 'curp',
		label: 'CURP',
		ayuda: 'Pide revisión si no tiene la forma de una CURP, o si su fecha de nacimiento o su clave de estado no existen.'
	},
	{
		value: 'curp_digito',
		label: 'CURP con dígito verificador',
		ayuda: 'Lo mismo que «CURP» y, además, que el último dígito corresponda con el resto: así se nota un carácter mal leído. Una CURP inventada casi nunca lo cumple.'
	},
	{
		value: 'folio_fiscal',
		label: 'Folio fiscal (UUID)',
		ayuda: 'Pide revisión si no son 32 caracteres en grupos de 8-4-4-4-12, o si son puros ceros.'
	},
	{
		value: 'clave_elector',
		label: 'Clave de elector',
		ayuda: 'Pide revisión si no tiene la forma de una clave de elector o lleva dentro una fecha que no existe.'
	},
	{
		value: 'fecha',
		label: 'Fecha que exista',
		ayuda: 'Pide revisión si es una fecha que no existe en el calendario («00/00/0000», «31/02/2026») o con un año que no es creíble.'
	}
] as const;

export type ReglaDeValidacion = (typeof VALIDACIONES)[number]['value'];

/** Apaga la validación del campo, también la del total. */
export const SIN_VALIDACION = 'ninguna';
/** Lo que el desplegable enseña cuando el campo no trae `validacion`. No se guarda: es la ausencia del dato. */
export const VALIDACION_AUTOMATICA = 'automatica';
/** Lo que puede traer `validacion` en un campo guardado. */
export const VALORES_DE_VALIDACION: readonly string[] = [...VALIDACIONES.map((v) => v.value), SIN_VALIDACION];

export const AYUDA_SIN_VALIDACION = 'No se le revisa nada: lo que se lea se acepta como venga. Su umbral de confianza sigue contando.';
export const AYUDA_DEL_TOTAL =
	'Es el total del documento: pide revisión si no cuadra con el subtotal, los descuentos y los impuestos que se leyeron (se perdona 1.00 de redondeo).';

export function etiquetaDeValidacion(valor: string): string | undefined {
	return VALIDACIONES.find((v) => v.value === valor)?.label;
}

export function ayudaDeValidacion(valor: string): string | undefined {
	return VALIDACIONES.find((v) => v.value === valor)?.ayuda;
}

/** El nombre de un campo como lo conoce el extractor. Espejo de `esquema.normalizar_nombre` de nexus_back. */
function normalizarNombre(nombre: string): string {
	let plano = nombre.normalize('NFD').replace(/\p{Mn}/gu, '');
	plano = plano.replace(/[ñÑ]/g, 'n').toLowerCase().trim();
	plano = plano.replace(/\s+/g, '_').replace(/[^a-z0-9_-]/g, '');
	plano = plano.replace(/_+/g, '_').replace(/^[_-]+|[_-]+$/g, '');
	if (!plano || !/^[a-z]/.test(plano)) plano = plano ? `campo_${plano}` : 'campo';
	return plano.slice(0, 64);
}

/** Las palabras del nombre de un campo: «Clave de Elector» → {clave, de, elector}. Sin nombre, ninguna. */
function palabras(nombre: string): Set<string> {
	if (!nombre.trim()) return new Set();
	return new Set(normalizarNombre(nombre).split(/[_-]+/).filter(Boolean));
}

const alguna = (p: Set<string>, de: readonly string[]) => de.some((x) => p.has(x));
const todasEn = (p: Set<string>, de: readonly string[]) => [...p].every((x) => de.includes(x));

/** Con una de estas palabras, un campo que menciona el RFC o la CURP no ES el RFC ni la CURP: «Nombre del RFC», «Régimen RFC». */
const NO_ES_EL_DATO = ['nombre', 'razon', 'regimen', 'tipo', 'estatus', 'situacion'];

/**
 * La regla que el servidor le aplica a un campo que no trae `validacion`, por su nombre y su tipo de dato; `null` si no le toca ninguna. Nunca es
 * `curp_digito`: esa se elige. Un grupo no tiene regla (la tienen sus subcampos).
 */
export function validacionPorNombre(nombre: string, tipoDato: string): ReglaDeValidacion | null {
	if (tipoDato === 'grupo') return null;
	const p = palabras(nombre);
	// «Fecha de alta del RFC» es una fecha, no un RFC.
	if (p.has('fecha')) return ['', 'texto', 'fecha'].includes(tipoDato) ? 'fecha' : null;
	if (tipoDato === 'fecha') return 'fecha';
	if (alguna(p, NO_ES_EL_DATO)) return null;
	const candidatas: ReglaDeValidacion[] = [];
	if (p.has('rfc')) candidatas.push('rfc');
	if (p.has('curp')) candidatas.push('curp');
	if (p.has('uuid') || (p.has('folio') && p.has('fiscal'))) candidatas.push('folio_fiscal');
	if (p.has('clave') && p.has('elector')) candidatas.push('clave_elector');
	// «RFC o CURP» puede traer cualquiera de los dos: no se le exige ninguno.
	return candidatas.length === 1 ? candidatas[0] : null;
}

export type PapelEnElTotal = 'total' | 'subtotal' | 'descuento' | 'trasladado' | 'retenido';

const DE_RETENIDO = ['retenido', 'retenidos', 'retenida', 'retenidas', 'retencion', 'retenciones'];
const DE_TRASLADADO = ['trasladado', 'trasladados', 'traslado', 'traslados', 'iva', 'ieps'];
const SOLO_IMPUESTOS = ['impuesto', 'impuestos', 'total', 'totales', 'de', 'los'];
const DEL_TOTAL = ['total', 'importe', 'monto', 'gran', 'general', 'neto', 'a', 'pagar', 'de', 'del', 'la', 'el', 'factura', 'comprobante', 'cfdi', 'documento'];
const TIPOS_DE_MONTO = ['', 'texto', 'numero', 'moneda'];

/** Qué es un campo en la cuenta del total, por su nombre; `null` si no entra. */
export function papelEnElTotal(nombre: string, tipoDato: string): PapelEnElTotal | null {
	if (!TIPOS_DE_MONTO.includes(tipoDato)) return null;
	const p = palabras(nombre);
	if (p.has('subtotal') || (p.has('sub') && p.has('total'))) return 'subtotal';
	if (p.has('descuento') || p.has('descuentos')) return 'descuento';
	if (alguna(p, DE_RETENIDO)) return 'retenido';
	if (alguna(p, DE_TRASLADADO) || ((p.has('impuesto') || p.has('impuestos')) && todasEn(p, SOLO_IMPUESTOS))) return 'trasladado';
	if (p.has('total') && todasEn(p, DEL_TOTAL)) return 'total';
	return null;
}

type CampoDelTipo = { nombre: string; tipoDato: string; cardinalidad?: string; validacion?: string };

/**
 * El campo que el servidor toma por EL total de un tipo documental y comprueba contra sus partes, o `null` si el tipo no permite la cuenta: hace
 * falta UN total, UN subtotal y al menos un campo de impuestos trasladados (sin los impuestos el total casi nunca es el subtotal, y avisaría de
 * más), todos de un solo valor; y que al total no se le haya puesto «Sin validación».
 */
export function campoDelTotal<T extends CampoDelTipo>(campos: T[]): T | null {
	const por: Partial<Record<PapelEnElTotal, T[]>> = {};
	for (const c of campos) {
		if (c.tipoDato === 'grupo' || c.cardinalidad === 'multiple') continue;
		const papel = papelEnElTotal(c.nombre, c.tipoDato);
		if (papel) (por[papel] ??= []).push(c);
	}
	const totales = por.total ?? [];
	if (totales.length !== 1 || (por.subtotal ?? []).length !== 1 || !(por.trasladado ?? []).length) return null;
	return totales[0].validacion === SIN_VALIDACION ? null : totales[0];
}
