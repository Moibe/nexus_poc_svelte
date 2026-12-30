/**
 * Borrador del tipo documental que se está capturando en el Módulo de
 * configuración (el wizard de 3 pasos).
 *
 * PROVISIONAL, igual que la bandeja y el pipeline: esto vive en el navegador
 * mientras SQL Server no existe. Su destino es una `config_version` en estado
 * `draft`, y cuando esa tabla exista este módulo pasa a leer y escribir contra
 * la API en vez de contra el almacenamiento del navegador. La forma de aquí se
 * eligió parecida a propósito para que esa mudanza sea de fontanería y no de
 * rediseño.
 */

import { browser } from '$app/environment';
import { borrarConversacionesGuardadas } from '$lib/busqueda/busqueda';
import { VALORES_DE_VALIDACION } from '$lib/documentos/validacionDeDatos';

/**
 * Los seis tipos que ofrece el desplegable en Figma (frame 972:53474) y, desde el 2026-10-16, un séptimo que NO está en el
 * diseño: «Grupo de campos» (`grupo`), pedido para las actas constitutivas, donde un dato no es un valor suelto sino una fila
 * de varios (un accionista = nombre + acciones + monto). Su destino es `field_definition.data_type` del diccionario.
 *
 * OJO con `lista`: implica que el campo tiene un conjunto cerrado de valores
 * permitidos, o sea filas en `catalog_value` (2.3). Hoy nada las captura — eso
 * es trabajo del paso 3 ("Propiedades de campo"), que todavía no existe.
 */
export const TIPOS_DE_DATO = [
	{ value: 'texto', label: 'Texto' },
	{ value: 'numero', label: 'Número' },
	{ value: 'fecha', label: 'Fecha' },
	{ value: 'moneda', label: 'Moneda' },
	{ value: 'booleano', label: 'Booleano' },
	{ value: 'lista', label: 'Lista' },
	{ value: 'grupo', label: 'Grupo de campos' }
] as const;

/**
 * Los tipos que puede tener un campo DENTRO de un grupo: los mismos, menos `grupo` (un solo nivel) y menos `lista` (el asistente
 * no captura valores permitidos por subcampo; el back sí los entendería el día que haga falta).
 */
export const TIPOS_DE_SUBCAMPO = TIPOS_DE_DATO.filter((t) => t.value !== 'grupo' && t.value !== 'lista');
const VALORES_SUBTIPO = TIPOS_DE_SUBCAMPO.map((t) => t.value) as readonly string[];

const VALORES_TIPO = TIPOS_DE_DATO.map((t) => t.value) as readonly string[];

/**
 * Umbral de confianza por campo (paso 3). Debajo de él, el dato extraído
 * debería rutearse a revisión humana en vez de darse por bueno.
 *
 * OJO, y esto está MEDIDO, no supuesto: dos corridas del mismo documento con la
 * MISMA versión de modelo devuelven confianzas ligeramente distintas (98.74 vs
 * 97.18 en campos idénticos). Un campo que quede pegado a su umbral va a rutear
 * a revisión en una corrida y no en la siguiente, sin que nada haya cambiado.
 * Conviene elegir umbrales con margen, no al filo. Ver la nota de la sección 2.7
 * en nexus_back/docs/solicitudes-dba.md.
 */
// 75 agregado el 2026-11-26: es el umbral por omisión (Moibe: «súbelo que su default sea 75»).
export const UMBRALES_CONFIANZA = ['50', '60', '70', '75', '80', '90', '100'].map((v) => ({
	value: v,
	label: `${v}%`
}));

/**
 * Reglas de transformación del paso 3, tal como las lista el desplegable del
 * diseño (frame `option 6`).
 *
 * Estas son reglas de NORMALIZACIÓN, y son distintas del `transform` que se le
 * propuso al DBA en la sección 2.6 —`token_1` / `token_2`, que PARTE un valor
 * compuesto. Son complementarias: una parte el dato, la otra lo limpia. El
 * catálogo de `extractor_field_map.transform` va a tener que contemplar ambas
 * familias.
 *
 * Dos de estas ya existen hardcodeadas en el back para INE: la normalización de
 * fechas a ISO en `_valor_normalizado` y la limpieza de puntuación del domicilio
 * en `_limpiar_ine`. Cuando esto se guarde en base, esas dos dejan de ser código
 * fijo y pasan a ser configuración.
 */
// Desde el 2026-11-26 SE APLICAN: nexus_back (`servicios/transformaciones.py`) las aplica al guardar cada extracción; lo leído se conserva como valor
// crudo. `ayuda` es lo que se lee bajo el desplegable. «Conversión a mayúsculas o minúsculas» era ambigua: `cambiar_caja` (la llave de antes, que ya está
// guardada en tipos) quedó como MAYÚSCULAS y se agregó `minusculas`. «Sin transformación» deja quitar una regla ya elegida.
export const REGLAS_TRANSFORMACION = [
	{ value: 'ninguna', label: 'Sin transformación', ayuda: 'El valor se guarda tal como lo leyó Biblioratum.' },
	{
		value: 'fecha_iso',
		label: 'Normalización de fechas a ISO 8601',
		ayuda: '«15/03/2026» o «15 de marzo de 2026» → «2026-03-15» (el día va antes que el mes). Una fecha que no se entiende se queda como vino.'
	},
	{ value: 'quitar_moneda', label: 'Eliminación de símbolos de moneda', ayuda: '«$ 1,234.50 MXN» → «1234.50».' },
	{ value: 'cambiar_caja', label: 'Conversión a mayúsculas', ayuda: '«Juan Pérez» → «JUAN PÉREZ».' },
	{ value: 'minusculas', label: 'Conversión a minúsculas', ayuda: '«JUAN@CORREO.COM» → «juan@correo.com».' },
	{ value: 'trim_espacios', label: 'Trim de espacios', ayuda: 'Quita los espacios de las orillas y deja uno solo entre palabras.' },
	{
		value: 'valor_canonico',
		label: 'Variantes textuales a valor canónico',
		ayuda: '«masc» o «M.» → «Masculino»: lleva lo leído a uno de los valores de la lista del campo. Si no corresponde a uno solo, se queda como vino.'
	}
] as const;

/*
 * Un campo de TIPO FECHA se guarda como fecha aunque no tenga regla (nexus_back `transformaciones.regla_efectiva`, 2026-11-30; Moibe: «arregla lo
 * de la vigencia de las INE para que sea fecha»). Y si el campo es de vigencia y el documento solo trae el año o un rango de años —la INE dice
 * «2025» o «2024-2034»—, se guarda el 31 de diciembre del último año. Esto es lo que el paso 3 dice bajo «Reglas de transformación», para que
 * «Sin transformación» no prometa algo que ya no pasa en un campo de fecha.
 */

/** Si el nombre del campo habla de hasta cuándo vale el documento. Espejo de `transformaciones.es_de_vigencia` de nexus_back: si cambia, cambia allá. */
export function esDeVigencia(nombre: string): boolean {
	return /vigen|venc|expir|caduc|valid[oa]s?\s+hasta|validez/.test(
		nombre
			.normalize('NFD')
			.replace(/[̀-ͯ]/g, '')
			.toLowerCase()
	);
}

/** Si a un campo le toca la regla de las fechas: es de tipo fecha y no tiene otra regla puesta. */
export function tocaReglaDeFecha(tipoDato: string, regla: string): boolean {
	return tipoDato === 'fecha' && (!regla || regla === 'ninguna' || regla === 'fecha_iso');
}

export const AYUDA_FECHA_SIN_REGLA =
	'Por ser de tipo Fecha, se guarda como fecha aunque no elijas una regla: «15/03/2026» o «15 de marzo de 2026» → «2026-03-15». Lo que no se entiende se queda como vino.';
export const AYUDA_FECHA_DE_VIGENCIA =
	'Como es una vigencia, si el documento solo trae el año («2025») o un rango («2024-2034»), se guarda el 31 de diciembre del último año: «2034-12-31».';

/**
 * Cardinalidad. Junto con `obligatorio` forma exactamente las cuatro
 * combinaciones del `occurrenceType` de Document AI, verificadas contra su
 * discovery document:
 *
 *   obligatorio + único    → REQUIRED_ONCE
 *   obligatorio + múltiple → REQUIRED_MULTIPLE
 *   opcional    + único    → OPTIONAL_ONCE
 *   opcional    + múltiple → OPTIONAL_MULTIPLE
 *
 * O sea que estos dos controles de la UI son, juntos, un solo campo del esquema
 * del procesador. Es la correspondencia más limpia que hay entre el wizard y
 * Document AI.
 */
export const CARDINALIDADES = [
	{
		value: 'unico',
		label: 'Valor único (Single Value)',
		descripcion:
			'El dato aparece una sola vez en el documento. El sistema extraerá únicamente una coincidencia para este campo.'
	},
	{
		value: 'multiple',
		label: 'Múltiples valores (Multi Value)',
		descripcion:
			'El dato aparece varias veces en el documento. El sistema identificará y extraerá todas las coincidencias encontradas para este campo.'
	}
] as const;

const VALORES_UMBRAL = UMBRALES_CONFIANZA.map((u) => u.value) as readonly string[];
const VALORES_REGLA = REGLAS_TRANSFORMACION.map((r) => r.value) as readonly string[];

/**
 * Un campo dentro de un grupo. Mismo molde que un campo suelto pero más corto: sin cardinalidad (dentro de una fila cada
 * subcampo aparece una vez), sin umbral ni regla del paso 3, sin valor de estructura y sin lista de valores.
 */
export type SubcampoBorrador = {
	/** Solo para la llave del #each; no viaja a la base. */
	id: string;
	nombre: string;
	tipoDato: string;
	descripcion: string;
	obligatorio: boolean;
	/** La «Validación del dato» (NEX-675), si alguien se la puso por la API: el asistente no la edita en un subcampo, pero tampoco la tira al guardar. */
	validacion?: string;
};

export type CampoBorrador = {
	/** Solo para la llave del #each; no viaja a la base. */
	id: string;
	nombre: string;
	tipoDato: string;
	/**
	 * Un valor de EJEMPLO que muestra la forma esperada del dato
	 * (`POL-2026-00045871`). Opcional — el frame no lo marca con asterisco.
	 *
	 * Su destino natural en el diccionario es `field_definition.prompt_hint`:
	 * es exactamente el tipo de pista que alimenta el prompt ensamblado. No es
	 * una expresión regular ni una validación, es un ejemplo para el motor.
	 */
	valorEstructura: string;
	descripcion: string;
	obligatorio: boolean;

	// ── Propiedades del paso 3 ──────────────────────────────────────────────
	/** Debajo de este porcentaje, el dato debería ir a revisión humana. */
	umbralConfianza: string;
	/** Regla de normalización a aplicar. Vacío = ninguna. */
	reglaTransformacion: string;
	/**
	 * «Validación del dato» (NEX-675): qué se le revisa a lo leído para decir «esto no puede ser» aunque se haya leído al 100 % (`rfc`, `curp`,
	 * `curp_digito`, `folio_fiscal`, `clave_elector`, `fecha`), o `ninguna` para apagarla. AUSENTE = automática: el servidor decide por el nombre del
	 * campo (`$lib/documentos/validacionDeDatos`). Es opcional a propósito: un tipo que nunca la tocó se sigue guardando idéntico.
	 */
	validacion?: string;
	/** `unico` | `multiple`. Con `obligatorio` arma el occurrenceType. */
	cardinalidad: string;
	/**
	 * Valores permitidos cuando `tipoDato === 'lista'`. Su destino en el
	 * diccionario es `catalog_value` (2.3), una fila por valor.
	 *
	 * NO se borran al cambiar el tipo de dato a otro: quedan guardados aunque la
	 * sección deje de mostrarse. Tirar lo que alguien escribió porque tocó un
	 * desplegable es peor que dejar un dato inerte, y si regresa a "Lista" los
	 * encuentra donde los dejó.
	 */
	valoresLista: string[];
	/** Lo que se está tecleando en "Agregar listado", antes de volverse chip. */
	valorListaEnCaptura: string;
	/**
	 * Los campos de cada fila cuando `tipoDato === 'grupo'`. Con `cardinalidad: 'multiple'` el grupo se repite (una fila por
	 * accionista); con `'unico'` aparece una vez (un domicilio). NO se borran al cambiar el tipo a otro, por lo mismo que
	 * `valoresLista`: tirar lo que alguien escribió por tocar un desplegable es peor que dejar un dato inerte.
	 */
	subcampos: SubcampoBorrador[];
	/**
	 * La cardinalidad la propuso Document AI leyendo un documento de ejemplo («Generar a partir de un documento», 2026-10-29), no
	 * la persona: el paso 3 lo señala para que se revise (un solo ejemplo no prueba que un dato nunca se repita). Se apaga en cuanto
	 * la persona elige otra cardinalidad. Ausente en los campos capturados a mano.
	 */
	cardinalidadSugerida?: boolean;
};


export type BorradorTipoDocumental = {
	nombre: string;
	descripcion: string;
	/**
	 * «Instrucciones para la extracción» (opcionales, 2026-10-30): contexto para que Document AI lea el documento (qué dato tomar
	 * cuando hay varios, de qué país es). Viajan al Custom Extractor como el `documentPrompt` de su esquema. Orientan QUÉ se
	 * extrae; pedirle que reescriba un valor (otro formato, mayúsculas) hace que ese campo desaparezca de la respuesta de Google.
	 */
	instrucciones: string;
	vertical: string;
	/** Los campos YA agregados, los que se listan bajo "Campos agregados". */
	campos: CampoBorrador[];
	/** El formulario de arriba. Vive aparte de la lista a propósito: en Figma
	 *  siempre está en blanco y es el que da de alta, no un elemento más. */
	campoEnCaptura: CampoBorrador;
	/** Si este borrador ya se guardó, el id de su entrada en la biblioteca.
	 *  Sirve para que volver a guardar ACTUALICE en vez de duplicar. */
	idGuardado: string | null;
	/** En qué paso del wizard se quedó (1-3). */
	paso: number;
	/**
	 * El paso más avanzado al que se llegó **por el flujo normal**. Es lo que
	 * habilita la navegación hacia atrás desde el sidebar: un paso solo se
	 * puede picar si ya se visitó una vez.
	 *
	 * Un solo número alcanza porque el wizard es lineal: llegar al 3 implica
	 * haber pasado por el 1 y el 2. Si algún día hubiera ramas, esto tendría
	 * que volverse un conjunto de pasos visitados.
	 */
	pasoMaximo: number;
	/** ISO-8601 de la última vez que se persistió, tal como venía al rehidratar.
	 *  No se actualiza en memoria al guardar — el valor fresco va al payload. */
	actualizadoEn: string | null;
};

// NO usar crypto.randomUUID: esa API solo existe en contexto seguro y el server
// de CSI sirve por HTTP plano, donde ni siquiera está definida. Misma razón que
// en bandeja.svelte.ts. Esto solo tiene que ser único dentro de una lista.
let contadorCampo = 0;
function idCampo(): string {
	contadorCampo += 1;
	return `campo-${Date.now().toString(36)}-${contadorCampo}`;
}

export function campoVacio(): CampoBorrador {
	return {
		id: idCampo(),
		nombre: '',
		tipoDato: '',
		valorEstructura: '',
		descripcion: '',
		// Obligatorio por default. Además de ser lo pedido, es lo que dicen los
		// datos: en el procesador de INE, 15 de los 19 campos activos están
		// marcados "Obligatoria una vez". El caso común es que el dato deba estar.
		//
		// Solo aplica a campos NUEVOS. `leerCampo` sigue leyendo `obligatorio`
		// como venga de localStorage — cambiar el default no debe reescribir la
		// decisión que alguien ya tomó sobre un campo existente.
		obligatorio: true,
		// 75% desde el 2026-11-26 (Moibe: «súbelo que su default sea 75»), cuando «Revisar campos» empezó a usar el umbral de cada campo: el 50% del
		// frame aceptaba casi cualquier lectura sin mandarla a revisión. Los campos ya guardados conservan el suyo.
		umbralConfianza: '75',
		reglaTransformacion: '',
		cardinalidad: 'unico',
		valoresLista: [],
		valorListaEnCaptura: '',
		subcampos: []
	};
}

// Función y no constante: `campoEnCaptura` es un objeto, y una constante
// compartida haría que limpiar el borrador reusara la MISMA referencia que ya
// está en el estado reactivo — mutarla en un lado la mutaría en el otro.
function vacio(): BorradorTipoDocumental {
	return {
		nombre: '',
		descripcion: '',
		instrucciones: '',
		vertical: '',
		campos: [],
		campoEnCaptura: campoVacio(),
		idGuardado: null,
		paso: 1,
		pasoMaximo: 1,
		actualizadoEn: null
	};
}

/**
 * La llave lleva versión en el nombre. Si algún día cambia la forma del
 * borrador, se sube el número y los navegadores con la forma vieja simplemente
 * no encuentran nada — en vez de leer un objeto incompatible y romper el
 * wizard con datos de otra época.
 */
const LLAVE = 'nexusdoc:borrador-tipo-documental:v1';

/**
 * localStorage (no sessionStorage) porque así se pidió, y porque sobrevivir a
 * un refresh accidental es justo lo que salva el trabajo capturado.
 *
 * Si se quiere que el borrador muera al cerrar la pestaña, este es el ÚNICO
 * lugar que hay que tocar: cambiar `localStorage` por `sessionStorage` aquí y
 * en `escribir`/`limpiar`. La API es idéntica.
 */
function almacen(): Storage | null {
	// Durante el render del servidor no hay `window`: SvelteKit ejecuta este
	// módulo en Node antes de mandarlo al navegador, y tocar localStorage ahí
	// truena el render entero.
	if (!browser) return null;
	try {
		return window.localStorage;
	} catch {
		// Puede lanzar, no solo venir vacío: navegación privada en algunos
		// navegadores y las configuraciones que bloquean "datos de sitios"
		// tiran una excepción al ACCEDER a la propiedad, no al usarla.
		return null;
	}
}

