<script lang="ts">
	/**
	 * Alta y edición de un conector (2026-12-04; ver `$lib/conectores/conectores`). Dos pasos, como en buzzword-agentes-ui:
	 *
	 *  1. **Especificación**: se pega (o se carga de un archivo .json/.yaml) o se da su dirección, y «Analizar» la manda al servidor, que la lee y
	 *     devuelve sus operaciones de lectura. Con una dirección, el servidor la descarga (detrás de su guarda contra la red interna).
	 *  2. **Datos**: nombre (sugerido del título de la especificación), descripción, URL base (la que declara la especificación, editable), qué
	 *     operaciones exponer (todas marcadas al principio) y la autenticación. La credencial se escribe aquí y no vuelve: al editar, vacía conserva
	 *     la que había, mientras no cambie el tipo ni el servidor de la URL base (NEX-654: se le estaría entregando a otro). Con OAuth2 (NEX-660, 2026-12-16) se piden la dirección del token, el client id, el secret y los
	 *     permisos; si la especificación lo declara, ya viene elegido, con su dirección y sus permisos para marcarlos. Al editar, el client id y el
	 *     secret vacíos también se conservan, salvo que la dirección del token cambie de servidor: entonces hay que volver a escribirlos.
	 *
	 * Al editar se abre directo en el paso 2: se lee el conector con su especificación y se vuelve a analizar, para ofrecer TODAS sus operaciones
	 * (las expuestas, marcadas). «Cambiar especificación» vuelve al paso 1.
	 *
	 * El formulario arranca limpio cada vez que se abre, y el efecto que lo limpia depende SOLO de `open` y del conector que se edita (la página
	 * recarga sus datos cada 20 s; un efecto que leyera más vaciaría el formulario a media escritura: ver la memoria «formularios que se vaciaban»).
	 */
	import { untrack } from 'svelte';
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import FileUp from '@lucide/svelte/icons/file-up';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Plug from '@lucide/svelte/icons/plug';
	import ScanSearch from '@lucide/svelte/icons/scan-search';

	import CancelSquareIcon from '$lib/components/icons/CancelSquareIcon.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import {
		MAX_DESCRIPCION_CONECTOR,
		MAX_NOMBRE_CONECTOR,
		OPCIONES_AUTH,
		cuantasOperaciones,
		nombreSugerido,
		permisosDe,
		servidorDe,
		tituloDeOperacion,
		type Analisis,
		type Conector,
		type TipoDeAuth
	} from '$lib/conectores/conectores';

	let {
		open = $bindable(false),
		conector = null,
		cifradoDisponible = true,
		alGuardar
	}: {
		open?: boolean;
		/** El que se edita (sin su especificación: se lee al abrir); null = alta. */
		conector?: Conector | null;
		/** El servidor tiene con qué cifrar credenciales: si no, solo se ofrece «Sin autenticación». */
		cifradoDisponible?: boolean;
		/** Ya se guardó y la ventana ya se cerró. */
		alGuardar: (guardado: Conector, nuevo: boolean) => Promise<void> | void;
	} = $props();

	type Paso = 'spec' | 'datos';
	let paso = $state<Paso>('spec');
	let fuente = $state<'pegar' | 'url'>('pegar');
	let specTexto = $state('');
	let specUrl = $state('');
	let analizando = $state(false);
	let cargando = $state(false);
	let analisis = $state<Analisis | null>(null);
	/** El texto que se guarda con el conector (el pegado, o el que descargó el servidor). */
	let specAGuardar = $state('');
	/** La especificación cambió respecto a la guardada (al editar): solo entonces viaja. */
	let specCambiada = $state(false);

	let nombre = $state('');
	let descripcion = $state('');
	let urlBase = $state('');
	let elegidas = $state<Set<string>>(new Set());
	let authTipo = $state<TipoDeAuth>('none');
	let authNombre = $state('');
	let authSecreto = $state('');
	let authUrlToken = $state('');
	let authPermisos = $state('');

	let guardando = $state(false);
	let error = $state('');
	let archivo = $state<HTMLInputElement | null>(null);

	const editando = $derived(conector !== null);
	const opcionAuth = $derived(OPCIONES_AUTH.find((o) => o.valor === authTipo) ?? OPCIONES_AUTH[0]);
	const esOauth2 = $derived(authTipo === 'oauth2');
	const hayGuardada = $derived(editando && conector?.auth.configurada === true && conector?.auth.tipo === authTipo);
	/** La credencial de OAuth2 es de UN servidor de autorización: en otro no se conserva (nexus_back tampoco lo deja). */
	const cambioDeServidor = $derived(hayGuardada && esOauth2 && servidorDe(authUrlToken) !== null && servidorDe(authUrlToken) !== servidorDe(conector?.auth.urlToken));
	/** La credencial es del servidor de la URL base: si apunta a otro, tampoco se conserva (NEX-654; con OAuth2, porque allá viaja el token). */
	const cambioDeApi = $derived(hayGuardada && servidorDe(urlBase) !== null && servidorDe(urlBase) !== servidorDe(conector?.urlBase));
	/** Al editar, con el mismo tipo de antes y una credencial guardada, dejar el campo vacío la conserva. */
	const conservaSecreto = $derived(hayGuardada && !cambioDeServidor && !cambioDeApi);
	/** En OAuth2 el client id se guarda con el secret: los dos vacíos se conservan, pero uno nuevo pide también el suyo. */
	const pideNombre = $derived(!(esOauth2 && conservaSecreto));
	const pideSecreto = $derived(!conservaSecreto || (esOauth2 && authNombre.trim().length > 0));
	const permisosDeclarados = $derived(analisis?.oauth2?.permisos ?? []);
	const permisosElegidos = $derived(new Set(permisosDe(authPermisos)));
	const opcionesAuth = $derived(cifradoDisponible ? OPCIONES_AUTH : OPCIONES_AUTH.filter((o) => o.valor === 'none' || o.valor === conector?.auth.tipo));
	const listo = $derived(
		analisis !== null &&
			nombre.trim().length > 0 &&
			elegidas.size > 0 &&
			(authTipo === 'none' ||
				((!pideNombre || authNombre.trim().length > 0) && (!pideSecreto || authSecreto.trim().length > 0) && (!esOauth2 || authUrlToken.trim().length > 0)))
	);

	function limpiar() {
		paso = 'spec';
		fuente = 'pegar';
		specTexto = '';
		specUrl = '';
		analisis = null;
		specAGuardar = '';
		specCambiada = false;
		nombre = '';
		descripcion = '';
		urlBase = '';
		elegidas = new Set();
		authTipo = 'none';
		authNombre = '';
		authSecreto = '';
		authUrlToken = '';
		authPermisos = '';
		error = '';
	}

	/** Lo escrito para un tipo no sirve para otro (una cabecera no es un client id): se empieza de limpio, o de lo guardado si es el de antes. */
	function elegirAuth(tipo: TipoDeAuth) {
		if (tipo === authTipo) return;
		const guardada = conector?.auth.tipo === tipo ? conector.auth : null;
		authTipo = tipo;
		authNombre = guardada?.nombre ?? '';
		authSecreto = '';
		authUrlToken = guardada?.urlToken ?? analisis?.oauth2?.urlToken ?? '';
		authPermisos = guardada?.permisos ?? '';
	}

	function alternarPermiso(permiso: string) {
		const lista = permisosDe(authPermisos);
		authPermisos = (lista.includes(permiso) ? lista.filter((p) => p !== permiso) : [...lista, permiso]).join(' ');
	}

	// Cada vez que se abre: limpio para un alta; para editar, se lee el conector con su especificación y se vuelve a analizar.
	$effect(() => {
		if (!open) return;
		const editar = conector;
		untrack(() => {
			limpiar();
			if (editar) void cargarParaEditar(editar);
		});
	});

	async function cargarParaEditar(c: Conector) {
		cargando = true;
		try {
			const r = await fetch(`/api/conectores/${encodeURIComponent(c.id)}`);
			const detalle = await r.json().catch(() => null);
			if (!r.ok || typeof detalle?.spec !== 'string') {
				error = detalle?.mensaje ?? 'No se pudo leer el conector.';
				return;
			}
			const a = await pedirAnalisis({ spec: detalle.spec });
			if (!a) return;
			analisis = a;
			specAGuardar = detalle.spec;
			specTexto = detalle.spec;
			nombre = c.nombre;
			descripcion = c.descripcion;
			urlBase = c.urlBase;
			const disponibles = new Set(a.operaciones.map((o) => o.id));
			elegidas = new Set(c.operaciones.map((o) => o.id).filter((id) => disponibles.has(id)));
			authTipo = c.auth.tipo;
			authNombre = c.auth.nombre;
			authUrlToken = c.auth.urlToken ?? '';
			authPermisos = c.auth.permisos ?? '';
			paso = 'datos';
		} catch {
			error = 'No se pudo contactar al servidor. Revisa tu conexión e intenta de nuevo.';
		} finally {
			cargando = false;
		}
	}

	async function pedirAnalisis(cuerpo: { spec?: string; url?: string }): Promise<Analisis | null> {
		const r = await fetch('/api/conectores/analizar', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(cuerpo)
		});
		const datos = await r.json().catch(() => null);
		if (!r.ok) {
			error = datos?.mensaje ?? 'No se pudo analizar la especificación.';
			return null;
		}
		return datos as Analisis;
	}

	async function analizar() {
		if (analizando) return;
		const porUrl = fuente === 'url';
		if (porUrl ? !specUrl.trim() : !specTexto.trim()) {
			error = porUrl ? 'Escribe la dirección de la especificación.' : 'Pega la especificación o carga un archivo.';
			return;
		}
		analizando = true;
		error = '';
		try {
			const a = await pedirAnalisis(porUrl ? { url: specUrl.trim() } : { spec: specTexto });
			if (!a) return;
			const texto = porUrl ? (a.spec ?? '') : specTexto;
			specCambiada = !editando || texto.trim() !== specAGuardar.trim();
			specAGuardar = texto;
			// Lo elegido antes se conserva si sigue en la nueva especificación; si no queda nada, se marcan todas.
			const ids = new Set(a.operaciones.map((o) => o.id));
			const siguen = [...elegidas].filter((id) => ids.has(id));
			elegidas = new Set(siguen.length ? siguen : a.operaciones.map((o) => o.id));
			// Al dar de alta, el nombre que se sugirió de la especificación anterior se cambia por el de la nueva (NEX-653); uno escrito a mano se respeta.
			const sugeridoAntes = !editando && analisis ? nombreSugerido(analisis) : null;
			if (!nombre.trim() || nombre === sugeridoAntes) nombre = nombreSugerido(a);
			if (!urlBase.trim() || !editando) urlBase = a.urlBaseSugerida;
			analisis = a;
			// La especificación ya dice que se autentica con OAuth2: se propone, sin pisar lo que la persona haya elegido.
			if (!editando && cifradoDisponible && a.oauth2) {
				if (authTipo === 'none') elegirAuth('oauth2');
				else if (esOauth2 && !authUrlToken.trim()) authUrlToken = a.oauth2.urlToken;
			}
			paso = 'datos';
		} catch {
			error = 'No se pudo contactar al servidor. Revisa tu conexión e intenta de nuevo.';
		} finally {
			analizando = false;
		}
	}

	async function cargarArchivo(e: Event) {
		const campo = e.currentTarget as HTMLInputElement; // tras el `await` el evento ya no lo tiene
		const f = campo.files?.[0];
		campo.value = ''; // para que elegir otra vez el mismo archivo, ya corregido, lo vuelva a cargar
		if (!f) return;
		if (f.size > 3 * 1024 * 1024) {
			error = 'El archivo pesa más de 3 MB.';
			return;
		}
		specTexto = await f.text();
		fuente = 'pegar';
		error = '';
	}

	function alternar(id: string, marcada: boolean) {
		const nuevas = new Set(elegidas);
		if (marcada) nuevas.add(id);
		else nuevas.delete(id);
		elegidas = nuevas;
	}

	async function guardar() {
		if (!listo || guardando || !analisis) return;
		guardando = true;
		error = '';
		const auth = {
			tipo: authTipo,
			nombre: authTipo === 'none' ? null : authNombre.trim(),
			secreto: authTipo === 'none' ? null : authSecreto.trim() || null,
			...(esOauth2 ? { urlToken: authUrlToken.trim(), permisos: authPermisos.trim() } : {})
		};
		// El orden de la especificación, no el de los clics.
		const operaciones = analisis.operaciones.map((o) => o.id).filter((id) => elegidas.has(id));
		const cuerpo: Record<string, unknown> = { nombre: nombre.trim(), descripcion: descripcion.trim(), urlBase: urlBase.trim(), operaciones, auth };
		if (!editando || specCambiada) cuerpo.spec = specAGuardar;
		try {
			const r = await fetch(editando ? `/api/conectores/${encodeURIComponent(conector!.id)}` : '/api/conectores', {
				method: editando ? 'PUT' : 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(cuerpo)
			});
			const datos = await r.json().catch(() => null);
			if (!r.ok) {
				error = datos?.mensaje ?? 'No se pudo guardar el conector.';
				return;
			}
			authSecreto = '';
			open = false;
			await alGuardar(datos as Conector, !editando);
		} catch {
			error = 'No se pudo contactar al servidor. Revisa tu conexión e intenta de nuevo.';
		} finally {
			guardando = false;
		}
	}

	const etiquetaCampo = 'text-sm font-medium text-foreground';
	const campoTexto =
		'h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50';
