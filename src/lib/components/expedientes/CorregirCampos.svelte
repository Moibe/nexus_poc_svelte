<script lang="ts">
	import { confianzaCorta } from '$lib/expedientes/clasificador';
	/**
	 * Revisar y corregir los datos extraídos de un documento (HU073 del Figma, «corregir campos», 2026-11-26; Moibe: «va, haz la pantalla de corrección con el
	 * HU073»). Vive como pestaña del detalle de datos extraídos (`DatosExtraidosModal`), que es donde nuestro modelo ya enseña lo extraído.
	 *
	 * Arriba, los campos que piden revisión (`revisionDeCampos`: sin valor, con un dato que no puede ser, o con confianza menor al «Umbral de confianza» del
	 * campo en el paso 3; 75 % si no tiene), cada uno en la tarjeta del diseño: su motivo, la
	 * confianza obtenida, «Valor extraído *» con lo leído y «Guardar», que se vuelve una palomita al quedar guardado. Debajo, plegados, los demás campos, que
	 * también se pueden corregir. Cada corrección se guarda aparte del dato extraído (que no se toca), con quién, cuándo y un motivo opcional; desde ese momento
	 * es el valor vigente: lo usan las ejecuciones de procesos y la búsqueda («¿qué se corrigió y quién?»).
	 *
	 * Lo que se aparta del diseño (que es de la «Cola de revisión manual», HU072, que en nuestro modelo no existe; el Figma vale solo por el look and feel):
	 *   · no hay «Registrar como ejemplo» (HU074) ni la vista previa grande del documento: cada campo con página lleva «Ver en el documento · pág. N», que lo
	 *     abre en esa página en otra pestaña;
	 *   · «Motivo» del diseño es por qué se pide revisar; el motivo de la CORRECCIÓN (opcional) se agrega con «Agregar motivo»;
	 *   · la lista de pendientes se fija al abrir: un campo recién corregido se queda en su lugar con su palomita en vez de brincar a «Otros campos».
	 *
	 * «Está bien» (HU 3 de HITL, NEX-620, 2026-12-14): en un campo que pide revisión, si el valor es correcto se da por bueno sin cambiarlo (también uno sin
	 * valor: el documento no lo trae). No es una corrección; queda quién y cuándo. Escribir otro valor cambia el botón por «Guardar». Cuando ya no queda
	 * ninguno por revisar, el servidor da el documento por «Revisado».
	 *
	 * Con el documento ya «Revisado» (`revisado`; 2026-12-14, Moibe: «que deje de decir «por revisar» cuando ya está Revisado»), nada se presenta como
	 * pendiente: los campos que pedían revisión siguen arriba, con «Pedía revisión» en vez de «Motivo» y sin el aviso ámbar ni «Está bien» (marcar el
	 * documento ya dio por buenos sus datos). Se pueden seguir corrigiendo; «Reabrir» los vuelve a poner en duda.
	 *
	 * «Dato no válido» (NEX-675, 2026-12-23): un campo también pide revisión si lo que se leyó no puede ser —un RFC, una CURP, un folio fiscal, una clave de
	 * elector o una fecha imposibles, o un total que no cuadra con sus partes—, aunque se haya leído al 100 %. La tarjeta dice por qué (`alerta`), al lado de
	 * la confianza con que se leyó: son dos cosas distintas. El recuadro sigue mientras el valor de hoy sea imposible, también después de un «Está bien», y en
	 * cualquier campo (uno corregido a mano a un valor imposible lo trae). El total se juzga con los valores de hoy: si se corrige el subtotal mal leído y ya
	 * cuadra, su tarjeta dice «Ya no pide revisión» en vez de ofrecer «Está bien».
	 */
	import BadgeCheck from '@lucide/svelte/icons/badge-check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import ScanSearch from '@lucide/svelte/icons/scan-search';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';

	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import {
		alertaDe,
		MAX_MOTIVO_CORRECCION,
		nombreDeCampo,
		problemaDeCorreccion,
		quienCorrigio,
		quienDijoEstaBien,
		revisionDeCampos,
		umbralDe,
		type Campo
	} from '$lib/expedientes/datosExtraidos';

	let {
		documentoId,
		campos,
		alCorregir,
		alVerEnDocumento,
		rutaVista = null,
		revisado = false,
		cambiosSinGuardar = $bindable(0)
	}: {
		/** El documento ya está «Revisado»: nada se presenta como pendiente (ver el docstring). */
		revisado?: boolean;
		/** Si viene, «Ver en el documento» abre el original a un lado con la zona del campo resaltada (en vez de abrirlo en otra pestaña). */
		alVerEnDocumento?: (campo: Campo) => void;
		/** El campo que se está viendo en el original, para marcar su enlace. */
		rutaVista?: string | null;
		documentoId: string;
		campos: Campo[];
		/** El campo como quedó, para que el detalle lo enseñe ya corregido. */
		alCorregir: (campo: Campo) => void;
		/** Cuántos campos tienen algo escrito y sin guardar (el detalle lo usa para no cerrarse y perderlo). */
		cambiosSinGuardar?: number;
	} = $props();

	type Borrador = { valor: string; motivo: string; conMotivo: boolean; estado: 'quieto' | 'guardando' | 'guardado' | 'confirmando'; error: string };
	let borradores = $state<Record<string, Borrador>>({});

	// Qué se pidió revisar, fijado la primera vez que llegan los campos de ESTE documento (ver el docstring).
	let fijadoPara = $state<string | null>(null);
	let rutasPendientes = $state<Record<string, string>>({});
	let otrosAbiertos = $state(false);
	// Antes de pintar: lo que se pide revisar (una vez por documento) y un borrador por campo, con su valor vigente.
	$effect.pre(() => {
		if (campos.length === 0) return;
		if (fijadoPara !== documentoId) {
			fijadoPara = documentoId;
			borradores = {};
			rutasPendientes = Object.fromEntries(revisionDeCampos(campos).pendientes.map((p) => [p.campo.ruta, p.motivo]));
			otrosAbiertos = Object.keys(rutasPendientes).length === 0;
		}
		for (const c of campos) borradores[c.ruta] ??= { valor: c.valor ?? '', motivo: '', conMotivo: false, estado: 'quieto', error: '' };
	});
	const pendientes = $derived(campos.filter((c) => c.ruta in rutasPendientes));
	const demas = $derived(campos.filter((c) => !(c.ruta in rutasPendientes)));
	/** Los que pedían revisión y ya se resolvieron (corregidos o «Está bien»): sin pendientes, el aviso lo dice así y no «todos traen buena confianza». */
	const yaResueltos = $derived(campos.filter((c) => c.pideRevision && c.revision).length);

	const sucio = (c: Campo) => {
		const b = borradores[c.ruta];
		return !!b && b.estado !== 'guardando' && b.valor.trim() !== (c.valor ?? '').trim();
	};
	$effect(() => {
		cambiosSinGuardar = campos.filter(sucio).length;
	});

	async function guardar(c: Campo): Promise<boolean> {
		const b = borradores[c.ruta];
		if (!b) return false;
		const problema = problemaDeCorreccion(c, b.valor, b.motivo);
		if (problema) {
			b.error = problema;
			return false;
		}
		b.estado = 'guardando';
		b.error = '';
		try {
			const r = await fetch(`/api/documentos/${encodeURIComponent(documentoId)}/datos/correcciones`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ ruta: c.ruta, valor: b.valor.trim(), motivo: b.conMotivo ? b.motivo.trim() : '' })
			});
			const cuerpo = await r.json().catch(() => null);
			if (!r.ok || !cuerpo || typeof cuerpo.ruta !== 'string') {
				b.estado = 'quieto';
				b.error =
					r.status === 403
						? 'Tu rol puede ver los datos, pero no corregirlos.'
						: (cuerpo?.mensaje ?? 'No se pudo guardar la corrección. Intenta de nuevo.');
				return false;
			}
			const nuevo = cuerpo as Campo;
			b.valor = nuevo.valor ?? b.valor.trim();
			b.motivo = '';
			b.conMotivo = false;
			b.estado = 'guardado';
			alCorregir(nuevo);
			return true;
		} catch {
			b.estado = 'quieto';
			b.error = 'No se pudo guardar la corrección. Revisa tu conexión e intenta de nuevo.';
			return false;
		}
	}

	/** «Está bien»: da por bueno el valor vigente del campo, sin cambiarlo (HU 3 de HITL). */
	async function confirmar(c: Campo) {
		const b = borradores[c.ruta];
		if (!b || b.estado === 'guardando' || b.estado === 'confirmando') return;
		b.estado = 'confirmando';
		b.error = '';
		try {
			const r = await fetch(`/api/documentos/${encodeURIComponent(documentoId)}/datos/confirmaciones`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ ruta: c.ruta })
			});
			const cuerpo = await r.json().catch(() => null);
			b.estado = 'quieto';
			if (!r.ok || !cuerpo || typeof cuerpo.ruta !== 'string') {
				b.error =
					r.status === 403
						? 'Tu rol puede ver los datos, pero no revisarlos.'
						: r.status === 409
							? 'Este campo ya no pide revisión.'
							: (cuerpo?.mensaje ?? 'No se pudo guardar. Intenta de nuevo.');
				return;
			}
			alCorregir(cuerpo as Campo);
		} catch {
			b.estado = 'quieto';
			b.error = 'No se pudo guardar. Revisa tu conexión e intenta de nuevo.';
		}
	}

	/** «Guardar y cerrar»: guarda, uno por uno, todo lo que tenga algo escrito sin guardar. Devuelve cuántos guardó y si alguno falló. */
	export async function guardarTodo(): Promise<{ guardados: number; fallidos: number }> {
		let guardados = 0;
		let fallidos = 0;
		for (const c of campos.filter(sucio)) {
			if (await guardar(c)) guardados++;
			else fallidos++;
		}
		return { guardados, fallidos };
	}

	/** Tira lo escrito sin guardar (al cerrar sin guardar). */
	export function descartarTodo() {
		for (const c of campos) {
			const b = borradores[c.ruta];
			if (b && sucio(c)) {
				b.valor = c.valor ?? '';
				b.error = '';
			}
		}
	}
