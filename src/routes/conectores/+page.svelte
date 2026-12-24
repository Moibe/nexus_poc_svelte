<script lang="ts">
	/**
	 * Conectores (2026-12-04, Moibe: «trabajaremos la sección llamada Conectores. Quiero ahí poder recibir especificaciones openapi para recibir la
	 * info de apis de 3eros, algo parecido a la integración que hice en buzzword-agentes-ui»). Se entra por el engrane › Conectores.
	 *
	 * Una tarjeta por API de un tercero: su nombre, la especificación de la que salió, su URL base, cómo se autentica, cuántas operaciones expone y
	 * cómo salió la última prueba. «Nuevo conector» y «Editar» abren `ConectorModal` (especificación → operaciones y credencial); «Probar» abre
	 * `ProbarConector`; «Borrar» pregunta con la confirmación de la casa. Todo es de quien administra la organización.
	 *
	 * Si la credencial tiene fecha de vencimiento (NEX-679, 2026-12-24) la tarjeta la dice, y desde tres días antes se marca y sale también el aviso de
	 * debajo de la barra. Las operaciones POST autorizadas como consulta (NEX-680) se distinguen con su etiqueta.
	 *
	 * Lo que traen estas APIs se usa en los procesos del motor de reglas («Consultar API») y en la Búsqueda, con las operaciones que aquí se le dejen
	 * usar (`ConectorEnBusqueda`, NEX-659).
	 */
	import { invalidateAll } from '$app/navigation';
	import FlaskConical from '@lucide/svelte/icons/flask-conical';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Plug from '@lucide/svelte/icons/plug';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';

	import ConectorEnBusqueda from '$lib/components/conectores/ConectorEnBusqueda.svelte';
	import ConectorModal from '$lib/components/conectores/ConectorModal.svelte';
	import ProbarConector from '$lib/components/conectores/ProbarConector.svelte';
	import AvisoVerde from '$lib/components/config/AvisoVerde.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { ConfirmarAccion } from '$lib/components/ui/confirmar/index.js';
	import { cuandoVence, cuantasOperaciones, esPost, textoDeAuth, textoDeBusqueda, textoDeVencimiento, type Conector } from '$lib/conectores/conectores';
	import { fechaYHora } from '$lib/ejecuciones/ejecuciones';
	import { revisarCredenciales } from '$lib/state/credenciales.svelte';

	let { data } = $props();

	let editorAbierto = $state(false);
	let editando = $state<Conector | null>(null);
	let probarAbierto = $state(false);
	let probando = $state<Conector | null>(null);
	let operacionAProbar = $state<string | null>(null);
	let busquedaAbierta = $state(false);
	let enBusqueda = $state<Conector | null>(null);
	let modalBusqueda = $state<ConectorEnBusqueda>();
	let aBorrar = $state<Conector | null>(null);
	let borrando = $state(false);
	let aviso = $state<{ titulo: string; cuerpo: string } | null>(null);
	let error = $state('');

	function nuevo() {
		aviso = null;
		error = '';
		editando = null;
		editorAbierto = true;
	}

	function editar(c: Conector) {
		aviso = null;
		error = '';
		editando = c;
		editorAbierto = true;
	}

	function probar(c: Conector, operacionId: string | null = null) {
		probando = c;
		operacionAProbar = operacionId;
		probarAbierto = true;
	}

	function elegirParaBusqueda(c: Conector) {
		aviso = null;
		error = '';
		enBusqueda = c;
		busquedaAbierta = true;
	}

	async function borrar(c: Conector) {
		if (borrando) return;
		borrando = true;
		error = '';
		try {
			const r = await fetch(`/api/conectores/${encodeURIComponent(c.id)}`, { method: 'DELETE' });
			const datos = await r.json().catch(() => null);
			if (!r.ok && r.status !== 404) {
				error = datos?.mensaje ?? `No se pudo borrar «${c.nombre}».`;
				return;
			}
			aviso = { titulo: 'Conector borrado', cuerpo: `«${c.nombre}» ya no está en tu organización.` };
			void revisarCredenciales();
			await invalidateAll();
		} catch {
			error = 'No se pudo contactar al servidor. Revisa tu conexión e intenta de nuevo.';
		} finally {
			borrando = false;
		}
	}
</script>

<svelte:head><title>Biblioratum — Conectores</title></svelte:head>

