<script lang="ts">
	/**
	 * Resolver las dudas de un documento DENTRO de su expediente (HU 4 de HITL, NEX-621; Moibe, 2026-12-14: «si, adelante», entrega 1). Va arriba del detalle
	 * del documento (`DatosExtraidosModal`, por su `acciones`) y solo para quien organiza. Dice qué le pasa al documento y ofrece qué hacer:
	 *
	 *  - **Tipo documental repetido** (criterio 7): el expediente trae más de un documento de un tipo que admite uno solo. Se elige cuál SE USA; los demás
	 *    quedan descartados a favor de ese (con quién y cuándo) y se pueden devolver. Pide confirmar antes, aquí mismo.
	 *  - **No se pudo leer / sin datos** (criterio 6): el motivo, y «Volver a procesar» (con el archivo guardado: si ya tiene tipo vuelve a extraer, si no
	 *    vuelve a clasificar; cuesta lo mismo que subirlo), «Reemplazar archivo» (sube otro y descarta este a favor del nuevo) y «Descartar».
	 *  - **Descartar** (criterio 3), en cualquier documento: con un motivo opcional y después de confirmar aquí mismo.
	 *
	 * Lo que termina bien cierra el detalle y lo dice la página con su aviso verde (`alTerminar`); lo que no salió como se esperaba (volver a procesar y que
	 * siga sin leerse) se queda dicho aquí, con el detalle abierto.
	 */
	import { invalidateAll } from '$app/navigation';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import FileX from '@lucide/svelte/icons/file-x';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Upload from '@lucide/svelte/icons/upload';

	import { Button } from '$lib/components/ui/button/index.js';
	import { mensajeDeFallo } from '$lib/documentos/mensajeDeFallo';
	import {
		avisoDeReproceso,
		MAX_MOTIVO_DESCARTE,
		motivoDeEstado,
		type DocumentoDeExpediente,
		type DuplicadoDeTipo
	} from '$lib/expedientes/expedientes';
	import { ACEPTAR_ATRIBUTO, motivoDeRechazo } from '$lib/expedientes/subida';

	let {
		documento,
		expediente,
		repetido = null,
		alTerminar
	}: {
		documento: DocumentoDeExpediente;
		expediente: { id: string; nombre: string };
		/** El grupo de tipo repetido en el que está este documento, si está en uno (`duplicados` del expediente). */
		repetido?: DuplicadoDeTipo | null;
		/** Algo terminó bien: la página cierra el detalle, se pone al día y lo dice. */
		alTerminar: (aviso: { testid: string; titulo: string; cuerpo: string }) => void;
	} = $props();

	const base = $derived(`/api/expedientes/${encodeURIComponent(expediente.id)}`);
	const sinLeer = $derived(!documento.verificacion || documento.verificacion.estado === 'no_se_pudo_leer');
	const motivo = $derived(
		!documento.verificacion
			? documento.tipoDocumental
				? 'Se clasificó, pero todavía no tiene datos extraídos.'
				: 'No se reconoció como ninguno de los tipos documentales activos y no tiene datos extraídos.'
			: `${motivoDeEstado(documento.verificacion)}.`
	);

	let ocupado = $state<null | 'usar' | 'reproceso' | 'reemplazo' | 'descarte'>(null);
	let error = $state('');
	/** Lo que dejó dicho un reproceso que no terminó como se esperaba. */
	let nota = $state<{ titulo: string; cuerpo: string } | null>(null);
	/** El documento del tipo repetido que se va a usar, mientras se confirma. */
	let aUsar = $state<{ id: string; nombre: string | null } | null>(null);
	let confirmandoDescarte = $state(false);
	let motivoDescarte = $state('');
	let entradaArchivo = $state<HTMLInputElement | null>(null);

	const nombreDe = (d: { id: string; nombre: string | null }) => d.nombre ?? 'documento sin nombre';
	const otrosQue = (id: string) => (repetido?.documentos ?? []).filter((d) => d.id !== id);

	async function pedir(ruta: string, init: RequestInit): Promise<Record<string, unknown> | null> {
		error = '';
		try {
			const r = await fetch(ruta, init);
			const cuerpo = await r.json().catch(() => null);
			if (!r.ok) {
				error = mensajeDeFallo(cuerpo, r.status, 'al hacerlo');
				if (r.status === 404 || r.status === 409) void invalidateAll();
				return null;
			}
			return cuerpo ?? {};
		} catch {
			error = 'No se pudo contactar al servidor. Revisa tu conexión e intenta de nuevo.';
			return null;
		}
	}

	const json = (cuerpo: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });

	async function usar() {
		const elegido = aUsar;
		if (!elegido || ocupado) return;
		ocupado = 'usar';
		const r = await pedir(`${base}/tipos-repetidos/eleccion`, json({ documento: elegido.id }));
		ocupado = null;
		if (!r) return;
		const fuera = otrosQue(elegido.id).map((d) => `«${nombreDe(d)}»`);
		aUsar = null;
		alTerminar({
			testid: 'tipo-repetido-resuelto',
			titulo: 'Tipo documental resuelto',
			cuerpo: `Se usa «${nombreDe(elegido)}» como ${repetido?.tipoNombre ? `«${repetido.tipoNombre}»` : 'su tipo'}. ${fuera.length === 1 ? `${fuera[0]} quedó descartado` : `${fuera.join(', ')} quedaron descartados`}: puedes devolverlo desde «Descartados».`
		});
	}

	async function reprocesar() {
		if (ocupado) return;
		ocupado = 'reproceso';
		nota = null;
		const r = await pedir(`${base}/documentos/${encodeURIComponent(documento.id)}/reproceso`, { method: 'POST' });
		ocupado = null;
		if (!r) return;
		const aviso = avisoDeReproceso(documento.nombreOriginal, r as Parameters<typeof avisoDeReproceso>[1]);
		if (aviso.bien) alTerminar({ testid: 'documento-reprocesado', titulo: aviso.titulo, cuerpo: aviso.cuerpo });
		else {
			nota = { titulo: aviso.titulo, cuerpo: aviso.cuerpo };
			void invalidateAll();
		}
	}

	async function reemplazar(e: Event) {
		const entrada = e.currentTarget as HTMLInputElement;
		const archivo = entrada.files?.[0];
		entrada.value = '';
		if (!archivo || ocupado) return;
		const rechazo = motivoDeRechazo(archivo);
		if (rechazo) {
			error = `«${archivo.name}» no se puede subir: ${rechazo}`;
			return;
		}
		ocupado = 'reemplazo';
		nota = null;
		const forma = new FormData();
		forma.append('archivo', archivo, archivo.name);
		const r = await pedir(`${base}/documentos/${encodeURIComponent(documento.id)}/reemplazo`, { method: 'POST', body: forma });
		ocupado = null;
		if (!r) return;
		const extraido = (r.extraccion as { estado?: string } | undefined)?.estado === 'extraido';
		alTerminar({
			testid: 'documento-reemplazado',
			titulo: 'Archivo reemplazado',
			cuerpo: `«${archivo.name}» entró en lugar de «${documento.nombreOriginal}»${extraido ? ' y ya tiene sus datos' : ''}. El de antes quedó en «Descartados».`
		});
	}

	async function descartar() {
		if (ocupado) return;
		ocupado = 'descarte';
		const r = await pedir(`${base}/documentos/${encodeURIComponent(documento.id)}/descarte`, json({ motivo: motivoDescarte.trim() || undefined }));
		ocupado = null;
		if (!r) return;
		confirmandoDescarte = false;
		alTerminar({
			testid: 'documento-descartado',
			titulo: 'Documento descartado',
			cuerpo: `«${documento.nombreOriginal}» salió de «${expediente.nombre}» y quedó en «Descartados». El archivo no se borró: puedes devolverlo.`
		});
	}
