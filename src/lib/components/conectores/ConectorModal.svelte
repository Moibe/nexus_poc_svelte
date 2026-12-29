<script lang="ts">
	/**
	 * Alta y edición de un conector (2026-12-04; ver `$lib/conectores/conectores`). Dos pasos, como en buzzword-agentes-ui:
	 *
	 *  1. **Especificación**: se pega (o se carga de un archivo .json/.yaml) o se da su dirección, y «Analizar» la manda al servidor, que la lee y
	 *     devuelve sus operaciones. Con una dirección, el servidor la descarga (detrás de su guarda contra la red interna).
	 *  2. **Datos**: nombre (sugerido del título de la especificación), descripción, URL base (la que declara la especificación, editable), qué
	 *     operaciones exponer (las de lectura, marcadas al principio) y la autenticación. La credencial se escribe aquí y no vuelve: al editar, vacía conserva
	 *     la que había, mientras no cambie el tipo ni el servidor de la URL base (NEX-654: se le estaría entregando a otro). Con OAuth2 (NEX-660, 2026-12-16) se piden la dirección del token, el client id, el secret y los
	 *     permisos; si la especificación lo declara, ya viene elegido, con su dirección y sus permisos para marcarlos. Al editar, el client id y el
	 *     secret vacíos también se conservan, salvo que la dirección del token cambie de servidor: entonces hay que volver a escribirlos.
	 *
	 * Operaciones POST (NEX-680, 2026-12-24): la especificación también las trae, en una lista aparte y SIN marcar. Una POST manda información a la API,
	 * así que exponerla pide un paso más: al guardar, la ventana enseña cuáles son y qué mandan, y quien administra las autoriza como operaciones de
	 * consulta («Autorizar y guardar»). Solo entonces viajan en `postAutorizadas`; sin eso, nexus_back las rechaza. Las que el conector ya exponía no
	 * se vuelven a preguntar. PUT, PATCH y DELETE siguen sin ofrecerse.
	 *
	 * «Token Bearer» (NEX-686, 2026-12-28): se pega solo el token, sin nombre de cabecera ni la palabra «Bearer», que pone el servidor al llamar. Guardar sin
	 * él no deshabilita el botón, como con los demás datos: se dice junto al campo que falta el token, también si solo escribieron «Bearer». Si la
	 * especificación dice que se entra con un token Bearer (o con OAuth2), ya viene elegido; con otra especificación se vuelve a proponer, mientras nadie
	 * haya tocado esa parte.
	 *
	 * Vencimiento (NEX-679): si la credencial tiene fecha de vencimiento, se anota aquí. Tres días antes quien administra ve el aviso, y pasada la
	 * fecha los procesos que consulten este conector terminan en «Faltan datos» con «Credencial vencida». La credencial misma nunca se enseña.
	 *
	 * Al editar se abre directo en el paso 2: se lee el conector con su especificación y se vuelve a analizar, para ofrecer TODAS sus operaciones
	 * (las expuestas, marcadas). «Cambiar especificación» vuelve al paso 1.
	 *
	 * El formulario arranca limpio cada vez que se abre, y el efecto que lo limpia depende SOLO de `open` y del conector que se edita (la página
	 * recarga sus datos cada 20 s; un efecto que leyera más vaciaría el formulario a media escritura: ver la memoria «formularios que se vaciaban»).
	 */
	import { tick, untrack } from 'svelte';
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import FileUp from '@lucide/svelte/icons/file-up';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Plug from '@lucide/svelte/icons/plug';
	import ScanSearch from '@lucide/svelte/icons/scan-search';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';

	import CancelSquareIcon from '$lib/components/icons/CancelSquareIcon.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import {
		MAX_DESCRIPCION_CONECTOR,
		MAX_NOMBRE_CONECTOR,
		OPCIONES_AUTH,
		cuandoVence,
		cuantasOperaciones,
		esPost,
		fechaLarga,
		nombreSugerido,
		permisosDe,
		queManda,
		servidorDe,
		soloElToken,
		tituloDeOperacion,
		vencimientoDe,
		type Analisis,
		type Conector,
		type Operacion,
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

	/** `autorizar`: la confirmación de las POST que se van a exponer por primera vez, antes de guardar. */
	type Paso = 'spec' | 'datos' | 'autorizar';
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
	/** Hasta qué día sirve la credencial (AAAA-MM-DD), si tiene vencimiento; vacío: no se anota. */
	let authVence = $state('');
	/** Esa autenticación la propuso la especificación y nadie la ha tocado: la de otra especificación la reemplaza. */
	let authPropuesta = false;
	/** Se quiso guardar sin token: se dice junto al campo mientras siga faltando. */
	let avisarToken = $state(false);
	let campoSecreto = $state<HTMLInputElement | null>(null);

	let guardando = $state(false);
	let error = $state('');
	let archivo = $state<HTMLInputElement | null>(null);

	const editando = $derived(conector !== null);
	const opcionAuth = $derived(OPCIONES_AUTH.find((o) => o.valor === authTipo) ?? OPCIONES_AUTH[0]);
	const esOauth2 = $derived(authTipo === 'oauth2');
	const esBearer = $derived(authTipo === 'bearer');
	const hayGuardada = $derived(editando && conector?.auth.configurada === true && conector?.auth.tipo === authTipo);
	/** La credencial de OAuth2 es de UN servidor de autorización: en otro no se conserva (nexus_back tampoco lo deja). */
	const cambioDeServidor = $derived(hayGuardada && esOauth2 && servidorDe(authUrlToken) !== null && servidorDe(authUrlToken) !== servidorDe(conector?.auth.urlToken));
	/** La credencial es del servidor de la URL base: si apunta a otro, tampoco se conserva (NEX-654; con OAuth2, porque allá viaja el token). */
	const cambioDeApi = $derived(hayGuardada && servidorDe(urlBase) !== null && servidorDe(urlBase) !== servidorDe(conector?.urlBase));
	/** Al editar, con el mismo tipo de antes y una credencial guardada, dejar el campo vacío la conserva. */
	const conservaSecreto = $derived(hayGuardada && !cambioDeServidor && !cambioDeApi);
	/** En OAuth2 el client id se guarda con el secret: los dos vacíos se conservan, pero uno nuevo pide también el suyo. Un token Bearer no lleva nombre. */
	const pideNombre = $derived(!esBearer && !(esOauth2 && conservaSecreto));
	const pideSecreto = $derived(!conservaSecreto || (esOauth2 && authNombre.trim().length > 0));
	/** No hay token que guardar: el campo vacío (y ninguno guardado que conservar), o con solo la palabra «Bearer». */
	const faltaToken = $derived(esBearer && !soloElToken(authSecreto) && (pideSecreto || authSecreto.trim().length > 0));
	const permisosDeclarados = $derived(analisis?.oauth2?.permisos ?? []);
	const permisosElegidos = $derived(new Set(permisosDe(authPermisos)));
	const opcionesAuth = $derived(cifradoDisponible ? OPCIONES_AUTH : OPCIONES_AUTH.filter((o) => o.valor === 'none' || o.valor === conector?.auth.tipo));
	const lecturas = $derived((analisis?.operaciones ?? []).filter((o) => !esPost(o)));
	const posts = $derived((analisis?.operaciones ?? []).filter(esPost));
	/** Las POST que el conector YA expone (con la misma ruta): se autorizaron antes y no se vuelve a preguntar. */
	const postYaExpuestas = $derived(new Map((conector?.operaciones ?? []).filter(esPost).map((o) => [o.id, o.ruta])));
	const postPorAutorizar = $derived(posts.filter((o) => elegidas.has(o.id) && postYaExpuestas.get(o.id) !== o.ruta));
	const vencimiento = $derived(authTipo === 'none' ? null : vencimientoDe(authVence));
	const listo = $derived(
		analisis !== null &&
			nombre.trim().length > 0 &&
			elegidas.size > 0 &&
			(authTipo === 'none' ||
				esBearer || // sin token también se puede picar «Guardar»: ahí se dice que falta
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
		authVence = '';
		authPropuesta = false;
		avisarToken = false;
		error = '';
	}

	/** Lo escrito para un tipo no sirve para otro (una cabecera no es un client id): se empieza de limpio, o de lo guardado si es el de antes. */
	function elegirAuth(tipo: TipoDeAuth) {
		authPropuesta = false;
		if (tipo === authTipo) return;
		avisarToken = false;
		const guardada = conector?.auth.tipo === tipo ? conector.auth : null;
		authTipo = tipo;
		authNombre = guardada?.nombre ?? '';
		authSecreto = '';
		authUrlToken = guardada?.urlToken ?? analisis?.oauth2?.urlToken ?? '';
		authPermisos = guardada?.permisos ?? '';
		authVence = guardada?.vencimiento?.fecha ?? '';
	}

	/** La especificación ya dice cómo se entra (OAuth2 o un token Bearer): se propone, sin pisar lo que la persona haya elegido o escrito. */
	function proponerAuth(a: Analisis) {
		if (authPropuesta) elegirAuth('none'); // la propuso la especificación anterior
		if (authTipo === 'none') {
			elegirAuth(a.oauth2 ? 'oauth2' : a.bearer ? 'bearer' : 'none');
			authPropuesta = authTipo !== 'none';
		} else if (esOauth2 && a.oauth2 && !authUrlToken.trim()) authUrlToken = a.oauth2.urlToken;
	}

	function alternarPermiso(permiso: string) {
		authPropuesta = false;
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
			authVence = c.auth.vencimiento?.fecha ?? '';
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
			// Lo elegido antes se conserva si sigue en la nueva especificación; si no queda nada, se marcan todas las de lectura. Las POST nunca se
			// marcan solas: exponer una es una decisión de quien administra.
			const ids = new Set(a.operaciones.map((o) => o.id));
			const siguen = [...elegidas].filter((id) => ids.has(id));
			elegidas = new Set(siguen.length ? siguen : a.operaciones.filter((o) => !esPost(o)).map((o) => o.id));
			// Al dar de alta, el nombre que se sugirió de la especificación anterior se cambia por el de la nueva (NEX-653); uno escrito a mano se respeta.
			const sugeridoAntes = !editando && analisis ? nombreSugerido(analisis) : null;
			if (!nombre.trim() || nombre === sugeridoAntes) nombre = nombreSugerido(a);
			if (!urlBase.trim() || !editando) urlBase = a.urlBaseSugerida;
			analisis = a;
			if (!editando && cifradoDisponible) proponerAuth(a);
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

	/** «Todas» marca las de lectura; las POST que ya se hubieran elegido se quedan (no se marcan en bloque). */
	function elegirTodas() {
		const yaElegidas = posts.filter((o) => elegidas.has(o.id)).map((o) => o.id);
		elegidas = new Set([...lecturas.map((o) => o.id), ...yaElegidas]);
	}

	/** `autorizadas`: quien administra ya confirmó las POST nuevas en el paso «autorizar». Sin eso, guardar con POST nuevas lleva a ese paso. */
	async function guardar(autorizadas = false) {
		if (!listo || guardando || !analisis) return;
		if (faltaToken) {
			error = '';
			avisarToken = true;
			await tick();
			campoSecreto?.focus();
			return;
		}
		if (postPorAutorizar.length > 0 && !autorizadas) {
			error = '';
			paso = 'autorizar';
			return;
		}
		guardando = true;
		error = '';
		const auth = {
			tipo: authTipo,
			nombre: authTipo === 'none' ? null : authNombre.trim(),
			secreto: authTipo === 'none' ? null : authSecreto.trim() || null,
			...(esOauth2 ? { urlToken: authUrlToken.trim(), permisos: authPermisos.trim() } : {}),
			// Vacío BORRA la fecha guardada (al editar, no mandarla la conservaría).
			...(authTipo === 'none' ? {} : { vence: authVence.trim() })
		};
		// El orden de la especificación, no el de los clics.
		const operaciones = analisis.operaciones.map((o) => o.id).filter((id) => elegidas.has(id));
		const cuerpo: Record<string, unknown> = { nombre: nombre.trim(), descripcion: descripcion.trim(), urlBase: urlBase.trim(), operaciones, auth };
		if (postPorAutorizar.length > 0) cuerpo.postAutorizadas = postPorAutorizar.map((o) => o.id);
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
				// El error casi siempre es de un dato del paso 2 (el nombre repetido, la URL base): se vuelve ahí para corregirlo.
				if (paso === 'autorizar') paso = 'datos';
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
		'h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40';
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
							: paso === 'autorizar'
								? 'Antes de guardar · Autoriza las operaciones POST que elegiste.'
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
							Se aceptan OpenAPI 3.0 y 3.1, y Swagger 2. De la API se ofrecen sus operaciones de lectura (GET). Las POST aparecen aparte y solo se
							exponen si las autorizas como operaciones de consulta; las que cambian o borran (PUT, PATCH, DELETE) no se ofrecen.
						</p>
					</div>
				{:else if analisis && paso === 'autorizar'}
					<div class="flex flex-col gap-4" data-testid="paso-autorizar">
						<div class="flex gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-900 dark:bg-amber-950/60">
							<ShieldCheck class="mt-0.5 size-5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
							<div class="min-w-0 text-sm text-amber-900 dark:text-amber-100">
								<p class="font-medium">
									{postPorAutorizar.length === 1 ? 'Autorizar una operación POST como consulta' : `Autorizar ${postPorAutorizar.length} operaciones POST como consulta`}
								</p>
								<p class="mt-1 text-xs leading-relaxed">
									Una operación POST <strong>envía información</strong> a «{nombre.trim() || 'la API'}»: los datos del documento y, si la operación lo pide,
									el archivo. Autorízala solo si es una consulta, es decir, si responde con un resultado y no crea, cambia ni borra nada del otro lado.
								</p>
							</div>
						</div>
						<ul class="divide-y divide-border rounded-lg border border-border" data-testid="post-por-autorizar">
							{#each postPorAutorizar as op (op.id)}
								<li class="px-3 py-2.5" data-testid="post-a-autorizar" data-operacion={op.id}>
									<span class="flex flex-wrap items-center gap-2">
										<span class="rounded-sm bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">POST</span>
										<span class="font-mono text-xs break-all text-foreground">{op.ruta}</span>
									</span>
									<span class="mt-0.5 block text-xs text-muted-foreground">{op.resumen || op.id} · manda {queManda(op)}</span>
								</li>
							{/each}
						</ul>
						<p class="text-xs text-muted-foreground">
							Queda registrado quién las autorizó y cuándo. Las demás operaciones del conector no cambian, y la Búsqueda sigue usando solo operaciones de
							lectura.
						</p>
					</div>
				{:else if analisis}
					<div class="flex flex-col gap-5" data-testid="paso-datos">
						<div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground" data-testid="resumen-analisis">
							<span>
								<span class="font-medium text-foreground">{analisis.titulo || 'Especificación sin título'}</span>
								· {analisis.version} · {cuantasOperaciones(lecturas.length)} de lectura{#if posts.length > 0}{' '}<span data-testid="cuantas-post">· {posts.length} POST</span>{/if}{#if analisis.ignoradas > 0}{' '}<span
										title="Las que cambian o borran (PUT, PATCH, DELETE) y las POST cuyo cuerpo no se puede mandar"
										>· {analisis.ignoradas === 1 ? '1 no se ofrece' : `${analisis.ignoradas} no se ofrecen`}</span
									>{/if}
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
									<button type="button" class="text-primary hover:underline dark:text-blue-300" onclick={elegirTodas} title={posts.length > 0 ? 'Marca las de lectura; las POST se eligen una por una' : undefined}
										>Todas</button
									>
									<button type="button" class="text-primary hover:underline dark:text-blue-300" onclick={() => (elegidas = new Set())}>Ninguna</button>
								</span>
							</div>
							{#snippet filaDeOperacion(op: Operacion)}
								{@const post = esPost(op)}
								<li>
									<label class="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-muted/50" data-testid="operacion" data-operacion={op.id} data-metodo={op.metodo}>
										<Checkbox class="mt-0.5" checked={elegidas.has(op.id)} onCheckedChange={(v) => alternar(op.id, v === true)} aria-label="Exponer {tituloDeOperacion(op)}" />
										<span class="min-w-0 flex-1">
											<span class="flex flex-wrap items-center gap-2">
												<span
													class="rounded-sm px-1.5 py-0.5 font-mono text-[10px] font-semibold {post
														? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
														: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'}">{post ? 'POST' : 'GET'}</span
												>
												<span class="font-mono text-xs break-all text-foreground">{op.ruta}</span>
												{#if post && postYaExpuestas.get(op.id) === op.ruta}
													<span class="rounded-sm border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground" data-testid="post-ya-autorizada">Autorizada</span>
												{/if}
											</span>
											<span class="mt-0.5 block text-xs text-muted-foreground">
												{op.resumen || op.id}{#if op.parametros.length}{' '}· {op.parametros.length === 1 ? '1 parámetro' : `${op.parametros.length} parámetros`}{/if}{#if post}{' '}· manda
													{queManda(op)}{/if}
											</span>
										</span>
									</label>
								</li>
							{/snippet}
							{#if lecturas.length > 0}
								<ul class="max-h-64 divide-y divide-border overflow-y-auto rounded-lg border border-border" data-testid="operaciones-de-lectura">
									{#each lecturas as op (op.id)}
										{@render filaDeOperacion(op)}
									{/each}
								</ul>
							{/if}
							{#if posts.length > 0}
								<div class="mt-1 flex flex-col gap-2" data-testid="operaciones-post">
									<p class="text-xs leading-relaxed text-muted-foreground">
										<span class="font-medium text-foreground">Operaciones POST.</span> Mandan información a la API (datos del documento y, si la operación lo
										pide, el archivo). Marca solo las que sean de consulta: al guardar se te pide autorizarlas.
									</p>
									<ul class="max-h-52 divide-y divide-border overflow-y-auto rounded-lg border border-amber-200 dark:border-amber-900">
										{#each posts as op (op.id)}
											{@render filaDeOperacion(op)}
										{/each}
									</ul>
								</div>
							{/if}
						</fieldset>

						<fieldset class="flex flex-col gap-3" data-testid="autenticacion" oninput={() => (authPropuesta = false)}>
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
										La URL base cambió a otro servidor: escribe otra vez {esOauth2 ? 'el client id y el secret' : esBearer ? 'el token' : authTipo === 'basic' ? 'la contraseña' : 'la credencial'}.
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
								<div class="grid gap-4 {esBearer ? '' : 'sm:grid-cols-2'}">
									{#if !esBearer}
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
									{/if}
									<div class="flex flex-col gap-2">
										<label for="auth-secreto" class={etiquetaCampo}>{opcionAuth.secreto}{pideSecreto ? ' *' : ''}</label>
										<input
											id="auth-secreto"
											type="password"
											bind:this={campoSecreto}
											bind:value={authSecreto}
											data-testid="auth-secreto"
											autocomplete="new-password"
											aria-invalid={avisarToken && faltaToken ? 'true' : undefined}
											aria-describedby={avisarToken && faltaToken ? 'falta-token' : undefined}
											class="{campoTexto} font-mono text-xs"
											placeholder={pideSecreto ? '' : esOauth2 || esBearer ? 'Vacío: se conserva el guardado' : 'Vacío: se conserva la guardada'}
										/>
										{#if avisarToken && faltaToken}
											<p id="falta-token" class="text-xs text-red-700 dark:text-red-400" role="alert" data-testid="falta-token">
												{#if !authSecreto.trim()}
													Falta el token: pega el que te dio la API.
												{:else}
													Falta el token: solo está la palabra «Bearer», que Biblioratum ya agrega.
													{pideSecreto ? 'Pega el que te dio la API.' : 'Pega el token nuevo, o deja el campo vacío para conservar el guardado.'}
												{/if}
											</p>
										{/if}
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
								{:else if esBearer}
									<p class="text-xs text-muted-foreground" data-testid="ayuda-bearer">
										Pega solo el token: Biblioratum agrega la palabra «Bearer» al llamar a la API, y si ya viene escrita no la repite. Se guarda cifrado en el
										servidor y no se vuelve a mostrar.
									</p>
								{:else}
									<p class="text-xs text-muted-foreground" data-testid="ayuda-credencial">
										Se guarda cifrada en el servidor y no se vuelve a mostrar.
										{#if authTipo === 'header'}Si la API pide un token «Bearer», elige «Token Bearer»: así no tienes que escribir esa palabra.{/if}
									</p>
								{/if}
								<div class="flex flex-col gap-2 sm:max-w-xs" data-testid="vencimiento">
									<label for="auth-vence" class={etiquetaCampo}>{esOauth2 ? 'El client secret vence el' : esBearer ? 'El token vence el' : 'La credencial vence el'}</label>
									<span class="flex items-center gap-2">
										<input id="auth-vence" type="date" bind:value={authVence} data-testid="auth-vence" class={campoTexto} />
										{#if authVence}
											<button type="button" class="shrink-0 text-xs text-primary hover:underline dark:text-blue-300" data-testid="quitar-vence" onclick={() => (authVence = '')}>Quitar</button>
										{/if}
									</span>
								</div>
								{#if vencimiento && vencimiento.estado !== 'vigente'}
									<p class="text-xs text-amber-700 dark:text-amber-400" role="status" data-testid="aviso-vence">
										{#if vencimiento.estado === 'vencida'}
											Esa fecha ya pasó ({cuandoVence(vencimiento)}): con ella, los procesos que consulten este conector terminan en «Faltan datos» con el motivo
											«Credencial vencida». Si ya tienes {esBearer ? 'el token nuevo, pégalo' : 'la credencial nueva, escríbela'} arriba y pon aquí su nueva fecha.
										{:else}
											{esBearer ? 'El token' : 'La credencial'}
											{cuandoVence(vencimiento)} ({fechaLarga(vencimiento.fecha)}). Sirve hasta ese día, incluido.
										{/if}
									</p>
								{:else}
									<p class="text-xs text-muted-foreground">
										Opcional. Si {esOauth2 ? 'el client secret' : esBearer ? 'el token' : 'la credencial'} tiene fecha de vencimiento, anótala: tres días antes, quien
										administra ve un aviso con la fecha.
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
				{:else if paso === 'autorizar'}
					<Button variant="outline" class="gap-2" disabled={guardando} onclick={() => (paso = 'datos')} data-testid="volver-de-autorizar">
						<ArrowLeft class="size-4" aria-hidden="true" /> Volver
					</Button>
					<Button class="gap-2" disabled={!listo || guardando} onclick={() => guardar(true)} data-testid="autorizar-y-guardar">
						{#if guardando}<LoaderCircle class="size-4 animate-spin" aria-hidden="true" />{:else}<ShieldCheck class="size-4" aria-hidden="true" />{/if}
						Autorizar y guardar
					</Button>
				{:else}
					<Button class="gap-2" disabled={!listo || guardando} onclick={() => guardar()} data-testid="guardar-conector">
						{#if guardando}<LoaderCircle class="size-4 animate-spin" aria-hidden="true" />{/if}
						{editando ? 'Guardar cambios' : 'Crear conector'}
					</Button>
				{/if}
			</div>
		</DialogPrimitive.Content>
	</DialogPrimitive.Portal>
</DialogPrimitive.Root>
