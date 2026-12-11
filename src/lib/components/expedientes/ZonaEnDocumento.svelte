<script lang="ts" module>
	import { abrirPdf, type PdfAbierto } from '$lib/documentos/paginasPdf';

	type Abierto = { clase: 'pdf'; pdf: PdfAbierto } | { clase: 'imagen'; blob: Blob } | { clase: 'otro' };

	/** Los últimos documentos abiertos: pasar de un campo a otro del mismo documento no vuelve a bajarlo ni a abrirlo. */
	const abiertos = new Map<string, Promise<Abierto>>();
	const MAX_ABIERTOS = 2;

	function abrir(documentoId: string): Promise<Abierto> {
		const ya = abiertos.get(documentoId);
		if (ya) {
			abiertos.delete(documentoId);
			abiertos.set(documentoId, ya);
			return ya;
		}
		const promesa = (async (): Promise<Abierto> => {
			const r = await fetch(`/api/documentos/${encodeURIComponent(documentoId)}/abrir`);
			if (!r.ok) throw new Error(`El archivo respondió ${r.status}.`);
			const tipo = (r.headers.get('content-type') ?? '').toLowerCase();
			if (tipo.includes('pdf')) return { clase: 'pdf', pdf: await abrirPdf(await r.arrayBuffer()) };
			if (/^image\/(png|jpe?g|webp|gif)/.test(tipo)) return { clase: 'imagen', blob: await r.blob() };
			return { clase: 'otro' };
		})();
		promesa.catch(() => abiertos.delete(documentoId));
		abiertos.set(documentoId, promesa);
		while (abiertos.size > MAX_ABIERTOS) {
			const [viejo, p] = abiertos.entries().next().value as [string, Promise<Abierto>];
			abiertos.delete(viejo);
			p.then((a) => (a.clase === 'pdf' ? a.pdf.cerrar() : undefined)).catch(() => undefined);
		}
		return promesa;
	}
</script>

<script lang="ts">
	/**
	 * El documento ORIGINAL con la zona de donde salió un campo resaltada (HU 1 de HITL, NEX-618, criterio 2; Moibe, 2026-12-11: «sí, dale a las 4 así»).
	 * nexus_back dice, por campo, la página y la caja de la línea de donde salió el valor (`zona`, en fracciones de la página); aquí se pinta esa
	 * página —de un PDF con pdf.js, una imagen tal cual— y encima un recuadro ámbar que se trae a la vista. Si del campo solo se sabe la página, se
	 * enseña la página sin recuadro y se dice. La caja es la de la LÍNEA entera donde está el valor, no solo la del valor.
	 */
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import X from '@lucide/svelte/icons/x';

	import type { ZonaDeCampo } from '$lib/expedientes/datosExtraidos';

	let {
		documentoId,
		campo,
		zona,
		pagina,
		alCerrar
	}: {
		documentoId: string;
		/** El nombre del campo, para el título. */
		campo: string;
		zona: ZonaDeCampo | null;
		/** La página del campo cuando no hay zona (o la de la zona). */
		pagina: number;
		alCerrar: () => void;
	} = $props();

	let url = $state<string | null>(null);
	let fase = $state<'cargando' | 'listo' | 'error' | 'no-soportado'>('cargando');
	let recuadro = $state<HTMLElement | null>(null);

	$effect(() => {
		const id = documentoId;
		const n = zona?.pagina ?? pagina;
		let vigente = true;
		let propia: string | null = null;
		fase = 'cargando';
		url = null;
		abrir(id)
			.then(async (a) => {
				if (a.clase === 'otro') {
					if (vigente) fase = 'no-soportado';
					return;
				}
				const blob = a.clase === 'pdf' ? await a.pdf.renderizar(n) : a.blob;
				if (!vigente) return;
				propia = URL.createObjectURL(blob);
				url = propia;
				fase = 'listo';
			})
			.catch(() => {
				if (vigente) fase = 'error';
			});
		return () => {
			vigente = false;
			if (propia) URL.revokeObjectURL(propia);
		};
	});

	/** La caja con un pequeño margen, en porcentaje de la página y sin salirse de ella. */
	const caja = $derived.by(() => {
		if (!zona) return null;
		const m = 0.004;
		const x = Math.max(0, zona.x - m);
		const y = Math.max(0, zona.y - m);
		return { x: x * 100, y: y * 100, ancho: Math.min(1 - x, zona.ancho + 2 * m) * 100, alto: Math.min(1 - y, zona.alto + 2 * m) * 100 };
	});

	function alPintar() {
		recuadro?.scrollIntoView({ block: 'center', inline: 'center' });
	}
</script>

<section class="flex min-h-0 min-w-0 flex-col rounded-lg border border-border bg-muted/30" data-testid="zona-en-documento" aria-label="El documento original, con la zona de {campo}">
	<header class="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
		<div class="min-w-0 flex-1">
			<p class="truncate text-xs font-medium text-foreground" data-testid="zona-campo">{campo}</p>
			<p class="text-[11px] text-muted-foreground" data-testid="zona-pagina">
				Página {zona?.pagina ?? pagina}{zona ? ' · de aquí salió el valor' : ' · no se sabe la zona exacta; esta es su página'}
			</p>
		</div>
		<button
			type="button"
			class="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
			onclick={alCerrar}
			data-testid="zona-cerrar"
		>
			<X class="size-4" aria-hidden="true" />
			<span class="sr-only">Cerrar el documento</span>
		</button>
	</header>
	<div class="min-h-48 flex-1 overflow-auto p-2">
		{#if fase === 'cargando'}
			<p class="flex items-center justify-center gap-2 py-16 text-xs text-muted-foreground"><LoaderCircle class="size-4 animate-spin" aria-hidden="true" />Abriendo el documento…</p>
		{:else if fase === 'error'}
			<p class="py-16 text-center text-xs text-destructive" role="alert" data-testid="zona-error">No se pudo abrir el documento. Intenta de nuevo.</p>
		{:else if fase === 'no-soportado'}
			<p class="py-16 text-center text-xs text-muted-foreground" data-testid="zona-no-soportado">Este tipo de archivo no se puede enseñar aquí.</p>
		{:else if url}
			<div class="relative">
				<img src={url} alt="Página {zona?.pagina ?? pagina} del documento" class="block w-full rounded-sm border border-border bg-white" onload={alPintar} data-testid="zona-imagen" />
				{#if caja}
					<div
						bind:this={recuadro}
						class="pointer-events-none absolute rounded-sm border-2 border-amber-500 bg-amber-300/25 ring-2 ring-amber-500/20"
						style="left: {caja.x}%; top: {caja.y}%; width: {caja.ancho}%; height: {caja.alto}%;"
						data-testid="zona-recuadro"
					></div>
				{/if}
			</div>
		{/if}
	</div>
</section>