</script>

<div class="flex flex-col gap-2" data-testid="resolver-duda">
	{#if repetido}
		<!-- Criterio 7: el tipo admite uno solo y hay varios. -->
		<div class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 dark:border-amber-800 dark:bg-amber-950/40" data-testid="resolver-tipo-repetido">
			<p class="flex items-center gap-1.5 text-sm font-medium text-amber-900 dark:text-amber-100">
				<CircleAlert class="size-4 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden="true" />
				Tipo documental repetido
			</p>
			<p class="mt-0.5 text-xs text-amber-800 dark:text-amber-200">
				Este expediente tiene {repetido.documentos.length} documentos de «{repetido.tipoNombre ?? 'este tipo'}» y ese tipo admite uno solo. Elige cuál se usa: los demás
				quedan descartados y se pueden devolver.
			</p>
			{#if aUsar}
				{@const fuera = otrosQue(aUsar.id)}
				<div class="mt-2 rounded-md border border-amber-300 bg-card px-3 py-2 dark:border-amber-700" data-testid="confirmar-usar" role="group" aria-label="Confirmar cuál se usa">
					<p class="text-xs text-foreground">
						Se usará <span class="font-medium">«{nombreDe(aUsar)}»</span>. {fuera.length === 1 ? 'Quedará descartado' : 'Quedarán descartados'}:
						{fuera.map((d) => `«${nombreDe(d)}»`).join(', ')}.
					</p>
					<div class="mt-2 flex flex-wrap gap-2">
						<Button size="sm" class="h-7 px-3" disabled={ocupado !== null} onclick={usar} data-testid="confirmar-usar-si">
							{#if ocupado === 'usar'}<LoaderCircle class="size-3.5 animate-spin" />{/if}
							Usar «{nombreDe(aUsar)}»
						</Button>
						<Button size="sm" variant="outline" class="h-7 px-3" disabled={ocupado !== null} onclick={() => (aUsar = null)} data-testid="confirmar-usar-no">Cancelar</Button>
					</div>
				</div>
			{:else}
				<ul class="mt-2 flex flex-col gap-1.5" data-testid="opciones-tipo-repetido">
					{#each repetido.documentos as d (d.id)}
						<li class="flex items-center justify-between gap-3 rounded-md border border-amber-200 bg-card px-2.5 py-1.5 dark:border-amber-800" data-testid="opcion-tipo-repetido" data-documento-id={d.id}>
							<span class="min-w-0 truncate text-xs text-foreground" title={nombreDe(d)}>
								{nombreDe(d)}
								{#if d.id === documento.id}<span class="text-muted-foreground"> · el que estás viendo</span>{/if}
							</span>
							<Button size="sm" variant="outline" class="h-7 shrink-0 px-3" disabled={ocupado !== null} onclick={() => (aUsar = d)} data-testid="usar-este">Usar este</Button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	{/if}

	{#if sinLeer && !repetido}
		<!-- Criterio 6: no se pudo leer (o nunca se extrajo). -->
		<div class="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 dark:border-red-900 dark:bg-red-950/40" data-testid="resolver-sin-leer">
			<p class="flex items-center gap-1.5 text-sm font-medium text-red-900 dark:text-red-100">
				<FileX class="size-4 shrink-0 text-red-600 dark:text-red-300" aria-hidden="true" />
				{documento.verificacion ? 'No se pudo leer' : 'Sin datos extraídos'}
			</p>
			<p class="mt-0.5 text-xs text-red-800 dark:text-red-200" data-testid="resolver-motivo">{motivo}</p>
			<div class="mt-2 flex flex-wrap gap-2">
				<Button size="sm" variant="outline" class="h-7 gap-1.5 bg-card px-3" disabled={ocupado !== null} onclick={reprocesar} data-testid="volver-a-procesar">
					{#if ocupado === 'reproceso'}<LoaderCircle class="size-3.5 animate-spin" />{:else}<RefreshCw class="size-3.5" />{/if}
					Volver a procesar
				</Button>
				<Button size="sm" variant="outline" class="h-7 gap-1.5 bg-card px-3" disabled={ocupado !== null} onclick={() => entradaArchivo?.click()} data-testid="reemplazar-archivo">
					{#if ocupado === 'reemplazo'}<LoaderCircle class="size-3.5 animate-spin" />{:else}<Upload class="size-3.5" />{/if}
					Reemplazar archivo
				</Button>
				<input bind:this={entradaArchivo} type="file" accept={ACEPTAR_ATRIBUTO} class="hidden" onchange={reemplazar} data-testid="reemplazar-archivo-entrada" />
			</div>
			{#if ocupado === 'reproceso' || ocupado === 'reemplazo'}
				<p class="mt-1.5 text-[11px] text-red-800 dark:text-red-200" role="status">Procesando el documento; puede tardar hasta un minuto.</p>
			{/if}
		</div>
	{/if}

	{#if nota}
		<p class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100" role="status" data-testid="resolver-nota">
			<span class="font-medium">{nota.titulo}.</span>
			{nota.cuerpo}
		</p>
	{/if}

	<!-- Criterio 3: descartar, en cualquier documento, después de confirmar aquí mismo. -->
	{#if confirmandoDescarte}
		<div class="rounded-lg border border-border bg-muted/40 px-3 py-2.5" data-testid="confirmar-descarte" role="group" aria-label="Confirmar el descarte">
			<p class="text-xs text-foreground">
				<span class="font-medium">«{documento.nombreOriginal}»</span> saldrá de «{expediente.nombre}» y quedará en «Descartados», con tu nombre y la fecha. El archivo no se
				borra y lo puedes devolver.
			</p>
			<label class="mt-2 block text-xs text-muted-foreground" for="motivo-descarte-{documento.id}">Motivo (opcional)</label>
			<input
				id="motivo-descarte-{documento.id}"
				type="text"
				maxlength={MAX_MOTIVO_DESCARTE}
				bind:value={motivoDescarte}
				placeholder="Por ejemplo: es de otro cliente"
				class="mt-1 h-8 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
				data-testid="motivo-descarte"
			/>
			<div class="mt-2 flex flex-wrap gap-2">
				<Button size="sm" variant="destructive" class="h-7 px-3" disabled={ocupado !== null} onclick={descartar} data-testid="confirmar-descarte-si">
					{#if ocupado === 'descarte'}<LoaderCircle class="size-3.5 animate-spin" />{/if}
					Descartar
				</Button>
				<Button size="sm" variant="outline" class="h-7 px-3" disabled={ocupado !== null} onclick={() => (confirmandoDescarte = false)} data-testid="confirmar-descarte-no">Cancelar</Button>
			</div>
		</div>
	{:else}
		<div class="flex justify-end">
			<button
				type="button"
				class="flex items-center gap-1 text-xs text-destructive underline-offset-2 hover:underline disabled:opacity-50 dark:text-red-300"
				disabled={ocupado !== null}
				onclick={() => {
					motivoDescarte = '';
					confirmandoDescarte = true;
				}}
				data-testid="descartar-documento"
			>
				<Trash2 class="size-3" aria-hidden="true" />
				Descartar este documento
			</button>
		</div>
	{/if}

	{#if error}
		<p class="rounded-lg bg-destructive/5 px-3 py-2 text-xs text-destructive" role="alert" data-testid="resolver-error">{error}</p>
	{/if}
</div>