/**
 * Las claves de `localStorage` donde esta app guarda, o guardó, datos de configuración de la persona: el borrador del asistente de un tipo
 * documental y las copias de antes de que la biblioteca, las API Keys y los webhooks pasaran al servidor (esas ya no se leen; solo se borran).
 * NO incluye el tema claro u oscuro: es una preferencia del navegador, no un dato de la persona.
 */
const CLAVES_DE_LA_PERSONA = [LLAVE, 'nexusdoc:tipos-documentales:v1', 'nexusdoc:api-keys:v1', 'Biblioratum:webhooks:v1'];

/**
 * Borra del navegador lo que dejó la persona que se va (NEX-564, auditoría de seguridad 2026-10-30): en un equipo compartido, quien entre
 * después no debe encontrar el borrador de configuración de la anterior (ni, NEX-636, sus conversaciones de la búsqueda). Se llama al cerrar sesión. No lanza nunca: un `localStorage` bloqueado
 * no es un motivo para que el cierre de sesión falle.
 */
export function limpiarDatosLocalesDeLaPersona(): void {
	ejemplosEnMemoria.clear(); // los documentos de ejemplo de la persona que se va no se quedan en la pestaña
	ejemplosDelPaso1 = [];
	// NEX-639: lo que la persona que se va dejó esperando para activarse no se activa a nombre de la que entre (el que ya está en curso termina).
	colaDeActivacion.enEspera.splice(0, colaDeActivacion.enEspera.length);
	alTerminarActivacion.clear();
	olvidarProblemasDeActivacion();
	// NEX-636: las conversaciones de la búsqueda guardadas en la pestaña traen datos de los documentos.
	if (browser) {
		let pestana: Storage | null = null;
		try {
			pestana = window.sessionStorage;
		} catch {
			pestana = null;
		}
		borrarConversacionesGuardadas(pestana);
	}
	const store = almacen();
	if (!store) return;
	for (const clave of CLAVES_DE_LA_PERSONA) {
		try {
			store.removeItem(clave);
		} catch {
			/* sin permiso para borrar: no hay nada más que hacer */
		}
	}
}

/**
 * Los documentos de ejemplo con que se generaron los campos de un tipo (2026-11-07, «Generar a partir de VARIOS documentos»), para poder PROBAR la extracción con
 * ellos en cuanto el tipo se active (`ProbarExtraccion`). Viven SOLO en la memoria de esta pestaña, por tipo: no se guardan en el navegador (son documentos
 * reales, y `localStorage` los dejaría ahí para quien use el equipo después), ni en el servidor, ni llegan a Google más que para leerlos. Si se recarga la página
 * se pierden, y la prueba se hace eligiendo los archivos otra vez. Se borran al cerrar sesión y al borrar el tipo.
 */
const ejemplosEnMemoria = new Map<string, File[]>();

/**
 * Los documentos que se dieron en el PASO 1, para «Sugerir descripción» con documentos (2026-11-07): todavía no hay tipo (se crea al salir del paso 1), así que
 * esperan aquí, en la memoria de la pestaña, y el paso 2 los ofrece para generar los campos sin pedirlos otra vez. Al salir del paso 1 pasan a ser los del tipo
 * (`recordarEjemplos`). Se borran con el borrador, al cerrar sesión y al reemplazarlos.
 */
let ejemplosDelPaso1: File[] = [];

/** Fija los documentos del paso 1 (reemplaza los anteriores). */
export function fijarEjemplosDelPaso1(archivos: File[]): void {
	ejemplosDelPaso1 = [...archivos];
}

/** Los documentos del paso 1 (una copia). */
export function ejemplosDelPaso1Actuales(): File[] {
	return [...ejemplosDelPaso1];
}

/** Recuerda los ejemplos de un tipo (reemplaza los anteriores). Sin archivos, los olvida. */
export function recordarEjemplos(idTipo: string, archivos: File[]): void {
	if (archivos.length === 0) ejemplosEnMemoria.delete(idTipo);
	else ejemplosEnMemoria.set(idTipo, [...archivos]);
}

/** Los ejemplos que se recuerdan de un tipo (una copia: quien los use no toca la lista guardada). */
export function ejemplosDeTipo(idTipo: string): File[] {
	return [...(ejemplosEnMemoria.get(idTipo) ?? [])];
}

/** Olvida los ejemplos de un tipo. */
export function olvidarEjemplos(idTipo: string): void {
	ejemplosEnMemoria.delete(idTipo);
}

/** Normaliza un subcampo de un grupo. `null` si no es ni un objeto. */
function leerSubcampo(c: unknown): SubcampoBorrador | null {
	if (typeof c !== 'object' || c === null) return null;
	const d = c as Record<string, unknown>;
	return {
		id: idCampo(),
		nombre: typeof d.nombre === 'string' ? d.nombre : '',
		tipoDato: typeof d.tipoDato === 'string' && VALORES_SUBTIPO.includes(d.tipoDato) ? d.tipoDato : '',
		descripcion: typeof d.descripcion === 'string' ? d.descripcion : '',
		obligatorio: d.obligatorio === true,
		...leerValidacion(d)
	};
}

/** La `validacion` de un campo guardado, solo si es una de las que existen (cualquier otra cosa es como no traerla: decide el nombre). */
function leerValidacion(d: Record<string, unknown>): { validacion?: string } {
	return typeof d.validacion === 'string' && VALORES_DE_VALIDACION.includes(d.validacion) ? { validacion: d.validacion } : {};
}

/** Normaliza un campo venido de localStorage. `null` si no es ni un objeto. */
function leerCampo(c: unknown): CampoBorrador | null {
	if (typeof c !== 'object' || c === null) return null;
	const d = c as Record<string, unknown>;
	return {
		// El id se REGENERA en vez de confiar en el guardado: si dos pestañas
		// escribieron, podrían venir repetidos, y un #each de Svelte con llaves
		// duplicadas rompe el render.
		id: idCampo(),
		nombre: typeof d.nombre === 'string' ? d.nombre : '',
		tipoDato: typeof d.tipoDato === 'string' && VALORES_TIPO.includes(d.tipoDato) ? d.tipoDato : '',
		valorEstructura: typeof d.valorEstructura === 'string' ? d.valorEstructura : '',
		descripcion: typeof d.descripcion === 'string' ? d.descripcion : '',
		obligatorio: d.obligatorio === true,
		umbralConfianza:
			typeof d.umbralConfianza === 'string' && VALORES_UMBRAL.includes(d.umbralConfianza)
				? d.umbralConfianza
				: '75',
		reglaTransformacion:
			typeof d.reglaTransformacion === 'string' && VALORES_REGLA.includes(d.reglaTransformacion)
				? d.reglaTransformacion
				: '',
		cardinalidad: d.cardinalidad === 'multiple' ? 'multiple' : 'unico',
		valoresLista: Array.isArray(d.valoresLista)
			? d.valoresLista.filter((v: unknown): v is string => typeof v === 'string')
			: [],
		valorListaEnCaptura:
			typeof d.valorListaEnCaptura === 'string' ? d.valorListaEnCaptura : '',
		subcampos: Array.isArray(d.subcampos)
			? (d.subcampos.map(leerSubcampo).filter(Boolean) as SubcampoBorrador[])
			: [],
		...leerValidacion(d),
		...(d.cardinalidadSugerida === true ? { cardinalidadSugerida: true } : {})
	};
}

function leer(): BorradorTipoDocumental | null {
	const store = almacen();
	if (!store) return null;
	try {
		const crudo = store.getItem(LLAVE);
		if (!crudo) return null;
		const datos = JSON.parse(crudo);
		// El contenido de localStorage es entrada NO confiable: lo pudo dejar
		// una versión anterior de la app, o alguien desde la consola. Se valida
		// campo por campo en vez de confiar en el JSON.
		if (typeof datos !== 'object' || datos === null) return null;

		const campos = Array.isArray(datos.campos)
			? (datos.campos.map(leerCampo).filter(Boolean) as CampoBorrador[])
			: [];
		const paso =
			Number.isInteger(datos.paso) && datos.paso >= 1 && datos.paso <= 3 ? datos.paso : 1;
		const pasoMaximoLeido =
			Number.isInteger(datos.pasoMaximo) && datos.pasoMaximo >= 1 && datos.pasoMaximo <= 3
				? (datos.pasoMaximo as number)
				: 1;

		return {
			nombre: typeof datos.nombre === 'string' ? datos.nombre : '',
			descripcion: typeof datos.descripcion === 'string' ? datos.descripcion : '',
			instrucciones: typeof datos.instrucciones === 'string' ? datos.instrucciones : '',
			vertical: typeof datos.vertical === 'string' ? datos.vertical : '',
			campoEnCaptura: leerCampo(datos.campoEnCaptura) ?? campoVacio(),
			campos,
			idGuardado: typeof datos.idGuardado === 'string' ? datos.idGuardado : null,
			paso,
			// `pasoMaximo` se DERIVA, no se lee suelto. Dos razones, las dos con
			// consecuencias reales:
			//
			// 1. Un borrador viejo no trae la propiedad y caía en 1. Como el
			//    $effect del módulo de configuración sincroniza el borrador hacia la biblioteca
			//    AL MONTAR —sin que el usuario toque nada— ese 1 se escribía encima
			//    del valor que `leerPasoMaximo` acababa de inferir para el tipo
			//    guardado. La migración se anulaba sola, y peor: dejaba el 1
			//    explícito en disco, así que la inferencia (que solo actúa cuando
			//    la propiedad FALTA) ya nunca volvía a correr.
			//
			// 2. Invariante `pasoMaximo >= paso`. Leerlos por separado permitía
			//    rehidratar pares que ningún escritor produce (paso 3 con máximo 1),
			//    y ahí el sidebar anunciaba "Por configurar" el paso 2 mientras el
			//    usuario estaba parado en el 3.
			//
			// El piso por `campos` es conservador: tener campos prueba que se
			// visitó el paso 2, nada más. No se concede el 3 sin evidencia.
			pasoMaximo: Math.max(pasoMaximoLeido, paso, campos.length > 0 ? 2 : 1),
			actualizadoEn: typeof datos.actualizadoEn === 'string' ? datos.actualizadoEn : null
		};
	} catch {
		return null;
	}
}

export const borradorTipoDocumental = $state<BorradorTipoDocumental>(leer() ?? vacio());

/** ¿Hay algo capturado que valga la pena conservar? */
export function hayBorrador(): boolean {
	return (
		borradorTipoDocumental.nombre.trim() !== '' ||
		borradorTipoDocumental.descripcion.trim() !== '' ||
		borradorTipoDocumental.vertical !== '' ||
		borradorTipoDocumental.campos.length > 0 ||
		!campoIntacto(borradorTipoDocumental.campoEnCaptura)
	);
}

/**
 * ¿Ya hay un campo con ese nombre?
 *
 * La comparación ignora mayúsculas y espacios de los extremos a propósito:
 * `curp`, `CURP` y ` Curp ` son el MISMO campo para cualquiera que lea la
 * pantalla, y dejarlos convivir produce dos `field_definition` que compiten por
 * el mismo dato. Del lado de Document AI el nombre es la llave del `EntityType`,
 * así que duplicarlo tampoco tiene sentido allá.
 *
 * Lo que NO se normaliza es el separador: `fecha nacimiento` y
 * `fecha_nacimiento` se consideran distintos, porque ahí sí hay una decisión de
 * nomenclatura que no nos toca adivinar.
 */
export function nombreCampoDuplicado(nombre: string, campos: CampoBorrador[]): boolean {
	const n = nombre.trim().toLowerCase();
	if (n === '') return false;
	return campos.some((c) => c.nombre.trim().toLowerCase() === n);
}

/** Mueve el formulario a la lista y lo deja en blanco. No hace nada si el campo
 *  no está completo — el botón que lo llama ya viene deshabilitado en ese caso,
 *  esto es el segundo cinturón. */
export function agregarCampoEnCaptura(): boolean {
	const c = borradorTipoDocumental.campoEnCaptura;
	if (!campoCompleto(c)) return false;
	// Segundo cinturón: el botón ya viene deshabilitado, pero `continuar()`
	// también llama a esta función para no perder un campo a medio capturar, y
	// ahí sí podría colarse un duplicado.
	if (nombreCampoDuplicado(c.nombre, borradorTipoDocumental.campos)) return false;
	borradorTipoDocumental.campos.push({ ...$state.snapshot(c), id: idCampo() });
	borradorTipoDocumental.campoEnCaptura = campoVacio();
	return true;
}

/**
 * Un campo tal como lo PROPONE «Generar a partir de un documento» (`POST /api/procesadores/generar-campos`): la forma que arma
 * `campos_desde_esquema` en nexus_back. Sin `id` ni propiedades del paso 3: eso lo pone `agregarCamposPropuestos`.
 */
export type CampoPropuesto = {
	nombre: string;
	tipoDato: string;
	descripcion: string;
	obligatorio: boolean;
	cardinalidad: string;
	valoresLista: string[];
	subcampos: { nombre: string; tipoDato: string; descripcion: string; obligatorio: boolean }[];
	/**
	 * Solo con VARIOS documentos de ejemplo (`unirPropuestas`): el campo no salió en todos, así que se agrega como OPCIONAL: un documento válido que no lo trae
	 * no debe fallar por eso. Sin esto (un solo documento, o el campo salió en todos) nace obligatorio, como siempre.
	 */
	opcionalSugerido?: boolean;
	/** Lo escribió la persona en «Agregar otro campo» (2026-11-11), no lo propuso el documento: su cardinalidad no es «sugerida por el documento». */
	manual?: boolean;
	/**
	 * Un ejemplo INVENTADO con la forma del dato (2026-11-12): lo escribe Biblioratum mirando el recuadro del campo sobre el documento de ejemplo, o la
	 * persona. Es el «Valor de estructura» del paso 2: viaja dentro de la descripción del esquema (`esquema._descripcion_de` en nexus_back).
	 */
	valorEstructura?: string;
};

/**
 * Agrega a «Campos agregados» los campos propuestos que la persona eligió. Cada uno nace como un campo nuevo (`campoVacio`, con los
 * defaults del paso 3) con lo propuesto encima, y queda editable como cualquier otro. Un nombre que ya existe (o que se repite en
 * la misma propuesta) NO se agrega: duplicarlo produciría dos campos que compiten por el mismo dato (`nombreCampoDuplicado`).
 * Un tipo que el paso 2 no conoce cae a texto, y una descripción vacía toma el nombre, para que el campo nazca completo.
 *
 * Nacen OBLIGATORIOS (también sus subcampos), igual que un campo capturado a mano (`campoVacio`), sin importar lo que diga Google:
 * en todas las pruebas del 2026-10-29 propuso todo como opcional, y eso dejaba lo generado con un criterio distinto de lo manual
 * (Moibe, 2026-10-29). La excepción es el que salió en solo ALGUNOS de varios documentos de ejemplo (`opcionalSugerido`, 2026-11-07): ese nace opcional. La cardinalidad sí se toma de la propuesta, marcada como sugerida para revisarla en el paso 3.
 */
export function agregarCamposPropuestos(propuestos: CampoPropuesto[]): { agregados: number; omitidos: string[] } {
	const omitidos: string[] = [];
	let agregados = 0;
	for (const p of propuestos) {
		const nombre = p.nombre.trim();
		if (nombre === '' || nombreCampoDuplicado(nombre, borradorTipoDocumental.campos)) {
			omitidos.push(nombre);
			continue;
		}
		const tipo = VALORES_TIPO.includes(p.tipoDato) ? p.tipoDato : 'texto';
		borradorTipoDocumental.campos.push({
			...campoVacio(),
			nombre,
			tipoDato: tipo,
			descripcion: p.descripcion.trim() || nombre,
			// Un grupo no tiene «valor de estructura» (es un ejemplo de UN valor; lo suyo son los campos de cada fila).
			valorEstructura: tipo === 'grupo' ? '' : (p.valorEstructura ?? '').trim(),
			obligatorio: p.opcionalSugerido !== true,
			cardinalidad: p.cardinalidad === 'multiple' ? 'multiple' : 'unico',
			cardinalidadSugerida: p.manual !== true,
			valoresLista: tipo === 'lista' ? [...p.valoresLista] : [],
			subcampos:
				tipo === 'grupo'
					? p.subcampos.map((s) => ({
							id: idCampo(),
							nombre: s.nombre.trim(),
							tipoDato: VALORES_SUBTIPO.includes(s.tipoDato) ? s.tipoDato : 'texto',
							descripcion: s.descripcion.trim(),
							obligatorio: true
						}))
					: []
		});
		agregados += 1;
	}
	return { agregados, omitidos };
}

export function quitarCampo(id: string) {
	const i = borradorTipoDocumental.campos.findIndex((c) => c.id === id);
	if (i !== -1) borradorTipoDocumental.campos.splice(i, 1);
}

/**
 * Mueve un campo del paso 2 justo antes de otro (o justo después, con `despues`): lo que hace soltarlo al arrastrarlo de su asa
 * (2026-11-10, Moibe: «los campos en el paso 2, pueden ser reordenados con arrastrarlos»). Mismo cálculo que `reordenarTipoDocumental`:
 * el destino se busca DESPUÉS de sacar el arrastrado, así sirve igual hacia arriba que hacia abajo. No guarda nada por su cuenta: el
 * `$effect` del asistente recorre el borrador entero y el nuevo orden viaja al tipo como cualquier otro cambio. El orden es el que ven
 * el paso 3, la Biblioteca y los datos extraídos, y con el que se publican los campos al activar.
 */
export function reordenarCampo(idArrastrado: string, idDestino: string, despues = false): boolean {
	if (idArrastrado === idDestino) return false;
	const campos = borradorTipoDocumental.campos;
	const desde = campos.findIndex((c) => c.id === idArrastrado);
	if (desde === -1 || !campos.some((c) => c.id === idDestino)) return false;
	const [movido] = campos.splice(desde, 1);
	const hacia = campos.findIndex((c) => c.id === idDestino);
	campos.splice(hacia + (despues ? 1 : 0), 0, movido);
	return true;
}

/** Un subcampo está completo cuando tiene nombre y tipo (la descripción es opcional: ayuda al modelo, pero no se exige). */
export function subcampoCompleto(s: SubcampoBorrador): boolean {
	return s.nombre.trim() !== '' && s.tipoDato !== '';
}

