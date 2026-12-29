/**
 * Conectores (2026-12-04, Moibe: «trabajaremos la sección llamada Conectores. Quiero ahí poder recibir especificaciones openapi para recibir la
 * info de apis de 3eros, algo parecido a la integración que hice en buzzword-agentes-ui»).
 *
 * Un conector es una API de un tercero que quien administra la organización da de alta con su especificación OpenAPI: el servidor la lee
 * (nexus_back, `servicios/conectores.py`), saca las operaciones de LECTURA (GET) con sus parámetros, y aquí se eligen cuáles exponer, se le pone
 * nombre y, si la API la pide, la credencial. Desde NEX-680 (2026-12-24) también lee las operaciones POST, que se exponen solo si quien administra las
 * autoriza como operaciones de CONSULTA: mandan un cuerpo (JSON, formulario o multipart) y, si la operación lo pide, un archivo. Después cada operación se puede PROBAR: el servidor la llama y se ve la respuesta. La credencial
 * entra y no vuelve a salir del servidor: aquí solo se sabe si hay una.
 *
 * «Token Bearer» (NEX-686, 2026-12-28): se pega solo el token y el servidor arma la cabecera «Authorization: Bearer …» al llamar. Lo que venga pegado con
 * él (la palabra «Bearer», espacios, saltos de línea) lo limpia el servidor. Con «Una cabecera» había que escribirla a mano, y olvidarlo daba un 401.
 *
 * OAuth2 con client credentials (NEX-660, 2026-12-16): se dan la dirección del token, el client id, el secret y los permisos, y el servidor pide el
 * token, lo reutiliza y lo renueva solo. El token tampoco pasa por aquí: al probar solo se dice si es nuevo y cuánto le queda.
 *
 * La Búsqueda también puede contestar con lo que trae un conector, pero solo con las operaciones que quien administra le deje usar (NEX-659, 2026-12-16).
 *
 * Aquí va lo que no depende de la pantalla: los tipos del cable, los textos y el formulario de prueba.
 */

export type DondeViaja = 'path' | 'query' | 'header' | 'body';
export type TipoDeParametro = 'string' | 'integer' | 'number' | 'boolean';
export type TipoDeAuth = 'none' | 'bearer' | 'header' | 'query' | 'basic' | 'oauth2';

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
	/** Solo los del cuerpo de una POST (`en: 'body'`): dónde va el dato dentro del cuerpo (vacío: el cuerpo entero es ese dato). */
	llave?: string[];
	/** El dato es un ARCHIVO: tal cual (`binario`) o como texto en base64. Al probar se elige de la computadora; en un proceso es un documento del expediente. */
	archivo?: 'binario' | 'base64';
	/** El dato es un objeto o una lista sin forma declarada: se escribe como JSON. */
	json?: boolean;
};

export type MetodoDeOperacion = 'GET' | 'POST';
/** Con qué forma se manda el cuerpo de una POST; `null`: no lleva cuerpo. */
export type FormaDeCuerpo = 'json' | 'multipart' | 'formulario' | 'archivo';

export type Operacion = {
	id: string;
	metodo: MetodoDeOperacion;
	ruta: string;
	resumen: string;
	descripcion: string;
	parametros: Parametro[];
	/** Solo en las POST. */
	cuerpo?: FormaDeCuerpo | null;
	tipoDeCuerpo?: string | null;
};

/** Una operación que ENVÍA información (POST): se expone solo si quien administra la autoriza como operación de consulta (NEX-680). */
export const esPost = (op: Pick<Operacion, 'metodo'> | null | undefined): boolean => op?.metodo === 'POST';

/**
 * Hasta cuándo sirve la credencial de un conector, si quien administra lo anotó (NEX-679): sirve hasta ese día, incluido. `dias`: los que faltan (0: hoy
 * es el último; negativo: los que lleva vencida). `por_vencer`: faltan 3 días o menos.
 */
export type Vencimiento = { fecha: string; dias: number; estado: 'vigente' | 'por_vencer' | 'vencida' };

/** Un conector cuya credencial está por vencer o ya venció: el aviso que ve quien administra. */
export type AvisoDeCredencial = { id: string; nombre: string } & Vencimiento;

