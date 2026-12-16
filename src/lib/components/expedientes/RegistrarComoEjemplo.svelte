<script lang="ts">
	/**
	 * «Registrar como ejemplo» (HU 8 de HITL, NEX-625; conserva HU-074): en el detalle de un documento ya revisado, dejarlo como ejemplo CANDIDATO de
	 * su tipo documental, con sus valores validados. No cambia nada de la extracción: espera a que quien administra el tipo lo active o lo descarte
	 * en Configuración › «Ejemplo documental».
	 *
	 * El servidor dice si se puede y, si no, por qué (genérico, sin tipo reconocido, campos por revisar…): aquí solo se enseña. Un valor corregido
	 * cuenta como corrección; uno al que solo se le dijo «Está bien» se dice aparte, como confirmado sin cambios.
	 */
	import GraduationCap from '@lucide/svelte/icons/graduation-cap';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';

	import { Button } from '$lib/components/ui/button/index.js';
	import { fechaHoraDe } from '$lib/expedientes/datosExtraidos';
	import { avisarExito } from '$lib/state/avisos.svelte';

	type Situacion = {
		puede: boolean;
		bloqueo: { codigo: string; mensaje: string } | null;
		tipoDocumental: { id: string; nombre: string } | null;
		resumen: { campos: number; corregidos: number; confirmados: number; reclasificado: boolean; antes: string | null };
		candidato: { id: string; estado: string; registradoEn: string | null; registradoPorNombre: string | null } | null;
	};

	let {
		documentoId,
		nombre,
		marca,
		cambiosSinGuardar = 0
	}: {
		documentoId: string;
		nombre: string;
		/** Cambia cuando cambian los datos del documento (una corrección, un «Está bien», reabrir): se vuelve a preguntar si se puede. */
		marca?: unknown;
		/** Lo escrito sin guardar en «Revisar campos»: con eso pendiente no se registra (la foto no lo llevaría). */
		cambiosSinGuardar?: number;
	} = $props();

	let situacion = $state<Situacion | null>(null);
	let confirmando = $state(false);
	let registrando = $state(false);
	let error = $state('');

	let pedidas = 0;
	$effect(() => {
		void marca;
		const id = documentoId;
		const esta = ++pedidas;
		confirmando = false;
		error = '';
		fetch(`/api/documentos/${encodeURIComponent(id)}/ejemplo-candidato`)
			.then(async (r) => {
				const cuerpo = await r.json().catch(() => null);
				if (esta !== pedidas) return;
				situacion = r.ok && cuerpo ? (cuerpo as Situacion) : null;
			})
			.catch(() => {
				if (esta === pedidas) situacion = null;
			});
	});

	const tipo = $derived(situacion?.tipoDocumental?.nombre ?? '');
	/** «2 valores corregidos · 3 confirmados sin cambios · tipo cambiado (antes «X»)». */
	const resumen = $derived.by(() => {
		const r = situacion?.resumen;
		if (!r) return '';
		const partes: string[] = [];
		if (r.corregidos > 0) partes.push(r.corregidos === 1 ? '1 valor corregido' : `${r.corregidos} valores corregidos`);
		if (r.confirmados > 0) partes.push(r.confirmados === 1 ? '1 confirmado sin cambios' : `${r.confirmados} confirmados sin cambios`);
		if (r.reclasificado) partes.push(r.antes ? `tipo cambiado a mano (antes «${r.antes}»)` : 'tipo elegido a mano');
		if (partes.length === 0) partes.push('sin correcciones');
		return partes.join(' · ');
	});
	const estado = $derived(situacion?.bloqueo?.codigo === 'registrado' ? 'registrado' : situacion?.bloqueo?.codigo === 'ya_es_ejemplo' ? 'ejemplo' : situacion?.puede ? 'puede' : 'bloqueado');

	async function registrar() {
		if (registrando) return;
		registrando = true;
		error = '';
		try {
			const r = await fetch(`/api/documentos/${encodeURIComponent(documentoId)}/ejemplo-candidato`, { method: 'POST' });
			const cuerpo = await r.json().catch(() => null);
			if (!r.ok || !cuerpo) {
				error = cuerpo?.mensaje ?? 'No se pudo registrar como ejemplo. Intenta de nuevo.';
				// Si dejó de poderse (alguien más lo registró, quedó un campo por revisar), se vuelve a preguntar para decir el motivo de ahora.
				if (r.status === 409) {
					const rs = await fetch(`/api/documentos/${encodeURIComponent(documentoId)}/ejemplo-candidato`).catch(() => null);
					const nueva = rs?.ok ? await rs.json().catch(() => null) : null;
					if (nueva) {
						situacion = nueva as Situacion;
						error = '';
					}
				}
				return;
			}
			situacion = cuerpo as Situacion;
			avisarExito('Registrado como ejemplo candidato', `«${nombre}» quedó como ejemplo candidato de «${tipo}». Quien administra el tipo decide si lo activa.`);
		} catch {
			error = 'No se pudo contactar al servidor. Revisa tu conexión e intenta de nuevo.';
		} finally {
			registrando = false;
			confirmando = false;
		}
	}