/** ¿Ya hay OTRO subcampo con ese nombre en el grupo? (Mismo criterio que `nombreCampoDuplicado`.) */
export function subcampoDuplicado(nombre: string, subcampos: SubcampoBorrador[], exceptoId?: string): boolean {
	const n = nombre.trim().toLowerCase();
	if (n === '') return false;
	return subcampos.some((s) => s.id !== exceptoId && s.nombre.trim().toLowerCase() === n);
}

/** Por qué un grupo todavía no se puede guardar, o `null` si está bien. Es lo que le dice a la persona qué falta. */
export function problemaDelGrupo(c: CampoBorrador): string | null {
	if (c.tipoDato !== 'grupo') return null;
	if (c.subcampos.length === 0) return 'Agrega al menos un campo al grupo.';
	if (!c.subcampos.every(subcampoCompleto)) return 'Completa el nombre y el tipo de cada campo del grupo.';
	if (c.subcampos.some((s) => subcampoDuplicado(s.nombre, c.subcampos, s.id))) {
		return 'Hay campos del grupo con el mismo nombre. Cada uno debe llamarse distinto.';
	}
	return null;
}

/** Un campo está completo cuando tiene sus tres obligatorios y, si es un grupo, sus campos en orden. */
export function campoCompleto(c: CampoBorrador): boolean {
	return c.nombre.trim() !== '' && c.tipoDato !== '' && c.descripcion.trim() !== '' && problemaDelGrupo(c) === null;
}

/** Agrega un subcampo en blanco al grupo (texto y obligatorio por default, como un campo nuevo). */
export function agregarSubcampo(campo: CampoBorrador) {
	campo.subcampos.push({ id: idCampo(), nombre: '', tipoDato: 'texto', descripcion: '', obligatorio: true });
}

export function quitarSubcampo(campo: CampoBorrador, id: string) {
	const i = campo.subcampos.findIndex((s) => s.id === id);
	if (i !== -1) campo.subcampos.splice(i, 1);
}

/**
 * Cambia el tipo de dato de un campo y ajusta lo que depende de él. Un grupo casi siempre se repite (una fila por accionista),
 * así que al elegir «Grupo de campos» la cardinalidad pasa a múltiple y arranca con un subcampo en blanco; al dejarlo, vuelve
 * a único: la cardinalidad de un campo suelto se decide en el paso 3, y un texto «múltiple» heredado de haber probado un grupo
 * sería un dato fantasma. Los subcampos NO se borran (ver `CampoBorrador.subcampos`).
 */
export function alCambiarTipoDato(campo: CampoBorrador, nuevo: string) {
	const antes = campo.tipoDato;
	campo.tipoDato = nuevo;
	if (nuevo === 'grupo' && antes !== 'grupo') {
		campo.cardinalidad = 'multiple';
		if (campo.subcampos.length === 0) agregarSubcampo(campo);
	} else if (antes === 'grupo' && nuevo !== 'grupo') {
		campo.cardinalidad = 'unico';
	}
}

/** Un campo al que no se le ha tocado nada. Se ignoran al guardar.
 *
 *  `valorEstructura` SÍ cuenta aquí aunque sea opcional: si alguien escribió un
 *  ejemplo y nada más, el formulario no está intacto y no se debe tirar sin
 *  avisar. Pero NO cuenta en `campoCompleto`, porque no es obligatorio. */
export function campoIntacto(c: CampoBorrador): boolean {
	return (
		c.nombre.trim() === '' &&
		c.tipoDato === '' &&
		c.valorEstructura.trim() === '' &&
		c.descripcion.trim() === '' &&
		c.subcampos.length === 0
	);
}

export function guardarBorrador() {
	const store = almacen();
	if (!store) return;
	try {
		// Un borrador vacío no es un borrador: se QUITA la llave en vez de dejar
		// un objeto de campos en blanco. Esto hace que el almacenamiento sea una
		// función pura de los datos y no dependa del orden en que corran las
		// cosas — que es justo lo que falló antes: `limpiarBorrador` hacía
		// removeItem, pero el $effect del componente se disparaba después por la
		// mutación y volvía a escribir la llave vacía.
		if (!hayBorrador()) {
			store.removeItem(LLAVE);
			return;
		}
		// El timestamp se arma en el payload y NO se escribe en el estado
		// reactivo: mutar `$state` desde dentro de un `$effect` es la receta de
		// los bucles de actualización, aunque este en particular no se leyera.
		//
		// $state.snapshot porque el objeto está envuelto en un proxy de Svelte y
		// JSON.stringify sobre el proxy no serializa lo que uno espera.
		const payload = {
			...$state.snapshot(borradorTipoDocumental),
			actualizadoEn: new Date().toISOString()
		};
		store.setItem(LLAVE, JSON.stringify(payload));
	} catch {
		// Cuota llena o almacenamiento bloqueado. No se avisa al usuario: el
		// wizard sigue funcionando en memoria, solo pierde la red de seguridad
		// del refresh. Romper la captura por no poder guardar el respaldo sería
		// peor que la falla que se intenta cubrir.
	}
}

export function limpiarBorrador() {
	Object.assign(borradorTipoDocumental, vacio());
	ejemplosDelPaso1 = []; // los documentos del borrador que se descarta no se quedan en la pestaña
	const store = almacen();
	if (!store) return;
	try {
		store.removeItem(LLAVE);
	} catch {
		/* mismo caso que arriba */
	}
}


// ─────────────────────────────────────────────────────────────────────────────
// Biblioteca de tipos documentales guardados
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Un tipo documental ya guardado. Su destino en la base es un `document_type`
 * más su `config_version` con los `field_definition` — o sea que esto que hoy es
 * UN objeto plano se va a partir en tres tablas. Se deja plano a propósito
 * mientras no exista la base: inventar aquí la normalización sin poder probarla
 * contra SQL Server solo agregaría formas que después habría que corregir.
 */
/**
 * Una versión YA REEMPLAZADA de un tipo documental. Se guarda en cuanto
 * `activarTipoDocumental` publica la SIGUIENTE — antes de eso no existe: no
 * hay forma de reconstruir el historial de un tipo que ya se re-publicó
 * ANTES del 2026-09-02, cuando esto se empezó a guardar.
 *
 * `campos` es una FOTO de cómo estaban en el momento de publicarse, no una
 * referencia viva — si no se copiaran, editar el tipo después reescribiría
 * también lo que este historial dice que tenía la versión vieja.
 */
/** Un rectángulo de recorte sobre un documento de ejemplo, en PORCENTAJE del
 *  contenedor (no píxeles) — así sobrevive al zoom y al tamaño real del
 *  archivo subido. Ver `guardarRecorteEjemplo` y `CargarEjemploDocumental.svelte`.
 *
 *  `pagina` (1 en adelante) dice sobre QUÉ página del documento está el rectángulo. Existe desde el 2026-10-16, cuando el
 *  etiquetado aprendió PDF de varias páginas (un acta constitutiva ronda las 20); un recorte guardado antes no la trae y vale
 *  la 1, que era la única que se podía marcar — `paginaDeRecorte` es quien lo resuelve. Es también lo que Document AI pide
 *  de una etiqueta: una caja Y la página donde está. */
export type Recorte = { x: number; y: number; w: number; h: number; pagina?: number };

/** La página de un recorte: la que trae, o la 1 si es de antes de que se guardara (o si trae algo que no es una página). */
export function paginaDeRecorte(r: Pick<Recorte, 'pagina'>): number {
	return Number.isInteger(r.pagina) && (r.pagina as number) >= 1 ? (r.pagina as number) : 1;
}

/**
 * UNA instancia de documento de ejemplo — un tipo documental puede tener
 * VARIAS (2026-09-04, a pedido explícito: "varias instancias... a cada uno
 * hacerle sus recortamientos"), cada una con sus propios recortes por campo.
 * Antes de esto hubo dos diseños más simples, los dos superados: uno por
 * CAMPO (2026-09-02/03) y luego uno SOLO compartido por todo el tipo
 * (2026-09-04, misma mañana) — ver la fila de `pendientes-ux.md` de cada uno.
 *
 * Se sube desde `CargarDocumentoEjemplo.svelte`; cada campo dibuja su
 * recorte sobre la instancia que esté SELECCIONADA en ese momento en
 * Calibración (`ModuloConfiguracion.svelte` guarda cuál con `documentoSeleccionadoId`,
 * un estado de pantalla, no de este módulo). Varias instancias es más fiel
 * además a cómo se etiqueta en Document AI: varios documentos de ejemplo en
 * el Dataset, cada uno con sus propias anotaciones.
 *
 * `dataUrl` es el documento YA RENDERIZADO como raster (PNG del `<canvas>`
 * si era PDF, o el archivo original leído tal cual si ya era imagen) — nunca
 * un blob URL: tiene que sobrevivir un refresh de la página para que
 * recortar un campo nuevo días después no obligue a resubir el archivo.
 */
export type DocumentoEjemploInstancia = {
	id: string;
	nombre: string;
	tipo: string;
	tamanoBytes: number;
	/**
	 * DÓNDE viven los bytes, no los bytes. Desde el 2026-09-24 el archivo se
	 * sube a `POST /api/archivos` y aquí solo queda su ruta relativa en el
	 * almacén; para pintarlo se pide a `GET /api/archivos/<ruta>`.
	 *
	 * Es el arreglo de raíz del problema de cuota: una foto de INE de 2 MB
	 * guardada como base64 ocupaba ~5.3 MB de localStorage (base64 infla 4/3 y
	 * localStorage cuenta UTF-16 a 2 bytes por carácter), así que UN tipo
	 * configurado bastaba para llenarla. Un puntero ocupa ~150 caracteres.
	 */
	rutaRelativa?: string;
	/** El hash del contenido. Es además el nombre del objeto en disco, así que
	 *  sirve para verificar integridad sin pedir el archivo. */
	sha256?: string;
	/** Con qué `Content-Type` pedirlo de vuelta: el almacén NO guarda el MIME
	 *  —en disco los objetos no tienen extensión— así que lo lleva el catálogo. */
	mime?: string;
	/**
	 * La VISTA: el mismo documento rasterizado a PNG, para poder pintarlo en un
	 * `<img>`. Solo existe cuando el original no se puede pintar directo, o sea
	 * cuando es PDF; para una imagen, el original YA es la vista y este campo
	 * no se llena.
	 *
	 * Se guardan los dos a propósito. Antes solo sobrevivía el raster de la
	 * página 1 y el PDF original se perdía para siempre — y el original es justo
	 * lo que Document AI va a querer el día que se etiqueten ejemplos. Guardar
	 * ambos no desperdicia disco cuando coinciden: el almacén direcciona por
	 * contenido, así que dos subidas de los mismos bytes son UN objeto.
	 *
	 * Un PDF viejo migrado trae `rutaVista` SIN `rutaRelativa`: de él solo
	 * sobrevivió la página 1 como imagen. Ver `esPdfSinOriginal`.
	 */
	rutaVista?: string;
	mimeVista?: string;
	/**
	 * Cuántas páginas tiene, si es un PDF y se supo al subirlo (desde el 2026-10-16). Los que se subieron antes no lo traen: el
	 * visor lo descubre al abrir el original (`usarPaginaDeEjemplo`), y mientras tanto la tarjeta simplemente no lo dice.
	 */
	paginas?: number;
	/**
	 * LEGADO. Los bytes en base64, como se guardaban antes del 2026-09-24.
	 *
	 * Nada nuevo lo escribe, y lo que queda se va: al abrir Configuración,
	 * `migrarEjemplos.ts` sube estos bytes al almacén y los cambia por su
	 * puntero (ver `pasarEjemploAlAlmacen`). Mientras eso no pase —el almacén
	 * caído, por ejemplo— el documento se sigue pintando desde aquí:
	 * `fuenteDeDocumento()` resuelve cuál toca, y es el único lugar que debería
	 * preguntárselo.
	 */
	dataUrl?: string;
	/** ISO-8601 de cuándo se guardó este documento. */
	guardadoEn: string;
};

/**
 * De dónde sacar la imagen de un documento de ejemplo: del almacén si ya está
 * allá, o de los bytes viejos si es de antes de la migración. Cadena vacía si
 * no hay ninguno de los dos, para que quien pinte muestre su hueco en vez de
 * pedir una URL inventada.
 */
export function fuenteDeDocumento(doc: DocumentoEjemploInstancia): string {
	// La vista gana cuando existe: es la que se puede pintar. El original puede
	// ser un PDF, que un `<img>` no sabe mostrar.
	const ruta = doc.rutaVista || doc.rutaRelativa;
	if (ruta) {
		const mime = (doc.rutaVista ? doc.mimeVista : doc.mime) || 'application/octet-stream';
		return `/api/archivos/${ruta}?mime=${encodeURIComponent(mime)}`;
	}
	return doc.dataUrl ?? '';
}

/**
 * Un PDF del que solo existe la página 1 como imagen, sin el archivo original.
 *
 * Son los ejemplos subidos ANTES del 2026-09-24: entonces se guardaba solo el
 * raster de la página 1 y el PDF se tiraba. La migración los mueve al almacén
 * como VISTA —`rutaVista` sin `rutaRelativa`— en vez de hacerlos pasar por
 * originales, para que lo que algún día necesite el PDF completo (Document
 * AI, al etiquetar ejemplos) sepa que no está, en vez de recibir una imagen
 * creyendo que es el documento. La pantalla lo marca para que se pueda
 * volver a subir.
 */
export function esPdfSinOriginal(doc: DocumentoEjemploInstancia): boolean {
	// La excepción: cuando pdf.js no podía abrir el PDF (con contraseña, o
	// corrupto), el código viejo guardaba el PDF MISMO en `dataUrl`. Ese sí
	// conserva su original, y la migración lo sube como tal.
	return doc.tipo === 'PDF' && !doc.rutaRelativa && !doc.dataUrl?.startsWith('data:application/pdf');
}

/**
 * Lo que "Guardar" persiste desde `RecortarEjemploCampo.svelte` para UN
 * campo, sobre UNA instancia de documento — ver `TipoDocumentalGuardado.recortesPorDocumento`
 * para cómo se indexan las dos dimensiones (documento × campo).
 *
 * Desde el 2026-09-25 un recorte ES sus 4 coordenadas, nada más. Antes
 * guardaba además `imagenDataUrl`: los píxeles del pedazo exportados como PNG
 * en base64, una copia por cada campo de cada ejemplo, que era lo que más
 * cuota de localStorage gastaba de todo el módulo. Esa copia sobraba — el
 * documento vive en el almacén y las coordenadas ya estaban — así que
 * Calibración ahora dibuja la región sobre el documento mismo
 * (`RecorteDeDocumento.svelte`), y los recortes viejos pierden su copia al
 * abrir Configuración (`quitarImagenesDeRecortes`).
 *
 * Sigue siendo una IMAGEN lo que se muestra, no un texto, a propósito: en
 * este punto nunca corrió ningún OCR sobre el documento, así que mostrar un
 * "texto extraído" sería inventar un resultado que no existe. Y las
 * coordenadas son justo lo que Document AI usa para etiquetar ejemplos:
 * cajas sobre el documento original.
 */
export type EjemploGuardado = {
	recorte: Recorte;
	/** ISO-8601 de cuándo se guardó este ejemplo. */
	guardadoEn: string;
};

export type VersionPublicada = {
	version: number;
	procesadorId: string;
	procesadorVersion: string;
	/** ISO-8601 de cuándo se publicó ESTA versión (no cuándo se reemplazó). */
	publicadoEn: string;
	campos: CampoBorrador[];
};

