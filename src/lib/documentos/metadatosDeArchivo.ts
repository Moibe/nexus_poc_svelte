/**
 * Lo que un archivo dice de sí mismo (NEX-681, 2026-12-26): cuándo se creó, cuándo se modificó y con qué programa o equipo. Lo lee nexus_back al procesarlo
 * (`servicios/metadatos_archivo.py`) y es parte de los datos extraídos del documento: sale junto a sus campos en el «Detalle», y en el informe en PDF.
 *
 * Solo informa. Moibe, 2026-12-26: «yo no quiero que los metadatos sirvan para marcar, solo quiero que se extraigan»: nada de esto cambia el estado de un
 * documento ni pide revisión. Tampoco cuentan entre los «Campos extraídos (N)»: no los leyó el extractor, así que no tienen confianza, página ni corrección.
 *
 * Desde el 2026-12-29 (NEX-694) se pueden usar en una regla del motor (`METADATOS_DEL_ARCHIVO` en reglas.ts). Quien la arma decide qué alertar.
 *
 * Sin dependencias de Svelte, para poder probarlo suelto con `node --experimental-strip-types`.
 */
import type { SeccionInforme } from './descargar';

/** Cada uno es `null` si el archivo no lo trae. Las fechas, en ISO 8601: con su desfase solo si el archivo lo dice, y a veces nada más el día. */
export type MetadatosDeArchivo = { creadoEn: string | null; modificadoEn: string | null; programa: string | null };

export const TITULO_METADATOS = 'Metadatos del archivo';
const NO_VIENE = 'No viene en el archivo';

/** Lo que mandó el servidor, solo con lo esperado. `null`: no se pudieron leer. `undefined`: no los manda (un servidor anterior). */
export function leerMetadatos(v: unknown): MetadatosDeArchivo | null | undefined {
	if (v === undefined) return undefined;
	if (typeof v !== 'object' || v === null) return null;
	const { creadoEn, modificadoEn, programa } = v as Record<string, unknown>;
	const texto = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim() : null);
	return { creadoEn: texto(creadoEn), modificadoEn: texto(modificadoEn), programa: texto(programa) };
}

/** «10/01/2026 · 09:30 h», en la hora de quien mira, como las demás fechas. Sin desfase se toma tal cual; sin hora, solo el día. */
export function fechaDeMetadato(iso: string): string {
	// Un día sin hora no pasa por `Date`: lo tomaría como la medianoche universal, que aquí todavía es el día anterior.
	const dia = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
	if (dia) return `${dia[3]}/${dia[2]}/${dia[1]}`;
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return iso;
	const dos = (n: number) => String(n).padStart(2, '0');
	return `${dos(d.getDate())}/${dos(d.getMonth() + 1)}/${d.getFullYear()} · ${dos(d.getHours())}:${dos(d.getMinutes())} h`;
}

/** La sección «Metadatos del archivo», para la pantalla y para el informe; ninguna si el servidor no los manda. */
export function seccionDeMetadatos(v: unknown): SeccionInforme[] {
	const m = leerMetadatos(v);
	if (m === undefined) return [];
	const una = (valor: string): SeccionInforme[] => [{ titulo: TITULO_METADATOS, filas: [{ etiqueta: 'Metadatos', valor }] }];
	if (m === null) return una('No se pudieron leer: el archivo está dañado, pide contraseña o no está disponible.');
	if (!m.creadoEn && !m.modificadoEn && !m.programa) return una('Sin metadatos: el archivo no los trae.');
	return [
		{
			titulo: TITULO_METADATOS,
			filas: [
				{ etiqueta: 'Fecha de creación', valor: m.creadoEn ? fechaDeMetadato(m.creadoEn) : NO_VIENE },
				{ etiqueta: 'Fecha de modificación', valor: m.modificadoEn ? fechaDeMetadato(m.modificadoEn) : NO_VIENE },
				{ etiqueta: 'Programa o equipo', valor: m.programa ?? NO_VIENE }
			]
		}
	];
}