</script>

{#snippet tarjeta(c: Campo, motivoRevision: string | null)}
	{@const b = borradores[c.ruta]}
	{#if b}
	{@const cambio = b.valor.trim() !== (c.valor ?? '').trim()}
	{@const idInput = `corregir-${documentoId}-${c.ruta}`}
	{@const alerta = alertaDe(c)}
	<!-- Estaba entre los pendientes al abrir y el servidor dice que ya no pide revisión (un total que volvió a cuadrar al corregir otra de sus partes). -->
	{@const yaNoPide = !!motivoRevision && c.pideRevision === null}
	<section class="rounded-xl border border-border bg-muted/40 p-3 dark:bg-muted/20" data-testid="campo-corregir" data-ruta={c.ruta}>
		<p class="px-1 text-xs font-medium text-foreground">{nombreDeCampo(c.ruta)}</p>
		<div class="mt-2 rounded-lg border border-border bg-card p-3">
			{#if motivoRevision}
				<div class="mb-3 grid grid-cols-2 gap-3" data-testid="campo-corregir-motivo">
					<div class="border-r border-border pr-3">
						<p class="text-xs text-muted-foreground">{revisado || yaNoPide ? 'Pedía revisión' : 'Motivo'}</p>
						<p class="mt-0.5 flex items-center gap-1.5 text-sm text-foreground">
							{#if !revisado && !yaNoPide}
								<TriangleAlert class="size-3.5 shrink-0 fill-amber-300 text-amber-600 dark:fill-amber-400/30 dark:text-amber-300" aria-hidden="true" />
							{/if}
							{motivoRevision}
						</p>
					</div>
					<div>
						<p class="text-xs text-muted-foreground">Confianza obtenida</p>
						<p class="mt-0.5 text-sm text-foreground tabular-nums">
							{typeof c.confianza === 'number' ? `${confianzaCorta(c.confianza)} %` : '—'}
							<span class="text-xs text-muted-foreground" data-testid="campo-corregir-umbral">· mínimo {umbralDe(c)} %</span>
						</p>
					</div>
				</div>
			{/if}
			{#if alerta}
				<!-- NEX-675: qué tiene de imposible el dato de hoy. Aparte de la confianza: se pudo leer al 100 %. -->
				<p
					class="mb-3 flex items-start gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs leading-relaxed text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100"
					data-testid="campo-alerta"
				>
					<TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
					<span><span class="sr-only">Dato no válido: </span>{alerta}</span>
				</p>
			{/if}
			<label for={idInput} class="text-sm font-medium text-foreground">Valor extraído <span aria-hidden="true">*</span></label>
			<div class="mt-1.5 flex items-center gap-2">
				<Input
					id={idInput}
					bind:value={b.valor}
					placeholder="Escribe el valor como aparece en el documento"
					maxlength={4000}
					aria-invalid={b.error ? true : undefined}
					aria-describedby={b.error ? `${idInput}-error` : undefined}
					data-testid="campo-corregir-valor"
					oninput={() => (b.error = '')}
					onkeydown={(e) => {
						if (e.key === 'Enter' && cambio) {
							e.preventDefault();
							guardar(c);
						}
					}}
				/>
				{#if b.estado === 'guardado' && !cambio}
					<span
						class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground"
						title="Corrección guardada"
						data-testid="campo-corregir-guardado"
					>
						<BadgeCheck class="size-4" aria-hidden="true" />
						<span class="sr-only">Corrección guardada</span>
					</span>
				{:else if motivoRevision && !cambio && c.revision?.como === 'esta_bien'}
					<!-- HU 3 de HITL: ya se dio por bueno. -->
					<span
						class="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-sm font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
						data-testid="campo-esta-bien-hecho"
					>
						<BadgeCheck class="size-4" aria-hidden="true" />
						Está bien
					</span>
				{:else if yaNoPide && !cambio && !c.revision && !revisado}
					<!-- NEX-675: con los valores de ahora ya no hay nada que dar por bueno. -->
					<span
						class="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-sm font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
						title="Con los valores de ahora, este campo ya no pide revisión"
						data-testid="campo-ya-no-pide"
					>
						<BadgeCheck class="size-4" aria-hidden="true" />
						Ya no pide revisión
					</span>
				{:else}
					{#if motivoRevision && !cambio && !c.revision && !revisado}
						<!-- HU 3 de HITL: el valor (o su ausencia) es correcto; no cambia nada. -->
						<Button
							type="button"
							variant="outline"
							class="h-9 shrink-0 gap-1.5 px-3"
							disabled={b.estado === 'confirmando'}
							title={c.valor === null || c.valor === ''
								? 'El documento no trae este dato: dejarlo vacío'
								: alerta
									? 'Así viene en el documento: dejarlo como está'
									: 'El valor leído es correcto: dejarlo como está'}
							data-testid="campo-esta-bien"
							onclick={() => confirmar(c)}
						>
							{#if b.estado === 'confirmando'}<LoaderCircle class="size-4 animate-spin" />{:else}<BadgeCheck class="size-4" />{/if}
							Está bien
						</Button>
					{/if}
					<Button
						type="button"
						class="h-9 shrink-0 px-4"
						disabled={!cambio || b.estado === 'guardando'}
						data-testid="campo-corregir-guardar"
						onclick={() => guardar(c)}
					>
						{#if b.estado === 'guardando'}<LoaderCircle class="size-4 animate-spin" />{/if}
						Guardar
					</Button>
				{/if}
			</div>
			{#if b.error}
				<p id="{idInput}-error" class="mt-1.5 text-xs text-destructive" role="alert" data-testid="campo-corregir-error">{b.error}</p>
			{/if}
			{#if b.conMotivo}
				<Input
					class="mt-2 h-8 text-xs"
					bind:value={b.motivo}
					maxlength={MAX_MOTIVO_CORRECCION}
					placeholder="Por qué se corrige (opcional)"
					aria-label="Motivo de la corrección de {nombreDeCampo(c.ruta)}"
					data-testid="campo-corregir-motivo-texto"
				/>
			{/if}
			<div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
				{#if cambio && !b.conMotivo}
					<button type="button" class="text-primary hover:underline dark:text-blue-300" data-testid="campo-corregir-agregar-motivo" onclick={() => (b.conMotivo = true)}>
						Agregar motivo
					</button>
				{/if}
				{#if c.pagina && alVerEnDocumento}
					<!-- HU 1 y 3 de HITL (2026-12-11): abre el original a un lado, con la zona de donde salió el valor resaltada. -->
					<button
						type="button"
						class="inline-flex items-center gap-1 hover:text-foreground {rutaVista === c.ruta ? 'font-medium text-amber-700 dark:text-amber-300' : 'text-muted-foreground'}"
						aria-pressed={rutaVista === c.ruta}
						data-testid="campo-corregir-ver"
						onclick={() => alVerEnDocumento(c)}
					>
						Ver en el documento · pág. {c.pagina}
						<ScanSearch class="size-3" aria-hidden="true" />
					</button>
				{:else if c.pagina}
					<a
						href={`/api/documentos/${encodeURIComponent(documentoId)}/abrir?pagina=${c.pagina}`}
						target="_blank"
						rel="noopener"
						class="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
						data-testid="campo-corregir-ver"
					>
						Ver en el documento · pág. {c.pagina}
						<ExternalLink class="size-3" aria-hidden="true" />
					</a>
				{/if}
			</div>
			{#if quienCorrigio(c)}
				<p class="mt-2 text-xs text-muted-foreground" data-testid="campo-corregir-quien">
					{quienCorrigio(c)}{c.valorExtraido && c.valorExtraido !== c.valor ? ` · la extracción leyó «${c.valorExtraido}»` : ''}
				</p>
			{/if}
			{#if quienDijoEstaBien(c)}
				<p class="mt-1 text-xs text-muted-foreground" data-testid="campo-esta-bien-quien">{quienDijoEstaBien(c)}</p>
			{/if}
		</div>
	</section>
	{/if}
{/snippet}

<div data-testid="corregir-campos">
	{#if campos.length === 0}
		<p class="py-10 text-center text-sm text-muted-foreground">Este documento todavía no tiene datos extraídos que revisar.</p>
	{:else}
		<p class="mt-3 text-xs leading-relaxed text-muted-foreground" data-testid="corregir-campos-intro">
			{#if revisado}
				Este documento ya está revisado. Si algún valor está mal, todavía puedes corregirlo.
			{:else}
				Confirma que el valor extraído sea correcto con «Está bien». En caso de detectar diferencias o errores, actualiza el contenido con la información
				correspondiente del documento.
			{/if}
		</p>

		{#if pendientes.length > 0}
			<div class="mt-3 flex flex-col gap-3" data-testid="campos-pendientes">
				{#each pendientes as c (c.ruta)}
					{@render tarjeta(c, rutasPendientes[c.ruta])}
				{/each}
			</div>
		{:else}
			<p class="mt-3 flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-foreground dark:bg-muted/20" data-testid="sin-pendientes">
				<BadgeCheck class="size-4 shrink-0 text-green-600 dark:text-green-400" aria-hidden="true" />
				{yaResueltos > 0
					? 'Ningún campo queda por revisar: lo que pedía revisión ya se corrigió o se dio por bueno.'
					: 'Ningún campo pide revisión: todos traen valor con buena confianza.'}
			</p>
		{/if}

		{#if demas.length > 0}
			<button
				type="button"
				class="mt-4 flex w-full items-center gap-2 rounded-md py-1 text-left text-sm font-medium text-foreground hover:text-primary"
				aria-expanded={otrosAbiertos}
				data-testid="otros-campos"
				onclick={() => (otrosAbiertos = !otrosAbiertos)}
			>
				<ChevronDown class="size-4 shrink-0 transition-transform {otrosAbiertos ? '' : '-rotate-90'}" aria-hidden="true" />
				{pendientes.length > 0 ? 'Otros campos' : 'Campos extraídos'} ({demas.length})
			</button>
			{#if otrosAbiertos}
				<div class="mt-2 flex flex-col gap-3" data-testid="campos-demas">
					{#each demas as c (c.ruta)}
						{@render tarjeta(c, null)}
					{/each}
				</div>
			{/if}
		{/if}
	{/if}
</div>
