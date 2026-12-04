/**
 * Conectores (2026-12-04, Moibe: «trabajaremos la sección llamada Conectores. Quiero ahí poder recibir especificaciones openapi para recibir la
 * info de apis de 3eros, algo parecido a la integración que hice en buzzword-agentes-ui»).
 *
 * Un conector es una API de un tercero que quien administra la organización da de alta con su especificación OpenAPI: el servidor la lee
 * (nexus_back, `servicios/conectores.py`), saca las operaciones de LECTURA (GET) con sus parámetros, y aquí se eligen cuáles exponer, se le pone
 * nombre y, si la API la pide, la credencial. Después cada operación se puede PROBAR: el servidor la llama y se ve la respuesta. La credencial
 * entra y no vuelve a salir del servidor: aquí solo se sabe si hay una.
 *
 * Aquí va lo que no depende de la pantalla: los tipos del cable, los textos y el formulario de prueba.
 */

export type DondeViaja = 'path' | 'query' | 'header';
export type TipoDeParametro = 'string' | 'integer' | 'number' | 'boolean';
export type TipoDeAuth = 'none' | 'header' | 'query' | 'basic';

export type Parametro = {
	nombre: string;
	en: DondeViaja;
	requerido: boolean;
	tipo: TipoDeParametro;
	descripcion: string;
	enum: unknown[] | null;
	ejemplo: unknown;
	porDefecto: unknown;
	lista: boolean;
	separador: string | null;
};

export type Operacion = {
	id: string;
	metodo: 'GET';
	ruta: string;
	resumen: string;
	descripcion: string;
	parametros: Parametro[];
};

export type Analisis = {
	titulo: string;
	version: string;
	urlBaseSugerida: string;
	operaciones: Operacion[];
	ignoradas: number;
	/** Solo cuando se analizó desde una URL: el texto descargado, que es lo que se guarda. */
	spec?: string;
};

export type Conector = {
	id: string;
	nombre: string;
	descripcion: string;
	urlBase: string;
	titulo: string;
	operaciones: Operacion[];
	auth: { tipo: TipoDeAuth; nombre: string; configurada: boolean };
	creadoEn: string | null;
	actualizadoEn: string | null;
	ultimaPrueba: { en: string | null; ok: boolean; estatus: number | null } | null;
	/** Solo en el detalle (`GET /api/conectores/<id>`). */
	spec?: string;
};

export type ResultadoDePrueba = {
	ok: boolean;
	estatus: number | null;
	url: string | null;
	ms: number;
	tipoContenido: string | null;
	esJson: boolean;
	cuerpo: string | null;
	recortado: boolean;
	error: string | null;
};

/**
 * Los conectores de la organización, como el lienzo del motor de reglas se los ofrece a sus nodos «Consultar API» por contexto (2026-12-04). Se
 * piden una vez, la primera vez que el lienzo tiene una consulta; `cargar()` vuelve a pedirlos (tras un error, o si se dio de alta uno nuevo).
 */
export const CLAVE_CATALOGO_CONECTORES = 'nexusdoc-conectores';
export type CatalogoDeConectores = {
	readonly estado: 'sin_pedir' | 'cargando' | 'listo' | 'error';
	readonly conectores: readonly Conector[];
	readonly mensaje: string;
	cargar(): void;
};

/** Cómo se llama una operación en un desplegable: su resumen o, sin él, «GET /ruta». */
export const nombreDeOperacion = (op: Pick<Operacion, 'resumen' | 'metodo' | 'ruta'>) => op.resumen?.trim() || `${op.metodo} ${op.ruta}`;

export const MAX_NOMBRE_CONECTOR = 120;
export const MAX_DESCRIPCION_CONECTOR = 500;

