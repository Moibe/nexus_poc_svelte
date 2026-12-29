<script lang="ts">
	/**
	 * Fila del panel "Pipeline documental".
	 *
	 * Se parece a DocumentoRow (el de la bandeja) pero no lo reutiliza: ahí el
	 * subtexto habla de problemas de archivo y aquí del resultado de la
	 * extracción. Forzar un solo componente con banderas para las dos cosas
	 * saldría más enredado que tener dos.
	 *
	 * LA FILA NO ES CLICABLE (2026-09-10, a pedido explícito). Hasta hoy, picar
	 * el nombre abría el "Detalle"; ahora el único camino es el botón "Detalle"
	 * de la barra de acciones del panel, con el documento seleccionado. Mismo
	 * criterio que ya se había aplicado a la tarjeta de un tipo documental en la
	 * Biblioteca, y misma razón de fondo: una fila que también es un botón
	 * gigante compite con su propia casilla de selección — el usuario quiere
	 * marcarla y termina abriendo un panel.
	 *
	 * Por eso el contenedor del nombre es un `div` y no un `<button>` sin
	 * `onclick`: sin el elemento no hay cursor de mano, ni anillo de foco, ni
	 * parada de tabulador prometiendo algo que no pasa.
	 *
	 * El formato del subtexto (`PDF • 2.8 MB | 12/05/2026 | 12:45`) sale de
	 * Figma HU001|106 y NO coincide con el que usa hoy la fila de la bandeja
	 * (separadores `·` y con el origen incluido). Se dejó como está en Figma
	 * para este panel; la de la bandeja quedó pendiente de alinear.
	 */
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import FileIcon from '$lib/components/icons/FileIcon.svelte';
	import ImageIcon from '$lib/components/icons/ImageIcon.svelte';
	import { page } from '$app/state';
	import type { Usuario } from '$lib/server/sesion';
	import { formatearTamano } from '$lib/state/bandeja.svelte';
	import { pedirConfigurarNuevoTipo } from '$lib/state/configuracion.svelte';
	import { puedeAdministrar } from '$lib/usuarios/permisos';
	import {
		alternarSeleccionPipeline,
		continuarSinConfiguracion,
		etiquetaDe,
		seResolvioFuera,
		type DocumentoEnPipeline
	} from '$lib/state/pipeline.svelte';

	let { documento }: { documento: DocumentoEnPipeline } = $props();

	// «Configurar» abre la biblioteca de tipos documentales, que solo administran Administrador y Supervisor (NEX-472): al resto
	// se le deja «Continuar sin configuración» y nada más.
	const puedeConfigurar = $derived(puedeAdministrar(page.data.usuario as Usuario | null | undefined));

	const esImagen = $derived(['JPG', 'JPEG', 'PNG', 'TIFF'].includes(documento.extension));
	// `etiquetaDe` y no `ETIQUETA_ESTADO[estado]`: los textos de 'clasificado'
	// y 'procesando' nombran el tipo documental identificado, así que dependen
	// del documento y no solo de su estado.
	const etiqueta = $derived(etiquetaDe(documento));
	/** Lo que dice el renglón en rojo: el error concreto si lo hay; si quedó sin tipo aunque el clasificador reconoció uno (2026-12-21), el motivo; si no, la
	 *  etiqueta del estado. */
	const textoDeError = $derived(
		documento.error ?? (documento.estado === 'no_configurado' && documento.motivoSinTipo ? documento.motivoSinTipo : etiqueta.texto)
	);
	const enProceso = $derived(
		documento.estado === 'en_cola' ||
			documento.estado === 'clasificando' ||
			documento.estado === 'procesando'
	);

	// Figma muestra en las filas duplicadas SOLO el renglón rojo, sin el "Listo"
	// verde: la nota de que se procesó a propósito pesa más que el resultado. Si
	// quedó «En duda» sí se dice, debajo: es algo que hay que atender.
	const esDuplicadoProcesado = $derived(documento.eraDuplicado && documento.estado === 'procesado');

	function fechaCorta(fecha: Date): string {
		const dia = String(fecha.getDate()).padStart(2, '0');
		const mes = String(fecha.getMonth() + 1).padStart(2, '0');
		return `${dia}/${mes}/${fecha.getFullYear()}`;
	}

	function horaCorta(fecha: Date): string {
		return `${String(fecha.getHours()).padStart(2, '0')}:${String(fecha.getMinutes()).padStart(2, '0')}`;
	}
</script>