<p class="text-xs text-muted-foreground">Configuración / Conectores</p>
<div class="mt-2 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
	<div>
		<h1 class="text-2xl font-semibold text-foreground">Conectores</h1>
		<p class="mt-1.5 max-w-3xl text-sm text-muted-foreground">
			Conecta Biblioratum con las APIs de terceros que usa tu organización: da de alta su especificación OpenAPI, elige qué consultas exponer y
			pruébalas.
		</p>
	</div>
	{#if data.puedeAdministrar && !data.fallo && data.conectores.length > 0}
		<Button class="gap-2" onclick={nuevo} data-testid="nuevo-conector">
			<Plus class="size-4" aria-hidden="true" />
			Nuevo conector
		</Button>
	{/if}
</div>

<div role="status" aria-live="polite">
	{#if aviso}
		<div class="mt-6"><AvisoVerde testid="conector-aviso" titulo={aviso.titulo} cuerpo={aviso.cuerpo} /></div>
	{/if}
</div>
{#if error}
	<p class="mt-6 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200" role="alert" data-testid="error-conectores">
		{error}
	</p>
{/if}

{#if !data.puedeAdministrar}
	<div class="mt-8 flex flex-col items-center gap-3 rounded-2xl border-2 border-border bg-card py-20 text-center" data-testid="conectores-sin-permiso">
		<Plug class="size-8 text-muted-foreground" aria-hidden="true" />
		<p class="text-base font-medium text-foreground">Los conectores los configura quien administra la organización.</p>
		<p class="max-w-md text-sm text-muted-foreground">Si necesitas conectar una API, pídeselo a un Administrador o Supervisor.</p>
	</div>
{:else if data.fallo}
	<div class="mt-8 rounded-2xl border-2 border-border bg-card px-6 py-16 text-center" data-testid="conectores-fallo">
		<p class="text-base font-medium text-foreground">{data.fallo}</p>
		<p class="mt-1 text-sm text-muted-foreground">Recarga la página para intentarlo otra vez.</p>
	</div>
{:else if data.conectores.length === 0}
	<div class="mt-8 flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-border bg-card px-6 py-16 text-center" data-testid="conectores-vacio">
		<span class="flex size-12 items-center justify-center rounded-full border border-border bg-background text-primary dark:text-blue-300">
			<Plug class="size-5" aria-hidden="true" />
		</span>
		<p class="text-lg font-medium text-foreground">Todavía no hay conectores</p>
		<p class="max-w-lg text-sm text-muted-foreground">
			Un conector es una API de un tercero —un buró, un padrón, un sistema de tu organización— que Biblioratum puede consultar. Solo necesitas su
			especificación OpenAPI: pégala o da su dirección y elige qué consultas exponer.
		</p>
		<Button class="mt-2 gap-2" onclick={nuevo} data-testid="nuevo-conector">
			<Plus class="size-4" aria-hidden="true" />
			Nuevo conector
		</Button>
	</div>
{:else}
	{#if !data.cifradoDisponible}
		<p class="mt-6 text-sm text-amber-700 dark:text-amber-400" data-testid="sin-cifrado-pagina">
			El servidor no tiene configurada la llave para cifrar credenciales: por ahora solo se pueden dar de alta APIs sin autenticación.
		</p>
	{/if}
	<ul class="mt-6 grid gap-4 lg:grid-cols-2" data-testid="lista-conectores">
		{#each data.conectores as c (c.id)}
			<li class="flex min-w-0 flex-col rounded-2xl border-2 border-border bg-card p-4" data-testid="tarjeta-conector" data-conector={c.id}>
				<div class="flex min-w-0 items-start gap-3">
					<span class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-primary dark:text-blue-300">
						<Plug class="size-4" aria-hidden="true" />
					</span>
					<div class="min-w-0 flex-1">
						<h2 class="truncate text-base font-medium text-foreground" title={c.nombre} data-testid="tarjeta-nombre">{c.nombre}</h2>
						<p class="truncate text-xs text-muted-foreground">
							{c.titulo || 'Especificación sin título'} · {cuantasOperaciones(c.operaciones.length)}
						</p>
					</div>
					{#if c.ultimaPrueba}
						<span
							class="shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium {c.ultimaPrueba.ok
								? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
								: 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300'}"
							title="Última prueba: {fechaYHora(c.ultimaPrueba.en)}"
							data-testid="ultima-prueba"
							data-ok={c.ultimaPrueba.ok}>{c.ultimaPrueba.ok ? 'Respondió' : 'Falló'}{c.ultimaPrueba.estatus ? ` · ${c.ultimaPrueba.estatus}` : ''}</span
						>
					{:else}
						<span class="shrink-0 rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground" data-testid="ultima-prueba">Sin probar</span>
					{/if}
				</div>

				{#if c.descripcion}
					<p class="mt-3 line-clamp-2 text-sm text-muted-foreground">{c.descripcion}</p>
				{/if}

				<dl class="mt-3 grid gap-1.5 text-xs">
					<div class="flex min-w-0 gap-2">
						<dt class="w-24 shrink-0 text-muted-foreground">URL base</dt>
						<dd class="min-w-0 truncate font-mono text-foreground" title={c.urlBase} data-testid="tarjeta-url">{c.urlBase}</dd>
					</div>
					<div class="flex min-w-0 gap-2">
						<dt class="w-24 shrink-0 text-muted-foreground">Autenticación</dt>
						<dd class="flex min-w-0 items-center gap-1 text-foreground" data-testid="tarjeta-auth">
							{#if c.auth.tipo !== 'none'}<KeyRound class="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />{/if}
							<span class="truncate">{textoDeAuth(c.auth)}</span>
						</dd>
					</div>
					{#if c.auth.vencimiento}
						{@const v = c.auth.vencimiento}
						<div class="flex min-w-0 gap-2">
							<dt class="w-24 shrink-0 text-muted-foreground">Credencial</dt>
							<dd
								class="min-w-0 {v.estado === 'vencida' ? 'font-medium text-red-700 dark:text-red-300' : v.estado === 'por_vencer' ? 'font-medium text-amber-700 dark:text-amber-300' : 'text-foreground'}"
								data-testid="tarjeta-vencimiento"
								data-estado={v.estado}
							>
								{textoDeVencimiento(v)}{v.estado === 'vigente' ? '' : ` · ${cuandoVence(v)}`}
							</dd>
						</div>
					{/if}
					<div class="flex min-w-0 gap-2">
						<dt class="w-24 shrink-0 text-muted-foreground">Búsqueda</dt>
						<dd class="min-w-0 text-foreground" data-testid="tarjeta-busqueda">
							{textoDeBusqueda(c)} ·
							<button
								type="button"
								class="rounded-sm text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 dark:text-blue-300"
								aria-label="Elegir qué puede usar la Búsqueda de «{c.nombre}»"
								onclick={() => elegirParaBusqueda(c)}
								data-testid="elegir-busqueda">{c.busqueda?.length ? 'Cambiar' : 'Elegir'}</button
							>
						</dd>
					</div>
				</dl>

				<ul class="mt-3 flex flex-wrap gap-1.5" aria-label="Operaciones">
					{#each c.operaciones.slice(0, 4) as op (op.id)}
						<li class="max-w-full truncate rounded-md border border-border bg-background px-2 py-0.5 font-mono text-[11px] text-muted-foreground" title={op.resumen || op.id}>
							{#if esPost(op)}<span class="mr-1 font-semibold text-amber-700 dark:text-amber-300">POST</span>{/if}{op.ruta}
						</li>
					{/each}
					{#if c.operaciones.length > 4}
						<li class="rounded-md px-1 py-0.5 text-[11px] text-muted-foreground">y {c.operaciones.length - 4} más</li>
					{/if}
				</ul>

				<div class="mt-auto flex flex-wrap items-center gap-2 pt-4">
					<Button size="sm" class="gap-1.5" onclick={() => probar(c)} data-testid="probar-conector">
						<FlaskConical class="size-3.5" aria-hidden="true" /> Probar
					</Button>
					<Button size="sm" variant="outline" class="gap-1.5" onclick={() => editar(c)} data-testid="editar-conector">
						<Pencil class="size-3.5" aria-hidden="true" /> Editar
					</Button>
					<button
						type="button"
						class="ml-auto inline-flex items-center gap-1 rounded-sm text-xs text-destructive underline-offset-2 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 dark:text-red-300"
						onclick={() => {
							aviso = null;
							aBorrar = c;
						}}
						data-testid="borrar-conector"
					>
						<Trash2 class="size-3.5" aria-hidden="true" /> Borrar
					</button>
				</div>
			</li>
		{/each}
	</ul>
{/if}

<ConectorModal
	bind:open={editorAbierto}
	conector={editando}
	cifradoDisponible={data.cifradoDisponible}
	alGuardar={async (guardado, esNuevo) => {
		aviso = esNuevo
			? { titulo: 'Conector creado', cuerpo: `«${guardado.nombre}» quedó listo con ${cuantasOperaciones(guardado.operaciones.length)}. Pruébalo para confirmar que responde.` }
			: { titulo: 'Cambios guardados', cuerpo: `«${guardado.nombre}» quedó actualizado.` };
		void revisarCredenciales();
		await invalidateAll();
	}}
/>

<ConectorEnBusqueda
	bind:this={modalBusqueda}
	bind:open={busquedaAbierta}
	conector={enBusqueda}
	alProbar={(operacionId) => enBusqueda && probar(enBusqueda, operacionId)}
	alGuardar={async (c, cuantas) => {
		aviso =
			cuantas > 0
				? { titulo: 'Cambios guardados', cuerpo: `Desde la siguiente pregunta, la Búsqueda puede consultar ${cuantasOperaciones(cuantas)} de «${c.nombre}».` }
				: { titulo: 'Cambios guardados', cuerpo: `La Búsqueda ya no consulta «${c.nombre}».` };
		await invalidateAll();
	}}
/>

<!-- Después de `ConectorEnBusqueda`: «Probarla» la abre encima. -->
<ProbarConector
	bind:open={probarAbierto}
	conector={probando}
	operacionInicial={operacionAProbar}
	alProbar={() => {
		modalBusqueda?.recargar();
		void invalidateAll().catch(() => undefined);
	}}
/>

<ConfirmarAccion
	abierto={aBorrar !== null}
	titulo="Borrar el conector"
	mensaje={aBorrar ? `«${aBorrar.nombre}» y su credencial se borrarán de tu organización. No se puede deshacer.` : ''}
	etiquetaConfirmar="Borrar"
	onConfirmar={() => {
		const c = aBorrar;
		if (c) void borrar(c);
	}}
	onCerrar={() => (aBorrar = null)}
/>