export type TipoDocumentalGuardado = {
	id: string;
	nombre: string;
	descripcion: string;
	/** Ver `BorradorTipoDocumental.instrucciones`. Vacío en los tipos anteriores al 2026-10-30 y en los que no las llevan. */
	instrucciones: string;
	vertical: string;
	campos: CampoBorrador[];
	/** Hasta qué paso se configuró. Al retomarlo, esos pasos quedan navegables
	 *  sin tener que recorrer el wizard de nuevo. */
	pasoMaximo: number;
	/** ISO-8601 de cuándo se guardó por primera vez. */
	guardadoEn: string;
	/** Precursor de `config_version.status`. `activo` es lo que marca el botón
	 *  "Activar" de la tarjeta (HU038). OJO: aquí NO se valida todavía que los
	 *  campos requeridos tengan mapeo, que es la regla de integridad #3 de la
	 *  sección 2.6 del diccionario — esa validación necesita el back.
	 *
	 *  `archivado` es un estado VIEJO: lo ponía `archivarTipoDocumental()`, que se
	 *  quitó el 2026-11-07 (Moibe: «como ya podemos borrar libremente, en realidad
	 *  Archivar ya no es necesario»). Ningún camino nuevo lo escribe, pero los tipos
	 *  que ya se habían archivado siguen guardados así: no se listan en la Biblioteca,
	 *  no entran al clasificador, no ocupan nombre y un proceso que los use los ve
	 *  marcados como archivados. Nunca hubo pantalla de «Archivados» ni camino de vuelta. */
	estado: 'borrador' | 'activo' | 'archivado';
	/** Cuántas veces se ha PUBLICADO esta configuración a Document AI. 0 = nunca.
	 *  Es el precursor de `config_version.version_no` del diccionario, y por eso
	 *  cuenta activaciones y no ediciones: lo que versiona es lo que se publicó,
	 *  no lo que se tecleó. En el frame de la tarjeta activada se muestra como
	 *  `v0.0.2`; la no activada no lleva versión, que es coherente — no hay
	 *  versión publicada hasta que se publica. */
	version: number;
	/** Id del Custom Extractor de Document AI que "Activar" creó (o adoptó)
	 *  para este tipo. Vacío mientras el tipo siga en borrador. */
	procesadorId: string;
	/** La versión foundation con la que nació el procesador. Se guarda para
	 *  FIJARLA en cada extracción: la default de Google cambia sin aviso y la
	 *  reproducibilidad ya nos mordió una vez. */
	procesadorVersion: string;
	/**
	 * El interruptor «Ejemplo documental» del menú de la tarjeta. Desde el 2026-12-25 (NEX-677) hace algo: encendido, y con al menos un documento de ejemplo, el
	 * FORMATO de cada documento que se lee con este tipo se compara con los ejemplos (lo hace nexus_back). Antes solo se recordaba.
	 */
	ejemploDocumental: boolean;
	/** Cuánto tiene que coincidir ese formato para darlo por bueno, entero de 1 a 100 (NEX-677). Se cambia también con el tipo activo; aplica a lo que se lea después. */
	umbralFormato: number;
	/**
	 * «Admite varios por expediente» (HU 4 de HITL, NEX-621, 2026-12-14): apagado (lo de siempre), un expediente con dos o más documentos de este tipo
	 * tiene un «tipo documental repetido» y los procesos que lo usan no se ejecutan hasta elegir cuál se usa. Encendido, varios no es una duda: el proceso
	 * toma el agregado más recientemente al expediente y la ejecución dice cuál. No es parte de la definición, así que se cambia también con el tipo activo.
	 */
	admiteVarios: boolean;
	/**
	 * «Verificación al cargar» (NEX-678, 2026-12-24): el proceso que corre solo cuando un documento de este tipo termina de extraerse dentro de un expediente;
	 * cómo termine es el veredicto del documento. `null` (lo de siempre): no se verifica al cargar. Como `admiteVarios`, no es parte de la definición: se cambia
	 * también con el tipo activo.
	 */
	verificacionAlCargar: { procesoId: string } | null;
	/** ISO-8601 de cuándo se publicó la versión VIGENTE (`version`, arriba).
	 *  Es lo que pasa a `publicadoEn` en `historialVersiones` el día que esta
	 *  versión se reemplace por una nueva. `null` mientras nunca se ha
	 *  publicado, o si el tipo se guardó antes de que este campo existiera. */
	activadoEn: string | null;
	/* Hasta el 2026-11-06 aquí vivía `calibradoEn`: cuándo TERMINÓ la «calibración de prompts» de la versión vigente. Desde el 2026-09-14 era además
	 * REQUISITO para procesar (el pipeline pedía `estado === 'activo'` y `calibradoEn`), y la tarjeta ofrecía «Calibrar» hasta que existía. Moibe quitó
	 * el paso («ya no se requiere para activarlos»): activar ya basta para extraer. Los tipos guardados antes todavía traen el campo en su JSON; se
	 * ignora al leerlo y desaparece la próxima vez que el tipo se guarda. */
	/** Versiones anteriores a la vigente, más reciente primero. Detrás de
	 *  "Listar versiones anteriores" en la Biblioteca. Vacío para cualquier
	 *  tipo que nunca se haya re-publicado. */
	historialVersiones: VersionPublicada[];
	/**
	 * Foto de la versión vigente tomada por `crearNuevaVersion()` justo ANTES
	 * de empezar a editarla — `activarTipoDocumental` la consume (la mueve a
	 * `historialVersiones`) en cuanto la publicación siguiente tiene éxito, y
	 * la deja en `null`.
	 *
	 * Sin esto no habría cómo archivar bien la versión vieja: para cuando
	 * `activarTipoDocumental` se entera de que Google respondió, `campos` ya
	 * se sobreescribió con lo recién editado en el wizard, y ya no quedaría
	 * registro de qué tenía la versión que se está reemplazando.
	 */
	versionEnEdicion: VersionPublicada | null;
	/** Los documentos de ejemplo de este tipo — VARIOS desde el 2026-09-04
	 *  (antes uno solo, compartido por todos los campos; antes de eso, uno
	 *  por campo). Vacío mientras nadie suba ninguno. Ver
	 *  `DocumentoEjemploInstancia` y `agregarDocumentoEjemplo`. Quitar una
	 *  instancia con `borrarDocumentoEjemplo` también vacía sus propios
	 *  recortes en `recortesPorDocumento` — un recorte sin su documento de
	 *  origen no significa nada — pero deja intactas las demás instancias. */
	documentosEjemplo: DocumentoEjemploInstancia[];
	/**
	 * Ejemplo de extracción guardado por (documento × campo) — dos niveles:
	 * `recortesPorDocumento[idDocumento][nombreCampo]`. El nivel de campo se
	 * indexa por NOMBRE, no por `campo.id` (que se regenera en cada lectura
	 * de la Biblioteca; el nombre es lo único de un campo que sobrevive un
	 * refresh) — mismo criterio que ya regía cuando solo había un documento.
	 * Detrás de "Guardar" en `RecortarEjemploCampo.svelte`. Ver
	 * `EjemploGuardado`: son solo las coordenadas de la región, y Calibración
	 * la muestra dibujándola sobre el documento (`RecorteDeDocumento.svelte`).
	 */
	recortesPorDocumento: Record<string, Record<string, EjemploGuardado>>;
};

/** La coincidencia mínima de formato de fábrica: la misma `UMBRAL_FORMATO` de nexus_back (`servicios/tipos_documentales_comun.py`). */
export const UMBRAL_FORMATO = 60;

/** Donde vivía la biblioteca, en el `localStorage` de cada navegador, hasta el 2026-10-15. Ya no se lee: se borra al cargar. */
const LLAVE_BIBLIOTECA_ANTIGUA = 'nexusdoc:tipos-documentales:v1';

/**
 * Hasta qué paso se configuró un tipo guardado — con MIGRACIÓN para los que se
 * guardaron antes de que existiera `pasoMaximo`.
 *
 * El problema concreto que resuelve: un tipo guardado hace días no trae la
 * propiedad. Leerlo como 1 hacía que, al retomarlo desde la biblioteca, los
 * pasos 2 y 3 NO fueran navegables — aunque el tipo tuviera sus campos y sus
 * propiedades ya definidas. Nada se perdía, pero la app se comportaba peor con
 * datos viejos que con nuevos, y sin explicación visible.
 *
 * La inferencia solo se aplica cuando la propiedad FALTA. Un dato nuevo siempre
 * trae su valor real, así que esto no relaja la regla de "solo se navega a lo
 * ya visitado" — es una migración de una sola vez:
 *
 *   - Existe en la biblioteca → necesariamente salió del paso 1, así que ≥ 2.
 *     Un tipo solo se guarda al pasar de ese paso.
 *   - Tiene campos → el paso 3 tiene algo real que mostrar (el acordeón de esos
 *     campos), así que se concede 3. Estos datos son anteriores a la función; la
 *     alternativa era dejarlos artificialmente cerrados para siempre.
 */
function leerPasoMaximo(d: Record<string, unknown>): number {
	const guardado = d.pasoMaximo;
	if (Number.isInteger(guardado) && (guardado as number) >= 1 && (guardado as number) <= 3) {
		return guardado as number;
	}
	const cuantosCampos = Array.isArray(d.campos) ? d.campos.length : 0;
	return cuantosCampos > 0 ? 3 : 2;
}

/** `n` hexadecimales al azar. `crypto.getRandomValues` SÍ existe en contexto inseguro (el HTTP plano por IP del server de
 *  CSI); `crypto.randomUUID` no, y tronó la app el 2026-08-18: por eso no se usa. Con plan B, por si acaso. */
export function hexAleatorio(n: number): string {
	const bytes = new Uint8Array(Math.ceil(n / 2));
	if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') crypto.getRandomValues(bytes);
	else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
	return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, n);
}

/**
 * El id de un tipo documental: `tipo-` y 32 hexadecimales al azar. Ya NO es `tipo-{hora}-{contador}`: dos navegadores
 * podían inventar el mismo, y desde que el catálogo vive en el servidor tiene que ser único en TODAS las organizaciones
 * (nexus_back lo exige), porque el clasificador es global y nombra cada categoría con el id.
 */
function idTipo(): string {
	return `tipo-${hexAleatorio(32)}`;
}

let contadorDocumentoEjemplo = 0;
function idDocumentoEjemplo(): string {
	contadorDocumentoEjemplo += 1;
	return `doc-ejemplo-${Date.now().toString(36)}-${contadorDocumentoEjemplo}`;
}

/** Igual de defensivo que `leerCampo`: el contenido de localStorage no es de
 *  fiar. Una entrada de historial sin `version` o `procesadorId` legibles no
 *  sirve para nada — se descarta en vez de guardarse a medias. */
function leerVersionPublicada(v: unknown): VersionPublicada | null {
	if (typeof v !== 'object' || v === null) return null;
	const d = v as Record<string, unknown>;
	if (!Number.isInteger(d.version) || (d.version as number) < 0) return null;
	if (typeof d.procesadorId !== 'string' || d.procesadorId === '') return null;
	return {
		version: d.version as number,
		procesadorId: d.procesadorId,
		procesadorVersion: typeof d.procesadorVersion === 'string' ? d.procesadorVersion : '',
		publicadoEn: typeof d.publicadoEn === 'string' ? d.publicadoEn : new Date(0).toISOString(),
		campos: Array.isArray(d.campos) ? (d.campos.map(leerCampo).filter(Boolean) as CampoBorrador[]) : []
	};
}

function esRecorteValido(r: unknown): r is Recorte {
	if (typeof r !== 'object' || r === null) return false;
	const d = r as Record<string, unknown>;
	return (['x', 'y', 'w', 'h'] as const).every(
		(clave) => typeof d[clave] === 'number' && Number.isFinite(d[clave])
	);
}

/** La página de un recorte leído de disco: solo se conserva si es un entero de 1 en adelante (lo demás se lee como «sin página»,
 *  o sea la 1). Un recorte de otra época o de otra pestaña con una página rara no debe perderse por eso. */
function paginaLegible(p: unknown): number | undefined {
	return Number.isInteger(p) && (p as number) >= 1 ? (p as number) : undefined;
}

function esEjemploValido(e: unknown): e is EjemploGuardado {
	if (typeof e !== 'object' || e === null) return false;
	const d = e as Record<string, unknown>;
	if (!esRecorteValido(d.recorte)) return false;
	if (typeof d.guardadoEn !== 'string') return false;
	return true;
}

/**
 * Solo se conservan las entradas con forma válida — un objeto corrupto (o de
 * una versión futura con otro formato) no debe tumbar la lectura de TODO el
 * tipo documental, solo perderse esa entrada suya.
 *
 * Esto también migra en silencio los formatos VIEJOS: el del 2026-09-02 (un
 * `Recorte` suelto, solo `{x,y,w,h}`, sin `guardadoEn`) y el del 2026-09-03
 * (`EjemploGuardado` con un `documento` propio por campo) — ninguno pasa
 * `esEjemploValido` tal como quedó y se descarta; ninguno sobrevivía ya en
 * disco, porque cualquier guardado posterior reescribió el catálogo sin ellos.
 *
 * Y lee SOLO `recorte` y `guardadoEn`: la copia en PNG que traían los recortes
 * de antes del 2026-09-25 (`imagenDataUrl`) se queda afuera de la memoria, así
 * que el siguiente guardado ya no la escribe. Del disco la quita
 * `quitarImagenesDeRecortes` sin esperar a ese guardado.
 */
function leerRecortesDeUnDocumento(d: unknown): Record<string, EjemploGuardado> {
	if (typeof d !== 'object' || d === null) return {};
	const resultado: Record<string, EjemploGuardado> = {};
	for (const [nombreCampo, e] of Object.entries(d as Record<string, unknown>)) {
		if (esEjemploValido(e)) {
			const { x, y, w, h } = e.recorte;
			const pagina = paginaLegible((e.recorte as Record<string, unknown>).pagina);
			resultado[nombreCampo] = { recorte: { x, y, w, h, ...(pagina ? { pagina } : {}) }, guardadoEn: e.guardadoEn };
		}
	}
	return resultado;
}

/**
 * Envuelve `leerRecortesDeUnDocumento` para el nivel de arriba (por id de
 * documento) — migra en silencio, además de los formatos de
 * `leerRecortesDeUnDocumento`, el del 2026-09-04 con un solo nivel
 * (`recortesEjemplo` plano, de cuando solo existía UN documento compartido):
 * ese formato no tiene forma de saber a qué documento pertenecía cada
 * recorte una vez que varias instancias son posibles, así que también se
 * descarta — mismo costo aceptado que las migraciones anteriores.
 */
function leerRecortesPorDocumento(d: unknown): Record<string, Record<string, EjemploGuardado>> {
	if (typeof d !== 'object' || d === null) return {};
	const resultado: Record<string, Record<string, EjemploGuardado>> = {};
	for (const [idDocumento, porCampo] of Object.entries(d as Record<string, unknown>)) {
		resultado[idDocumento] = leerRecortesDeUnDocumento(porCampo);
	}
	return resultado;
}

/** Igual de defensivo que `esEjemploValido`: `dataUrl` vacío no sirve de nada
 *  (no habría de dónde recortar), así que se trata como si no existiera. */
function esDocumentoEjemploValido(d: unknown): d is DocumentoEjemploInstancia {
	if (typeof d !== 'object' || d === null) return false;
	const o = d as Record<string, unknown>;
	return (
		typeof o.id === 'string' &&
		o.id !== '' &&
		typeof o.nombre === 'string' &&
		typeof o.tipo === 'string' &&
		typeof o.tamanoBytes === 'number' &&
		typeof o.guardadoEn === 'string' &&
		// Vale con que tenga UNA fuente: los nuevos traen puntero al almacén, los
		// de antes del 2026-09-24 traen los bytes, y un PDF viejo ya migrado trae
		// solo su vista (ver `esPdfSinOriginal`). Uno sin ninguna no se puede
		// pintar, así que se descarta como siempre se hizo.
		((typeof o.rutaRelativa === 'string' && o.rutaRelativa !== '') ||
			(typeof o.rutaVista === 'string' && o.rutaVista !== '') ||
			(typeof o.dataUrl === 'string' && o.dataUrl !== ''))
	);
}

/**
 * Migra en silencio el formato VIEJO de un solo documento (2026-09-04, antes
 * de esta misma mañana): un objeto suelto en vez de un arreglo, sin `id` —
 * como ya no hay forma de saber si ese documento debería ser el primero de
 * varios o no, y tampoco tiene el `id` que ahora exige `recortesPorDocumento`
 * para asociarle recortes, se descarta igual que las demás migraciones de
 * esta pantalla.
 */
function leerDocumentosEjemplo(d: unknown): DocumentoEjemploInstancia[] {
	if (!Array.isArray(d)) return [];
	return d.filter(esDocumentoEjemploValido).map((doc) => {
		// Un número de páginas ilegible se descarta (se vuelve a descubrir al abrir el PDF) en vez de pintar un «NaN páginas».
		const paginas = paginaLegible(doc.paginas);
		const limpio = { ...doc };
		delete limpio.paginas;
		return paginas ? { ...limpio, paginas } : limpio;
	});
}

/** El proceso de «Verificación al cargar» de un tipo. Lo que no traiga un proceso escrito es que no se verifica. */
function leerVerificacionAlCargar(v: unknown): { procesoId: string } | null {
	const procesoId = (v as { procesoId?: unknown } | null | undefined)?.procesoId;
	return typeof procesoId === 'string' && procesoId !== '' ? { procesoId } : null;
}

/**
 * Un tipo tal como lo guardó el servidor, normalizado. `null` si lo que llegó no es ni un objeto con nombre.
 *
 * Sigue siendo tan defensivo como cuando leía del `localStorage`: los datos los escribió código de otra época (o de otra
 * pestaña), y un campo mal formado no debe tumbar la biblioteca entera.
 */
function leerTipoGuardado(crudo: unknown): TipoDocumentalGuardado | null {
	if (typeof crudo !== 'object' || crudo === null) return null;
	const d = crudo as Record<string, unknown>;
	if (typeof d.nombre !== 'string') return null;
	return {
		id: typeof d.id === 'string' ? d.id : idTipo(),
		nombre: d.nombre,
		descripcion: typeof d.descripcion === 'string' ? d.descripcion : '',
		instrucciones: typeof d.instrucciones === 'string' ? d.instrucciones : '',
		vertical: typeof d.vertical === 'string' ? d.vertical : '',
		campos: Array.isArray(d.campos) ? (d.campos.map(leerCampo).filter(Boolean) as CampoBorrador[]) : [],
		pasoMaximo: leerPasoMaximo(d),
		guardadoEn: typeof d.guardadoEn === 'string' ? d.guardadoEn : new Date().toISOString(),
		// Se acepta 'activo' o 'archivado' solo si están escritos tal cual. Cualquier otra cosa cae en 'borrador', que es el
		// estado seguro: un modelo mal leído no debe amanecer activo en producción (ni oculto por error como archivado).
		estado: d.estado === 'activo' ? ('activo' as const) : d.estado === 'archivado' ? ('archivado' as const) : ('borrador' as const),
		version: Number.isInteger(d.version) && (d.version as number) >= 0 ? (d.version as number) : d.estado === 'activo' ? 1 : 0,
		procesadorId: typeof d.procesadorId === 'string' ? d.procesadorId : '',
		procesadorVersion: typeof d.procesadorVersion === 'string' ? d.procesadorVersion : '',
		ejemploDocumental: d.ejemploDocumental === true,
		umbralFormato: Number.isInteger(d.umbralFormato) && (d.umbralFormato as number) >= 1 && (d.umbralFormato as number) <= 100 ? (d.umbralFormato as number) : UMBRAL_FORMATO,
		admiteVarios: d.admiteVarios === true,
		verificacionAlCargar: leerVerificacionAlCargar(d.verificacionAlCargar),
		activadoEn: typeof d.activadoEn === 'string' ? d.activadoEn : null,
		historialVersiones: Array.isArray(d.historialVersiones)
			? (d.historialVersiones.map(leerVersionPublicada).filter(Boolean) as VersionPublicada[])
			: [],
		versionEnEdicion: leerVersionPublicada(d.versionEnEdicion),
		documentosEjemplo: leerDocumentosEjemplo(d.documentosEjemplo),
		recortesPorDocumento: leerRecortesPorDocumento(d.recortesPorDocumento)
	};
}

/** La biblioteca de la organización. Nace VACÍA: se llena al leerla del servidor (`cargarBiblioteca`). */
export const tiposDocumentales = $state<TipoDocumentalGuardado[]>([]);

