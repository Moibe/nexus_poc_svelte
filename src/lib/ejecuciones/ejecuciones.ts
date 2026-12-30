/**
 * Lo que el expediente sabe de una ejecución ya guardada (2026-11-03; antes lo sabía la pantalla de Ejecuciones, que se quitó el 2026-11-07): sus tipos y cómo se escribe cada cosa. Lo que SALE de correr un
 * proceso vive en `$lib/reglas/ejecutar`; esto es lo que nexus_back devuelve después de guardarlo (`GET /ejecuciones`) y cómo se enseña.
 */
import type { CasoDelResultado } from '$lib/reglas/reglas';
import type { ConsultaDeCorrida, DetalleDeCorrida, Duplicado, FaltaDeCorrida, MotivoDeFalta, ValorFinalDeCorrida } from '$lib/reglas/ejecutar';
import { documentosPorRevisar, type DocumentoDeExpediente } from '$lib/expedientes/expedientes';

/** Un renglón del historial: lo de la tabla, sin la foto pesada. */
export type EjecucionResumen = {
	id: string;
	ejecutadaEn: string;
	ejecutadaPor: { id: string; nombre: string | null };
	expediente: { id: string; nombre: string };
	/**
	 * El expediente virtual sobre el que se corrió, SOLO en las ejecuciones VIEJAS (de antes del 2026-11-05, cuando Moibe quitó los expedientes
	 * virtuales); `null` en las nuevas, que se ejecutan sobre el expediente completo. Es un dato de la foto: el historial es inmutable y sigue
	 * diciendo lo que se corrió, pero la pantalla del virtual ya no existe, así que solo se nombra, sin enlace.
	 */
	virtual: { id: string; nombre: string; tipoNombre: string | null } | null;
	proceso: { id: string; nombre: string; revision: number };
	resultado: { caso: CasoDelResultado; texto: string };
	estado: 'completa' | 'incompleta';
	/** HU 6 de HITL (NEX-623): cuántos documentos del expediente pedían revisión al ejecutarse; `null` (o ausente) en las de antes: no se sabe. */
	sinRevisar?: number | null;
	/** HU 6 de HITL: algún documento que usó cambió DESPUÉS de ejecutarse (se calcula al leer; la foto no cambia). `null` si no. */
	desactualizada?: Desactualizacion | null;
	/** HU 7 de HITL (NEX-624): terminó en una salida marcada «Requiere decisión humana» (ausente en las de antes: `false`). */
	requiereDecision?: boolean;
	/** HU 7 de HITL: la decisión (o el cuestionamiento) que se tomó sobre su resultado; `null` si nadie ha decidido. */
	decision?: DecisionDeEjecucion | null;
	/** HU 7 de HITL: pedía decisión y nadie ha decidido. */
	porDecidir?: boolean;
	/** NEX-678: el documento que verificó, si es la verificación de uno (la que corre sola al cargarlo, o su reintento); `null` (o ausente en las de antes) si no. */
	documento?: { id: string; nombre: string | null } | null;
};

/** HU 7 de HITL: el resultado final que alguien eligió, con el original, su justificación, quién y cuándo. */
export type DecisionDeEjecucion = {
	tipo: 'decision' | 'cuestionamiento';
	original: { caso: CasoDelResultado; texto: string };
	final: { caso: CasoDelResultado; texto: string };
	justificacion: string;
	por: { id: string; nombre: string | null };
	en: string;
};

/** Una salida del proceso tal como estaba al ejecutarse: el caso, su palabra y si pedía decisión humana. */
export type SalidaDelProceso = { caso: CasoDelResultado; texto: string; requiereDecision: boolean };

/** El resultado que vale: el final si alguien decidió, si no el de la ejecución. */
export function resultadoFinal(e: Pick<EjecucionResumen, 'resultado' | 'decision'>): { caso: CasoDelResultado; texto: string } {
	return e.decision?.final ?? e.resultado;
}

/** Lo que dice la marca de un resultado decidido por una persona. */
export const DECIDIDO_MANUALMENTE = 'Decidido manualmente';

/** Lo que se puede elegir como resultado final: las salidas del proceso que no piden decisión y no son el resultado original. */
export function opcionesDeDecision(salidas: SalidaDelProceso[] | null | undefined, original: CasoDelResultado): SalidaDelProceso[] {
	return (salidas ?? []).filter((s) => !s.requiereDecision && s.caso !== original);
}

/** Lo que cabe en la justificación de una decisión (el back pone el mismo tope). */
export const MAX_JUSTIFICACION = 1000;

