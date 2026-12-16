<script lang="ts">
	/**
	 * Los ejemplos CANDIDATOS de un tipo documental (HU 8 de HITL, NEX-625; conserva HU-074): documentos que alguien revisó en su expediente y dejó
	 * como candidato, con sus valores ya validados. Aquí quien administra el tipo los revisa y los ACTIVA —pasan a ser un documento de ejemplo más,
	 * ya etiquetado con esos valores, igual que uno cargado y etiquetado a mano— o los descarta. Mientras esperan no cuentan en la medición ni
	 * cambian nada.
	 *
	 * Activar usa el mismo camino que cargar un ejemplo: el archivo ya está en el almacén, así que solo se agrega al tipo (con la vista de su
	 * página 1 si es PDF), se espera a que el catálogo se guarde y entonces el servidor deja sus valores como etiquetas.
	 */
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import GraduationCap from '@lucide/svelte/icons/graduation-cap';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';

	import { Button } from '$lib/components/ui/button/index.js';
	import ConfirmarAccion from '$lib/components/ui/confirmar/ConfirmarAccion.svelte';
	import { subirAlAlmacen } from '$lib/almacen/subir';
	import { pdfDeEjemplo } from '$lib/documentos/paginasPdf';
	import { fechaHoraDe } from '$lib/expedientes/datosExtraidos';
	import { avisarExito } from '$lib/state/avisos.svelte';
	import { agregarDocumentoEjemplo, borrarDocumentoEjemplo, estadoBiblioteca, vaciarGuardado } from '$lib/state/configuracion.svelte';

	type CampoDeCandidato = {
		ruta: string;
		etiqueta: string;
		valor: string | null;
		extraido: string | null;
		origen: 'corregido' | 'confirmado' | 'ausente' | string;
		revisado: 'corregido' | 'esta_bien' | null;
		vigente: boolean;
	};
	type Candidato = {
		id: string;
		registradoEn: string | null;
		registradoPorNombre: string | null;
		corregidos: number;
		confirmados: number;
		reclasificado: boolean;
		antes: string | null;
		documento: { id: string; nombre: string; mime: string; rutaRelativa: string; sha256: string; tamanoBytes: number };
		expediente: { id: string; nombre: string } | null;
		campos: CampoDeCandidato[];
	};

	let {
		tipoId,
		nombreTipo,
		alActivar
	}: {
		tipoId: string;
		nombreTipo: string;
		/** Tras activar uno: el id del documento de ejemplo nuevo (para seleccionarlo y volver a leer las etiquetas). */
		alActivar: (idEjemplo: string) => void;
	} = $props();

	let candidatos = $state<Candidato[]>([]);
	let error = $state('');
	let abiertos = $state<Record<string, boolean>>({});
	let ocupado = $state<string | null>(null);
	let aDescartar = $state<Candidato | null>(null);

	async function cargar() {
		try {
			const r = await fetch(`/api/tipos-documentales/${encodeURIComponent(tipoId)}/candidatos`);
			const cuerpo = await r.json().catch(() => null);
			// Un tipo recién creado que todavía no llega al servidor contesta 404: no hay candidatos que enseñar, y no es un error.
			if (r.ok && Array.isArray(cuerpo?.candidatos)) candidatos = cuerpo.candidatos as Candidato[];
			else candidatos = [];
		} catch {
			candidatos = [];
		}
	}

	$effect(() => {
		void tipoId;
		candidatos = [];
		error = '';
		void cargar();
	});

	function resumenDe(c: Candidato): string {
		const partes: string[] = [];
		if (c.corregidos > 0) partes.push(c.corregidos === 1 ? '1 valor corregido' : `${c.corregidos} valores corregidos`);
		if (c.confirmados > 0) partes.push(c.confirmados === 1 ? '1 confirmado sin cambios' : `${c.confirmados} confirmados sin cambios`);
		if (c.reclasificado) partes.push(c.antes ? `tipo cambiado a mano (antes «${c.antes}»)` : 'tipo elegido a mano');
		if (partes.length === 0) partes.push('sin correcciones');
		return partes.join(' · ');
	}

	function comoSeReviso(c: CampoDeCandidato): string {
		if (c.origen === 'corregido') return c.extraido ? `Corregido (se había leído «${c.extraido}»)` : 'Corregido (no se había leído)';
		if (c.revisado === 'esta_bien') return c.valor === null ? 'Confirmado: el documento no lo trae' : 'Confirmado sin cambios';
		return c.valor === null ? 'Sin valor' : 'Como se leyó';
	}

	async function activar(c: Candidato) {
		if (ocupado) return;
		ocupado = c.id;
		error = '';
		let idEjemplo: string | null = null;
		try {
			const esPdf = c.documento.mime === 'application/pdf';
			let vista: { rutaRelativa: string; mime: string } | null = null;
			let paginas: number | undefined;
			if (esPdf) {
				// Igual que al cargar un ejemplo: la página 1 como imagen es la vista rápida de las demás pantallas.
				const pdf = await pdfDeEjemplo({ rutaRelativa: c.documento.rutaRelativa, mime: c.documento.mime });
				paginas = pdf.numPaginas;
				const png = await pdf.renderizar(1);
				const subida = await subirAlAlmacen(png, `${c.documento.nombre}.png`);
				if (!subida.ok) {
					error = subida.mensaje;
					return;
				}
				vista = subida.puntero;
			}
			idEjemplo = agregarDocumentoEjemplo(tipoId, {
				nombre: c.documento.nombre,
				tipo: esPdf ? 'PDF' : (c.documento.mime.split('/')[1] ?? '').toUpperCase(),
				tamanoBytes: c.documento.tamanoBytes,
				rutaRelativa: c.documento.rutaRelativa,
				sha256: c.documento.sha256,
				mime: c.documento.mime,
				...(vista ? { rutaVista: vista.rutaRelativa, mimeVista: vista.mime } : {}),
				...(paginas ? { paginas } : {})
			});
			if (!idEjemplo) {
				error = 'No se encontró el tipo documental.';
				return;
			}
			// El servidor busca el documento de ejemplo en el tipo que TIENE guardado: hay que esperar a que llegue.
			await vaciarGuardado();
			if (estadoBiblioteca.falloAlGuardar) {
				borrarDocumentoEjemplo(tipoId, idEjemplo);
				error = 'No se pudo guardar el tipo documental; el candidato sigue esperando.';
				return;
			}
			const r = await fetch(`/api/tipos-documentales/${encodeURIComponent(tipoId)}/candidatos/${encodeURIComponent(c.id)}/activacion`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ ejemplo: idEjemplo })
			});
			const cuerpo = await r.json().catch(() => null);
			if (!r.ok) {
				borrarDocumentoEjemplo(tipoId, idEjemplo);
				error = cuerpo?.mensaje ?? 'No se pudo activar el candidato. Intenta de nuevo.';
				if (r.status === 404 || r.status === 409) await cargar();
				return;
			}
			candidatos = candidatos.filter((x) => x.id !== c.id);
			avisarExito('Ejemplo activado', `«${c.documento.nombre}» ya es un documento de ejemplo de «${nombreTipo}», etiquetado con sus valores revisados.`);
			alActivar(idEjemplo);
		} catch {
			if (idEjemplo) borrarDocumentoEjemplo(tipoId, idEjemplo);
			error = 'No se pudo preparar el documento. Intenta de nuevo.';
		} finally {
			ocupado = null;
		}
	}

	async function descartar() {
		const c = aDescartar;
		aDescartar = null;
		if (!c || ocupado) return;
		ocupado = c.id;
		error = '';
		try {
			const r = await fetch(`/api/tipos-documentales/${encodeURIComponent(tipoId)}/candidatos/${encodeURIComponent(c.id)}/descarte`, { method: 'POST' });
			const cuerpo = await r.json().catch(() => null);
			if (!r.ok) {
				error = cuerpo?.mensaje ?? 'No se pudo descartar el candidato. Intenta de nuevo.';
				if (r.status === 404 || r.status === 409) await cargar();
				return;
			}
			candidatos = candidatos.filter((x) => x.id !== c.id);
			avisarExito('Candidato descartado', `«${c.documento.nombre}» no se usará como ejemplo. Se puede registrar otra vez desde su expediente.`);
		} catch {
			error = 'No se pudo contactar al servidor. Revisa tu conexión e intenta de nuevo.';
		} finally {
			ocupado = null;
		}
	}