// ─────────────────────────────────────────────────────────────────────────────
// Persistencia: el catálogo vive en el SERVIDOR, por organización (2026-10-15)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Hasta el 2026-10-15 la biblioteca vivía en el `localStorage` de CADA navegador: dos personas de la misma organización no se
 * veían, cada máquina inventaba sus ids (el mismo «INE» creaba un extractor en Google por computadora) y el clasificador,
 * que es uno solo, se sincronizaba con la lista del navegador que lo tocara último. Ahora el catálogo vive en nexus_back
 * (`/tipos-documentales`, por organización) y esta pantalla lo lee y lo escribe a través del BFF. Lo que había en cada
 * navegador NO se migró: se empezó de cero (decisión del 2026-10-15) y esa llave vieja se borra al cargar.
 *
 * ## Cómo se guarda sin cambiar a los quince que llaman a `guardarBiblioteca()`
 *
 * Quien cambia un tipo lo cambia EN MEMORIA, como siempre, y llama a `guardarBiblioteca()`. Esa función ya no escribe: anota
 * que hay algo por enviar, y unos instantes después (`ESPERA_GUARDADO_MS`, para no mandar una petición por cada tecla) una
 * pasada compara cada tipo con la última copia que el servidor confirmó y manda SOLO lo que cambió, con la revisión sobre la
 * que se editó:
 *
 *   · nuevo → `PUT` con revisión 0;  cambiado → `PUT` con la revisión vigente;  quitado → `DELETE`;  reordenado → `PUT /orden`.
 *
 * Es OPTIMISTA: `guardarBiblioteca()` devuelve `true` sin esperar. Si el servidor no pudo, se avisa (`estadoBiblioteca`) y se
 * reintenta solo unas veces. Lo que sí hay que esperar —porque el servidor arma el clasificador con LO QUE TIENE GUARDADO—
 * es antes de sincronizarlo: `vaciarGuardado()`.
 *
 * ## Dos personas editando lo mismo
 *
 * Cada tipo trae una revisión. Si otra persona lo guardó antes, el servidor responde 409: aquí se carga SU versión (no se
 * pisa nada) y se avisa. Si la otra persona lo borró, se quita de esta pantalla y se avisa.
 */
export const estadoBiblioteca = $state<{
	/** Ya se leyó el catálogo del servidor. Antes de eso la biblioteca está vacía sin que eso signifique nada. */
	cargada: boolean;
	cargando: boolean;
	/** Por qué no se pudo cargar; vacío si no hubo problema. */
	errorCarga: string;
	/** Lo último que se intentó guardar no quedó (o quedó distinto de lo que se veía): hay un aviso que leer. */
	falloAlGuardar: boolean;
	avisoTitulo: string;
	avisoMensaje: string;
}>({ cargada: false, cargando: false, errorCarga: '', falloAlGuardar: false, avisoTitulo: '', avisoMensaje: '' });

/** La baja la pantalla cuando ya avisó, para que el mismo fallo no reabra el diálogo en bucle. El siguiente lo vuelve a levantar. */
export function reconocerFallaDeGuardado() {
	estadoBiblioteca.falloAlGuardar = false;
}

function avisar(titulo: string, mensaje: string) {
	estadoBiblioteca.avisoTitulo = titulo;
	estadoBiblioteca.avisoMensaje = mensaje;
	estadoBiblioteca.falloAlGuardar = true;
}

/** Lo que el servidor confirmó de cada tipo: cómo quedó (serializado) y su revisión. */
const sincronizados = new Map<string, { json: string; revision: number }>();
/** El orden de la biblioteca como lo tiene el servidor. */
let ordenSincronizado: string[] = [];
/** Lo que el servidor rechazó por inválido (400): no se vuelve a mandar igual, solo cuando cambie. */
const rechazados = new Map<string, string>();
/** Se sube al cambiar de persona: lo que estaba en vuelo de la anterior se descarta al volver. */
let generacion = 0;
let temporizador: ReturnType<typeof setTimeout> | null = null;
let cola: Promise<void> = Promise.resolve();
let reintentos = 0;
/** Cuántas veces ha cambiado `sincronizados` por algo que se hizo aquí. Una lista pedida antes de que suba ya es vieja (ver `cargarBiblioteca`). */
let confirmados = 0;

const ESPERA_GUARDADO_MS = 300;
const REINTENTO_MS = 8000;
const MAX_REINTENTOS = 5;
/** Cuántas veces se vuelve a pedir la lista si, mientras venía, cambió algo aquí. */
const MAX_RELECTURAS = 3;

function serializar(tipo: TipoDocumentalGuardado): string {
	return JSON.stringify($state.snapshot(tipo));
}

type RespuestaServidor = { ok: boolean; status: number; cuerpo: Record<string, unknown> | null };

/**
 * Cuánto espera esta pantalla una respuesta: un poco más que nuestro servidor a nexus_back (`TIMEOUT_MS`, 130 s), que en ese caso contesta un error.
 * Pasado esto la respuesta ya no viene: se cortó la red (la VPN, el equipo que se durmió). El navegador no pone límite, y sin este la pantalla se
 * quedaba en «Preparando el extractor» hasta recargarla, con los demás tipos esperando detrás (NEX-693).
 */
const ESPERA_RESPUESTA_MS = 140_000;

/** `fetch` que se rinde a los `ESPERA_RESPUESTA_MS`, contando también la lectura del cuerpo (que `leer` termina). Levanta, como `fetch`. */
async function pedir<T>(ruta: string, opciones: RequestInit, leer: (r: Response) => Promise<T>): Promise<T> {
	const corte = new AbortController();
	const reloj = setTimeout(() => corte.abort(), ESPERA_RESPUESTA_MS);
	try {
		return await leer(await fetch(ruta, { ...opciones, signal: corte.signal }));
	} finally {
		clearTimeout(reloj);
	}
}

async function llamar(metodo: string, ruta: string, cuerpo?: unknown): Promise<RespuestaServidor> {
	try {
		const opciones: RequestInit = {
			method: metodo,
			headers: cuerpo !== undefined ? { 'Content-Type': 'application/json' } : undefined,
			body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined
		};
		const [r, datos] = await pedir(ruta, opciones, async (r): Promise<[Response, unknown]> => [r, await r.json().catch(() => null)]);
		return { ok: r.ok, status: r.status, cuerpo: typeof datos === 'object' && datos !== null ? (datos as Record<string, unknown>) : null };
	} catch {
		return { ok: false, status: 0, cuerpo: null };
	}
}

function textoDe(r: RespuestaServidor, defecto: string): string {
	return typeof r.cuerpo?.mensaje === 'string' ? r.cuerpo.mensaje : defecto;
}

/** ¿Hay algo en pantalla que el servidor todavía no tenga? */
function hayPendientes(): boolean {
	for (const t of tiposDocumentales) {
		const json = serializar(t);
		if (sincronizados.get(t.id)?.json !== json && rechazados.get(t.id) !== json) return true;
	}
	for (const id of sincronizados.keys()) if (!tiposDocumentales.some((t) => t.id === id)) return true;
	return false;
}

/**
 * El asistente edita un BORRADOR aparte (`borradorTipoDocumental`) que viaja a la biblioteca con cada tecla. Si lo que se adopta
 * del servidor es el tipo que ese borrador tiene abierto, el borrador se pone igual: de lo contrario seguiría mostrando lo que
 * la persona tecleó, en el campo, junto a una biblioteca que ya dice otra cosa, y la siguiente tecla pisaría lo de la otra
 * persona sin que se hubiera enterado. Si el tipo ya no existe, el borrador se desliga (no se «resucita» con otro id).
 */
function alinearBorradorCon(id: string) {
	if (borradorTipoDocumental.idGuardado !== id) return;
	const tipo = tiposDocumentales.find((t) => t.id === id);
	if (!tipo) {
		borradorTipoDocumental.idGuardado = null;
		return;
	}
	Object.assign(borradorTipoDocumental, {
		nombre: tipo.nombre,
		descripcion: tipo.descripcion,
		instrucciones: tipo.instrucciones,
		vertical: tipo.vertical,
		campos: $state.snapshot(tipo.campos) as CampoBorrador[],
		// Sin esto el efecto del asistente, que sincroniza el borrador hacia la biblioteca en cuanto cambia, escribiría el
		// `pasoMaximo` viejo del borrador encima del del tipo (el mismo tropiezo que ya describe `leer` más arriba).
		pasoMaximo: tipo.pasoMaximo
	});
}

/** Vuelve a leer UN tipo del servidor y lo pone en pantalla en lugar del local (o lo quita si ya no existe). */
async function adoptarDelServidor(id: string): Promise<boolean> {
	const r = await llamar('GET', '/api/tipos-documentales');
	if (!r.ok || !Array.isArray(r.cuerpo?.tipos)) return false;
	const entrada = (r.cuerpo.tipos as { id: string; revision: number; datos: unknown }[]).find((e) => e.id === id);
	const i = tiposDocumentales.findIndex((t) => t.id === id);
	if (!entrada) {
		if (i !== -1) tiposDocumentales.splice(i, 1);
		sincronizados.delete(id);
		ordenSincronizado = ordenSincronizado.filter((x) => x !== id);
		alinearBorradorCon(id);
		return true;
	}
	const nuevo = leerTipoGuardado(entrada.datos);
	if (!nuevo) return false;
	if (i === -1) tiposDocumentales.push(nuevo);
	else tiposDocumentales.splice(i, 1, nuevo);
	const puesto = tiposDocumentales.find((t) => t.id === id);
	if (puesto) sincronizados.set(id, { json: serializar(puesto), revision: entrada.revision });
	alinearBorradorCon(id);
	return true;
}

/**
 * El servidor contestó que ese nombre ya es de otro tipo de la organización (409 `ya_existe`, 2026-11-04). Esta pantalla no deja
 * llevar un nombre repetido a la biblioteca (`guardarTipoDocumental`), así que solo pasa cuando OTRA persona dio de alta ese nombre
 * después de que aquí se leyó la biblioteca. Se traen de una vez los tipos que esta pantalla no conocía —así el aviso del paso 1 del
 * asistente ya lo ve— y:
 *   · si el tipo ya estaba en el servidor, vuelve al nombre que tenía guardado (lo demás que se haya cambiado sigue su camino);
 *   · si era nuevo, sale de la biblioteca y el asistente regresa a su paso 1 —con todo lo capturado—, donde se ve por qué.
 */
async function atenderNombreRepetido(id: string, previo: { json: string; revision: number } | undefined): Promise<void> {
	const r = await llamar('GET', '/api/tipos-documentales');
	if (r.ok && Array.isArray(r.cuerpo?.tipos)) {
		for (const e of r.cuerpo.tipos as { id: string; revision: number; datos: unknown }[]) {
			// Lo que ya se conoce —o se quitó aquí y su borrado sigue en camino— no se toca.
			if (sincronizados.has(e.id) || tiposDocumentales.some((t) => t.id === e.id)) continue;
			const nuevo = leerTipoGuardado(e.datos);
			if (!nuevo) continue;
			tiposDocumentales.push(nuevo);
			const puesto = tiposDocumentales.find((t) => t.id === e.id);
			if (puesto) sincronizados.set(e.id, { json: serializar(puesto), revision: e.revision });
			ordenSincronizado.push(e.id);
		}
	}
	const i = tiposDocumentales.findIndex((t) => t.id === id);
	if (i === -1) return;
	if (previo) {
		const guardado = (JSON.parse(previo.json) as { nombre?: unknown }).nombre;
		if (typeof guardado === 'string') tiposDocumentales[i].nombre = guardado;
		return;
	}
	tiposDocumentales.splice(i, 1);
	if (borradorTipoDocumental.idGuardado === id) {
		borradorTipoDocumental.idGuardado = null;
		borradorTipoDocumental.paso = 1;
	}
}

/** Una pasada: manda al servidor lo que cambió desde la última confirmada. Nunca levanta; los fallos van a `estadoBiblioteca`. */
async function ejecutarPasada(): Promise<void> {
	if (!browser || !estadoBiblioteca.cargada) return;
	const esta = generacion;
	let hayFallo = false;
	let reintentable = false;
	const falla = (r: RespuestaServidor) => {
		hayFallo = true;
		if (r.status === 0 || r.status >= 500) reintentable = true;
	};

	// 1. Lo que se quitó de la biblioteca.
	for (const id of [...sincronizados.keys()]) {
		if (tiposDocumentales.some((t) => t.id === id)) continue;
		const r = await llamar('DELETE', `/api/tipos-documentales/${encodeURIComponent(id)}`);
		if (esta !== generacion) return;
		if (r.ok || r.status === 404) {
			sincronizados.delete(id);
			confirmados += 1;
			ordenSincronizado = ordenSincronizado.filter((x) => x !== id);
			continue;
		}
		falla(r);
		avisar('No se pudo borrar', textoDe(r, 'No se pudo borrar el tipo documental en el servidor. Se reintentará solo.'));
	}

	// 2. Lo nuevo y lo que cambió.
	for (const tipo of [...tiposDocumentales]) {
		const id = tipo.id;
		const previo = sincronizados.get(id);
		const json = serializar(tipo);
		if (previo?.json === json || rechazados.get(id) === json) continue;
		const nombre = tipo.nombre;

		const r = await llamar('PUT', `/api/tipos-documentales/${encodeURIComponent(id)}`, {
			revision: previo?.revision ?? 0,
			datos: JSON.parse(json)
		});
		if (esta !== generacion) return;

		if (r.ok && typeof r.cuerpo?.revision === 'number') {
			sincronizados.set(id, { json, revision: r.cuerpo.revision });
			confirmados += 1;
			rechazados.delete(id);
			if (!previo) ordenSincronizado.push(id);
			continue;
		}
		falla(r);
		if (r.status === 409 && r.cuerpo?.codigo === 'ya_existe') {
			// Otro tipo de la organización ya se llama así (no es un choque de revisiones: no hay versión de nadie que cargar).
			await atenderNombreRepetido(id, previo);
			if (esta !== generacion) return;
			avisar(
				'Ya hay un tipo documental con ese nombre',
				`Otra persona de tu organización acaba de dar de alta un tipo documental llamado «${nombre.trim()}». Ponle a este un nombre distinto.`
			);
			// Lo demás que se haya cambiado (ya con el nombre de antes, si el tipo existía) se vuelve a mandar en la siguiente pasada.
			hayFallo = false;
		} else if (r.status === 409 && r.cuerpo?.codigo === 'tipo_activo') {
			// NEX-640 «BS-15» (2026-12-08): el servidor no deja cambiar la definición de un tipo ACTIVO. Esta pantalla no ofrece editarlo (se desactiva o se
			// crea versión nueva), así que solo llega aquí un cambio que no debía, como un borrador viejo del asistente que apunta a un tipo que ya se
			// activó. (Si otra persona lo activó mientras tanto, la revisión ya no coincide y el servidor contesta antes `conflicto`, la rama de abajo.)
			// Se carga lo que tiene el servidor, para no dejar en pantalla una definición que nadie va a usar, y se dice por qué.
			if (await adoptarDelServidor(id)) {
				if (esta !== generacion) return;
				hayFallo = false;
			}
			avisar(`«${nombre}» está activo`, textoDe(r, 'Un tipo documental activo no se puede editar: desactívalo o crea una versión nueva.'));
		} else if (r.status === 409 && previo) {
			// Otra persona lo guardó antes: se carga SU versión y lo que se había cambiado aquí se pierde (se avisa).
			if (await adoptarDelServidor(id)) {
				if (esta !== generacion) return;
				avisar(
					`Otra persona cambió «${nombre}»`,
					'Alguien de tu organización guardó este tipo documental antes que tú. Se cargó su versión: revisa lo que hay y, si hace falta, repite tu cambio.'
				);
				hayFallo = false;
			}
		} else if (r.status === 404 && previo) {
			if (await adoptarDelServidor(id)) {
				if (esta !== generacion) return;
				avisar(`Otra persona borró «${nombre}»`, 'Alguien de tu organización quitó este tipo documental mientras lo editabas, así que ya no está.');
				hayFallo = false;
			}
		} else if (r.status === 400) {
			rechazados.set(id, json);
			avisar('No se pudo guardar', textoDe(r, 'El servidor no aceptó este tipo documental.'));
		} else if (r.status === 401 || r.status === 403) {
			avisar('No se pudo guardar', textoDe(r, 'Tu sesión no permite guardar tipos documentales. Vuelve a iniciar sesión.'));
		} else {
			avisar('No se pudo guardar', textoDe(r, 'No se pudo contactar al servidor. Lo último que hiciste se reintentará solo; si no, avisa al equipo técnico.'));
		}
	}

	// 3. El orden (solo cuenta lo que el servidor ya conoce).
	const locales = tiposDocumentales.map((t) => t.id).filter((id) => sincronizados.has(id));
	const remotos = ordenSincronizado.filter((id) => sincronizados.has(id));
	if (locales.length > 1 && locales.join('|') !== remotos.join('|')) {
		const r = await llamar('PUT', '/api/tipos-documentales/orden', { ids: locales });
		if (esta !== generacion) return;
		if (r.ok) {
			ordenSincronizado = locales;
			confirmados += 1;
		} else {
			falla(r);
			avisar('No se pudo guardar el orden', textoDe(r, 'No se pudo guardar el orden de la biblioteca.'));
		}
	}

	if (!hayFallo) reintentos = 0;
	if (reintentable && reintentos < MAX_REINTENTOS) {
		reintentos += 1;
		if (temporizador) clearTimeout(temporizador);
		temporizador = setTimeout(() => {
			temporizador = null;
			void vaciarGuardado();
		}, REINTENTO_MS);
	} else if (!hayFallo && hayPendientes()) {
		// Algo cambió mientras la pasada estaba en vuelo.
		programarGuardado();
	}
}

function programarGuardado() {
	if (temporizador) clearTimeout(temporizador);
	temporizador = setTimeout(() => {
		temporizador = null;
		void vaciarGuardado();
	}, ESPERA_GUARDADO_MS);
}

/**
 * Manda ya lo que esté por enviar y espera a que el servidor conteste. Las pasadas van una tras otra, nunca encimadas.
 *
 * Es lo que hay que esperar antes de pedirle al servidor algo que dependa de lo que acaba de cambiar aquí: el clasificador lo
 * arma con los tipos que TIENE guardados, no con los de esta pantalla. Después de esperar, `hayPendientes()` dice si quedó algo.
 */