export const OPCIONES_AUTH: { valor: TipoDeAuth; etiqueta: string; nombre: string; ejemploNombre: string; secreto: string }[] = [
	{ valor: 'none', etiqueta: 'Sin autenticación', nombre: '', ejemploNombre: '', secreto: '' },
	{ valor: 'header', etiqueta: 'Una cabecera', nombre: 'Nombre de la cabecera', ejemploNombre: 'X-API-Key o Authorization', secreto: 'Valor de la cabecera' },
	{ valor: 'query', etiqueta: 'Un parámetro en la dirección', nombre: 'Nombre del parámetro', ejemploNombre: 'api_key', secreto: 'Valor del parámetro' },
	{ valor: 'basic', etiqueta: 'Usuario y contraseña', nombre: 'Usuario', ejemploNombre: '', secreto: 'Contraseña' }
];

/** Cómo se dice la autenticación de un conector en su tarjeta. */
export function textoDeAuth(auth: Conector['auth']): string {
	switch (auth.tipo) {
		case 'header':
			return `Cabecera ${auth.nombre}`;
		case 'query':
			return `Parámetro ${auth.nombre}`;
		case 'basic':
			return `Usuario ${auth.nombre}`;
		default:
			return 'Sin autenticación';
	}
}

const DONDE: Record<DondeViaja, string> = { path: 'en la ruta', query: 'en la consulta', header: 'en una cabecera' };

/** «obligatorio · en la ruta · número», para la línea de ayuda de un parámetro. */
export function detalleDeParametro(p: Parametro): string {
	const tipo = p.lista ? 'lista separada por comas' : { string: 'texto', integer: 'número entero', number: 'número', boolean: 'sí/no' }[p.tipo];
	return [p.requerido ? 'obligatorio' : 'opcional', DONDE[p.en], tipo].join(' · ');
}

/** Un valor del cable como texto para un campo del formulario (un arreglo, separado por comas). */
export function comoTexto(v: unknown): string {
	if (v === null || v === undefined) return '';
	if (Array.isArray(v)) return v.map(comoTexto).join(', ');
	if (typeof v === 'object') return JSON.stringify(v);
	return String(v);
}

/**
 * Los valores con que arranca el formulario de «Probar» una operación: el ejemplo de la especificación, o su valor por omisión, o vacío. Así la
 * primera prueba casi siempre se puede hacer con un clic.
 */
export function valoresIniciales(op: Operacion): Record<string, string> {
	return Object.fromEntries(op.parametros.map((p) => [p.nombre, comoTexto(p.ejemplo ?? p.porDefecto ?? primeraOpcionObligatoria(p))]));
}

/**
 * Un obligatorio con lista de valores y sin ejemplo arranca en el primero: su lista no ofrece «vacío», así que enseñaría el primero sin haberlo
 * tomado y la prueba diría que falta (pasó en la prueba de navegador del 2026-12-04).
 */
function primeraOpcionObligatoria(p: Parametro): unknown {
	return p.requerido && !p.lista && p.enum?.length ? p.enum[0] : null;
}

/** Los obligatorios que siguen vacíos (para decirlo antes de llamar). */
export function faltantes(op: Operacion, valores: Record<string, string>): string[] {
	return op.parametros.filter((p) => p.requerido && !(valores[p.nombre] ?? '').trim()).map((p) => p.nombre);
}

/** Lo que se manda a probar: solo lo que tiene valor (los opcionales vacíos no viajan). */
export function parametrosParaProbar(op: Operacion, valores: Record<string, string>): Record<string, string> {
	const salida: Record<string, string> = {};
	for (const p of op.parametros) {
		const v = (valores[p.nombre] ?? '').trim();
		if (v) salida[p.nombre] = v;
	}
	return salida;
}

/** El título de una operación en la lista: su resumen o, si no trae, su id. */
export function tituloDeOperacion(op: Operacion): string {
	return op.resumen || op.id;
}

/** Cuántas operaciones, en palabras. */
export function cuantasOperaciones(n: number): string {
	return n === 1 ? '1 operación' : `${n} operaciones`;
}

/** Un nombre de conector sugerido a partir del título de la especificación (recortado al máximo). */
export function nombreSugerido(analisis: Pick<Analisis, 'titulo'>): string {
	return (analisis.titulo || '').replace(/\s+/g, ' ').trim().slice(0, MAX_NOMBRE_CONECTOR);
}
