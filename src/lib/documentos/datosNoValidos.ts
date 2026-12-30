/**
 * Qué datos de un documento del Pipeline «no pueden ser» (NEX-689, 2026-12-29).
 *
 * El renglón ya decía «En duda: 1 con dato no válido», pero «Ver campos extraídos» pinta la respuesta del extractor, que solo trae la confianza de la
 * lectura: el campo salía en verde, «Buena», y nadie sabía cuál revisar. Quien juzga es nexus_back (`servicios/validaciones.py`), y lo dice campo por campo
 * en los datos guardados del documento, los mismos de «Revisar campos». Aquí se cruzan con lo que pinta la ventana, por la ruta del campo: `clave_de_elector`,
 * `accionistas[2].rfc`.
 */
import { alertaDe, avisoDeDatosInvalidos, cuantosDatosInvalidos, type Campo } from '$lib/expedientes/datosExtraidos';

export type DatoNoValido = {
	/** La frase del servidor, que cita el valor; o, si se corrigió, a qué. */
	motivo: string;
	/**
	 * `pendiente`: cuenta en el estado del documento. `revisado`: una persona ya lo miró, pero el dato de hoy sigue sin poder ser. `corregido`: lo que se leyó no
	 * podía ser y una persona puso uno que sí; como la ventana enseña lo leído, sin decirlo volvería a verse en verde el valor equivocado.
	 */
	como: 'pendiente' | 'revisado' | 'corregido';
};

/** Los datos no válidos, por la ruta de su campo. Vacío si no hay, o si no se han podido pedir. */
export function noValidosPorRuta(campos: Campo[] | null | undefined): Map<string, DatoNoValido> {
	const salida = new Map<string, DatoNoValido>();
	for (const c of campos ?? []) {
		const motivo = alertaDe(c);
		if (motivo) salida.set(c.ruta, { motivo, como: c.revision ? 'revisado' : 'pendiente' });
		else if (c.pideRevision === 'dato_invalido' && c.corregido) salida.set(c.ruta, { motivo: `Lo que se leyó no es posible. Una persona lo corrigió a «${c.valor ?? ''}».`, como: 'corregido' });
	}
	return salida;
}

/** Lo que dice la insignia de cada uno. */
export const INSIGNIA_DE_NO_VALIDO: Record<DatoNoValido['como'], string> = { pendiente: 'Dato no válido', revisado: 'No válido · revisado', corregido: 'Corregido' };

/** «Dato no válido» y su motivo, en un renglón: la nota del campo en el PDF. */
export const notaDeNoValido = (d: DatoNoValido): string => (d.como === 'corregido' ? d.motivo : `Dato no válido: ${d.motivo}${d.como === 'revisado' ? ' Ya se revisó.' : ''}`);

/**
 * El recuadro de aviso, que además nombra los campos: en un documento de sesenta no basta con decir que están marcados. `anunciados` es cuántos dice el
 * estado del documento: si no se pudieron pedir los datos (`campos` nulo), se dice que los hay en vez de callarlo. `null` si no hay ninguno.
 */
export function avisoDeNoValidos(campos: Campo[] | null, anunciados = 0): { titulo: string; texto: string } | null {
	if (campos) return avisoDeDatosInvalidos(campos, { nombrar: true });
	if (anunciados <= 0) return null;
	return {
		titulo: cuantosDatosInvalidos(anunciados),
		texto: `No se pudo consultar cuál${anunciados === 1 ? ' es' : 'es son'}. Cierra esta ventana y vuelve a abrirla.`
	};
}

/** Los datos guardados de un documento, o `null` si no está registrado o no se pudieron leer. */
export async function pedirCampos(documentoId: string | undefined, signal?: AbortSignal): Promise<Campo[] | null> {
	if (!documentoId) return null;
	try {
		const respuesta = await fetch(`/api/documentos/${encodeURIComponent(documentoId)}/datos`, { signal });
		if (!respuesta.ok) return null;
		const cuerpo: { campos?: unknown } | null = await respuesta.json();
		return Array.isArray(cuerpo?.campos) ? (cuerpo.campos as Campo[]) : null;
	} catch {
		return null;
	}
}
