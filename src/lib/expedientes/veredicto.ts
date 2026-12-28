/**
 * El VEREDICTO de un documento (NEX-678): «Cumple», «Cumple con alerta», «No cumple» o «Faltan datos». Es cómo terminó la última verificación de ese documento
 * dentro de su expediente: el proceso que su tipo documental tiene puesto en «Verificación al cargar» y que corre solo cuando el documento termina de extraerse
 * (`$lib/server/verificacion`). La verificación completa (la fecha, la operación que se consultó, lo que respondió y la regla que se aplicó) es una ejecución más
 * del historial, y se abre con el mismo detalle.
 *
 * Aquí vive cómo se lee: lo que dice el chip de la lista, de la tarjeta y del detalle, y cómo se pide o se espera una verificación.
 *
 * No es la «verificación» de `verificacion` (HITL): esa es de una PERSONA que da por buenos los datos leídos. En pantalla nunca se dicen igual: aquella es
 * «Procesado», «En duda», «Revisado»; esta es siempre «Veredicto».
 */
import { fechaYHora, textoDeDesactualizada, type Desactualizacion, type EjecucionCompleta, type SalidaDeEjecutar } from '$lib/ejecuciones/ejecuciones';
import type { CasoDelResultado } from '$lib/reglas/reglas';

/** La última verificación de un documento en su expediente, como la devuelve nexus_back con cada documento. */
export type UltimaVerificacion = {
	ejecucionId: string;
	proceso: { id: string; nombre: string };
	/** Con cuál de las salidas terminó, y la palabra con que el proceso la nombra. */
	caso: CasoDelResultado;
	texto: string;
	ejecutadaEn: string;
	/** Por qué faltaron datos («La API no respondió…», «Credencial vencida…»); `null` si no faltaron. */
	causa: string | null;
	/** Lo que alguien decidió después sobre ese resultado (HU 7 de HITL): entonces ese es el que vale. */
	decision: { caso: CasoDelResultado; texto: string } | null;
	/** Terminó en una salida que pide decisión humana y nadie ha decidido. */
	porDecidir: boolean;
	/** El documento cambió después de verificarse (se corrigió, se volvió a procesar…). `null`, o ausente con un servidor anterior, si no. */
	desactualizada?: Desactualizacion | null;
};

/**
 * Lo que trae cada documento de un expediente. `null` si su tipo documental no se verifica al cargar y nunca se verificó. `procesoId` es con qué proceso se
 * verifica HOY su tipo (`null` si ya no se verifica: queda el veredicto de antes) y `ultima`, `null` si todavía no se verifica.
 */
export type VerificacionAlCargar = { procesoId: string | null; ultima: UltimaVerificacion | null };

/** Las cuatro palabras del veredicto. Son fijas: la palabra que el proceso le puso a su salida, si es otra, se dice en el detalle. */
export const ETIQUETA_DEL_VEREDICTO: Record<CasoDelResultado, string> = {
	si: 'Cumple',
	alerta: 'Cumple con alerta',
	no: 'No cumple',
	sin: 'Faltan datos'
};

export type EstadoDelVeredicto = CasoDelResultado | 'verificando' | 'sin_verificar';

/** Un veredicto listo para enseñarse. */
export type VeredictoParaVer = {
	estado: EstadoDelVeredicto;
	etiqueta: string;
	/** Al pasar el cursor: con qué proceso y cuándo, y lo que haya que saber (la causa, que quedó desactualizado, que lo decidió una persona). */
	ayuda: string;
	/** Por qué ya no es de lo que el documento dice hoy; `null` si está al día. */
	desactualizado: string | null;
	/** Se intentó verificar y no se pudo: por qué. Solo si no hay un veredicto que enseñar. */
	falla: string | null;
};

const SIN_VERIFICAR = 'Su tipo documental se verifica al cargar, pero este documento todavía no se ha verificado.';
const VERIFICANDO = 'Ya se extrajeron sus datos y se está verificando con el proceso de su tipo documental. El veredicto aparece aquí en cuanto termine.';

/** El caso que vale: el que alguien decidió, si alguien decidió. */
export const casoDelVeredicto = (u: Pick<UltimaVerificacion, 'caso' | 'decision'>): CasoDelResultado => u.decision?.caso ?? u.caso;

/** Por qué un veredicto ya no es de lo que el documento dice hoy: el documento cambió, o su tipo documental se verifica ahora con otro proceso. */
export function porQueQuedoDesactualizado(v: VerificacionAlCargar | null | undefined): string | null {
	const ultima = v?.ultima;
	if (!ultima) return null;
	if (ultima.desactualizada?.documentos.length) return textoDeDesactualizada(ultima.desactualizada, 'verificarse');
	if (v.procesoId && v.procesoId !== ultima.proceso.id) return 'Su tipo documental ahora se verifica con otro proceso.';
	return null;
}

