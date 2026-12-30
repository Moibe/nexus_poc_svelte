/**
 * El `Informe` de un documento procesado: lo que "Descargar" convierte en PDF.
 *
 * POR QUÉ VIVE AQUÍ Y NO EN CADA PANEL. `descargar.ts` recibe un `Informe`
 * genérico a propósito, para que el panel sea el dueño del formato de cada
 * dato y el PDF no pueda divergir de la pantalla. Eso valía mientras UN solo
 * panel descargaba. Desde el 2026-09-11 descargan los dos —"Detalle" y
 * "Registro de OT"— y **bajan lo mismo**, por decisión explícita del usuario:
 * con el armado duplicado en dos archivos, "lo mismo" duraría hasta el primer
 * cambio que alguien hiciera en uno solo. Así que el informe se arma una vez y
 * los dos paneles lo piden.
 *
 * Lo único que cambia entre paneles es el `titulo`, que es de dónde se bajó.
 *
 * `descargar.ts` NO se toca: sigue recibiendo un `Informe` ya formateado y sin
 * saber qué es un documento.
 */
import { formatearTamano } from '$lib/state/bandeja.svelte';
import { avisoDeFormatoLeido, leerFormato, renglonDeFormato } from './formatoDelDocumento';
import { seccionDeMetadatos } from './metadatosDeArchivo';
import { avisoDeNoValidos, notaDeNoValido, noValidosPorRuta, type DatoNoValido } from './datosNoValidos';
import type { Campo } from '$lib/expedientes/datosExtraidos';
import { etiquetaDe, type DocumentoEnPipeline } from '$lib/state/pipeline.svelte';
import { avisoDeAusentes, calidadDe, camposDe, type CampoExtraido } from '$lib/types/ine';
import type { AvisoInforme, Informe, SeccionInforme } from './descargar';

export function fechaHora(fecha: Date | null | undefined): string {
	if (!fecha) return '—';
	const dia = String(fecha.getDate()).padStart(2, '0');
	const mes = String(fecha.getMonth() + 1).padStart(2, '0');
	const hh = String(fecha.getHours()).padStart(2, '0');
	const mm = String(fecha.getMinutes()).padStart(2, '0');
	return `${dia}/${mes}/${fecha.getFullYear()} · ${hh}:${mm} h`;
}

/** `procesado_en` viene en ISO-8601 UTC; se muestra en la hora local de quien
 *  mira, que es lo que espera cualquiera leyendo una pantalla. */
export function fechaHoraIso(iso: string | undefined): string | null {
	if (!iso) return null;
	const fecha = new Date(iso);
	return Number.isNaN(fecha.getTime()) ? null : fechaHora(fecha);
}

/**
 * Un campo extraído, en un renglón de informe.
 *
 * El valor sale de `value_normalized ?? value_raw` porque el normalizado puede
 * llegar como cadena vacía (el back filtra por `is not None`, no por `if not`).
 * La confianza se omite cuando es nula en vez de imprimir "0.00 %": el back
 * manda null cuando Document AI no la reporta, y confundir "no lo sé" con
 * "cero" ya causó un incidente. El crudo sólo aparece cuando la normalización
 * lo cambió; si es idéntico, repetirlo es ruido.
 * De un dato que no puede ser (NEX-689) se dice el motivo debajo, y su confianza va como lo que es, la de la lectura, sin «Buena».
 */
function filaDeCampo(nombre: string, campo: CampoExtraido, noValido: DatoNoValido | undefined) {
	const valor = campo.value_normalized ?? campo.value_raw ?? '';
	const partes = [valor || '—'];
	if (campo.confianza !== null) {
		const cal = calidadDe(campo.confianza);
		partes.push(noValido ? `confianza de lectura: ${campo.confianza.toFixed(2)} %` : `${campo.confianza.toFixed(2)} %${cal ? ` · ${cal}` : ''}`);
	}
	if (
		campo.value_raw !== null &&
		campo.value_raw !== '' &&
		campo.value_raw !== campo.value_normalized
	) {
		partes.push(`crudo: ${campo.value_raw}`);
	}
	return { etiqueta: nombre, valor: partes.join('  —  '), ...(noValido ? { nota: notaDeNoValido(noValido) } : {}) };
}

/** Los mismos recuadros de aviso que pintan los paneles, en el mismo orden.
 *  Si se agrega uno en pantalla, va aquí también: el PDF sólo cuenta lo que
 *  esta lista traiga. */