/** Decide (o cuestiona) el resultado de una ejecución (`POST /api/ejecuciones/{id}/decision`). Devuelve la ejecución ya con su decisión. */
export async function decidirResultado(
	ejecucionId: string,
	caso: CasoDelResultado,
	justificacion: string
): Promise<{ ok: true; ejecucion: EjecucionCompleta } | { ok: false; mensaje: string }> {
	try {
		const respuesta = await fetch(`/api/ejecuciones/${encodeURIComponent(ejecucionId)}/decision`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ caso, justificacion })
		});
		const cuerpo = await respuesta.json().catch(() => null);
		if (respuesta.ok) return { ok: true, ejecucion: cuerpo as EjecucionCompleta };
		return { ok: false, mensaje: cuerpo?.mensaje ?? 'No se pudo guardar la decisión.' };
	} catch {
		return { ok: false, mensaje: 'No se pudo contactar al servidor. Intenta de nuevo.' };
	}
}

/** Qué le pasó a un documento que una ejecución usó, después de ejecutarse. */
export type CambioDeDocumento = 'corregido' | 'descartado' | 'procesado' | 'clasificado';
/** Los documentos que una ejecución usó y que cambiaron después, del cambio más reciente al más viejo. */
export type Desactualizacion = { documentos: { id: string; nombre: string; cambio: CambioDeDocumento; en: string }[] };

const TEXTO_DEL_CAMBIO: Record<CambioDeDocumento, string> = {
	corregido: 'se corrigió',
	descartado: 'salió del expediente',
	procesado: 'se volvió a procesar',
	clasificado: 'se volvió a clasificar'
};

/** Nombres entre comillas, los primeros `tope` y «y N más». */
function nombres(lista: string[], tope = 3): string {
	const vistos = lista.slice(0, tope).map((n) => `«${n}»`);
	const resto = lista.length - vistos.length;
	if (resto > 0) return `${vistos.join(', ')} y ${resto} más`;
	return vistos.length > 1 ? `${vistos.slice(0, -1).join(', ')} y ${vistos.at(-1)}` : (vistos[0] ?? '');
}

