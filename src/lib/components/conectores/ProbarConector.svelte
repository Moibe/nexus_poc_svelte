<script lang="ts">
	/**
	 * Probar una operación de un conector (2026-12-04): se elige la operación, se llenan sus parámetros (arrancan con el ejemplo o el valor por omisión
	 * de la especificación, así que la primera prueba casi siempre es un clic) y «Llamar» le pide al servidor que la haga con la credencial guardada.
	 * Se ve el código con que respondió la API, cuánto tardó, la dirección que se llamó (con la credencial tapada si viaja en ella) y la respuesta, con
	 * sangría si es JSON. La credencial no pasa por aquí. Con OAuth2 también se ve si el token es nuevo, reutilizado o renovado y cuánto le queda; si no
	 * se consiguió, se dice por qué y no se llamó a la API (NEX-660, 2026-12-16).
	 *
	 * Operaciones POST (NEX-680, 2026-12-24): se prueban igual, y aquí se avisa que la llamada SÍ manda lo que se llene. Los datos del cuerpo son campos
	 * como los demás («en el cuerpo»); uno que es un archivo se elige de la computadora (hasta 8 MB) y viaja al servidor, que lo manda a la API; uno que
	 * es un objeto sin forma declarada se escribe como JSON. Si la credencial ya venció (NEX-679) la llamada no se hace y se dice por qué.
	 */
	import { tick, untrack } from 'svelte';
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import Copy from '@lucide/svelte/icons/copy';
	import FlaskConical from '@lucide/svelte/icons/flask-conical';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Paperclip from '@lucide/svelte/icons/paperclip';
	import Play from '@lucide/svelte/icons/play';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';

	import CancelSquareIcon from '$lib/components/icons/CancelSquareIcon.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import {
		comoTexto,
		detalleDeParametro,
		esPost,
		faltantes,
		leerArchivoDePrueba,
		parametrosParaProbar,
		pesoLegible,
		textoDeToken,
		tituloDeOperacion,
		valoresIniciales,
		type ArchivoDePrueba,
		type Conector,
		type ResultadoDePrueba
	} from '$lib/conectores/conectores';

	let {
		open = $bindable(false),
		conector = null,
		operacionInicial = null,
		alProbar
	}: {
		open?: boolean;
		conector?: Conector | null;
		/** Con cuál operación se abre; sin ella, con la primera. */
		operacionInicial?: string | null;
		/** Después de cada llamada (para que la lista diga cómo salió la última prueba). */
		alProbar?: () => void;
	} = $props();

	let operacionId = $state('');
	let valores = $state<Record<string, string>>({});
	/** Los archivos elegidos para los parámetros que piden uno (solo viven mientras la ventana está abierta en esa operación). */
	let archivos = $state<Record<string, ArchivoDePrueba | undefined>>({});
	let llamando = $state(false);
	let resultado = $state<ResultadoDePrueba | null>(null);
	let error = $state('');
	let copiado = $state(false);
	/**
	 * Tras una llamada que respondió, los parámetros se pliegan y queda a la vista el resultado (Moibe, 2026-12-04: «que al llamar se cierre la parte de los
	 * params y solo deje la del resultado»). Plegados, se resumen en un renglón con lo que se mandó y «Editar parámetros» los vuelve a abrir. Elegir otra
	 * operación o volver a abrir la ventana los despliega.
	 */
	let plegados = $state(false);
	let cuerpo = $state<HTMLDivElement>();

	const operacion = $derived(conector?.operaciones.find((o) => o.id === operacionId) ?? null);
	/** OAuth2: no se consiguió el token, así que a la API ni se le llamó. */
	const sinToken = $derived(resultado?.token?.estado === 'fallo');
	/** Manda su propia cabecera Authorization, escrita a mano: ante un 401, lo primero que hay que revisar es que lleve la palabra «Bearer» (NEX-686). */
	const authorizationAMano = $derived(conector?.auth.tipo === 'header' && conector.auth.nombre.trim().toLowerCase() === 'authorization');
	const sinLlenar = $derived(operacion ? faltantes(operacion, valores, archivos) : []);
	/** Lo que se mandó, para el renglón de los parámetros plegados: solo los que llevan valor (de un archivo, su nombre). */
	const enviados = $derived(
		operacion
			? operacion.parametros.flatMap((p) => {
					if (p.archivo) return archivos[p.nombre] ? [`${p.nombre}=${archivos[p.nombre]!.nombre}`] : [];
					const v = (valores[p.nombre] ?? '').trim();
					return v ? [`${p.nombre}=${v}`] : [];
				})
			: []
	);
	const metodo = $derived(operacion?.metodo ?? 'GET');

	// Al abrir (o al cambiar de conector): la operación pedida o la primera, con sus valores de ejemplo. Solo depende de `open` y del conector.
	$effect(() => {
		if (!open) return;
		const c = conector;
		untrack(() => {
			const primera = c?.operaciones.find((o) => o.id === operacionInicial) ?? c?.operaciones[0] ?? null;
			operacionId = primera?.id ?? '';
			valores = primera ? valoresIniciales(primera) : {};
			archivos = {};
			resultado = null;
			error = '';
			plegados = false;
		});
	});

	function elegir(id: string) {
		operacionId = id;
		const op = conector?.operaciones.find((o) => o.id === id);
		valores = op ? valoresIniciales(op) : {};
		archivos = {};
		resultado = null;
		error = '';
		plegados = false;
	}

	async function elegirArchivo(nombre: string, e: Event) {
		const campo = e.currentTarget as HTMLInputElement; // tras el `await` el evento ya no lo tiene
		const f = campo.files?.[0];
		campo.value = ''; // para poder elegir otra vez el mismo
		if (!f) return;
		try {
			archivos = { ...archivos, [nombre]: await leerArchivoDePrueba(f) };
			error = '';
		} catch (x) {
			error = x instanceof Error ? x.message : 'No se pudo leer el archivo.';
		}
	}

	function quitarArchivo(nombre: string) {
		archivos = { ...archivos, [nombre]: undefined };
	}

	async function llamar() {
		if (!conector || !operacion || llamando) return;
		if (sinLlenar.length) {
			error = `Falta llenar: ${sinLlenar.join(', ')}.`;
			return;
		}
		llamando = true;
		error = '';
		resultado = null;
		try {
			const r = await fetch(`/api/conectores/${encodeURIComponent(conector.id)}/probar`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ operacion: operacion.id, parametros: parametrosParaProbar(operacion, valores, archivos) })
			});
			const datos = await r.json().catch(() => null);
			if (!r.ok) {
				error = datos?.mensaje ?? 'No se pudo probar la operación.';
				return;
			}
			resultado = datos as ResultadoDePrueba;
			plegados = true;
			await tick();
			cuerpo?.scrollTo({ top: 0 });
			alProbar?.();
		} catch {
			error = 'No se pudo contactar al servidor. Revisa tu conexión e intenta de nuevo.';
		} finally {
			llamando = false;
		}
	}

	/**
	 * Con el resultado a la vista, el botón dice «Volver a llamar» (Moibe, 2026-12-04: «que llamar cuando presentó el resultado se convierta en 'Volver a
	 * llamar' y que eso también reabra los parámetros»): NO llama, despliega los parámetros (como «Editar parámetros») con el foco en el primero, para
	 * cambiarlos; el botón vuelve a decir «Llamar» y el resultado anterior sigue debajo hasta la nueva llamada.
	 */
	const volverALlamar = $derived(plegados && resultado !== null);
	async function reabrir() {
		plegados = false;
		await tick();
		cuerpo?.scrollTo({ top: 0 });
		cuerpo?.querySelector<HTMLElement>('[data-testid="param"], [data-testid="param-archivo"]')?.focus();
	}

	async function copiar() {
		if (!resultado?.cuerpo) return;
		try {
			await navigator.clipboard.writeText(resultado.cuerpo);
			copiado = true;
			setTimeout(() => (copiado = false), 1500);
		} catch {
			// sin portapapeles (contexto no seguro): no pasa nada
		}
	}

	const campoTexto =
		'h-9 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50';
	/** Los obligatorios van enmarcados en azul (Moibe, 2026-12-04: «que me enmarque en azul los obligatorios»): se ven sin leer el asterisco. */
	const campoDe = (p: { requerido: boolean }) => (p.requerido ? campoTexto.replace('border-input', 'border-primary dark:border-blue-400') : campoTexto);