export type Analisis = {
	titulo: string;
	version: string;
	urlBaseSugerida: string;
	operaciones: Operacion[];
	ignoradas: number;
	/** Lo que la especificación declara de su OAuth2 con client credentials, para no escribirlo; null si no lo declara. `urlToken` puede venir vacía. */
	oauth2?: { urlToken: string; permisos: { nombre: string; descripcion: string }[] } | null;
	/** La especificación dice que a la API se entra con un token Bearer, y con nada más. */
	bearer?: boolean;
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
	/** Los id de las operaciones que puede usar la Búsqueda. */
	busqueda?: string[];
	/** `urlToken` y `permisos`, solo en OAuth2; ahí `nombre` viene vacío: el client id se guarda cifrado con el secret y tampoco se enseña. En «Token Bearer»
	 *  también viene vacío: no hay nada que nombrar. */
	auth: { tipo: TipoDeAuth; nombre: string; configurada: boolean; urlToken?: string; permisos?: string; vencimiento?: Vencimiento | null };
	creadoEn: string | null;
	actualizadoEn: string | null;
	ultimaPrueba: { en: string | null; ok: boolean; estatus: number | null } | null;
	/** Solo en el detalle (`GET /api/conectores/<id>`). */
	spec?: string;
};

/** De dónde salió el token con que se llamó (OAuth2) y en cuántos segundos vence, si el servidor lo dijo. `fallo`: no se consiguió y no se llamó a la API. */
export type TokenDePrueba = { estado: 'nuevo' | 'reutilizado' | 'renovado' | 'fallo'; venceEn: number | null };

export type ResultadoDePrueba = {
	ok: boolean;
	/** Con qué método se llamó (las respuestas de antes de NEX-680 no lo traen: GET). */
	metodo?: MetodoDeOperacion;
	/** La llamada no se hizo, o no sirvió, por la credencial: su fecha ya pasó, no se consiguió el token o la API contestó 401 (NEX-679). */
	credencialVencida?: boolean;
	estatus: number | null;
	url: string | null;
	ms: number;
	tipoContenido: string | null;
	esJson: boolean;
	cuerpo: string | null;
	recortado: boolean;
	error: string | null;
	/** Solo en OAuth2. */
	token?: TokenDePrueba;
};

/** Una operación del conector, para elegir si la Búsqueda la puede usar. Sin `datos` no se sabe qué trae: ni la especificación lo dice ni se ha probado. */
export type OperacionEnBusqueda = { id: string; resumen: string; ruta: string; permitida: boolean; datos: { campo: string; tipo: string }[] };
/** `topes`: cuántas llamadas puede hacer una pregunta, y cuántas por minuto toda la organización. */
export type PanelDeBusqueda = { operaciones: OperacionEnBusqueda[]; topes: { porPregunta: number; porMinuto: number } };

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
	{ valor: 'bearer', etiqueta: 'Token Bearer', nombre: '', ejemploNombre: '', secreto: 'Token' },
	{ valor: 'header', etiqueta: 'Una cabecera', nombre: 'Nombre de la cabecera', ejemploNombre: 'X-API-Key', secreto: 'Valor de la cabecera' },
	{ valor: 'query', etiqueta: 'Un parámetro en la dirección', nombre: 'Nombre del parámetro', ejemploNombre: 'api_key', secreto: 'Valor del parámetro' },
	{ valor: 'basic', etiqueta: 'Usuario y contraseña', nombre: 'Usuario', ejemploNombre: '', secreto: 'Contraseña' },
	{ valor: 'oauth2', etiqueta: 'OAuth2 (client credentials)', nombre: 'Client id', ejemploNombre: '', secreto: 'Client secret' }
];

/**
 * El token que hay en lo escrito, sin lo que suele venir pegado con él: espacios, saltos de línea, la palabra «Bearer» y el nombre de la cabecera. Vacío:
 * no hay token. Aquí solo sirve para decir que falta antes de guardar; lo que se manda es lo escrito, y quien lo limpia es nexus_back (`_auth_bearer`).
 */
export const soloElToken = (escrito: string): string => escrito.trim().replace(/^(?:authorization\s*:\s*)?(?:bearer(?:\s+|$))*/i, '');

/** El servidor de una dirección («https://auth.ejemplo.com:8443»), o null si todavía no es una dirección completa. */
export function servidorDe(url: string | undefined): string | null {
	try {
		const u = new URL((url ?? '').trim());
		return u.host ? u.origin : null;
	} catch {
		return null;
	}
}

/** Los permisos (scopes) que hay en lo escrito, separados por espacios. */
export const permisosDe = (texto: string): string[] => [...new Set(texto.split(/\s+/).filter(Boolean))];