function avisosDe(documento: DocumentoEnPipeline, guardados: Campo[] | null): AvisoInforme[] {
	const lista: AvisoInforme[] = [];
	if (documento.error) {
		lista.push({ titulo: 'No se pudo procesar', texto: documento.error });
	}
	if (documento.resultado?._metadata?.quality_alert) {
		lista.push({
			titulo: 'No se reconocieron sus campos',
			texto:
				documento.resultado._metadata.motivo ??
				'Biblioratum no encontró campos en este documento.'
		});
	}
	const formato = avisoDeFormatoLeido(leerFormato(documento.resultado?._metadata?.formato), documento.tipoDetectado);
	if (formato) lista.push(formato);
	const noValidos = documento.resultado ? avisoDeNoValidos(guardados, documento.enElServidor?.verificacion?.datoInvalido) : null;
	if (noValidos) lista.push(noValidos);
	const ausentes = avisoDeAusentes(documento.resultado?._metadata);
	if (ausentes) lista.push(ausentes);
	if (documento.estado === 'no_configurado') {
		// 2026-12-21: sin tipo aunque el clasificador reconoció uno, con su motivo: parece una hoja que solo transcribe sus datos, o dice que es una muestra.
		lista.push(
			documento.motivoSinTipo
				? { titulo: 'Sin tipo documental', texto: `${documento.motivoSinTipo} No se le extrajo ningún dato.` }
				: {
						titulo: 'Tipo documental no configurado',
						texto:
							'El clasificador no encontró ningún tipo documental activo que corresponda a este documento.'
					}
		);
	}
	if (documento.estado === 'pendiente_revision') {
		lista.push({
			titulo: 'Pendiente de revisión humana',
			texto:
				'Su tipo documental no está configurado y se eligió continuar sin configurarlo, así que no se le extrajo ningún dato.'
		});
	}
	return lista;
}

/** La sección de campos. Aparece aunque no haya ninguno: omitirla se leería
 *  como que se olvidó de ponerla, no como que no hubo nada que extraer. */
function seccionCampos(documento: DocumentoEnPipeline, guardados: Campo[] | null): SeccionInforme[] {
	if (!documento.resultado) return [];
	const campos = camposDe(documento.resultado);
	const noValidos = noValidosPorRuta(guardados);
	return [
		{
			titulo: campos.length > 0 ? `Campos extraídos (${campos.length})` : 'Campos extraídos',
			filas:
				campos.length > 0
					? campos.map(([nombre, campo]) => filaDeCampo(nombre, campo, noValidos.get(nombre)))
					: [{ etiqueta: 'Campos', valor: 'No se extrajo ningún campo de este documento.' }]
		}
	];
}

/** `guardados`: los datos del documento en el servidor, que dicen cuáles no son válidos (`null` si no se tienen). */
export function construirInforme(documento: DocumentoEnPipeline, titulo: string, guardados: Campo[] | null): Informe {
	const etiqueta = etiquetaDe(documento);
	const confianza = documento.resultado?.confianza_promedio ?? null;
	const formato = leerFormato(documento.resultado?._metadata?.formato);
	const calidad = calidadDe(confianza);

	return {
		titulo,
		subtitulo: `${documento.nombre} — ${documento.extension} • ${formatearTamano(
			documento.tamanioBytes
		)}`,
		secciones: [
			{
				titulo: 'Información',
				filas: [
					{ etiqueta: 'Nombre de archivo', valor: documento.nombre },
					// Condicional igual que en pantalla: con `otro` no hay tipo que
					// nombrar y el renglón sobra.
					...(documento.tipoDetectado
						? [{ etiqueta: 'Documento detectado', valor: documento.tipoDetectado }]
						: []),
					{ etiqueta: 'Estado actual', valor: etiqueta?.texto ?? '—' },
					{ etiqueta: 'Fecha y hora de ingesta', valor: fechaHora(documento.agregadoEn) },
					{ etiqueta: 'Fuente de ingesta', valor: documento.origen },
					{ etiqueta: 'Tamaño del archivo', valor: formatearTamano(documento.tamanioBytes) },
					{ etiqueta: 'Formato', valor: documento.extension },
					{ etiqueta: 'Hash SHA-256', valor: documento.hashSha256 ?? '—' },
					// Quien lo mandó a procesar. Si no se sabe, el renglón sobra: nunca se inventa un nombre.
					...(documento.procesadoPor ? [{ etiqueta: 'Usuario', valor: documento.procesadoPor }] : [])
				]
			},
			{
				titulo: 'Procesamiento OCR',
				filas: [
					{
						etiqueta: 'Fecha y hora de ejecución',
						valor:
							fechaHoraIso(documento.resultado?._metadata?.procesado_en) ??
							fechaHora(documento.terminadoEn)
					},
					{
						etiqueta: 'Nivel de confianza obtenida',
						valor: confianza === null ? '—' : `${confianza.toFixed(2)} %`
					},
					{ etiqueta: 'Calidad de la lectura', valor: calidad ?? '—' },
					...(formato ? [{ etiqueta: 'Verificación de formato', valor: renglonDeFormato(formato) }] : []),
					{
						etiqueta: 'Versión del modelo',
						valor: documento.resultado?._metadata?.engine_version ?? 'sin fijar'
					}
				]
			},
			...seccionCampos(documento, guardados),
			...seccionDeMetadatos(documento.metadatosArchivo)
		],
		avisos: avisosDe(documento, guardados)
	};
}