<div class="rounded-lg border border-border bg-background">
	<div class="flex items-center gap-3 px-3 py-2.5">
	<Checkbox
		checked={documento.seleccionado}
		onCheckedChange={() => alternarSeleccionPipeline(documento.id)}
		aria-label={`Seleccionar ${documento.nombre}`}
	/>

	<span
		class="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card"
	>
		{#if esImagen}
			<ImageIcon />
		{:else}
			<FileIcon />
		{/if}
	</span>

	<div class="min-w-0 flex-1">
		<p class="truncate text-sm font-medium text-foreground">{documento.nombre}</p>
		<!-- "Documento detectado: INE", justo debajo del nombre (2026-09-08, a
		     pedido explícito). Es la versión PERSISTENTE de lo que la etiqueta
		     de estado dice de paso mientras corre ("Clasificado: INE",
		     "Procesando INE"): en cuanto termina, la etiqueta pasa a "Listo" y el
		     tipo dejaba de verse. Solo aparece cuando SÍ se identificó un tipo —
		     con `otro` no hay documento detectado que nombrar, y la etiqueta de
		     estado ("Tipo documental no configurado") ya dice lo que pasó. -->
		{#if documento.tipoDetectado}
			<p class="truncate text-xs text-muted-foreground" data-testid="documento-detectado">
				Documento detectado:
				<span class="font-medium text-foreground">{documento.tipoDetectado}</span>
			</p>
		{/if}
		<p class="text-xs text-muted-foreground">
			{documento.extension} • {formatearTamano(documento.tamanioBytes)} | {fechaCorta(
				documento.agregadoEn
			)} | {horaCorta(documento.agregadoEn)}
		</p>

		{#if esDuplicadoProcesado}
			<p class="mt-0.5 text-xs text-red-500">Duplicado procesado de forma explícita</p>
		{/if}
		{#if etiqueta.tono === 'ok'}
			{#if !esDuplicadoProcesado}
				<p class="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="listo-documento-pipeline">
					<span class="size-1.5 rounded-full bg-green-500"></span>
					{etiqueta.texto}
				</p>
			{/if}
		{:else if etiqueta.tono === 'duda'}
			<!-- Se leyó, pero alguien lo tiene que revisar (2026-12-28): el mismo estado y
			     el mismo motivo que en «Archivos procesados», y en ámbar como allá. -->
			<p
				class="mt-0.5 flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300"
				title="{etiqueta.texto}. Se revisa en «Archivos procesados»."
				data-testid="duda-documento-pipeline"
			>
				<span class="mt-1.25 size-1.5 shrink-0 rounded-full bg-amber-500"></span>
				<span class="line-clamp-2">{etiqueta.texto}</span>
			</p>
		{:else if etiqueta.tono === 'error'}
			<!-- El mensaje concreto le gana a la etiqueta del estado cuando existe:
			     "Falló el procesamiento" no dice nada accionable, y la causa real
			     (documento muy largo, archivo protegido, cuota agotada) ya viene
			     redactada desde el back — ver `_POR_MOTIVO` en routers/ia.py. Se
			     limita a 2 renglones para que una fila no crezca sin control; el
			     mensaje completo se lee al pasar el cursor (title). -->
			<p class="mt-0.5 line-clamp-2 text-xs text-red-500" title={textoDeError} data-testid="error-documento-pipeline">
				{textoDeError}
			</p>
		{:else}
			<p class="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
				<span class="size-1.5 animate-pulse rounded-full bg-primary"></span>
				{etiqueta.texto}
			</p>
		{/if}
	</div>

	<!-- Columna derecha: el porcentaje y, debajo, la etiqueta de origen (Manual /
	     API REST), la misma píldora que trae la fila de la bandeja (2026-10-02,
	     a pedido: "ponla abajo del porcentaje, ambos centrados"). Los dos van
	     centrados entre sí; si no hay porcentaje (en proceso o sin resultado),
	     la etiqueta se queda sola en su lugar. -->
	<div class="flex shrink-0 flex-col items-center gap-1">
		{#if enProceso}
			<span class="text-xs text-muted-foreground" aria-hidden="true">…</span>
		{:else if documento.resultado?.confianza_promedio != null}
			<!-- El PROMEDIO de la confianza de todos los campos (cambio pedido el
			     2026-09-10; antes era el mínimo). Tiene que ser el MISMO número que
			     muestran "Detalle" y "Registro de OT" bajo el rótulo "Nivel de
			     confianza obtenida": que el renglón y el panel del mismo documento
			     dijeran porcentajes distintos sería un error, no un matiz. -->
			<span class="text-xs tabular-nums text-muted-foreground">
				<!-- toFixed(2), NO toFixed(1): con un decimal, 99.98 se imprime como
				     "100.0" — un cien que no existe. En una pantalla cuyo trabajo es
				     decir qué tan confiable fue la lectura, mostrar un 100 falso es
				     justo el error que no se puede permitir. Dos decimales es además
				     la precisión real: el back redondea a 2 al convertir de 0-1 a
				     0-100 (`_a_cien` en servicios/ia.py). -->
				{documento.resultado.confianza_promedio.toFixed(2)}%
			</span>
		{/if}
		<span
			data-testid="origen-documento"
			class="rounded-md border border-border bg-muted px-1.5 py-0.5 text-[10px] leading-none font-medium tracking-wide text-muted-foreground uppercase"
		>
			{documento.origen}
		</span>
	</div>
	</div>

	<!-- Las dos salidas de un documento cuyo tipo no está configurado. Van en su
	     propio renglón, debajo y con su línea divisoria.
	     Antes había además una razón dura para no meterlas arriba: el nombre
	     estaba envuelto en un <button> y un botón anidado en otro es HTML
	     inválido — el navegador deshace el anidamiento y los clics dejan de
	     llegar a quien deben, cosa que ya mordió dos veces en este proyecto.
	     Ese riesgo desapareció el 2026-09-10, cuando la fila dejó de ser
	     clicable; se deja escrito por si algún día se vuelve a envolver. -->
	{#if documento.estado === 'no_configurado' && !seResolvioFuera(documento)}
		<div class="flex items-center justify-end gap-3 border-t border-border px-3 py-2">
			<button
				type="button"
				class="text-xs text-muted-foreground transition-colors hover:text-foreground"
				onclick={() => continuarSinConfiguracion(documento.id)}
			>
				Continuar sin configuración
			</button>
			{#if puedeConfigurar}
				<span class="text-border" aria-hidden="true">|</span>
				<button
					type="button"
					class="text-xs font-medium text-primary transition-colors hover:text-primary/80"
					onclick={pedirConfigurarNuevoTipo}
				>
					Configurar
				</button>
			{/if}
		</div>
	{/if}
</div>