export function vaciarGuardado(): Promise<void> {
	if (temporizador) {
		clearTimeout(temporizador);
		temporizador = null;
	}
	cola = cola.then(ejecutarPasada, ejecutarPasada);
	return cola;
}

/**
 * Anota que la biblioteca cambió y la manda al servidor en un momento (ver `ESPERA_GUARDADO_MS`).
 *
 * Devuelve `true` SIEMPRE: el guardado es optimista y no espera. Antes devolvía si el `localStorage` aceptó la escritura, y
 * sus quince llamadores revertían el cambio si no; ahora un fallo del servidor se avisa con `estadoBiblioteca`.
 */
function guardarBiblioteca(): boolean {
	if (!browser) return true;
	reintentos = 0;
	programarGuardado();
	return true;
}

let cargaEnCurso: Promise<void> | null = null;
let duenoDeBiblioteca = '';

/** Pone lo que el servidor dijo en pantalla, reemplazando lo que hubiera. */
function aplicarDelServidor(lista: { id: string; revision: number; datos: unknown }[]) {
	const nuevos = lista.map((e) => leerTipoGuardado(e.datos)).filter((t): t is TipoDocumentalGuardado => t !== null);
	tiposDocumentales.splice(0, tiposDocumentales.length, ...nuevos);
	sincronizados.clear();
	rechazados.clear();
	for (const e of lista) {
		const puesto = tiposDocumentales.find((t) => t.id === e.id);
		if (puesto) sincronizados.set(e.id, { json: serializar(puesto), revision: e.revision });
	}
	ordenSincronizado = tiposDocumentales.map((t) => t.id);
}

/**
 * Lee la biblioteca de la organización del servidor. Una sola petición a la vez: quien llame mientras otra va en camino
 * recibe la misma promesa. Con `refrescar` vuelve a leer aunque ya esté cargada (al abrir Configuración, para ver lo que
 * otra persona haya hecho); sin él, una biblioteca ya cargada no se vuelve a pedir.
 *
 * Primero manda lo que esté por enviar: leer encima de cambios sin guardar los perdería. Y si MIENTRAS se pedía cambió algo
 * en pantalla, no se pisa: se vuelve a pedir. Cuenta también lo que cambió y YA quedó guardado (NEX-693, retest del 2026-12-30): al regresar a la
 * pantalla con una activación en curso, la lista salía del servidor antes de guardarse la activación y llegaba después; sin nada pendiente se daba
 * por buena, y el tipo pasaba de «Activado» a «Activar» hasta recargar.
 */
export function cargarBiblioteca(opciones: { refrescar?: boolean } = {}): Promise<void> {
	if (!browser) return Promise.resolve();
	if (estadoBiblioteca.cargada && !opciones.refrescar) return Promise.resolve();
	if (cargaEnCurso) return cargaEnCurso;

	const esta = generacion;
	const leer = async () => {
		if (!estadoBiblioteca.cargada) estadoBiblioteca.cargando = true;
		estadoBiblioteca.errorCarga = '';
		try {
			let lista: { id: string; revision: number; datos: unknown }[] | null = null;
			for (let vuelta = 0; vuelta < MAX_RELECTURAS && !lista; vuelta += 1) {
				await vaciarGuardado();
				const antes = confirmados;
				const r = await llamar('GET', '/api/tipos-documentales');
				if (esta !== generacion) return;
				if (!r.ok || !Array.isArray(r.cuerpo?.tipos)) {
					if (!estadoBiblioteca.cargada) {
						estadoBiblioteca.errorCarga = textoDe(r, 'No se pudieron cargar los tipos documentales de tu organización.');
					}
					return;
				}
				// En la PRIMERA lectura no hay nada legítimo por enviar (guardar se rechaza mientras no esté cargada), así que no se
				// espera a nada. En las siguientes, si algo cambió mientras se pedía, esta lista ya es vieja: no se pisa y se pide otra.
				if (estadoBiblioteca.cargada && (hayPendientes() || confirmados !== antes)) continue;
				lista = r.cuerpo.tipos as { id: string; revision: number; datos: unknown }[];
			}
			// Cambió algo en cada vuelta: lo que hay en pantalla es más nuevo que cualquiera de esas listas.
			if (!lista) return;
			aplicarDelServidor(lista);
			estadoBiblioteca.cargada = true;
			// El borrador que dejó el navegador puede estar viejo respecto de la biblioteca (otra persona cambió ese tipo) o apuntar
			// a uno que esta organización no tiene (de otra época, o de otra persona en este mismo navegador): en el primer caso se
			// pone igual que el tipo, en el segundo se desliga, para que seguir tecleando no pise lo de la otra persona ni resucite
			// un tipo bajo otro id sin que nadie lo pida.
			if (borradorTipoDocumental.idGuardado) alinearBorradorCon(borradorTipoDocumental.idGuardado);
			// Lo que había en este navegador (la biblioteca de antes) ya no se lee: se borra para que no confunda.
			try {
				almacen()?.removeItem(LLAVE_BIBLIOTECA_ANTIGUA);
			} catch {
				/* bloqueado: no importa, nadie lo lee */
			}
		} finally {
			if (esta === generacion) estadoBiblioteca.cargando = false;
		}
	};
	const promesa: Promise<void> = leer().finally(() => {
		if (cargaEnCurso === promesa) cargaEnCurso = null;
	});
	cargaEnCurso = promesa;
	return promesa;
}

/**
 * Deja la biblioteca lista para quien tiene la sesión puesta: si cambió la persona (cerró sesión y entró otra en la misma
 * pestaña), suelta lo de la anterior ANTES de leer; con `null` (no hay sesión) solo suelta. Lo llama el layout.
 */
export function prepararBiblioteca(usuarioGuid: string | null) {
	if (!browser) return;
	if (duenoDeBiblioteca !== (usuarioGuid ?? '')) {
		generacion += 1;
		cargaEnCurso = null;
		if (temporizador) clearTimeout(temporizador);
		temporizador = null;
		tiposDocumentales.splice(0, tiposDocumentales.length);
		sincronizados.clear();
		rechazados.clear();
		ordenSincronizado = [];
		reintentos = 0;
		cola = Promise.resolve();
		Object.assign(estadoBiblioteca, { cargada: false, cargando: false, errorCarga: '', falloAlGuardar: false, avisoTitulo: '', avisoMensaje: '' });
		// El clasificador es de cada organización: quien entra después puede ser de otra, y hay que volver a comprobar el suyo.
		clasificadorRevisado = false;
		duenoDeBiblioteca = usuarioGuid ?? '';
	}
	if (usuarioGuid) void cargarBiblioteca();
}

/**
 * Guarda el borrador actual en la biblioteca y devuelve su id.
 *
 * Si el borrador ya se había guardado (`idGuardado`), ACTUALIZA esa entrada en
 * vez de crear otra. Sin eso, pasar dos veces por el paso 2 —algo normal si el
 * usuario regresa a corregir un campo— dejaría dos tipos documentales iguales
 * en la lista.
 */
/**
 * La versión como la escribe el diseño: `0.0.2`. Se usa el tercer dígito porque
 * cada publicación es un cambio de configuración, no de producto; los otros dos
 * quedan libres para cuando haya criterio de qué es un cambio mayor.
 * Devuelve '' si nunca se ha publicado, para que quien lo use no tenga que
 * preguntar por el estado.
 */
export function etiquetaVersion(version: number): string {
	return version > 0 ? `0.0.${version}` : '';
}

/**
 * Con qué se compara el nombre de un tipo documental para saber si choca con otro: sin espacios de más y sin distinguir
 * mayúsculas. Es la regla del servidor (`clave_de_nombre` en `tipos_documentales_comun.py`), la misma de los procesos: «Cédula
 * profesional » y «CÉDULA PROFESIONAL» chocan; «Cedula profesional», sin acento, no.
 */
export function claveDeNombreTipo(nombre: string): string {
	return nombre.split(/\s+/).filter(Boolean).join(' ').toLowerCase();
}

/**
 * El OTRO tipo de la biblioteca que ya se llama así, o `null` (2026-11-04, Moibe: el nombre es único en la organización). Los
 * archivados no cuentan: no se listan ni entran al clasificador, así que su nombre se puede volver a usar. `exceptoId` es el tipo
 * que se está editando, que no choca consigo mismo (cambiarle solo las mayúsculas a su propio nombre se puede).
 */
export function tipoConMismoNombre(nombre: string, exceptoId: string | null): TipoDocumentalGuardado | null {
	const clave = claveDeNombreTipo(nombre);
	if (clave === '') return null;
	return tiposDocumentales.find((t) => t.id !== exceptoId && t.estado !== 'archivado' && claveDeNombreTipo(t.nombre) === clave) ?? null;
}

export function guardarTipoDocumental(): string | null {
	const b = borradorTipoDocumental;
	if (b.nombre.trim() === '') return null;
	// Antes de haber leído la biblioteca del servidor no se puede saber si este borrador ya corresponde a un tipo: guardarlo
	// ahora crearía un duplicado. (El efecto del asistente lo llama al montarse, con el borrador que haya en el navegador.)
	if (!estadoBiblioteca.cargada) return b.idGuardado;

	const existente = b.idGuardado
		? tiposDocumentales.find((tp) => tp.id === b.idGuardado)
		: undefined;

	// Un nombre que ya tiene OTRO tipo de la organización no llega a la biblioteca (2026-11-04): el asistente lo avisa en el paso 1 y
	// no deja seguir. Un tipo nuevo no se da de alta con él; a uno que ya existe —el asistente guarda con cada tecla— se le guarda
	// todo lo demás y se queda con el nombre que tenía. Así no se pierde nada de lo capturado ni se manda al servidor algo que
	// rechazaría (un 409 a media tecla). Un duplicado de antes de la regla conserva su nombre igual: el servidor lo deja pasar
	// mientras no se cambie, y el asistente pide cambiarlo antes de terminar.
	const repetido = tipoConMismoNombre(b.nombre, b.idGuardado) !== null;
	if (repetido && !existente) return null;

	const datos = {
		nombre: repetido && existente ? existente.nombre : b.nombre.trim(),
		descripcion: b.descripcion.trim(),
		instrucciones: b.instrucciones.trim(),
		vertical: b.vertical,
		campos: $state.snapshot(b.campos) as CampoBorrador[],
		pasoMaximo: b.pasoMaximo
	};

	if (existente) {
		Object.assign(existente, datos);
	} else {
		const nuevo: TipoDocumentalGuardado = {
			id: idTipo(),
			...datos,
			guardadoEn: new Date().toISOString(),
			estado: 'borrador',
			version: 0,
			procesadorId: '',
			procesadorVersion: '',
			ejemploDocumental: false,
			umbralFormato: UMBRAL_FORMATO,
			admiteVarios: false,
			verificacionAlCargar: null,
			activadoEn: null,
			historialVersiones: [],
			versionEnEdicion: null,
			documentosEjemplo: [],
			recortesPorDocumento: {}
		};
		tiposDocumentales.push(nuevo);
		b.idGuardado = nuevo.id;
	}

	guardarBiblioteca();
	return b.idGuardado;
}

/**
 * La categoría de escape del clasificador: "no es ninguno de los tipos
 * documentales configurados". La agrega SIEMPRE el back (`CATEGORIA_OTRO` en
 * `servicios/esquema.py`) y este nombre tiene que coincidir con el de allá —
 * si divergen, lo desconocido deja de caer en "manda esto a revisión" y cae
 * en "categoría que no sé mapear".
 */
export const CATEGORIA_OTRO = 'otro';

/**
 * Misma normalización que `normalizar_nombre` de `servicios/esquema.py`, con
 * la que el back nombra cada categoría del clasificador. Se replica en vez de
 * pedirla al server porque es pura y minúscula, y el mapeo
 * categoría -> tipo documental tiene que poder hacerse sin una llamada más.
 * No se replica el relleno de `campo_` para nombres que no empiezan con
 * letra: los ids que genera el front (`tipo-{base36}-{n}`) y los nombres de
 * tipo documental siempre empiezan con letra.
 *
 * Vive aquí, junto a los tipos documentales, y no en `pipeline.svelte.ts`
 * (donde nació): desde que también se usa para detectar si el clasificador
 * quedó desfasado (`asegurarClasificadorAlDia`), tenerla en dos lugares sería
 * garantía de que un día divergieran.
 */
export function normalizarCategoria(valor: string): string {
	return valor
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '') // fuera los diacríticos que NFD separó
		.replace(/ñ/gi, 'n')
		.toLowerCase()
		.trim()
		.replace(/\s+/g, '_')
		.replace(/[^a-z0-9_-]/g, '')
		.replace(/_+/g, '_')
		.replace(/^[_-]+|[_-]+$/g, '')
		.slice(0, 64);
}

/**
 * Sincroniza el Classifier de Document AI DE LA ORGANIZACIÓN (`POST /procesadores/clasificador/sincronizar`).
 *
 * Desde el 2026-10-15 NO manda la lista de tipos: nexus_back arma las categorías con los tipos ACTIVOS de la organización,
 * leídos de su propio registro. Antes los mandaba cada navegador, y el último que sincronizaba pisaba a los demás. Desde el
 * 2026-10-26 cada organización tiene SU clasificador (antes era uno para todo el sistema, con los tipos de todas). Por eso,
 * ANTES de llamar se espera a que lo que cambió aquí (activar, borrar) esté guardado en el servidor: si el guardado
 * no llegó, sincronizar usaría el estado viejo, y se avisa en vez de hacerlo.
 *
 * Se llama automáticamente después de cada mutación que puede cambiar el conjunto de activos (`activarTipoDocumental`,
 * `eliminarTipoDocumental`), nunca a mano desde la UI. Si la organización no tiene NINGÚN tipo
 * activo, el servidor responde 422 y aquí eso es un "no hay nada que sincronizar", no un error.
 */
export async function sincronizarClasificador(): Promise<{ ok: boolean; mensaje: string }> {
	await vaciarGuardado();
	if (hayPendientes()) {
		return {
			ok: false,
			mensaje: 'El cambio todavía no quedó guardado en el servidor, así que el clasificador no se actualizó. Se reintentará al guardar.'
		};
	}

	const r = await llamar('POST', '/api/procesadores/clasificador/sincronizar');
	if (r.status === 0) {
		return { ok: false, mensaje: 'No se pudo contactar al servidor para actualizar el clasificador.' };
	}
	// Sin tipos activos en la organización no hay nada que distinguir: no es un fallo.
	if (r.status === 422) return { ok: true, mensaje: '' };
	if (!r.ok) {
		return { ok: false, mensaje: textoDe(r, `No se pudo actualizar el clasificador (HTTP ${r.status}).`) };
	}
	return { ok: true, mensaje: '' };
}

/** Ya se comparó el clasificador en esta sesión. Una vez basta: dentro de una sesión, todo lo que cambia el conjunto de
 *  tipos activos ya sincroniza solo. */
let clasificadorRevisado = false;

/**
 * Le pide al servidor que compare el clasificador de la organización que Google tiene con sus tipos activos del registro y, si
 * no coinciden (o si todavía no existe), lo sincronice (`POST /procesadores/clasificador/asegurar`).
 *
 * Nació de un fallo real (2026-09-08): el clasificador se quedó con la categoría de un INE que el usuario había borrado
 * mientras su INE vigente tenía otro id, y un INE de verdad se clasificaba en una categoría que la Biblioteca ya no
 * conocía: el pipeline lo mandaba a "Tipo documental no configurado". Desde afuera se ve idéntico a "el clasificador no
 * reconoce una INE". Cubre el desfase que dejan una sincronización fallida o un tipo tocado a mano en Google.
 *
 * Ya no compara este lado (antes lo hacía contra la biblioteca del navegador, y entonces el clasificador "al día" era el de
 * la última computadora que lo tocó): el servidor lo hace contra su registro, que es de todos. Compara nombre Y
 * descripción, que es prompt real para el modelo. La lectura no cobra; la sincronización solo ocurre si hay diferencia.
 */
export async function asegurarClasificadorAlDia(): Promise<void> {
	if (clasificadorRevisado) return;
	clasificadorRevisado = true; // también ante un fallo: no reintentar en cada lote
	await vaciarGuardado();
	// Sin tipos activos en esta organización el pipeline no va a mandar nada a un extractor: nada que exigirle.
	if (!tiposDocumentales.some((t) => t.estado === 'activo')) return;
	await llamar('POST', '/api/procesadores/clasificador/asegurar');
}

/**
 * Activa un modelo: crea (o adopta) su Custom Extractor en Document AI, vía el
 * back, y solo si Google respondió marca el estado local. Es el botón
 * "Activar" de la tarjeta (HU038; del 2026-10-30 al 2026-11-06 el rótulo fue
 * "Confirmar configuración", porque faltaba «Calibrar» para poder usar el
 * tipo), y es LA operación del sistema: convierte la configuración capturada
 * en un extractor zero-shot utilizable, y desde que no hay calibración es lo
 * único que hace falta para que el tipo extraiga.
 *
 * El orden importa: primero el procesador, después el estado. Al revés
 * quedaría un tipo "activo" apuntando a nada si la llamada falla.
 *
 * Devuelve `{ ok, mensaje, avisoClasificador }` en vez de tirar: quien llama
 * es un manejador de clic y el error tiene que llegar a la pantalla, no a la
 * consola. `avisoClasificador` es DISTINTO de `ok = false`: la activación del
 * Extractor (lo que este botón promete) ya tuvo éxito llegado ese punto — un
 * fallo sincronizando el Classifier es un problema real pero secundario
 * (documentos de este tipo pueden seguir cayendo en "otro" hasta reintentar),
 * y tratarlo como si la activación completa hubiera fallado sería mentir
 * sobre lo que sí funcionó.
 */