/** Lo que dice el chip del veredicto de un documento, o `null` si no tiene ninguno que enseñar (su tipo no se verifica y nunca se verificó). */
export function veredictoParaVer(v: VerificacionAlCargar | null | undefined, { verificando = false, falla = null }: { verificando?: boolean; falla?: string | null } = {}): VeredictoParaVer | null {
	if (verificando) return { estado: 'verificando', etiqueta: 'Verificando…', ayuda: VERIFICANDO, desactualizado: null, falla: null };
	const ultima = v?.ultima;
	if (!ultima) {
		if (!v && !falla) return null;
		return { estado: 'sin_verificar', etiqueta: 'Sin verificar', ayuda: falla ? `No se pudo verificar: ${falla}` : SIN_VERIFICAR, desactualizado: null, falla };
	}
	const caso = casoDelVeredicto(ultima);
	const desactualizado = porQueQuedoDesactualizado(v);
	const ayuda = [
		`${ETIQUETA_DEL_VEREDICTO[caso]}, según «${ultima.proceso.nombre}», el ${fechaYHora(ultima.ejecutadaEn)}.`,
		ultima.decision ? 'Lo decidió una persona.' : ultima.porDecidir ? 'Requiere decisión humana.' : '',
		caso === 'sin' && !ultima.decision && ultima.causa ? ultima.causa : '',
		desactualizado ? `Desactualizado: ${desactualizado}` : ''
	]
		.filter(Boolean)
		.join(' ');
	return { estado: caso, etiqueta: ETIQUETA_DEL_VEREDICTO[caso], ayuda, desactualizado, falla: null };
}

/** El veredicto que dejó una ejecución recién guardada (la que contesta la ruta de verificación), con la misma forma con que lo da nexus_back con el documento. */
export function veredictoDe(e: EjecucionCompleta): UltimaVerificacion {
	return {
		ejecucionId: e.id,
		proceso: { id: e.proceso.id, nombre: e.proceso.nombre },
		caso: e.resultado.caso,
		texto: e.resultado.texto,
		ejecutadaEn: e.ejecutadaEn,
		causa: e.detalle.verificacion?.causa ?? null,
		decision: e.decision?.final ?? null,
		porDecidir: e.porDecidir === true,
		desactualizada: null
	};
}

/** Lo que contesta la ruta cuando ya no hay ninguna que esperar: terminó hace rato, o el servidor se reinició a la mitad. No es una falla. */
export const NADA_QUE_ESPERAR = 'sin_verificacion_en_curso';

/**
 * Verifica un documento AHORA («Verificar», «Reintentar», «Volver a verificar») o, con `esperar`, espera la que empezó sola al cargarlo. Devuelve la ejecución
 * guardada o por qué no se pudo. No recarga nada: eso lo decide quien llama.
 *
 * Al esperar, una respuesta que no se entiende (el 504 de un intermediario si la API tarda mucho) no es que la verificación fallara: sigue en el servidor. Se
 * contesta como si no hubiera nada que esperar, y quien pregunta lee el expediente para saber qué pasó.
 */
export async function pedirVerificacion(expedienteId: string, documentoId: string, esperar = false): Promise<SalidaDeEjecutar> {
	const nadaQueEsperar: SalidaDeEjecutar = { ok: false, error: { mensaje: 'Ese documento no se está verificando.', codigo: NADA_QUE_ESPERAR } };
	const pedir = () =>
		fetch(`/api/expedientes/${encodeURIComponent(expedienteId)}/documentos/${encodeURIComponent(documentoId)}/verificacion`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(esperar ? { esperar: true } : {})
		});
	try {
		let respuesta = await pedir();
		if (respuesta.status === 401) {
			// La sesión venció mientras se verificaba: esta otra petición la renueva y la verificación se retoma con ella.
			await respuesta.text();
			respuesta = await pedir();
		}
		const cuerpo = await respuesta.json().catch(() => null);
		if (respuesta.ok && cuerpo) return { ok: true, ejecucion: cuerpo as EjecucionCompleta };
		if (esperar && !cuerpo) return nadaQueEsperar;
		return { ok: false, error: { mensaje: cuerpo?.mensaje ?? cuerpo?.message ?? 'No se pudo verificar el documento. Intenta de nuevo.', codigo: cuerpo?.codigo, duplicados: cuerpo?.duplicados } };
	} catch {
		return esperar ? nadaQueEsperar : { ok: false, error: { mensaje: 'No se pudo contactar al servidor. Intenta de nuevo.' } };
	}
}