</script>

{#if situacion}
	<div class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs" data-testid="ejemplo-candidato" data-estado={estado}>
		<GraduationCap class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
		{#if estado === 'registrado'}
			<p class="min-w-0 flex-1 text-foreground" data-testid="ejemplo-candidato-texto">
				<span class="font-medium">Ejemplo candidato de «{tipo}».</span>
				<span class="text-muted-foreground">
					Lo registró {situacion.candidato?.registradoPorNombre ?? 'alguien de tu organización'}{situacion.candidato?.registradoEn ? ` el ${fechaHoraDe(situacion.candidato.registradoEn)}` : ''}.
					Todavía no cambia nada: quien administra el tipo decide si lo activa.
				</span>
			</p>
		{:else if estado === 'ejemplo'}
			<p class="min-w-0 flex-1 text-foreground" data-testid="ejemplo-candidato-texto">
				<span class="font-medium">Ya es un documento de ejemplo de «{tipo}».</span>
			</p>
		{:else if estado === 'puede'}
			{#if confirmando}
				<p class="min-w-0 flex-1 text-foreground" data-testid="ejemplo-candidato-texto">
					¿Registrarlo como ejemplo candidato de «{tipo}»? Se guardan sus valores como están ahora ({resumen}). No cambia nada hasta que quien administra el tipo lo active.
				</p>
				<Button type="button" variant="link" class="h-8 px-2 text-muted-foreground" disabled={registrando} onclick={() => (confirmando = false)}>Cancelar</Button>
				<Button type="button" class="h-8 gap-2 px-3" data-testid="ejemplo-candidato-confirmar" disabled={registrando} onclick={registrar}>
					{#if registrando}<LoaderCircle class="size-3.5 animate-spin" />{/if}
					Sí, registrar
				</Button>
			{:else}
				<p class="min-w-0 flex-1 text-muted-foreground" data-testid="ejemplo-candidato-texto">
					<span class="font-medium text-foreground">Sirve de ejemplo para «{tipo}»:</span>
					{resumen}.
				</p>
				<Button
					type="button"
					variant="outline"
					class="h-8 px-3"
					data-testid="registrar-como-ejemplo"
					disabled={cambiosSinGuardar > 0}
					title={cambiosSinGuardar > 0 ? 'Primero guarda lo que escribiste' : `Dejarlo como ejemplo candidato de «${tipo}»`}
					onclick={() => (confirmando = true)}
				>
					Registrar como ejemplo
				</Button>
			{/if}
		{:else}
			<p class="min-w-0 flex-1 text-muted-foreground" data-testid="ejemplo-candidato-texto">
				<span class="font-medium text-foreground">No se puede registrar como ejemplo.</span>
				{situacion.bloqueo?.mensaje}
			</p>
			<Button type="button" variant="outline" class="h-8 px-3" data-testid="registrar-como-ejemplo" disabled title={situacion.bloqueo?.mensaje}>Registrar como ejemplo</Button>
		{/if}
		{#if error}
			<p class="w-full text-destructive" role="alert" data-testid="ejemplo-candidato-error">{error}</p>
		{/if}
	</div>
{/if}