export async function activarTipoDocumental(
	id: string
): Promise<{ ok: boolean; mensaje: string; avisoClasificador?: string }> {
	const pedido = tiposDocumentales.find((t) => t.id === id);
	if (!pedido) return { ok: false, mensaje: 'Ese tipo documental ya no existe.' };
	if (pedido.estado === 'activo') return { ok: true, mensaje: '' };

	const r = await llamar('POST', '/api/procesadores/activar', {
		id: pedido.id,
		nombre: pedido.nombre,
		descripcion: pedido.descripcion,
		instrucciones: pedido.instrucciones,
		campos: $state.snapshot(pedido.campos),
		// La versión YA publicada (0 = nunca). El back publica la SIGUIENTE
		// como un procesador nuevo — nunca adopta el de una versión
		// anterior. Ver `activar_tipo_documental` en nexus_back.
		version: pedido.version
	});
	if (r.status === 0) {
		// Sin respuesta no se sabe si alcanzó a quedar. Volver a activarlo es seguro: si el extractor de esa versión ya existe, el back usa ese.
		return { ok: false, mensaje: 'No llegó la respuesta del servidor. Revisa la conexión y vuelve a pulsar «Activar».' };
	}
	if (!r.ok) return { ok: false, mensaje: textoDe(r, `Falló la activación (HTTP ${r.status}).`) };
	const datos = r.cuerpo ?? {};

	// Se busca OTRA VEZ, no se usa el de antes de esperar (NEX-693): si la persona salió de la pantalla y regresó mientras tanto, la biblioteca se
	// volvió a leer del servidor y sus tipos son otros objetos. Lo que se le pusiera al de antes no se veía ni se guardaba, y el tipo volvía a «Activar».
	const tipo = tiposDocumentales.find((t) => t.id === id);
	if (!tipo) return { ok: false, mensaje: 'Ese tipo documental ya no existe.' };
	// Lo activó otra persona mientras tanto, y así vino del servidor: no hay nada que anotar.
	if (tipo.estado === 'activo') return { ok: true, mensaje: '' };

	// La versión que se está reemplazando se archiva aquí, NO leyendo
	// `tipo.campos` (ya se sobreescribió con lo recién editado) sino la foto
	// que `crearNuevaVersion()` tomó antes de tocar nada. Sin `versionEnEdicion`
	// —primera activación de un tipo que nunca fue "Crear nueva versión"— no
	// hay nada que archivar. Va primero en el arreglo: "más reciente primero",
	// igual que se van a listar.
	if (tipo.versionEnEdicion) {
		tipo.historialVersiones.unshift(tipo.versionEnEdicion);
		tipo.versionEnEdicion = null;
	}

	tipo.estado = 'activo';
	// Sube DESPUÉS de que Google confirmó, igual que el estado: una publicación
	// que falló no gastó número de versión.
	tipo.version += 1;
	tipo.procesadorId = typeof datos.procesadorId === 'string' ? datos.procesadorId : '';
	tipo.procesadorVersion =
		typeof datos.versionDefault === 'string' ? datos.versionDefault : '';
	tipo.activadoEn = new Date().toISOString();
	guardarBiblioteca();

	// El tipo YA quedó activo localmente aunque esto falle — ver el docstring
	// de arriba sobre por qué `ok` no se ve afectado por esto.
	const sync = await sincronizarClasificador();
	return { ok: true, mensaje: '', avisoClasificador: sync.ok ? undefined : sync.mensaje };
}

/**
 * Vuelve editable un tipo ACTIVO, regresándolo a `borrador`. Es la puerta que
 * pedía la sección 2.6b de solicitudes-dba.md ("corregir un mapeo activo
 * obliga a versión nueva; no hay atajo") — aquí generalizada a cualquier
 * campo, no solo el mapeo.
 *
 * Detrás de "Crear nueva versión" del menú desde el 2026-09-02 (se llama
 * desde `ModuloConfiguracion.svelte`). Se había construido antes, con tarjeta y
 * menú, y se retiró el mismo día (2026-09-01) a pedido explícito porque no
 * había edición real que ofrecer; ahora sí la hay: el wizard vuelve a
 * abrirse, y al publicar (`activarTipoDocumental`) el back crea un
 * procesador GENUINAMENTE NUEVO en vez de adoptar el de la versión
 * anterior — esa se queda viva sin tocarse.
 *
 * No crea una copia aparte: es el MISMO registro, que vuelve a `borrador` para
 * poder tocarse. El procesador de Document AI sigue sirviendo la configuración
 * YA PUBLICADA hasta que se vuelva a activar — esta función no toca Google.
 *
 * Toma la FOTO de la versión vigente en `versionEnEdicion` antes de tocar
 * nada — es el único momento en que `campos` todavía tiene lo que de verdad
 * se publicó. `activarTipoDocumental` la archiva en `historialVersiones`
 * cuando la publicación siguiente tiene éxito (y solo entonces: si se
 * abandona la edición sin volver a publicar, la foto se queda pendiente sin
 * duplicar nada).
 */
export function crearNuevaVersion(id: string): boolean {
	const tipo = tiposDocumentales.find((t) => t.id === id);
	if (!tipo || tipo.estado !== 'activo') return false;
	tipo.versionEnEdicion = {
		version: tipo.version,
		procesadorId: tipo.procesadorId,
		procesadorVersion: tipo.procesadorVersion,
		publicadoEn: tipo.activadoEn ?? tipo.guardadoEn,
		campos: $state.snapshot(tipo.campos) as CampoBorrador[]
	};
	tipo.estado = 'borrador';
	guardarBiblioteca();
	return true;
}

/**
 * «Desactivar» del menú ⋮ (Moibe, 2026-11-10: «para no tener que crear nuevas versiones, quiero que sí exista la posibilidad de Desactivar por ahora»).
 * El tipo vuelve a `borrador` (deja de clasificarse y extraerse, y se puede «Editar») SIN foto ni historial, y su número de versión baja uno: así, al
 * volver a «Activar», el back publica la MISMA versión y adopta el Custom Extractor que ya existe (le sube el esquema editado) en vez de crear otro.
 * Después se sincroniza el clasificador para que deje de proponerlo.
 */
export async function desactivarTipoDocumental(id: string): Promise<{ ok: boolean; mensaje: string }> {
	const tipo = tiposDocumentales.find((t) => t.id === id);
	if (!tipo || tipo.estado !== 'activo') return { ok: false, mensaje: 'Ese tipo documental no está activo.' };
	umbralesAlDesactivar.set(id, umbralesPorCampo(tipo.campos));
	tipo.estado = 'borrador';
	tipo.version = Math.max(0, tipo.version - 1);
	tipo.versionEnEdicion = null;
	guardarBiblioteca();
	return sincronizarClasificador();
}

/** Los umbrales con los que estaba publicado un tipo que se desactivó en esta pestaña: «Desactivar» no deja foto en `versionEnEdicion`. */
const umbralesAlDesactivar = new Map<string, Map<string, string>>();

/** El «Umbral de confianza» de cada campo, por su nombre (los ids cambian cada vez que el tipo se abre en el asistente). */
function umbralesPorCampo(campos: CampoBorrador[]): Map<string, string> {
	return new Map(campos.map((c) => [c.nombre, c.umbralConfianza]));
}

/**
 * ¿Lo que se va a activar trae otro «Umbral de confianza» que lo publicado? (NEX-673 «OBS-H05», 2026-12-16)
 *
 * El umbral no se guarda en cada extracción: el servidor lo lee del tipo cada vez que mira un documento. Por eso cambiarlo mueve también los
 * documentos ya procesados («En duda», o ya no), sin volver a subirlos, y la pantalla lo dice al activar. Se compara contra la foto de la
 * versión publicada («Crear nueva versión») o contra lo que tenía al desactivarse. Un campo nuevo o con otro nombre no cuenta: lo ya
 * procesado no lo trae. Un tipo que nunca se ha publicado no tiene con qué compararse, ni documentos que mover.
 */
export function cambiaElUmbral(id: string): boolean {
	const tipo = tiposDocumentales.find((t) => t.id === id);
	if (!tipo) return false;
	const antes = tipo.versionEnEdicion ? umbralesPorCampo(tipo.versionEnEdicion.campos) : umbralesAlDesactivar.get(id);
	return antes !== undefined && tipo.campos.some((c) => antes.has(c.nombre) && antes.get(c.nombre) !== c.umbralConfianza);
}

// ─────────────────────────────────────────────────────────────────────────────
// Activar varios seguidos: una cola (NEX-639 «BS-14», 2026-12-08)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Activar un tipo tarda de 10 a 40 segundos, y hasta hoy, mientras uno se activaba, los botones «Activar» de los demás quedaban
 * deshabilitados: quien picaba cinco seguidos activaba el primero, los clics en los otros se perdían sin decir nada, y se
 * quedaban en borrador (lo encontró Alexis al configurar la demo, OBS-01 del reporte del 7-dic). Ahora el que se pica mientras
 * otro se activa ESPERA su turno, a la vista («En espera…»), y se activan uno por uno, en el orden en que se picaron.
 *
 * Uno por uno y no en paralelo a propósito: cada activación termina sincronizando el clasificador con los tipos activos que tiene
 * el servidor, y dos sincronizaciones al mismo tiempo podrían terminar al revés (la que lleva la lista vieja al último, con un
 * tipo ya activo fuera del clasificador). En fila, la última sincronización siempre lleva a todos.
 *
 * Vive aquí, en el módulo, y no en la pantalla: si la persona se va a otra sección mientras esperan, los que estaban en espera se
 * siguen activando (antes de esto, salir los habría perdido igual que el clic). Se vacía al cerrar sesión.
 */
export const colaDeActivacion = $state<{ enCurso: string | null; enEspera: string[]; problemas: ProblemaDeActivacion[] }>({
	enCurso: null,
	enEspera: [],
	problemas: []
});

/**
 * Lo que salió mal al activar, por tipo. Vive aquí, como la cola: si la persona salió de la pantalla mientras se activaba, al regresar se entera
 * (antes el aviso se lo llevaba la pantalla que ya no estaba). El de un tipo se quita en cuanto se vuelve a pedir ese tipo, así que no queda un
 * «No se pudo activar» junto a un «Activado» (NEX-693, retest del 2026-12-30).
 */
type ProblemaDeActivacion = { id: string; titulo: string; mensaje: string };

const quitarProblemaDe = (id: string) => {
	colaDeActivacion.problemas = colaDeActivacion.problemas.filter((p) => p.id !== id);
};

/** Ya se leyeron (salió de la pantalla, abrió el asistente, empezó otra cosa) o son de otra persona. */
export function olvidarProblemasDeActivacion(): void {
	colaDeActivacion.problemas = [];
}

type ResultadoDeActivacion = Awaited<ReturnType<typeof activarTipoDocumental>>;
const alTerminarActivacion = new Map<string, (r: ResultadoDeActivacion) => void>();
let atendiendoCola = false;

/**
 * Pide activar un tipo: si no hay otro activándose arranca ya; si lo hay, espera su turno. Pedir dos veces el mismo no lo duplica.
 * `alTerminar` recibe lo mismo que `activarTipoDocumental` (la pantalla lo usa para decir qué falló y de cuál).
 */
export function pedirActivacion(id: string, alTerminar?: (r: ResultadoDeActivacion) => void): void {
	if (colaDeActivacion.enCurso === id || colaDeActivacion.enEspera.includes(id)) return;
	// Una tanda nueva (no hay nada activándose ni esperando) empieza sin los avisos de la anterior; en una que sigue, solo se quita el de este tipo.
	if (!colaDeActivacion.enCurso && colaDeActivacion.enEspera.length === 0) olvidarProblemasDeActivacion();
	else quitarProblemaDe(id);
	if (alTerminar) alTerminarActivacion.set(id, alTerminar);
	colaDeActivacion.enEspera.push(id);
	if (!atendiendoCola) void atenderColaDeActivacion();
}

/** Saca un tipo de la espera (se borró, o se abrió para editarlo). El que ya se está activando no se puede detener. */
export function quitarDeLaColaDeActivacion(id: string): void {
	const i = colaDeActivacion.enEspera.indexOf(id);
	if (i !== -1) colaDeActivacion.enEspera.splice(i, 1);
	alTerminarActivacion.delete(id);
}

async function atenderColaDeActivacion(): Promise<void> {
	atendiendoCola = true;
	try {
		while (colaDeActivacion.enEspera.length > 0) {
			const id = colaDeActivacion.enEspera.shift() as string;
			const alTerminar = alTerminarActivacion.get(id);
			alTerminarActivacion.delete(id);
			// Mientras esperaba lo pudieron borrar, o activar desde otra pestaña: entonces ya no hay nada que hacer con él.
			const tipo = tiposDocumentales.find((t) => t.id === id);
			if (!tipo || tipo.estado !== 'borrador') continue;
			colaDeActivacion.enCurso = id;
			const { nombre } = tipo;
			const deQuien = duenoDeBiblioteca;
			let r: ResultadoDeActivacion;
			try {
				r = await activarTipoDocumental(id);
			} catch {
				r = { ok: false, mensaje: 'No se pudo completar la activación. Intenta de nuevo.' };
			}
			colaDeActivacion.enCurso = null;
			// Si mientras tanto cerró sesión y entró otra persona, el aviso no es para ella.
			if (deQuien === duenoDeBiblioteca) {
				if (!r.ok) colaDeActivacion.problemas.push({ id, titulo: `No se pudo activar «${nombre}».`, mensaje: r.mensaje });
				// El extractor (lo que «Activar» promete) ya quedó: que el clasificador no se actualizara es secundario, y se dice así.
				else if (r.avisoClasificador)
					colaDeActivacion.problemas.push({ id, titulo: `«${nombre}» se activó, pero el clasificador no se pudo actualizar.`, mensaje: r.avisoClasificador });
			}
			alTerminar?.(r);
		}
	} finally {
		colaDeActivacion.enCurso = null;
		atendiendoCola = false;
	}
}

/**
 * Deshace `crearNuevaVersion` cuando la edición se abandona sin haber tocado
 * nada: devuelve el tipo a `activo` y tira la foto. Es el reverso exacto, y
 * por eso lee de `versionEnEdicion` en vez de adivinar: ahí está justo lo que
 * había antes de empezar.
 *
 * POR QUÉ HACE FALTA (bug reportado el 2026-09-22). `crearNuevaVersion` muta
 * el registro en el acto, pero salir del asistente con el tache solo cambiaba
 * de vista. El tipo se quedaba en `borrador` para siempre: la tarjeta volvía a
 * ofrecer "Activar" pese a que su procesador seguía publicado y vivo en
 * Document AI, y además dejaba de extraer (en `borrador` el pipeline no lo
 * encuentra). O sea que abrir una pantalla y cerrarla apagaba un tipo en
 * producción.
 *
 * Quien decide si la edición está "intacta" es el componente, que es el que
 * conoce el borrador; aquí solo se restaura. Si el usuario SÍ editó algo, no
 * se llama a esto: su trabajo sigue en el borrador y el tipo sigue en edición.
 */
export function cancelarNuevaVersion(id: string): boolean {
	const tipo = tiposDocumentales.find((t) => t.id === id);
	const foto = tipo?.versionEnEdicion;
	// Sin foto no hay nada que deshacer: o nunca fue "Crear nueva versión", o
	// ya se publicó (`activarTipoDocumental` la consume y la deja en null).
	if (!tipo || !foto || tipo.estado !== 'borrador') return false;
	tipo.estado = 'activo';
	tipo.versionEnEdicion = null;
	guardarBiblioteca();
	return true;
}

/**
 * (Hasta el 2026-11-06 aquí vivía `marcarCalibrado`, que cerraba la «calibración de prompts» y era lo que dejaba la tarjeta en «Activado» y al tipo
 * en condiciones de extraer. Se quitó con el paso «Calibrar»: ver `ModuloConfiguracion.svelte`.)
 *
 * El switch "Ejemplo documental" del menú `⋮`. Picar el texto/ícono del renglón abre la pantalla de ejemplos (`abrirCalibracion`); el switch activa o
 * desactiva la verificación de formato (NEX-677, 2026-12-25): con él encendido, cada documento que se lea con este tipo se compara con sus ejemplos de
 * referencia. Hasta ese día era solo una marca de «estoy listo». Apagarlo no cambia lo ya leído, y nexus_back anota quién lo movió.
 */
export function alternarEjemploDocumental(id: string, valor: boolean) {
	const tipo = tiposDocumentales.find((t) => t.id === id);
	if (!tipo) return;
	tipo.ejemploDocumental = valor;
	guardarBiblioteca();
}

/** El interruptor «Admite varios por expediente» del menú ⋮ de la tarjeta (HU 4 de HITL, NEX-621): ver `TipoDocumentalGuardado.admiteVarios`. */
export function alternarAdmiteVarios(id: string, valor: boolean) {
	const tipo = tiposDocumentales.find((t) => t.id === id);
	if (!tipo) return;
	tipo.admiteVarios = valor;
	guardarBiblioteca();
}

/** Cuánto tiene que coincidir el formato de los documentos de un tipo con sus ejemplos (NEX-677): ver `TipoDocumentalGuardado.umbralFormato`. */
export function ponerUmbralFormato(id: string, umbral: number) {
	const tipo = tiposDocumentales.find((t) => t.id === id);
	if (!tipo) return;
	tipo.umbralFormato = umbral;
	guardarBiblioteca();
}

/** Con qué proceso se verifican al cargarse los documentos de un tipo (`null`: no se verifican): ver `TipoDocumentalGuardado.verificacionAlCargar`. */
export function ponerVerificacionAlCargar(id: string, procesoId: string | null) {
	const tipo = tiposDocumentales.find((t) => t.id === id);
	if (!tipo) return;
	tipo.verificacionAlCargar = procesoId ? { procesoId } : null;
	guardarBiblioteca();
}

/*
 * (Hasta el 2026-11-07 aquí vivía `archivarTipoDocumental`, la alternativa no destructiva a «Borrar» para un modelo activo: lo sacaba de la Biblioteca y del
 * clasificador sin tocar su Custom Extractor. Se quitó: Moibe, «como ya podemos borrar libremente, en realidad Archivar ya no es necesario». Para recuperarla:
 * `git show 185a92f:src/lib/state/configuracion.svelte.ts`.)
 */

/**
 * "Guardar" de `CargarDocumentoEjemplo.svelte`: agrega una instancia MÁS al
 * arreglo de documentos de ejemplo del tipo documental (2026-09-04: pueden
 * ser varias, cada una con sus propios recortes — antes de esto era UN
 * documento compartido, y antes de eso uno por campo). Nunca sobreescribe:
 * cada llamada agrega una entrada nueva con su propio id.
 *
 * Devuelve el id de la instancia recién creada (o `null` si el tipo no
 * existe) para que quien llama pueda seleccionarla de inmediato — es lo que
 * hace `ModuloConfiguracion.svelte` para dejar la instancia recién subida lista para
 * recortar sin un paso extra de "selecciónala tú".
 */