</script>

<DialogPrimitive.Root bind:open>
	<DialogPrimitive.Portal>
		<DialogPrimitive.Overlay class="supports-backdrop-filter:backdrop-blur-xs fixed inset-0 z-60 bg-black/10" />
		<DialogPrimitive.Content
			data-testid="modal-conector"
			class="fixed top-1/2 left-1/2 z-60 flex max-h-[92vh] w-[94vw] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col gap-2 overflow-hidden rounded-xl border border-border bg-card shadow-lg"
		>
			<div class="flex h-12 shrink-0 items-center gap-3 border-b border-border px-6">
				<p class="flex-1 text-sm text-muted-foreground">Configuración / Conectores</p>
				<button
					type="button"
					class="flex size-6 shrink-0 items-center justify-center text-[#475569] transition-colors hover:text-foreground dark:text-slate-300"
					data-testid="cerrar-conector"
					onclick={() => (open = false)}
				>
					<CancelSquareIcon />
					<span class="sr-only">Cerrar</span>
				</button>
			</div>

			<div class="flex shrink-0 items-center gap-3 px-6 pt-2">
				<span class="flex size-10 shrink-0 items-center justify-center rounded-full border border-border bg-card text-primary dark:text-blue-300">
					<Plug class="size-4" />
				</span>
				<div class="min-w-0 flex-1">
					<DialogPrimitive.Title class="text-lg leading-relaxed font-medium text-foreground">
						{editando ? `Editar «${conector?.nombre}»` : 'Nuevo conector'}
					</DialogPrimitive.Title>
					<DialogPrimitive.Description class="text-xs leading-relaxed text-muted-foreground">
						{paso === 'spec'
							? 'Paso 1 de 2 · La especificación OpenAPI (o Swagger) de la API.'
							: 'Paso 2 de 2 · Qué operaciones exponer y cómo se autentica.'}
					</DialogPrimitive.Description>
				</div>
			</div>

			<div class="min-h-0 flex-1 overflow-y-auto px-6 pt-3 pb-4">
				{#if cargando}
					<p class="flex items-center gap-2 py-16 text-sm text-muted-foreground" data-testid="conector-cargando">
						<LoaderCircle class="size-4 animate-spin" aria-hidden="true" /> Leyendo el conector…
					</p>
				{:else if paso === 'spec'}
					<div class="flex flex-col gap-4" data-testid="paso-spec">
						<div role="radiogroup" aria-label="De dónde viene la especificación" class="flex w-fit rounded-lg border border-border bg-muted/50 p-0.5 text-sm">
							{#each [{ v: 'pegar', t: 'Pegarla o cargar un archivo' }, { v: 'url', t: 'Desde una dirección' }] as o (o.v)}
								<button
									type="button"
									role="radio"
									aria-checked={fuente === o.v}
									data-testid="fuente-{o.v}"
									onclick={() => {
										fuente = o.v as 'pegar' | 'url';
										error = '';
									}}
									class="rounded-md px-3 py-1.5 transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 {fuente === o.v
										? 'bg-card font-medium text-foreground shadow-sm'
										: 'text-muted-foreground hover:text-foreground'}">{o.t}</button
								>
							{/each}
						</div>

						{#if fuente === 'pegar'}
							<div class="flex flex-col gap-2">
								<div class="flex flex-wrap items-end justify-between gap-2">
									<label for="spec-texto" class={etiquetaCampo}>Especificación (JSON o YAML)</label>
									<input bind:this={archivo} type="file" accept=".json,.yaml,.yml,application/json,text/yaml" class="hidden" onchange={cargarArchivo} data-testid="spec-archivo" />
									<Button variant="outline" size="sm" class="gap-1.5" onclick={() => archivo?.click()}>
										<FileUp class="size-3.5" aria-hidden="true" /> Cargar un archivo
									</Button>
								</div>
								<Textarea
									id="spec-texto"
									bind:value={specTexto}
									data-testid="spec-texto"
									spellcheck={false}
									placeholder={'{\n  "openapi": "3.1.0",\n  "info": { "title": "…" },\n  "paths": { … }\n}'}
									class="h-64 resize-y bg-background font-mono text-xs leading-relaxed"
								/>
							</div>
						{:else}
							<div class="flex flex-col gap-2">
								<label for="spec-url" class={etiquetaCampo}>Dirección de la especificación</label>
								<input
									id="spec-url"
									type="url"
									inputmode="url"
									bind:value={specUrl}
									data-testid="spec-url"
									placeholder="https://api.ejemplo.com/openapi.json"
									class={campoTexto}
									onkeydown={(e) => {
										if (e.key === 'Enter') {
											e.preventDefault();
											void analizar();
										}
									}}
								/>
								<p class="text-xs text-muted-foreground">
									La descarga el servidor. En una API hecha con FastAPI suele ser <span class="font-mono">/openapi.json</span>; la página de
									documentación (<span class="font-mono">/docs</span>) no sirve.
								</p>
							</div>
						{/if}
						<p class="text-xs text-muted-foreground">
							Se aceptan OpenAPI 3.0 y 3.1, y Swagger 2. De la API solo se ofrecen sus operaciones de lectura (GET): un conector trae información,
							no cambia nada del otro lado.
						</p>
					</div>
				{:else if analisis}
					<div class="flex flex-col gap-5" data-testid="paso-datos">
						<div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground" data-testid="resumen-analisis">
							<span>
								<span class="font-medium text-foreground">{analisis.titulo || 'Especificación sin título'}</span>
								· {analisis.version} · {cuantasOperaciones(analisis.operaciones.length)} de lectura{#if analisis.ignoradas > 0}
									<span> · {analisis.ignoradas} de escritura no se ofrecen</span>{/if}
							</span>
							<button
								type="button"
								class="inline-flex items-center gap-1 rounded-sm text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 dark:text-blue-300"
								data-testid="cambiar-spec"
								onclick={() => {
									paso = 'spec';
									error = '';
								}}
							>
								<ArrowLeft class="size-3" aria-hidden="true" /> Cambiar especificación
							</button>
						</div>

						<div class="grid gap-4 sm:grid-cols-2">
							<div class="flex flex-col gap-2">
								<label for="conector-nombre" class={etiquetaCampo}>Nombre *</label>
								<input id="conector-nombre" bind:value={nombre} maxlength={MAX_NOMBRE_CONECTOR} data-testid="conector-nombre" class={campoTexto} placeholder="Por ejemplo: RENAPO" />
							</div>
							<div class="flex flex-col gap-2">
								<label for="conector-url" class={etiquetaCampo}>URL base *</label>
								<input id="conector-url" type="url" bind:value={urlBase} data-testid="conector-url" class="{campoTexto} font-mono text-xs" placeholder="https://api.ejemplo.com/v1" />
							</div>
						</div>
						<div class="flex flex-col gap-2">
							<label for="conector-descripcion" class={etiquetaCampo}>Descripción</label>
							<Textarea
								id="conector-descripcion"
								bind:value={descripcion}
								maxlength={MAX_DESCRIPCION_CONECTOR}
								data-testid="conector-descripcion"
								rows={2}
								class="min-h-16 bg-background"
								placeholder="Para qué la usa tu organización."
							/>
						</div>

						<fieldset class="flex flex-col gap-2" data-testid="operaciones">
							<div class="flex flex-wrap items-center justify-between gap-2">
								<legend class={etiquetaCampo}>Operaciones que se exponen *</legend>
								<span class="flex items-center gap-3 text-xs">
									<span class="text-muted-foreground" data-testid="cuantas-elegidas">{elegidas.size} de {analisis.operaciones.length}</span>
									<button type="button" class="text-primary hover:underline dark:text-blue-300" onclick={() => (elegidas = new Set(analisis!.operaciones.map((o) => o.id)))}>Todas</button>
									<button type="button" class="text-primary hover:underline dark:text-blue-300" onclick={() => (elegidas = new Set())}>Ninguna</button>
								</span>
							</div>
							<ul class="max-h-64 divide-y divide-border overflow-y-auto rounded-lg border border-border">
								{#each analisis.operaciones as op (op.id)}
									<li>
										<label class="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-muted/50" data-testid="operacion" data-operacion={op.id}>
											<Checkbox class="mt-0.5" checked={elegidas.has(op.id)} onCheckedChange={(v) => alternar(op.id, v === true)} aria-label="Exponer {tituloDeOperacion(op)}" />
											<span class="min-w-0 flex-1">
												<span class="flex flex-wrap items-center gap-2">
													<span class="rounded-sm bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">GET</span>
													<span class="font-mono text-xs break-all text-foreground">{op.ruta}</span>
												</span>
												<span class="mt-0.5 block text-xs text-muted-foreground">
													{op.resumen || op.id}{#if op.parametros.length}
														· {op.parametros.length === 1 ? '1 parámetro' : `${op.parametros.length} parámetros`}{/if}
												</span>
											</span>
										</label>
									</li>
								{/each}
							</ul>
						</fieldset>

						<fieldset class="flex flex-col gap-3" data-testid="autenticacion">
							<legend class={etiquetaCampo}>Autenticación</legend>
							<div class="flex flex-wrap gap-2">
								{#each opcionesAuth as o (o.valor)}
									<button
										type="button"
										role="radio"
										aria-checked={authTipo === o.valor}
										data-testid="auth-{o.valor}"
										onclick={() => elegirAuth(o.valor)}
										class="rounded-lg border px-3 py-1.5 text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 {authTipo === o.valor
											? 'border-primary bg-primary/10 font-medium text-primary dark:border-blue-300 dark:text-blue-300'
											: 'border-border text-muted-foreground hover:text-foreground'}">{o.etiqueta}</button
									>
								{/each}
							</div>
							{#if !cifradoDisponible}
								<p class="text-xs text-amber-700 dark:text-amber-400" data-testid="sin-cifrado">
									El servidor no tiene configurada la llave para cifrar credenciales: por ahora solo se pueden dar de alta APIs sin autenticación.
								</p>
							{/if}
							{#if authTipo !== 'none'}
								{#if cambioDeApi}
									<p class="text-xs text-amber-700 dark:text-amber-400" data-testid="cambio-de-api">
										La URL base cambió a otro servidor: escribe otra vez {esOauth2 ? 'el client id y el secret' : authTipo === 'basic' ? 'la contraseña' : 'la credencial'}.
									</p>
								{/if}
								{#if esOauth2}
									<div class="flex flex-col gap-2">
										<label for="auth-url-token" class={etiquetaCampo}>Dirección del token *</label>
										<input
											id="auth-url-token"
											type="url"
											bind:value={authUrlToken}
											data-testid="auth-url-token"
											autocomplete="off"
											class="{campoTexto} font-mono text-xs"
											placeholder="https://auth.ejemplo.com/oauth/token"
										/>
										{#if cambioDeServidor}
											<p class="text-xs text-amber-700 dark:text-amber-400" data-testid="cambio-de-servidor">
												La dirección cambió a otro servidor: escribe otra vez el client id y el secret.
											</p>
										{/if}
									</div>
								{/if}
								<div class="grid gap-4 sm:grid-cols-2">
									<div class="flex flex-col gap-2">
										<label for="auth-nombre" class={etiquetaCampo}>{opcionAuth.nombre}{pideNombre ? ' *' : ''}</label>
										<input
											id="auth-nombre"
											bind:value={authNombre}
											data-testid="auth-nombre"
											autocomplete="off"
											class="{campoTexto} font-mono text-xs"
											placeholder={pideNombre ? opcionAuth.ejemploNombre : 'Vacío: se conserva el guardado'}
										/>
									</div>
									<div class="flex flex-col gap-2">
										<label for="auth-secreto" class={etiquetaCampo}>{opcionAuth.secreto}{pideSecreto ? ' *' : ''}</label>
										<input
											id="auth-secreto"
											type="password"
											bind:value={authSecreto}
											data-testid="auth-secreto"
											autocomplete="new-password"
											class="{campoTexto} font-mono text-xs"
											placeholder={pideSecreto ? '' : esOauth2 ? 'Vacío: se conserva el guardado' : 'Vacío: se conserva la guardada'}
										/>
									</div>
								</div>
								{#if esOauth2}
									<div class="flex flex-col gap-2">
										<label for="auth-permisos" class={etiquetaCampo}>Permisos que se piden</label>
										<input
											id="auth-permisos"
											bind:value={authPermisos}
											data-testid="auth-permisos"
											autocomplete="off"
											spellcheck={false}
											class="{campoTexto} font-mono text-xs"
											placeholder="leer escribir"
										/>
										{#if permisosDeclarados.length > 0}
											<ul class="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto p-0.5" aria-label="Permisos que declara la especificación" data-testid="permisos-declarados">
												{#each permisosDeclarados as permiso (permiso.nombre)}
													{@const elegido = permisosElegidos.has(permiso.nombre)}
													<li class="max-w-full">
														<button
															type="button"
															aria-pressed={elegido}
															title={permiso.descripcion || undefined}
															data-testid="permiso-declarado"
															data-permiso={permiso.nombre}
															onclick={() => alternarPermiso(permiso.nombre)}
															class="max-w-full truncate rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 {elegido
																? 'border-primary bg-primary/10 font-medium text-primary dark:border-blue-300 dark:text-blue-300'
																: 'border-border text-muted-foreground hover:text-foreground'}">{permiso.nombre}</button
														>
													</li>
												{/each}
											</ul>
										{/if}
										<p class="text-xs text-muted-foreground">
											Separados por espacios. {permisosDeclarados.length > 0 ? 'Arriba están los que declara la especificación. ' : ''}Vacío: los que la API dé por omisión.
										</p>
									</div>
									<p class="text-xs text-muted-foreground" data-testid="ayuda-oauth2">
										Biblioratum pide el token cuando hace falta, lo reutiliza mientras sirve y lo renueva solo. El client id y el secret se guardan cifrados en
										el servidor y no se vuelven a mostrar.
									</p>
								{:else}
									<p class="text-xs text-muted-foreground">
										Se guarda cifrada en el servidor y no se vuelve a mostrar{authTipo === 'header' ? '. Si la API pide «Bearer», escríbelo en el valor: Bearer …' : '.'}
									</p>
								{/if}
							{/if}
						</fieldset>
					</div>
				{/if}

				{#if error}
					<p class="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200" role="alert" data-testid="error-conector">
						{error}
					</p>
				{/if}
			</div>

			<div class="flex shrink-0 items-center justify-end gap-2 border-t border-border px-6 py-3">
				<Button variant="outline" onclick={() => (open = false)}>Cancelar</Button>
				{#if paso === 'spec'}
					<Button class="gap-2" disabled={analizando || cargando} onclick={analizar} data-testid="analizar-spec">
						{#if analizando}<LoaderCircle class="size-4 animate-spin" aria-hidden="true" />{:else}<ScanSearch class="size-4" aria-hidden="true" />{/if}
						{analizando ? 'Analizando…' : 'Analizar'}
					</Button>
				{:else}
					<Button class="gap-2" disabled={!listo || guardando} onclick={guardar} data-testid="guardar-conector">
						{#if guardando}<LoaderCircle class="size-4 animate-spin" aria-hidden="true" />{/if}
						{editando ? 'Guardar cambios' : 'Crear conector'}
					</Button>
				{/if}
			</div>
		</DialogPrimitive.Content>
	</DialogPrimitive.Portal>
</DialogPrimitive.Root>