</script>

{#if candidatos.length > 0}
	<section class="mb-6 rounded-xl border border-border bg-card p-4" data-testid="candidatos-de-tipo">
		<div class="flex items-start gap-3">
			<span class="flex size-8 shrink-0 items-center justify-center rounded-full border border-border text-primary">
				<GraduationCap class="size-4" aria-hidden="true" />
			</span>
			<div class="min-w-0">
				<h4 class="text-sm font-semibold text-foreground">
					Candidatos desde la revisión <span class="font-normal text-muted-foreground tabular-nums">({candidatos.length})</span>
				</h4>
				<p class="mt-0.5 max-w-2xl text-xs text-muted-foreground">
					Documentos que alguien ya revisó en su expediente y propuso como ejemplo. Todavía no cuentan: al activar uno pasa a ser un documento de
					ejemplo más, ya etiquetado con sus valores revisados.
				</p>
			</div>
		</div>
		{#if error}
			<p class="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200" role="alert" data-testid="candidatos-error">{error}</p>
		{/if}
		<ul class="mt-3 flex flex-col divide-y divide-border">
			{#each candidatos as c (c.id)}
				{@const vigentes = c.campos.filter((x) => x.vigente)}
				{@const fuera = c.campos.length - vigentes.length}
				<li class="py-3" data-testid="candidato" data-documento={c.documento.id}>
					<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
						<div class="min-w-0 flex-1">
							<p class="truncate text-sm font-medium text-foreground" title={c.documento.nombre}>{c.documento.nombre}</p>
							<p class="mt-0.5 text-xs text-muted-foreground">
								{c.expediente ? `Expediente «${c.expediente.nombre}» · ` : ''}lo registró {c.registradoPorNombre ?? 'alguien de tu organización'}{c.registradoEn ? ` el ${fechaHoraDe(c.registradoEn)}` : ''}
							</p>
							<p class="mt-0.5 text-xs text-foreground" data-testid="candidato-resumen">{resumenDe(c)}</p>
						</div>
						<a
							class="text-xs font-medium text-primary underline-offset-2 hover:underline dark:text-blue-300"
							href="/api/documentos/{encodeURIComponent(c.documento.id)}/abrir"
							target="_blank"
							rel="noopener">Ver documento</a
						>
						<Button type="button" variant="link" class="h-8 px-2 text-muted-foreground" data-testid="candidato-descartar" disabled={ocupado !== null} onclick={() => (aDescartar = c)}>
							Descartar
						</Button>
						<Button type="button" class="h-8 gap-2 px-3" data-testid="candidato-activar" disabled={ocupado !== null || vigentes.length === 0} title={vigentes.length === 0 ? 'Ninguno de sus campos es hoy un campo de este tipo' : undefined} onclick={() => activar(c)}>
							{#if ocupado === c.id}<LoaderCircle class="size-3.5 animate-spin" />{/if}
							Activar como ejemplo
						</Button>
					</div>
					<button
						type="button"
						class="mt-2 flex items-center gap-1.5 rounded-sm text-xs font-medium text-muted-foreground hover:text-foreground"
						aria-expanded={!!abiertos[c.id]}
						data-testid="candidato-ver-valores"
						onclick={() => (abiertos[c.id] = !abiertos[c.id])}
					>
						<ChevronDown class="size-3.5 shrink-0 transition-transform {abiertos[c.id] ? '' : '-rotate-90'}" aria-hidden="true" />
						Ver sus {vigentes.length} {vigentes.length === 1 ? 'valor' : 'valores'}
					</button>
					{#if abiertos[c.id]}
						<dl class="mt-1.5 rounded-lg border border-border" data-testid="candidato-valores">
							{#each vigentes as campo (campo.ruta)}
								<div class="flex flex-wrap gap-x-4 gap-y-0.5 border-b border-border px-3 py-1.5 text-xs last:border-b-0">
									<dt class="w-48 shrink-0 text-muted-foreground">{campo.etiqueta}</dt>
									<dd class="min-w-0 flex-1 wrap-break-word text-foreground">{campo.valor ?? '—'}</dd>
									<dd class="w-full text-[11px] sm:w-64 {campo.origen === 'corregido' ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground'}">{comoSeReviso(campo)}</dd>
								</div>
							{/each}
						</dl>
						{#if fuera > 0}
							<p class="mt-1 text-[11px] text-muted-foreground">
								{fuera === 1 ? '1 dato ya no es un campo de este tipo y no se usará.' : `${fuera} datos ya no son campos de este tipo y no se usarán.`}
							</p>
						{/if}
					{/if}
				</li>
			{/each}
		</ul>
	</section>
{/if}

<ConfirmarAccion
	abierto={aDescartar !== null}
	titulo="¿Descartar este candidato?"
	mensaje={`«${aDescartar?.documento.nombre ?? ''}» no se usará como ejemplo de «${nombreTipo}». El documento y sus datos no se tocan, y se puede registrar otra vez desde su expediente.`}
	etiquetaConfirmar="Sí, descartar"
	variante="neutral"
	onConfirmar={descartar}
	onCerrar={() => (aDescartar = null)}
/>