export function agregarDocumentoEjemplo(
	idTipo: string,
	documento: {
		nombre: string;
		tipo: string;
		tamanoBytes: number;
		rutaRelativa: string;
		sha256: string;
		mime: string;
		rutaVista?: string;
		mimeVista?: string;
		/** Cuántas páginas tiene, si es un PDF (ver `DocumentoEjemploInstancia.paginas`). */
		paginas?: number;
	}
): string | null {
	const tipo = tiposDocumentales.find((t) => t.id === idTipo);
	if (!tipo) return null;
	const id = idDocumentoEjemplo();
	tipo.documentosEjemplo.push({ ...documento, id, guardadoEn: new Date().toISOString() });
	guardarBiblioteca();
	return id;
}

/**
 * Quita UNA instancia de documento de ejemplo — y con ella, TODOS los
 * recortes por campo que se hubieran hecho sobre ESA instancia en particular
 * (`recortesPorDocumento[idDocumento]` completo): un recorte guarda solo sus
 * 4 coordenadas SOBRE esa instancia, así que sin ella ya no hay de dónde
 * sacar lo que marcaban. Las DEMÁS instancias del tipo (y sus recortes) no se tocan.
 */
export function borrarDocumentoEjemplo(idTipo: string, idDocumento: string): boolean {
	const tipo = tiposDocumentales.find((t) => t.id === idTipo);
	if (!tipo) return false;
	const i = tipo.documentosEjemplo.findIndex((d) => d.id === idDocumento);
	if (i === -1) return false;
	tipo.documentosEjemplo.splice(i, 1);
	delete tipo.recortesPorDocumento[idDocumento];
	guardarBiblioteca();
	return true;
}

/**
 * "Guardar" del modal de recorte (`RecortarEjemploCampo.svelte`): persiste
 * el recorte (coordenadas + la imagen YA RECORTADA, ver `EjemploGuardado`)
 * para ESE campo, sobre ESA instancia de documento. Sobreescribe si ya había
 * uno guardado para ese mismo par (documento, campo) — solo importa el más
 * reciente, no hay historial de recortes.
 *
 * El campo se indexa por NOMBRE, no por `campo.id`: `leerCampo()` REGENERA
 * los ids de campo en cada lectura de la Biblioteca (a propósito, para que
 * dos pestañas escribiendo no choquen con ids repetidos — ver su comentario),
 * así que un id es estable solo mientras dura la pestaña, nunca entre
 * refrescos. Medido en carne propia: guardar por id dejaba el recorte
 * huérfano en cuanto la página se recargaba una sola vez. El nombre, en
 * cambio, ya es único dentro de un tipo documental (`nombreCampoDuplicado`
 * lo exige), así que sirve de llave estable sin inventar nada nuevo — el
 * único costo es que renombrar un campo (modo edición) huerfana su ejemplo,
 * un caso mucho más raro que "alguien refrescó la página".
 */
export function guardarRecorteEjemplo(
	idTipo: string,
	idDocumento: string,
	nombreCampo: string,
	ejemplo: { recorte: Recorte }
): boolean {
	const tipo = tiposDocumentales.find((t) => t.id === idTipo);
	if (!tipo) return false;
	if (!tipo.recortesPorDocumento[idDocumento]) tipo.recortesPorDocumento[idDocumento] = {};
	tipo.recortesPorDocumento[idDocumento][nombreCampo] = {
		...ejemplo,
		guardadoEn: new Date().toISOString()
	};
	guardarBiblioteca();
	return true;
}

/**
 * Quita el ejemplo guardado de un campo para UNA instancia de documento en
 * particular — vuelve a quedar sin recorte asignado en ESA instancia,
 * disponible para recortarse de nuevo; las demás instancias no se tocan. A
 * diferencia de `borrarDocumentoEjemplo` (que también llama a esto, en
 * cascada, para cada campo de esa instancia), este SÍ pasa por una
 * confirmación en la UI (`ConfirmarAccion`, botón de basura junto al lápiz
 * de "Editar") — la función en sí no valida nada, la confirmación es
 * responsabilidad de quien la llama.
 */
export function borrarRecorteEjemplo(idTipo: string, idDocumento: string, nombreCampo: string): boolean {
	const tipo = tiposDocumentales.find((t) => t.id === idTipo);
	if (!tipo) return false;
	delete tipo.recortesPorDocumento[idDocumento]?.[nombreCampo];
	guardarBiblioteca();
	return true;
}

/**
 * Borra un tipo documental. Si ya tenía un procesador en Document AI
 * (`procesadorId` no vacío), lo borra ALLÁ primero — nunca al revés.
 *
 * El orden es la parte que importa: si se borrara primero de la Biblioteca y
 * el borrado en Google fallara después, quedaría un procesador huérfano en
 * GCP sin ningún registro en la app que lo señale — nadie volvería a saber
 * que existe para limpiarlo. Borrando primero en Google, un fallo deja el
 * tipo documental intacto localmente y se puede reintentar.
 *
 * Devuelve `{ ok, mensaje, avisoClasificador }`, igual que
 * `activarTipoDocumental`: quien llama es un manejador de clic y el error
 * tiene que llegar a la pantalla. `avisoClasificador` solo se llena cuando el
 * tipo borrado ERA activo (ver el comentario junto a la sincronización, más
 * abajo) y esa sincronización falla — el borrado en sí (`ok`) no se ve
 * afectado, por la misma razón que en `activarTipoDocumental`.
 */
export async function eliminarTipoDocumental(
	id: string
): Promise<{ ok: boolean; mensaje: string; avisoClasificador?: string }> {
	const tipo = tiposDocumentales.find((tp) => tp.id === id);
	if (!tipo) return { ok: false, mensaje: 'Ese tipo documental ya no existe.' };
	const eraActivo = tipo.estado === 'activo';

	if (tipo.procesadorId) {
		let respuesta: Response;
		try {
			respuesta = await fetch(`/api/procesadores/${encodeURIComponent(tipo.procesadorId)}`, {
				method: 'DELETE'
			});
		} catch {
			return { ok: false, mensaje: 'No se pudo contactar al servidor. Revisa la conexión.' };
		}
		if (!respuesta.ok) {
			let datos: Record<string, unknown> = {};
			try {
				datos = await respuesta.json();
			} catch {
				/* cae al mensaje genérico de abajo */
			}
			const mensaje =
				typeof datos.mensaje === 'string'
					? datos.mensaje
					: `No se pudo borrar el procesador (HTTP ${respuesta.status}).`;
			return { ok: false, mensaje };
		}
	}

	const i = tiposDocumentales.findIndex((tp) => tp.id === id);
	if (i !== -1) tiposDocumentales.splice(i, 1);
	olvidarEjemplos(id); // sus documentos de ejemplo en memoria ya no tienen a qué tipo servir
	// Si se borró el que el borrador tenía abierto, el borrador se DESCARTA entero (2026-11-10, Moibe: «a pesar de que ya había borrado
	// el tipo documental INE, aquí me marcó como que todavía existe»). Antes solo se desligaba (`idGuardado = null`) y se quedaba con el
	// nombre, la descripción y los campos: el siguiente «Agregar nuevo tipo documental» lo guardaba como un tipo NUEVO con otro id, así que
	// el tipo borrado reaparecía en la biblioteca y su nombre seguía ocupado.
	if (borradorTipoDocumental.idGuardado === id) limpiarBorrador();
	guardarBiblioteca();

	// Solo si ERA activo: un borrador o un archivado ya no contaban como
	// categoría del clasificador, así que borrarlos no cambia nada que
	// sincronizar — evita una llamada a Google que no haría ninguna
	// diferencia. Va DESPUÉS del `splice`: `sincronizarClasificador` lee
	// `tiposDocumentales` tal cual está ahora, y el tipo borrado no debe
	// aparecer en la lista que se le manda al back.
	if (!eraActivo) return { ok: true, mensaje: '' };
	const sync = await sincronizarClasificador();
	return { ok: true, mensaje: '', avisoClasificador: sync.ok ? undefined : sync.mensaje };
}

/**
 * Mueve `idArrastrado` justo ANTES de `idDestino` en `tiposDocumentales` (o
 * justo DESPUÉS, con `despues`) — el orden real que dibujan las tarjetas de
 * "Modelos documentales agregados", así que reordenar aquí es lo único que
 * hace falta para que la lista refleje el nuevo orden. Sin frame de Figma —
 * pedido explícito el 2026-09-05 ("quiero poder arrastrar los tipos
 * documentales... para reordenarlos a gusto").
 *
 * `hacia` se vuelve a buscar DESPUÉS de quitar el arrastrado (no se calcula
 * con aritmética de índices) para no tener que distinguir a mano si el
 * arrastre fue hacia arriba o hacia abajo — el índice post-remoción ya es el
 * correcto en los dos casos. `despues` (2026-11-04, cuando el arrastre pasó
 * del árbol a las tarjetas) existe porque con «solo antes» bajar un tipo un
 * lugar no hacía nada y al último lugar no se llegaba.
 */
export function reordenarTipoDocumental(idArrastrado: string, idDestino: string, despues = false): boolean {
	if (idArrastrado === idDestino) return false;
	const desde = tiposDocumentales.findIndex((t) => t.id === idArrastrado);
	if (desde === -1) return false;
	const [movido] = tiposDocumentales.splice(desde, 1);
	const hacia = tiposDocumentales.findIndex((t) => t.id === idDestino);
	tiposDocumentales.splice(hacia === -1 ? tiposDocumentales.length : hacia + (despues ? 1 : 0), 0, movido);
	guardarBiblioteca();
	return true;
}

/** Etiqueta legible de la vertical. Vive aquí y no en el componente porque la
 *  biblioteca la necesita para pintar las tarjetas. */
export const VERTICALES = [
	{ value: 'seguros', label: 'Seguros' },
	{ value: 'bancario', label: 'Bancario / Financiero' },
	{ value: 'retail', label: 'Retail' },
	{ value: 'salud', label: 'Salud' },
	{ value: 'gobierno', label: 'Gobierno' },
	{ value: 'logistica', label: 'Logística' },
	{ value: 'otro', label: 'Otro' }
] as const;

export function etiquetaVertical(valor: string): string | undefined {
	return VERTICALES.find((v) => v.value === valor)?.label;
}

/**
 * Paleta de colores para marcar, en pantalla, el recorte de CADA campo con un
 * color distinto — usada en dos lugares que antes no compartían nada
 * (`RecortarEjemploCampo.svelte`, para los recortes de los "otros" campos
 * mientras se edita uno; y `ModuloConfiguracion.svelte`, para "ver el documento
 * completo con sus recortes"). Vive aquí, no en ninguno de los dos
 * componentes, para que un mismo campo se pinte del MISMO color en ambas
 * vistas. Ninguno es azul: ese es el color del rectángulo ACTIVO en el modal
 * de recorte, y mezclarlo confundiría "el que estoy editando" con "uno ya
 * guardado".
 */
export const PALETA_COLORES_CAMPO = [
	{ borde: 'border-amber-500', relleno: 'bg-amber-500/10', etiqueta: 'bg-amber-500' },
	{ borde: 'border-emerald-500', relleno: 'bg-emerald-500/10', etiqueta: 'bg-emerald-500' },
	{ borde: 'border-rose-500', relleno: 'bg-rose-500/10', etiqueta: 'bg-rose-500' },
	{ borde: 'border-violet-500', relleno: 'bg-violet-500/10', etiqueta: 'bg-violet-500' },
	{ borde: 'border-cyan-500', relleno: 'bg-cyan-500/10', etiqueta: 'bg-cyan-500' },
	{ borde: 'border-fuchsia-500', relleno: 'bg-fuchsia-500/10', etiqueta: 'bg-fuchsia-500' },
	{ borde: 'border-lime-600', relleno: 'bg-lime-500/10', etiqueta: 'bg-lime-600' },
	{ borde: 'border-orange-500', relleno: 'bg-orange-500/10', etiqueta: 'bg-orange-500' }
] as const;

/**
 * Un color estable por NOMBRE de campo (no por posición en una lista): así el
 * mismo campo se ve del mismo color sin importar en qué orden aparezca, o si
 * una vista muestra un subconjunto distinto de campos que la otra (el modal
 * de recorte excluye al campo que se está editando; "documento completo" no
 * excluye a ninguno).
 */
export function colorParaCampo(nombreCampo: string): (typeof PALETA_COLORES_CAMPO)[number] {
	let hash = 0;
	for (let i = 0; i < nombreCampo.length; i++) {
		hash = (hash + nombreCampo.charCodeAt(i)) % PALETA_COLORES_CAMPO.length;
	}
	return PALETA_COLORES_CAMPO[hash];
}

/**
 * Carga un tipo documental guardado dentro del borrador, para retomarlo.
 *
 * Los campos se copian con ids NUEVOS: los del guardado podrían chocar con los
 * que ya trae el borrador en memoria, y un `#each` de Svelte con llaves
 * repetidas rompe el render.
 *
 * Se abre en el paso 1 a propósito: es "abrir el expediente", y desde ahí se
 * avanza. Aterrizar directo en el 2 escondería el nombre y la descripción, que
 * son justo lo que uno quiere confirmar al retomar algo de hace días.
 */
export function cargarTipoDocumental(id: string): boolean {
	const tipo = tiposDocumentales.find((tp) => tp.id === id);
	if (!tipo) return false;
	ejemplosDelPaso1 = []; // el borrador pasa a ser OTRO tipo: los documentos del paso 1 de uno anterior no le corresponden
	Object.assign(borradorTipoDocumental, {
		nombre: tipo.nombre,
		descripcion: tipo.descripcion,
		instrucciones: tipo.instrucciones,
		vertical: tipo.vertical,
		campos: tipo.campos.map((c) => ({ ...$state.snapshot(c), id: idCampo() })),
		campoEnCaptura: campoVacio(),
		idGuardado: tipo.id,
		paso: 1,
		// Se restaura para que los pasos que ya se configuraron sigan navegables:
		// un tipo con propiedades definidas SÍ llegó al 3 por el flujo normal, y
		// obligar a recorrerlo otra vez para volver ahí no tendría sentido.
		pasoMaximo: tipo.pasoMaximo
	});
	guardarBorrador();
	return true;
}

/**
 * Sincroniza la entrada de la biblioteca con lo que hay en el borrador, PERO
 * solo si ese borrador ya corresponde a una entrada guardada.
 *
 * Esto es lo que vuelve seguro que "Nuevo tipo documental" empiece siempre en
 * blanco: sin esta sincronización, alguien a media captura del paso 2 que
 * cerrara y picara "Nuevo" perdería los campos que aún no había guardado. Con
 * ella, todo lo que se teclea sobre un tipo ya existente viaja de inmediato a
 * la biblioteca y no hay nada que perder.
 *
 * No crea entradas: si el borrador todavía no se guardó (`idGuardado` en null)
 * no hace nada. Dar de alta sigue siendo un acto explícito del wizard.
 */
export function sincronizarTipoGuardado() {
	if (!borradorTipoDocumental.idGuardado) return;
	guardarTipoDocumental();
}

/**
 * ¿Ese valor ya está en el listado del campo?
 *
 * Misma regla que con los nombres de campo: ignora mayúsculas y espacios de los
 * extremos. `SUV` y `suv` serían el mismo valor de catálogo, y tenerlos dos
 * veces no significa nada — `catalog_value` guardaría dos filas para un solo
 * valor permitido.
 */
export function valorListaDuplicado(valor: string, valores: string[]): boolean {
	const v = valor.trim().toLowerCase();
	if (v === '') return false;
	return valores.some((x) => x.trim().toLowerCase() === v);
}

/** Pasa lo tecleado en "Agregar listado" a la lista de chips. */
export function agregarValorLista(campo: CampoBorrador): boolean {
	const v = campo.valorListaEnCaptura.trim();
	if (v === '' || valorListaDuplicado(v, campo.valoresLista)) return false;
	campo.valoresLista.push(v);
	campo.valorListaEnCaptura = '';
	return true;
}

export function quitarValorLista(campo: CampoBorrador, valor: string) {
	const i = campo.valoresLista.indexOf(valor);
	if (i !== -1) campo.valoresLista.splice(i, 1);
}

/** ¿Se puede navegar a ese paso desde el sidebar? Solo si ya se visitó. */
export function pasoNavegable(n: number): boolean {
	return n <= borradorTipoDocumental.pasoMaximo;
}

/** Salta a un paso ya visitado. No avanza: para eso está el botón del pie, que
 *  es el que valida. Saltar hacia adelante sin validar dejaría pasar un paso 1
 *  incompleto. */
export function irAPaso(n: number): boolean {
	if (!pasoNavegable(n)) return false;
	borradorTipoDocumental.paso = n;
	return true;
}

/**
 * Canal para que algo FUERA del Módulo de configuración pida abrirlo ya
 * parado en un tipo documental nuevo. Hoy lo usa "Configurar" de una fila del
 * Pipeline documental cuyo documento no correspondió a ningún tipo activo.
 *
 * Existe porque las dos piezas no se pueden hablar directo: quién lleva al
 * módulo es `TopBar.svelte` y quién sabe arrancar un tipo en blanco es
 * `nuevoTipoDocumental()`, una función privada de `ModuloConfiguracion.svelte`.
 * Pasar un callback desde una fila del pipeline hasta allá cruzaría media app;
 * una bandera compartida no.
 *
 * El handshake es de dos pasos a propósito: `TopBar` ve la bandera y navega a
 * `/configuracion/tipos-documentales`, y `ModuloConfiguracion` —que solo puede
 * navegar dentro de sí mismo una vez montado— la consume y la apaga. Por eso la
 * apaga el segundo y no el primero: apagarla antes lo dejaría sin señal que leer.
 * (Mientras el módulo fue un panel, el primer paso era abrirlo en vez de navegar.)
 */
export const pedidoDeConfiguracion = $state({ nuevoTipo: false });

export function pedirConfigurarNuevoTipo() {
	pedidoDeConfiguracion.nuevoTipo = true;
}