/** Cómo se dice la autenticación de un conector en su tarjeta. */
export function textoDeAuth(auth: Conector['auth']): string {
	switch (auth.tipo) {
		case 'bearer':
			return 'Token Bearer';
		case 'header':
			return `Cabecera ${auth.nombre}`;
		case 'query':
			return `Parámetro ${auth.nombre}`;
		case 'basic':
			return `Usuario ${auth.nombre}`;
		case 'oauth2': {
			const servidor = servidorDe(auth.urlToken)?.replace(/^https?:\/\//, '');
			return servidor ? `OAuth2 · ${servidor}` : 'OAuth2';
		}
		default:
			return 'Sin autenticación';
	}
}

/** «45 s», «12 min», «1 h 20 min», «3 días». */
function duracion(segundos: number): string {
	if (segundos < 90) return `${Math.max(0, Math.round(segundos))} s`;
	const minutos = Math.round(segundos / 60);
	if (minutos < 60) return `${minutos} min`;
	const horas = Math.floor(minutos / 60);
	if (horas >= 48) return `${Math.round(horas / 24)} días`;
	return minutos % 60 ? `${horas} h ${minutos % 60} min` : `${horas} h`;
}

/** «Token reutilizado · vence en 58 min», para el resultado de una prueba. */
export function textoDeToken(token: TokenDePrueba): string {
	const que = { nuevo: 'Token nuevo', reutilizado: 'Token reutilizado', renovado: 'Token renovado', fallo: 'Sin token' }[token.estado];
	return token.venceEn === null ? que : `${que} · vence en ${duracion(token.venceEn)}`;
}

const DONDE: Record<DondeViaja, string> = { path: 'en la ruta', query: 'en la consulta', header: 'en una cabecera', body: 'en el cuerpo' };

/** «obligatorio · en la ruta · número», para la línea de ayuda de un parámetro. */
export function detalleDeParametro(p: Parametro): string {
	const tipo = p.archivo
		? 'archivo'
		: p.json
			? 'JSON'
			: p.lista
				? 'lista separada por comas'
				: { string: 'texto', integer: 'número entero', number: 'número', boolean: 'sí/no' }[p.tipo];
	return [p.requerido ? 'obligatorio' : 'opcional', DONDE[p.en] ?? 'en la consulta', tipo].join(' · ');
}

/** El archivo que se eligió para probar una operación que pide uno: así viaja al servidor (`base64`, sin el prefijo `data:`). */
export type ArchivoDePrueba = { nombre: string; tipo: string; base64: string; peso: number };

/** «un cuerpo JSON», «un formulario con archivo»: qué manda una operación POST, para decirlo antes de exponerla. */
export function queManda(op: Operacion): string {
	const conArchivo = op.parametros.some((p) => p.archivo);
	switch (op.cuerpo) {
		case 'json':
			return conArchivo ? 'un cuerpo JSON con el archivo dentro' : 'un cuerpo JSON';
		case 'multipart':
			return conArchivo ? 'un formulario con archivo' : 'un formulario';
		case 'formulario':
			return 'un formulario';
		case 'archivo':
			return 'el archivo';
		default:
			return op.parametros.length ? 'solo sus parámetros, sin cuerpo' : 'la llamada, sin cuerpo';
	}
}

/** Lo más que puede pesar el archivo con que se prueba una operación (lo mismo que acepta nexus_back). */
export const MAX_BYTES_ARCHIVO_DE_PRUEBA = 8 * 1024 * 1024;

/** Lee un archivo de la computadora para probar una operación. Rechaza (con el motivo, listo para enseñar) uno vacío o más pesado que el tope. */
export function leerArchivoDePrueba(f: File): Promise<ArchivoDePrueba> {
	return new Promise((resolver, rechazar) => {
		if (f.size === 0) return rechazar(new Error('El archivo está vacío.'));
		if (f.size > MAX_BYTES_ARCHIVO_DE_PRUEBA) return rechazar(new Error('El archivo pesa más de 8 MB: para probar la operación usa uno más chico.'));
		const lector = new FileReader();
		lector.onerror = () => rechazar(new Error('No se pudo leer el archivo.'));
		lector.onload = () => {
			const texto = typeof lector.result === 'string' ? lector.result : '';
			const base64 = texto.slice(texto.indexOf(',') + 1);
			if (!base64) return rechazar(new Error('No se pudo leer el archivo.'));
			resolver({ nombre: f.name, tipo: f.type || 'application/octet-stream', base64, peso: f.size });
		};
		lector.readAsDataURL(f);
	});
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** «27 de diciembre de 2026», de una fecha `AAAA-MM-DD` (sin pasar por zonas horarias: es un día, no un instante). */
export function fechaLarga(iso: string): string {
	const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
	if (!m) return iso ?? '';
	return `${Number(m[3])} de ${MESES[Number(m[2]) - 1] ?? m[2]} de ${m[1]}`;
}

/** «hoy», «mañana», «en 3 días», «ayer», «hace 4 días». */
export function distanciaEnDias(dias: number): string {
	if (dias === 0) return 'hoy';
	if (dias === 1) return 'mañana';
	if (dias > 1) return `en ${dias} días`;
	return dias === -1 ? 'ayer' : `hace ${-dias} días`;
}

/** «vence hoy», «vence mañana», «vence en 3 días», «venció ayer», «venció hace 4 días». */
export const cuandoVence = (v: Pick<Vencimiento, 'dias'>): string => `${v.dias < 0 ? 'venció' : 'vence'} ${distanciaEnDias(v.dias)}`;

/** «Vence el 27 de diciembre de 2026», «Venció el 20 de diciembre de 2026»: para la tarjeta del conector. */
export function textoDeVencimiento(v: Vencimiento): string {
	return `${v.estado === 'vencida' ? 'Venció' : 'Vence'} el ${fechaLarga(v.fecha)}`;
}

/** Cómo va una fecha de vencimiento que se está escribiendo (todavía sin guardar), contra el día de hoy de quien la escribe. */
export function vencimientoDe(fecha: string, hoy: Date = new Date()): Vencimiento | null {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha.trim());
	if (!m) return null;
	const dia = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
	const dias = Math.round((dia - Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())) / 86_400_000);
	return { fecha: fecha.trim(), dias, estado: dias < 0 ? 'vencida' : dias <= 3 ? 'por_vencer' : 'vigente' };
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
	return Object.fromEntries(op.parametros.map((p) => [p.nombre, p.archivo ? '' : comoTexto(p.ejemplo ?? p.porDefecto ?? primeraOpcionObligatoria(p))]));
}