/** «Después de ejecutarse, «ine.pdf» se corrigió y «poliza.pdf» salió del expediente.» De un veredicto se dice «Después de verificarse, …» (`que`). */
export function textoDeDesactualizada(d: Desactualizacion | null | undefined, que: 'ejecutarse' | 'verificarse' = 'ejecutarse'): string {
	if (!d?.documentos.length) return '';
	const partes = d.documentos.slice(0, 3).map((x) => `«${x.nombre}» ${TEXTO_DEL_CAMBIO[x.cambio] ?? 'cambió'}`);
	const resto = d.documentos.length - partes.length;
	const juntas = resto > 0 ? `${partes.join(', ')} y ${resto} más cambiaron` : partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}` : partes[0];
	return `Después de ${que}, ${juntas}.`;
}

/** «1 documento sin revisar» / «3 documentos sin revisar». */
export const cuantosSinRevisar = (n: number) => `${n} ${n === 1 ? 'documento' : 'documentos'} sin revisar`;

/**
 * HU 6 de HITL: los documentos del expediente que piden revisión ahora (los mismos que cuenta «Con dudas · N»), con su nombre. El aviso antes de ejecutar
 * los dice, y el BFF los guarda con la ejecución.
 */
export function documentosSinRevisar(documentos: DocumentoDeExpediente[] | null | undefined): { id: string; nombre: string }[] {
	return documentosPorRevisar(documentos ?? []).map((d) => ({ id: d.id, nombre: d.nombreOriginal }));
}

/** Lo que dice el aviso antes de ejecutar con dudas pendientes. */
export function textoDelAvisoDeDudas(pendientes: { nombre: string }[]): string {
	const n = pendientes.length;
	return `${nombres(pendientes.map((p) => p.nombre))} ${n === 1 ? 'todavía pide' : 'todavía piden'} revisión. Si ejecutas ahora, el resultado puede cambiar cuando ${n === 1 ? 'se revise' : 'se revisen'}, y la ejecución quedará marcada como hecha con documentos sin revisar.`;
}

/** «Se ejecutó con 2 documentos sin revisar: «a» y «b».» (los nombres, si la ejecución los trae). */
export function textoDeEjecutadaSinRevisar(n: number, lista?: { nombre: string }[]): string {
	const cuales = lista?.length ? `: ${nombres(lista.map((x) => x.nombre))}` : '';
	return `Se ejecutó con ${cuantosSinRevisar(n)}${cuales}.`;
}

/** Una ejecución abierta: el resumen, sus valores finales, cómo salió cada regla y el proceso tal como estaba. */
export type EjecucionCompleta = EjecucionResumen & {
	valoresFinales: ValorFinalDeCorrida[];
	detalle: DetalleDeCorrida;
	definicion: unknown;
	/** HU 7 de HITL: las salidas del proceso tal como estaba al ejecutarse (ausente en un back de antes). */
	salidas?: SalidaDelProceso[];
};

export type Historial = { ejecuciones: EjecucionResumen[]; total: number; hayMas: boolean };

/** Una ejecución completa (`GET /api/ejecuciones/<id>`): un renglón del historial, o el veredicto de un documento, no traen la foto pesada y se pide al abrirla. */
export async function leerEjecucion(id: string): Promise<{ ok: true; ejecucion: EjecucionCompleta } | { ok: false; mensaje: string }> {
	try {
		const respuesta = await fetch(`/api/ejecuciones/${encodeURIComponent(id)}`);
		const cuerpo = await respuesta.json().catch(() => null);
		if (respuesta.ok && cuerpo) return { ok: true, ejecucion: cuerpo as EjecucionCompleta };
		return { ok: false, mensaje: cuerpo?.mensaje ?? 'No se pudo abrir la ejecución.' };
	} catch {
		return { ok: false, mensaje: 'No se pudo contactar al servidor. Intenta de nuevo.' };
	}
}

/** Un proceso activo de la organización: se puede ofrecer para correrlo sobre un expediente. `ejecutable` dice si trae su Resultado con una regla conectada. */
export type ProcesoOfrecido = { id: string; nombre: string; ejecutable: boolean };

/**
 * Por qué un proceso ofrecido todavía no se puede ejecutar, con las palabras que se le dicen a la persona; `null` si sí se puede (o si no hay proceso elegido).
 * Los procesos de antes de que el Resultado fuera obligatorio (2026-11-03) no lo traen —o lo traen sin ninguna regla conectada—: se siguen ofreciendo, pero no corren.
 */
export function motivoSinEjecutar(proceso: Pick<ProcesoOfrecido, 'nombre' | 'ejecutable'> | null | undefined): string | null {
	if (!proceso || proceso.ejecutable) return null;
	return `«${proceso.nombre}» todavía no se puede ejecutar: no tiene su nodo de Resultado, o su Resultado no tiene ninguna regla conectada. Ábrelo en el motor de reglas (Configuración › Procesos): agrega el Resultado o conéctale una regla para poder ejecutarlo.`;
}

/** Lo que contesta `POST /api/ejecuciones` cuando NO se ejecutó: por qué (`codigo`), cómo se le dice a la persona y, con duplicados, cuáles. */
export type NoSeEjecuto = { mensaje: string; codigo?: string; duplicados?: Duplicado[] };

/** «03/11/2026 14:35», en la hora de quien mira. Una fecha ausente o ilegible es «—». */
export function fechaYHora(iso: string | null | undefined): string {
	if (!iso) return '—';
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return '—';
	const dos = (n: number) => String(n).padStart(2, '0');
	return `${dos(d.getDate())}/${dos(d.getMonth() + 1)}/${d.getFullYear()} ${dos(d.getHours())}:${dos(d.getMinutes())}`;
}

/** Qué quiso decir la palabra del Resultado, en una frase (la palabra la escribe la organización; esto es lo que significa que haya salido). */
export const TEXTO_DEL_CASO: Record<CasoDelResultado, string> = {
	si: 'La regla se cumplió.',
	no: 'La regla no se cumplió.',
	sin: 'Faltaron datos para decidirlo: la ejecución quedó incompleta.',
	// NEX-650 «BS-25»: la regla se cumplió, pero la que está en «Alerta» del Resultado no (o le faltaron datos).
	alerta: 'La regla se cumplió, pero con alerta: hay algo que revisar.'
};

/** «Por: «RFC activo», «Ingresos ±5 %»»: las reglas que causaron el resultado (NEX-650), o `null` si no hay (o es una corrida de antes). */
export function textoDeMotivos(motivos: readonly string[] | null | undefined): string | null {
	return motivos && motivos.length ? `Por: ${motivos.map((m) => `«${m}»`).join(', ')}` : null;
}

/** Cómo se llama el estado de una ejecución. */
export const ETIQUETA_DE_ESTADO: Record<EjecucionResumen['estado'], string> = { completa: 'Completa', incompleta: 'Incompleta' };

/**
 * Los colores de la palabra del Resultado: verde si se cumplió, rojo si no, ámbar si faltaron datos y naranja con alerta (NEX-650: entre el verde y el
 * rojo, y distinto del ámbar de «faltan datos», que es otra cosa). Clases de Tailwind completas (no se arman).
 */
export const CLASE_DEL_CASO: Record<CasoDelResultado, string> = {
	si: 'bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-400',
	no: 'bg-destructive/10 text-destructive',
	sin: 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-400',
	alerta: 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300'
};

/** El valor de un valor final como se enseña: el valor, o por qué no hay. */
export function valorParaVer(f: Pick<ValorFinalDeCorrida, 'estado' | 'valor'>): string {
	if (f.estado === 'listo') return f.valor ?? '';
	return f.estado === 'sin_valores' ? 'Sin valor (faltó el dato)' : 'Sin conectar';
}


// ── HU 5 de HITL (NEX-622): completar el expediente desde el detalle de una ejecución ──

/** Cómo se llama cada motivo de una falta, en la insignia («Ausente», «Ilegible», «Sin leer», «En duda»: las palabras de la HU). */
export const ETIQUETA_DE_FALTA: Record<MotivoDeFalta, string> = {
	ausente: 'Ausente',
	ilegible: 'Ilegible',
	sin_leer: 'Sin leer',
	en_duda: 'En duda',
	sin_dato: 'No lo trae',
	consulta: 'Sin respuesta',
	sin_metadatos: 'Sin metadatos'
};

/** Qué quiere decir cada motivo, en una frase. */
export const TEXTO_DE_FALTA: Record<MotivoDeFalta, string> = {
	ausente: 'El expediente no trae este documento.',
	ilegible: 'El documento no se pudo leer: no quedó ningún dato.',
	sin_leer: 'El documento solo se clasificó: todavía no se leen sus datos.',
	en_duda: 'La extracción no encontró el dato y nadie lo ha revisado.',
	// Sin duda pendiente: un campo opcional que la extracción no encontró (no deja renglón) o uno que ya se revisó y se dejó sin valor.
	sin_dato: 'El documento no trae el dato.',
	consulta: 'La API no dio el dato.',
	sin_metadatos: 'El archivo no trae ese metadato: no hay con qué evaluarlo.'
};

/** Los colores de la insignia de cada motivo (clases completas de Tailwind). */
export const CLASE_DE_FALTA: Record<MotivoDeFalta, string> = {
	ausente: 'bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-100',
	ilegible: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200',
	sin_leer: 'bg-muted text-muted-foreground',
	en_duda: 'bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-100',
	sin_dato: 'bg-muted text-muted-foreground',
	consulta: 'bg-muted text-muted-foreground',
	sin_metadatos: 'bg-muted text-muted-foreground'
};

/** De una consulta a una API, la insignia dice qué pasó (NEX-678 y 679): no es lo mismo que no contestara, que no se le pudiera preguntar o que no trajera el dato. */
const ETIQUETA_DE_CONSULTA: Record<NonNullable<FaltaDeCorrida['porQue']>, string> = {
	parametro: 'Falta un parámetro',
	credencial: 'Credencial vencida',
	sin_respuesta: 'No respondió',
	sin_dato: 'Sin el dato'
};

/** Lo que dice la insignia de una falta. */
export const etiquetaDeFalta = (f: Pick<FaltaDeCorrida, 'motivo' | 'porQue'>): string =>
	f.motivo === 'consulta' && f.porQue ? ETIQUETA_DE_CONSULTA[f.porQue] : ETIQUETA_DE_FALTA[f.motivo];

/** Lo que se dice en «Respondió» de una consulta: el código, o por qué no lo hay. Las corridas de antes solo decían que no se le preguntó. */
export function respuestaDeConsulta(q: Pick<ConsultaDeCorrida, 'estatus' | 'porQue'>): string {
	if (q.estatus !== null) return String(q.estatus);
	return q.porQue === 'sin_respuesta' ? 'No respondió' : 'No se le preguntó';
}

/** Una llamada a una API como se enseña en el detalle: con todos los datos que el proceso tomó de ella. */
export type LlamadaDeCorrida = Pick<
	ConsultaDeCorrida,
	'id' | 'conector' | 'operacion' | 'metodo' | 'ruta' | 'parametros' | 'estatus' | 'porQue' | 'respuesta' | 'recortada'
> & { datos: Pick<ConsultaDeCorrida, 'id' | 'campo' | 'valor' | 'motivo'>[] };

/**
 * Las consultas de la corrida, una por LLAMADA. Tomar dos datos de una respuesta son dos nodos en el lienzo pero una sola llamada (el motor no la repite):
 * enseñarla dos veces, con la misma respuesta entera, parecía que se había preguntado dos veces.
 */
export function llamadasDeCorrida(consultas: ConsultaDeCorrida[]): LlamadaDeCorrida[] {
	const porClave = new Map<string, LlamadaDeCorrida>();
	for (const q of consultas) {
		const parametros = Object.entries(q.parametros).sort(([a], [b]) => (a < b ? -1 : 1));
		// El porqué solo distingue cuando no hubo respuesta: con ella, un dato puede venir y otro no, y la llamada es la misma.
		const sinRespuesta = q.estatus === null ? (q.porQue ?? q.motivo ?? '') : '';
		const clave = JSON.stringify([q.conector, q.operacion, q.metodo ?? '', q.ruta ?? '', parametros, q.estatus, sinRespuesta, q.respuesta ?? '']);
		const dato = { id: q.id, campo: q.campo, valor: q.valor, motivo: q.motivo };
		const ya = porClave.get(clave);
		if (!ya) {
			const { id, conector, operacion, metodo, ruta, estatus, porQue, respuesta, recortada } = q;
			porClave.set(clave, { id, conector, operacion, metodo, ruta, parametros: q.parametros, estatus, porQue, respuesta, recortada, datos: [dato] });
		} else if (!ya.datos.some((d) => d.campo === dato.campo && d.valor === dato.valor && d.motivo === dato.motivo)) {
			ya.datos.push(dato);
		}
	}
	return [...porClave.values()];
}

/** «Nombre, CURP»; con muchos, los primeros y cuántos más. */
export function camposDeFalta(f: Pick<FaltaDeCorrida, 'campos'>, tope = 4): string {
	if (f.campos.length <= tope) return f.campos.join(', ');
	return `${f.campos.slice(0, tope).join(', ')} y ${f.campos.length - tope} más`;
}

/** Lo que sale de pedir una ejecución: la ejecución guardada, o por qué no se ejecutó. */
export type SalidaDeEjecutar = { ok: true; ejecucion: EjecucionCompleta } | { ok: false; error: NoSeEjecuto };

/**
 * Corre un proceso sobre un expediente (`POST /api/ejecuciones`) y devuelve lo que salió. Con `documentoId`, vuelve a verificar ESE documento con ese proceso
 * (NEX-678). No recarga nada: eso lo decide quien llama.
 */
export async function ejecutarProceso(expedienteId: string, procesoId: string, documentoId?: string): Promise<SalidaDeEjecutar> {
	try {
		const respuesta = await fetch('/api/ejecuciones', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ expedienteId, procesoId, ...(documentoId ? { documentoId } : {}) })
		});
		const cuerpo = await respuesta.json().catch(() => null);
		if (respuesta.ok) return { ok: true, ejecucion: cuerpo as EjecucionCompleta };
		return { ok: false, error: { mensaje: cuerpo?.mensaje ?? 'No se pudo ejecutar el proceso.', codigo: cuerpo?.codigo, duplicados: cuerpo?.duplicados } };
	} catch {
		return { ok: false, error: { mensaje: 'No se pudo contactar al servidor. Intenta de nuevo.' } };
	}
}

/**
 * Lo que el detalle de una ejecución puede hacer dentro del expediente (HU 5 de HITL), solo para quien organiza. `cargar` y `revisar` cierran el detalle y
 * abren la subida o el documento; `volver` lo abre otra vez al terminar. `ejecutar` corre el mismo proceso de nuevo.
 */
export type AccionesDeEjecucion = {
	cargar: (volver: () => void) => void;
	revisar: (documentoId: string, volver: () => void) => void;
	/** ¿Ese proceso se ofrece y se puede ejecutar hoy? */
	puedeEjecutar: (procesoId: string) => boolean;
	/** Con `documentoId`: la que se vuelve a correr es la verificación de ese documento (NEX-678). */
	ejecutar: (procesoId: string, documentoId?: string) => Promise<SalidaDeEjecutar>;
	/** HU 6 de HITL: abre los documentos que piden revisión, uno tras otro; al cerrarlos se vuelve (`volver`). */
	revisarPendientes?: (volver: () => void) => void;
	/** HU 7 de HITL: ¿quien mira puede decidir el resultado (o cuestionarlo)? Sin esto, solo ve la decisión. */
	puedeDecidir?: boolean;
	/** HU 7 de HITL: se tomó una decisión (para poner al día el expediente). */
	alDecidir?: (ejecucion: EjecucionCompleta) => void;
};