</script>

<DialogPrimitive.Root bind:open>
	<DialogPrimitive.Portal>
		<DialogPrimitive.Overlay class="supports-backdrop-filter:backdrop-blur-xs fixed inset-0 z-60 bg-black/10" />
		<DialogPrimitive.Content
			data-testid="modal-probar"
			class="fixed top-1/2 left-1/2 z-60 flex max-h-[92vh] w-[94vw] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col gap-2 overflow-hidden rounded-xl border border-border bg-card shadow-lg"
		>
			<div class="flex h-12 shrink-0 items-center gap-3 border-b border-border px-6">
				<p class="flex-1 text-sm text-muted-foreground">Configuración / Conectores</p>
				<button
					type="button"
					class="flex size-6 shrink-0 items-center justify-center text-[#475569] transition-colors hover:text-foreground dark:text-slate-300"
					data-testid="cerrar-probar"
					onclick={() => (open = false)}
				>
					<CancelSquareIcon />
					<span class="sr-only">Cerrar</span>
				</button>
			</div>

			<div class="flex shrink-0 items-center gap-3 px-6 pt-2">
				<span class="flex size-10 shrink-0 items-center justify-center rounded-full border border-border bg-card text-primary dark:text-blue-300">
					<FlaskConical class="size-4" />
				</span>
				<div class="min-w-0">
					<DialogPrimitive.Title class="truncate text-lg leading-relaxed font-medium text-foreground">Probar «{conector?.nombre}»</DialogPrimitive.Title>
					<DialogPrimitive.Description class="text-xs leading-relaxed text-muted-foreground">
						Biblioratum llama a la API con la credencial guardada y te enseña lo que responde.
					</DialogPrimitive.Description>
				</div>
			</div>

			<div class="min-h-0 flex-1 overflow-y-auto px-6 pt-3 pb-4" bind:this={cuerpo}>
				{#if conector}
					<div class="flex flex-col gap-4">
						<div class="flex flex-col gap-2">
							<label for="probar-operacion" class="text-sm font-medium text-foreground">Operación</label>
							<select id="probar-operacion" class={campoTexto} value={operacionId} onchange={(e) => elegir(e.currentTarget.value)} data-testid="probar-operacion">
								{#each conector.operaciones as op (op.id)}
									<option value={op.id}>{tituloDeOperacion(op)} — {op.metodo ?? 'GET'} {op.ruta}</option>
								{/each}
							</select>
							{#if operacion?.descripcion}
								<p class="text-xs whitespace-pre-line text-muted-foreground">{operacion.descripcion}</p>
							{/if}
							{#if esPost(operacion)}
								<p class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-100" data-testid="aviso-post">
									Esta operación es <span class="font-mono font-semibold">POST</span>: al llamarla, lo que llenes aquí se manda de verdad a la API.
								</p>
							{/if}
						</div>

						{#if operacion}
							{#if operacion.parametros.length === 0}
								<p class="text-sm text-muted-foreground" data-testid="sin-parametros">Esta operación no pide parámetros.</p>
							{:else if plegados}
								<div class="flex items-center gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2" data-testid="parametros-plegados">
									<p class="min-w-0 flex-1 text-xs text-muted-foreground">
										<span class="font-medium text-foreground">{operacion.parametros.length === 1 ? '1 parámetro' : `${operacion.parametros.length} parámetros`}</span>
										{#if enviados.length}
											<span class="mt-0.5 line-clamp-2 font-mono break-all" title={enviados.join(' · ')}>{enviados.join(' · ')}</span>
										{:else}
											· ninguno con valor
										{/if}
									</p>
									<button
										type="button"
										class="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline dark:text-blue-300"
										data-testid="editar-parametros"
										onclick={reabrir}
									>
										Editar parámetros <ChevronDown class="size-3.5" aria-hidden="true" />
									</button>
								</div>
							{:else}
								<div class="grid gap-3 sm:grid-cols-2" data-testid="probar-parametros">
									{#each operacion.parametros as p (p.en + p.nombre)}
										<div class="flex min-w-0 flex-col gap-1 {p.json ? 'sm:col-span-2' : ''}">
											<label for="param-{p.en}-{p.nombre}" class="truncate font-mono text-xs font-medium text-foreground" title={p.nombre} data-requerido={p.requerido}>
												{p.nombre}{#if p.requerido}<span class="text-primary dark:text-blue-400"> *</span>{/if}
											</label>
											{#if p.archivo}
												{@const elegido = archivos[p.nombre]}
												<div
													class="flex min-h-9 items-center gap-2 rounded-lg border bg-background px-1.5 py-1 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 {p.requerido
														? 'border-primary dark:border-blue-400'
														: 'border-input'}"
												>
													<input id="param-{p.en}-{p.nombre}" type="file" class="sr-only" onchange={(e) => elegirArchivo(p.nombre, e)} data-testid="param-archivo" data-param={p.nombre} />
													<label
														for="param-{p.en}-{p.nombre}"
														class="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground hover:bg-muted/60"
													>
														<Paperclip class="size-3.5" aria-hidden="true" />
														{elegido ? 'Cambiar' : 'Elegir archivo'}
													</label>
													{#if elegido}
														<span class="min-w-0 flex-1 truncate text-xs text-foreground" title={elegido.nombre} data-testid="archivo-elegido">{elegido.nombre} · {pesoLegible(elegido.peso)}</span>
														<button type="button" class="shrink-0 px-1 text-xs text-primary hover:underline dark:text-blue-300" data-testid="quitar-archivo" onclick={() => quitarArchivo(p.nombre)}
															>Quitar</button
														>
													{:else}
														<span class="text-xs text-muted-foreground">Ninguno · hasta 8 MB</span>
													{/if}
												</div>
											{:else if p.json}
												<textarea
													id="param-{p.en}-{p.nombre}"
													rows="3"
													spellcheck="false"
													class="{campoDe(p).replace('h-9', 'min-h-20')} resize-y py-2 font-mono text-xs leading-relaxed"
													bind:value={valores[p.nombre]}
													data-testid="param"
													data-param={p.nombre}
													placeholder={'{ "dato": "valor" }'}
												></textarea>
											{:else if p.enum && !p.lista}
												<select id="param-{p.en}-{p.nombre}" class={campoDe(p)} bind:value={valores[p.nombre]} data-testid="param" data-param={p.nombre}>
													{#if !p.requerido}<option value="">—</option>{/if}
													{#each p.enum as v (comoTexto(v))}
														<option value={comoTexto(v)}>{comoTexto(v)}</option>
													{/each}
												</select>
											{:else if p.tipo === 'boolean'}
												<select id="param-{p.en}-{p.nombre}" class={campoDe(p)} bind:value={valores[p.nombre]} data-testid="param" data-param={p.nombre}>
													<option value="">—</option>
													<option value="true">true</option>
													<option value="false">false</option>
												</select>
											{:else}
												<input
													id="param-{p.en}-{p.nombre}"
													class="{campoDe(p)} {p.tipo === 'integer' || p.tipo === 'number' ? 'tabular-nums' : ''}"
													inputmode={p.tipo === 'integer' || p.tipo === 'number' ? 'decimal' : undefined}
													bind:value={valores[p.nombre]}
													data-testid="param"
													data-param={p.nombre}
													placeholder={p.lista ? 'valor1, valor2' : ''}
												/>
											{/if}
											<span class="text-[11px] text-muted-foreground">{detalleDeParametro(p)}{p.descripcion ? ` · ${p.descripcion}` : ''}</span>
										</div>
									{/each}
								</div>
							{/if}
						{/if}

						{#if error}
							<p class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200" role="alert" data-testid="error-probar">
								{error}
							</p>
						{/if}

						<div aria-live="polite">
							{#if resultado}
								<section class="rounded-lg border border-border" data-testid="resultado-prueba" data-ok={resultado.ok} data-estatus={resultado.estatus ?? ''}>
									<div class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-3 py-2 text-sm">
										{#if resultado.ok}
											<span class="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400"><CircleCheck class="size-4" /> {resultado.estatus} · Respondió bien</span>
										{:else}
											<span class="inline-flex items-center gap-1.5 font-medium text-red-700 dark:text-red-400">
												<CircleX class="size-4" />
												{resultado.estatus ?? (sinToken ? 'Sin token' : resultado.credencialVencida ? 'Credencial vencida' : resultado.url ? 'Sin respuesta' : 'No se llamó')}
											</span>
										{/if}
										{#if resultado.estatus !== null}<span class="text-xs text-muted-foreground tabular-nums">{resultado.ms} ms</span>{/if}
										{#if resultado.tipoContenido}<span class="text-xs text-muted-foreground" title={resultado.tipoContenido}>{resultado.tipoContenido.split(';')[0]}</span>{/if}
										{#if resultado.token && !sinToken}
											<span class="inline-flex items-center gap-1 text-xs text-muted-foreground" data-testid="token-de-prueba" data-estado={resultado.token.estado}>
												<KeyRound class="size-3 shrink-0" aria-hidden="true" />
												{textoDeToken(resultado.token)}
											</span>
										{/if}
										{#if resultado.cuerpo}
											<button type="button" class="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground" onclick={copiar} data-testid="copiar-respuesta">
												<Copy class="size-3.5" />
												{copiado ? 'Copiada' : 'Copiar respuesta'}
											</button>
										{/if}
									</div>
									{#if resultado.url && !sinToken}
										<p class="border-b border-border px-3 py-2 font-mono text-[11px] break-all text-muted-foreground" data-testid="url-llamada">{resultado.metodo ?? metodo} {resultado.url}</p>
									{/if}
									{#if resultado.error}
										<p class="px-3 pt-2 text-sm text-red-700 last:pb-2 dark:text-red-400" data-testid="error-api">{resultado.error}</p>
									{/if}
									{#if resultado.credencialVencida && resultado.estatus === 401}
										<p class="px-3 pt-2 text-sm text-amber-700 last:pb-2 dark:text-amber-400" data-testid="credencial-rechazada">
											La API rechazó la credencial (401): puede estar vencida. Actualízala con «Editar» en la tarjeta del conector.
											{#if authorizationAMano}Si pide un token «Bearer», elige ahí «Token Bearer» y pega solo el token.{/if}
										</p>
									{/if}
									{#if resultado.cuerpo}
										<pre class="max-h-96 overflow-auto px-3 py-2 font-mono text-xs leading-relaxed whitespace-pre-wrap text-foreground" data-testid="cuerpo-respuesta">{resultado.cuerpo}</pre>
										{#if resultado.recortado}
											<p class="border-t border-border px-3 py-1.5 text-xs text-muted-foreground" data-testid="respuesta-recortada">
												La respuesta es más larga: aquí se enseña solo el principio.
											</p>
										{/if}
									{:else if resultado.estatus !== null}
										<p class="px-3 py-2 text-sm text-muted-foreground">La API respondió sin contenido.</p>
									{/if}
								</section>
							{/if}
						</div>
					</div>
				{/if}
			</div>

			<div class="flex shrink-0 items-center justify-end gap-2 border-t border-border px-6 py-3">
				<Button variant="outline" onclick={() => (open = false)}>Cerrar</Button>
				<Button class="gap-2" disabled={!operacion || llamando} onclick={volverALlamar ? reabrir : llamar} data-testid="llamar-operacion" data-modo={volverALlamar ? 'volver' : 'llamar'}>
					{#if llamando}<LoaderCircle class="size-4 animate-spin" aria-hidden="true" />{:else if volverALlamar}<RotateCcw class="size-4" aria-hidden="true" />{:else}<Play class="size-4" aria-hidden="true" />{/if}
					{llamando ? 'Llamando…' : volverALlamar ? 'Volver a llamar' : 'Llamar'}
				</Button>
			</div>
		</DialogPrimitive.Content>
	</DialogPrimitive.Portal>
</DialogPrimitive.Root>