/**
 * Un obligatorio con lista de valores y sin ejemplo arranca en el primero: su lista no ofrece «vacío», así que enseñaría el primero sin haberlo
 * tomado y la prueba diría que falta (pasó en la prueba de navegador del 2026-12-04).
 */
function primeraOpcionObligatoria(p: Parametro): unknown {
	return p.requerido && !p.lista && p.enum?.length ? p.enum[0] : null;
}

/** Los obligatorios que siguen vacíos (para decirlo antes de llamar). Uno que es un archivo está lleno cuando ya se eligió (`archivos`). */
export function faltantes(op: Operacion, valores: Record<string, string>, archivos: Record<string, ArchivoDePrueba | undefined> = {}): string[] {
	return op.parametros.filter((p) => p.requerido && (p.archivo ? !archivos[p.nombre] : !(valores[p.nombre] ?? '').trim())).map((p) => p.nombre);
}

/** Lo que se manda a probar: solo lo que tiene valor (los opcionales vacíos no viajan). Un archivo viaja como `{nombre, tipo, base64}`. */
export function parametrosParaProbar(
	op: Operacion,
	valores: Record<string, string>,
	archivos: Record<string, ArchivoDePrueba | undefined> = {}
): Record<string, string | { nombre: string; tipo: string; base64: string }> {
	const salida: Record<string, string | { nombre: string; tipo: string; base64: string }> = {};
	for (const p of op.parametros) {
		if (p.archivo) {
			const a = archivos[p.nombre];
			if (a) salida[p.nombre] = { nombre: a.nombre, tipo: a.tipo, base64: a.base64 };
			continue;
		}
		const v = (valores[p.nombre] ?? '').trim();
		if (v) salida[p.nombre] = v;
	}
	return salida;
}

/** «1.2 MB», «340 KB»: el peso de un archivo, para enseñarlo junto a su nombre. */
export function pesoLegible(bytes: number): string {
	return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** El título de una operación en la lista: su resumen o, si no trae, su id. */
export function tituloDeOperacion(op: Operacion): string {
	return op.resumen || op.id;
}

/** Cuántas operaciones, en palabras. */
export function cuantasOperaciones(n: number): string {
	return n === 1 ? '1 operación' : `${n} operaciones`;
}

/** Si la Búsqueda lo puede usar, para su tarjeta: «Puede usar 1 de 2 operaciones» o «No lo usa». */
export function textoDeBusqueda(c: Pick<Conector, 'operaciones' | 'busqueda'>): string {
	const cuantas = c.busqueda?.length ?? 0;
	return cuantas > 0 ? `Puede usar ${cuantas} de ${cuantasOperaciones(c.operaciones.length)}` : 'No lo usa';
}

/** Un nombre de conector sugerido a partir del título de la especificación (recortado al máximo). */
export function nombreSugerido(analisis: Pick<Analisis, 'titulo'>): string {
	return (analisis.titulo || '').replace(/\s+/g, ' ').trim().slice(0, MAX_NOMBRE_CONECTOR);
}
