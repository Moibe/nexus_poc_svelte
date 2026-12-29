<script lang="ts">
	/**
	 * El ESTADO de un documento, como insignia (HU 1 de HITL, NEX-618; Moibe, 2026-12-11): «Procesado», «En duda · N», «No se pudo leer» o «Revisado», con
	 * su ayuda al pasar el cursor (cuántos campos, quién y cuándo, el motivo). Sale igual en la lista y en el mosaico de un expediente y en «Archivos
	 * procesados». Un documento que nunca se intentó extraer dice «Sin procesar» si de los demás de su expediente sí se intentó algo (`sinProcesar`, NEX-665); si no
	 * se ha procesado ninguno no hay estado: una raya en la lista y nada en la tarjeta (`sinRaya`). «En duda» sin número es que no le falta ningún campo: lo que
	 * hay que confirmar es su tipo documental, que se eligió a mano (NEX-676) o cuyo formato no coincide con los ejemplos (NEX-677); la ayuda lo dice.
	 */
	import BadgeCheck from '@lucide/svelte/icons/badge-check';
	import Check from '@lucide/svelte/icons/check';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import FileClock from '@lucide/svelte/icons/file-clock';
	import FileX from '@lucide/svelte/icons/file-x';

	import {
		AYUDA_SIN_PROCESAR,
		ayudaDeClasificacionDudosa,
		ayudaSinTipo,
		ayudaDeTipoRepetido,
		textoDeVerificacion,
		type DondeSeVe,
		type VerificacionDeDocumento
	} from '$lib/expedientes/expedientes';

	/**
	 * `recortar`: solo en la tarjeta del mosaico, donde el ancho es fijo, la etiqueta se corta con «…». En una tabla no: la columna se encogía al
	 * mínimo y en dev salía «En du… · 14» (2026-12-11).
	 */
	let {
		verificacion,
		sinRaya = false,
		recortar = false,
		tipoRepetido = null,
		clasificacionDudosa = null,
		sinTipo = false,
		motivoSinTipo = null,
		sinProcesar = false,
		donde = 'expediente'
	}: {
		verificacion: VerificacionDeDocumento | null | undefined;
		sinRaya?: boolean;
		recortar?: boolean;
		/**
		 * HU 4 de HITL (NEX-621): dentro de un expediente, el documento es de un tipo documental REPETIDO (`tipoRepetido` es el nombre del tipo, o `''` si no se
		 * sabe). Entonces está «En duda» por eso, diga lo que diga su extracción: alguien tiene que elegir cuál se usa.
		 */
		tipoRepetido?: string | null;
		/** HU 4 de HITL (entrega 2): el clasificador no estaba seguro del tipo (menos de 75 %). También «En duda», hasta que alguien lo confirme o elija otro. */
		clasificacionDudosa?: { tipoNombre: string | null; confianza: number | null } | null;
		/** HU 4 de HITL (entrega 3): no tiene tipo documental y nadie lo ha resuelto (`sinTipoPorResolver`). También «En duda». */
		sinTipo?: boolean;
		/** Con `sinTipo`: por qué no se tomó el tipo que el clasificador sí reconoció (`clasificacion.motivo`, desde el 2026-12-21). Va en la ayuda. */
		motivoSinTipo?: string | null;
		/** NEX-665: nunca se intentó extraer y el expediente ya tiene otros procesados (`documentosSinProcesar`). Cuenta como pendiente. */
		sinProcesar?: boolean;
		/** Desde dónde se ve: fuera de un expediente la duda de su tipo no se resuelve en su Detalle, y la ayuda dice dónde sí. */
		donde?: DondeSeVe;
	} = $props();

	/** Por qué está en duda, si no es por sus campos: el tipo repetido manda (hay que elegir cuál se usa antes que nada). */
	const dudaDeTipo = $derived(tipoRepetido !== null ? 'tipo_repetido' : clasificacionDudosa ? 'clasificacion_dudosa' : sinTipo ? 'sin_tipo' : null);
	const texto = $derived(
		tipoRepetido !== null
			? { etiqueta: 'En duda', tono: 'duda' as const, ayuda: ayudaDeTipoRepetido(tipoRepetido) }
			: clasificacionDudosa
				? { etiqueta: 'En duda', tono: 'duda' as const, ayuda: ayudaDeClasificacionDudosa(clasificacionDudosa, donde) }
				: sinTipo
					? { etiqueta: 'En duda', tono: 'duda' as const, ayuda: ayudaSinTipo(motivoSinTipo, donde) }
					: sinProcesar
						? { etiqueta: 'Sin procesar', tono: 'duda' as const, ayuda: AYUDA_SIN_PROCESAR }
						: textoDeVerificacion(verificacion)
	);
	const TONOS = {
		duda: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200',
		revisado: 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200',
		procesado: 'border-border bg-muted text-muted-foreground',
		sin_leer: 'border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200'
	} as const;
</script>

{#if texto}
	<span
		class="inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-[11px] font-medium {recortar ? 'max-w-full' : 'whitespace-nowrap'} {TONOS[texto.tono]}"
		title={texto.ayuda}
		data-testid="documento-estado"
		data-estado={dudaDeTipo ?? (sinProcesar ? 'sin_procesar' : verificacion?.estado)}
	>
		{#if dudaDeTipo === null && sinProcesar}<FileClock class="size-3 shrink-0" aria-hidden="true" />
		{:else if texto.tono === 'duda'}<CircleAlert class="size-3 shrink-0" aria-hidden="true" />
		{:else if texto.tono === 'revisado'}<BadgeCheck class="size-3 shrink-0" aria-hidden="true" />
		{:else if texto.tono === 'sin_leer'}<FileX class="size-3 shrink-0" aria-hidden="true" />
		{:else}<Check class="size-3 shrink-0" aria-hidden="true" />{/if}
		<span class={recortar ? 'truncate' : undefined}>{texto.etiqueta}</span>
		{#if dudaDeTipo === null && verificacion?.estado === 'requiere_verificacion' && verificacion.pendientes > 0}<span class="shrink-0 tabular-nums">· {verificacion.pendientes}</span>{/if}
	</span>
{:else if !sinRaya}
	<span class="text-xs text-muted-foreground/60" title="Todavía no se ha intentado extraer sus datos.">—</span>
{/if}
