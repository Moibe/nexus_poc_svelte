<script lang="ts">
	/**
	 * «Consultar API» en el lienzo del motor de reglas (2026-12-04, Moibe: «ahora haz que el motor de reglas pueda consultar un conector»): llama a una
	 * operación de un conector de la organización (Configuración › Conectores) y entrega UN dato de la respuesta, que se compara en cualquier regla como
	 * si fuera un campo.
	 *
	 *   · arriba se elige el conector y la operación (las que se expusieron al darlo de alta);
	 *   · cada parámetro de la operación es una ENTRADA: se le conecta un campo (con su valor de ejemplo), un valor fijo, una regla que entrega un
	 *     valor u otra consulta. Van en dos grupos (2026-12-04, Moibe, con Open-Meteo y sus 23 parámetros: «obligatorios de no obligatorios
	 *     separados y agrupados y replegados los no obligatorios, para que se ocupe menos espacio»): los obligatorios siempre a la vista y los
	 *     opcionales plegados; plegados se siguen viendo los que tienen algo conectado, porque su cable necesita su punto;
	 *   · luego, qué dato se toma: el código con que respondió la API, o un dato de la respuesta por su ruta («datos.0.estatus»); con la respuesta de
	 *     ejemplo a la vista se sugieren las rutas que trae. Y de qué clase es (texto, número, fecha o sí/no), para saber con qué se puede comparar;
	 *   · al pie, el dato que salió con los valores de ejemplo (el lienzo le pregunta a la API de verdad, tras una pausa) o por qué no hay.
	 *
	 * Del conector y la operación el nodo guarda una FOTO (nombres y parámetros): si el conector se borra o cambia, el nodo lo dice y se sigue leyendo.
	 *
	 * Una operación que ENVÍA información (POST, NEX-680) no se consulta sola con los ejemplos: el pie ofrece «Consultar con los ejemplos». Y un parámetro que
	 * pide un ARCHIVO no lleva un valor sino el documento: se le conecta el punto «Documento» de un tipo documental, y se manda al ejecutar.
	 */
	import { Handle, Position, useEdges, useSvelteFlow, useUpdateNodeInternals, type Node, type NodeProps } from '@xyflow/svelte';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import CircleDashed from '@lucide/svelte/icons/circle-dashed';
	import Equal from '@lucide/svelte/icons/equal';
	import Globe from '@lucide/svelte/icons/globe';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import X from '@lucide/svelte/icons/x';
	import { getContext, tick } from 'svelte';

	import OrigenDeEntrada from '$lib/components/reglas/OrigenDeEntrada.svelte';
	import { usarOrigenesDinamicos } from '$lib/components/reglas/origenes';
	import { CLAVE_CATALOGO_CONECTORES, nombreDeOperacion, type CatalogoDeConectores, type Conector, type Operacion } from '$lib/conectores/conectores';
	import {
		CAMPO_ESTATUS,
		CLAVE_VEREDICTOS,
		FAMILIAS_DE_VALOR_FIJO,
		SALIDA_VALOR,
		handleDeParametro,
		numeroDeOperador,
		parametrosDeConsulta,
		rutasDeRespuesta,
		type DatosNodoConsulta,
		type EvaluadoDelLienzo,
		type ParametroDeConsulta
	} from '$lib/reglas/reglas';

	let { id, data, selected }: NodeProps<Node<DatosNodoConsulta>> = $props();

	const { deleteElements, updateNodeData } = useSvelteFlow();
	const actualizarPuntos = useUpdateNodeInternals();
	const cables = useEdges();
	const evaluado = getContext<EvaluadoDelLienzo>(CLAVE_VEREDICTOS);
	const catalogo = getContext<CatalogoDeConectores | undefined>(CLAVE_CATALOGO_CONECTORES);
	const origenDe = usarOrigenesDinamicos(() => id);

	const conectores = $derived(catalogo?.conectores ?? []);
	const conector = $derived(conectores.find((c) => c.id === data.conectorId));
	/** El conector del nodo ya no está en la organización (se borró): solo se sabe con la lista leída. */
	const conectorPerdido = $derived(!!data.conectorId && catalogo?.estado === 'listo' && !conector);
	const operacion = $derived(conector?.operaciones.find((o) => o.id === data.operacionId));
	/** La operación ya no se expone (se editó el conector). */
	const operacionPerdida = $derived(!!conector && !!data.operacionId && !operacion);
	const parametros = $derived(parametrosDeConsulta(data));
	const descripcionDe = (nombre: string) => operacion?.parametros.find((p) => p.nombre === nombre)?.descripcion ?? '';

	const obligatorios = $derived(parametros.filter((p) => p.requerido));
	const opcionales = $derived(parametros.filter((p) => !p.requerido));
	/** Los puntos de entrada que tienen un cable. */
	const conCable = $derived(new Set(cables.current.filter((e) => e.target === id).map((e) => e.targetHandle ?? '')));
	const opcionalesConectados = $derived(opcionales.filter((p) => conCable.has(handleDeParametro(p.nombre))));
	/** Los opcionales empiezan plegados; plegados, se ven solo los que tienen algo conectado. */
	let opcionalesAbiertos = $state(false);
	const opcionalesVisibles = $derived(opcionalesAbiertos ? opcionales : opcionalesConectados);

	// Los puntos de entrada cambian con la operación y al plegar o desplegar los opcionales: la librería tiene que volver a medirlos para que los
	// cables lleguen (y el de la salida, que sube o baja con ellos).
	$effect(() => {
		void [...obligatorios, ...opcionalesVisibles].map((p) => p.nombre).join('|');
		void opcionalesAbiertos;
		void tick().then(() => actualizarPuntos(id));
	});

	/** Pone el conector y la operación (o los quita) y deja solo los parámetros nuevos: sus cables y ejemplos; los de antes se van. */
	function poner(c: Conector | undefined, op: Operacion | undefined) {
		const nuevos: ParametroDeConsulta[] = op ? op.parametros.map((p) => ({ nombre: p.nombre, requerido: p.requerido, ...(p.archivo ? { archivo: true as const } : {}) })) : [];
		const puntos = new Set(nuevos.map((p) => handleDeParametro(p.nombre)));
		const sobran = cables.current.filter((e) => e.target === id && !puntos.has(e.targetHandle ?? ''));
		if (sobran.length > 0) void deleteElements({ edges: sobran.map((e) => ({ id: e.id })) });
		const ejemplos = Object.fromEntries(Object.entries(data).filter(([k]) => puntos.has(k)));
		opcionalesAbiertos = false;
		updateNodeData(
			id,
			{
				conectorId: c?.id ?? '',
				conector: c?.nombre ?? '',
				operacionId: op?.id ?? '',
				operacion: op ? nombreDeOperacion(op) : '',
				parametros: nuevos,
				campo: data.campo ?? '',
				familia: data.familia ?? 'texto',
				...ejemplos
			},
			{ replace: true }
		);
	}
	function elegirConector(conectorId: string) {
		const c = conectores.find((x) => x.id === conectorId);
		poner(c, c?.operaciones.length === 1 ? c.operaciones[0] : undefined);
	}
	function elegirOperacion(operacionId: string) {
		poner(conector, conector?.operaciones.find((o) => o.id === operacionId));
	}

	const tomaEstatus = $derived(data.campo === CAMPO_ESTATUS);
	function elegirQueTomar(valor: string) {
		if (valor === 'estatus') updateNodeData(id, { campo: CAMPO_ESTATUS, familia: 'numero' });
		else updateNodeData(id, { campo: '' });
	}

	const ev = $derived(evaluado.consultas?.[id]);
	const llave = $derived(ev?.llave);
	const consultando = $derived(!!llave && (evaluado.consultando?.has(llave) ?? false));
	const errorDeConsulta = $derived(llave ? evaluado.erroresDeConsulta?.[llave] : undefined);
	/** Envía información a la API: con los ejemplos la pide la persona (NEX-680). */
	const aMano = $derived(!!llave && !consultando && !errorDeConsulta && (evaluado.consultasAMano?.has(llave) ?? false));
	/** La API no contestó, no pudo o no aceptó la credencial: se puede volver a intentar. */
	const reintentable = $derived(!!errorDeConsulta || ev?.porQue === 'sin_respuesta' || ev?.porQue === 'credencial');
	/** Las rutas que trae la respuesta de ejemplo, para sugerirlas al escribir la del dato. */
	const rutas = $derived(ev?.respuesta?.json !== undefined && ev?.respuesta?.json !== null ? rutasDeRespuesta(ev.respuesta.json) : []);

	const textoDelPie = $derived.by(() => {
		if (consultando) return 'Consultando la API…';
		if (ev?.estado === 'listo') return `= ${ev.valor}`;
		if (errorDeConsulta) return errorDeConsulta;
		if (ev?.motivo) return ev.motivo;
		if (aMano) return 'Envía información a la API: no se consulta sola con los ejemplos.';
		if (ev?.estado === 'sin_valores') return 'Por consultar…';
		return 'Elige el conector y la operación';
	});
	const listo = $derived(ev?.estado === 'listo' && !consultando);
	const idLista = $derived(`rutas-${id}`);
</script>

<div
	data-testid="nodo-consulta"
	data-conector={data.conectorId}
	data-operacion={data.operacionId}
	class="w-80 rounded-xl border bg-card text-card-foreground shadow-sm {selected ? 'border-primary ring-2 ring-primary/30' : 'border-border'}"
>
	<div class="flex items-start gap-2 rounded-t-xl border-b border-border bg-muted/50 px-3 py-2.5">
		<span class="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded bg-primary/10 text-primary" aria-hidden="true"><Globe class="size-3.5" /></span>
		<div class="min-w-0 flex-1">
			<p class="text-sm font-semibold">
				<span data-testid="consulta-nombre">Consultar API</span>
				<span class="font-normal text-muted-foreground" data-testid="consulta-numero">#{numeroDeOperador(id)}</span>
			</p>
			<p class="text-xs text-muted-foreground">Le pide un dato a la API de un conector</p>
		</div>
		<button
			type="button"
			data-testid="quitar-nodo"
			aria-label="Quitar del lienzo"
			title="Quitar del lienzo"
			class="nodrag flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
			onclick={() => deleteElements({ nodes: [{ id }] })}
		>
			<X class="size-3.5" />
		</button>
	</div>

	<!-- El conector y la operación -->
	<div class="space-y-2 border-b border-border px-3 py-2.5">
		<div>
			<label for="conector-{id}" class="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Conector</label>
			{#if catalogo?.estado === 'error'}
				<p class="mt-1 text-xs text-destructive" data-testid="consulta-catalogo-error">
					{catalogo.mensaje}
					<button type="button" class="nodrag ml-1 font-medium text-primary hover:underline" onclick={() => catalogo?.cargar()}>Reintentar</button>
				</p>
			{:else if catalogo?.estado === 'listo' && conectores.length === 0 && !data.conectorId}
				<p class="mt-1 text-xs text-muted-foreground" data-testid="consulta-sin-conectores">
					Tu organización no tiene conectores. Se dan de alta en <a href="/conectores" class="font-medium text-primary hover:underline">Configuración › Conectores</a>.
				</p>
			{:else}
				<select
					id="conector-{id}"
					data-testid="consulta-conector"
					value={data.conectorId}
					disabled={catalogo?.estado !== 'listo'}
					class="nodrag mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
					onchange={(e) => elegirConector(e.currentTarget.value)}
				>
					<option value="">{catalogo?.estado === 'listo' ? 'Elige un conector…' : 'Cargando conectores…'}</option>
					{#each conectores as c (c.id)}
						<option value={c.id}>{c.nombre}</option>
					{/each}
					{#if data.conectorId && !conector}
						<option value={data.conectorId}>{data.conector || 'Conector'}{conectorPerdido ? ' (ya no existe)' : ''}</option>
					{/if}
				</select>
			{/if}
			{#if conectorPerdido}
				<p class="mt-1 text-[11px] text-destructive" data-testid="consulta-conector-perdido">Ese conector ya no existe en tu organización: elige otro o quita la consulta.</p>
			{/if}
		</div>
		{#if conector || (data.operacionId && !conectorPerdido)}
			<div>
				<label for="operacion-{id}" class="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Operación</label>
				<select
					id="operacion-{id}"
					data-testid="consulta-operacion"
					value={data.operacionId}
					disabled={!conector}
					class="nodrag mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
					onchange={(e) => elegirOperacion(e.currentTarget.value)}
				>
					<option value="">Elige una operación…</option>
					{#each conector?.operaciones ?? [] as op (op.id)}
						<option value={op.id}>{nombreDeOperacion(op)}</option>
					{/each}
					{#if data.operacionId && !operacion}
						<option value={data.operacionId}>{data.operacion || data.operacionId}{operacionPerdida ? ' (ya no se expone)' : ''}</option>
					{/if}
				</select>
				{#if operacion}
					<p class="mt-1 truncate font-mono text-[11px] text-muted-foreground" title="{operacion.metodo} {operacion.ruta}">{operacion.metodo} {operacion.ruta}</p>
				{:else if operacionPerdida}
					<p class="mt-1 text-[11px] text-destructive" data-testid="consulta-operacion-perdida">El conector ya no expone esa operación: elige otra.</p>
				{/if}
			</div>
		{/if}
	</div>

	<!-- Un punto de entrada por parámetro: los obligatorios a la vista y los opcionales en un grupo que empieza plegado -->
	{#snippet renglon(p: ParametroDeConsulta)}
		{@const punto = handleDeParametro(p.nombre)}
		<div class="relative border-b border-border px-3 py-2.5" data-testid="parametro-consulta" data-parametro={p.nombre} data-requerido={p.requerido} data-archivo={p.archivo ?? false}>
			<Handle type="target" position={Position.Left} id={punto} class={p.archivo ? 'forma-documento' : undefined} />
			<p class="flex min-w-0 items-baseline gap-1.5 text-[11px] text-muted-foreground" title={descripcionDe(p.nombre)}>
				<span class="truncate font-mono font-medium">{p.nombre}</span>
				{#if p.archivo}<span class="shrink-0" data-testid="parametro-de-archivo">· lleva un archivo</span>{/if}
			</p>
			<OrigenDeEntrada
				entrada={{ id: punto, etiqueta: p.nombre, acepta: p.archivo ? 'documento' : 'valor' }}
				origen={origenDe(punto)}
				ejemplo={String(data[punto as `p:${string}`] ?? '')}
				alEscribir={(texto) => updateNodeData(id, { [punto]: texto })}
				sinOrigen={p.archivo ? 'Conecta el punto «Documento» de un tipo documental' : 'Conecta un campo, un valor fijo o una regla'}
			/>
		</div>
	{/snippet}
	{#if obligatorios.length}
		<p class="border-b border-border bg-muted/30 px-3 py-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase" data-testid="consulta-obligatorios">
			Obligatorios · {obligatorios.length}
		</p>
		{#each obligatorios as p (p.nombre)}
			{@render renglon(p)}
		{/each}
	{/if}
	{#if opcionales.length}
		<button
			type="button"
			data-testid="consulta-opcionales"
			data-abierto={opcionalesAbiertos}
			data-conectados={opcionalesConectados.length}
			aria-expanded={opcionalesAbiertos}
			aria-controls="opcionales-{id}"
			title={opcionalesAbiertos ? 'Plegar los opcionales' : 'Ver todos los opcionales'}
			class="nodrag flex w-full items-center gap-1.5 border-b border-border bg-muted/30 px-3 py-1.5 text-left text-[11px] font-medium tracking-wide text-muted-foreground uppercase transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none focus-visible:ring-inset"
			onclick={() => (opcionalesAbiertos = !opcionalesAbiertos)}
		>
			<ChevronRight class="size-3.5 shrink-0 transition-transform {opcionalesAbiertos ? 'rotate-90' : ''}" aria-hidden="true" />
			<span class="flex-1">Opcionales · {opcionales.length}</span>
			{#if !opcionalesAbiertos && opcionalesConectados.length}
				<span class="tracking-normal normal-case" data-testid="consulta-opcionales-conectados">
					{opcionalesConectados.length}
					{opcionalesConectados.length === 1 ? 'conectado' : 'conectados'}
				</span>
			{/if}
		</button>
		<div id="opcionales-{id}">
			{#each opcionalesVisibles as p (p.nombre)}
				{@render renglon(p)}
			{/each}
		</div>
	{/if}

	<!-- Qué dato se toma de la respuesta y de qué clase es -->
	{#if data.operacionId}
		<div class="space-y-2 border-b border-border px-3 py-2.5">
			<div>
				<label for="tomar-{id}" class="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Dato que entrega</label>
				<select
					id="tomar-{id}"
					data-testid="consulta-que-tomar"
					value={tomaEstatus ? 'estatus' : 'ruta'}
					class="nodrag mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-primary"
					onchange={(e) => elegirQueTomar(e.currentTarget.value)}
				>
					<option value="ruta">Un dato de la respuesta</option>
					<option value="estatus">El código de respuesta (200, 404…)</option>
				</select>
			</div>
			{#if !tomaEstatus}
				<div>
					<input
						type="text"
						data-testid="consulta-campo"
						aria-label="Ruta del dato en la respuesta"
						placeholder="Como datos.0.estatus (vacía: la respuesta entera)"
						autocomplete="off"
						list={rutas.length ? idLista : undefined}
						value={data.campo ?? ''}
						class="nodrag nowheel h-8 w-full rounded-md border border-border bg-background px-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-primary"
						oninput={(e) => updateNodeData(id, { campo: e.currentTarget.value })}
						onkeydown={(e) => e.stopPropagation()}
					/>
					{#if rutas.length}
						<datalist id={idLista}>
							{#each rutas as r (r)}
								<option value={r}></option>
							{/each}
						</datalist>
						<p class="mt-1 text-[11px] text-muted-foreground">La respuesta de ejemplo trae {rutas.length} {rutas.length === 1 ? 'dato' : 'datos'}: escribe o elige su ruta.</p>
					{/if}
				</div>
			{/if}
			<div>
				<label for="familia-{id}" class="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Clase del dato</label>
				<select
					id="familia-{id}"
					data-testid="consulta-familia"
					value={data.familia}
					class="nodrag mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-primary"
					onchange={(e) => updateNodeData(id, { familia: e.currentTarget.value })}
				>
					{#each FAMILIAS_DE_VALOR_FIJO as f (f.valor)}
						<option value={f.valor}>{f.etiqueta}</option>
					{/each}
				</select>
			</div>
		</div>
	{/if}

	<!-- Lo que salió con los valores de ejemplo -->
	<div class="relative flex items-center gap-2.5 px-3 py-3 text-sm leading-snug font-medium {listo ? 'text-foreground' : errorDeConsulta ? 'text-destructive' : 'text-muted-foreground'}">
		<span class="flex size-6 shrink-0 items-center justify-center" aria-hidden="true">
			{#if consultando}
				<LoaderCircle class="size-4 animate-spin" />
			{:else if listo}
				<Equal class="size-4" />
			{:else}
				<CircleDashed class="size-4" />
			{/if}
		</span>
		<span class="min-w-0 flex-1" data-testid="consulta-resultado" data-estado={consultando ? 'consultando' : (ev?.estado ?? 'sin_conexion')} data-valor={listo ? (ev?.valor ?? '') : ''}>
			<span class="line-clamp-3 break-words">{textoDelPie}</span>
			<!-- Si lo que se dice arriba es que la API respondió con un error, su código ya va ahí. -->
			{#if ev?.respuesta?.estatus != null && !consultando && (listo || ev.respuesta.ok)}
				<span class="mt-0.5 block text-xs font-normal text-muted-foreground" data-testid="consulta-estatus">La API respondió {ev.respuesta.estatus}</span>
			{/if}
			{#if reintentable && llave && !consultando}
				<button
					type="button"
					class="nodrag mt-0.5 block text-xs font-medium text-primary hover:underline"
					data-testid="consulta-reintentar"
					onclick={() => evaluado.reintentarConsulta(llave)}>Reintentar</button
				>
			{:else if aMano && llave}
				<button
					type="button"
					class="nodrag mt-0.5 block text-xs font-medium text-primary hover:underline"
					data-testid="consulta-a-mano"
					onclick={() => evaluado.consultarAhora(llave)}>Consultar con los ejemplos</button
				>
			{/if}
		</span>
		<Handle type="source" position={Position.Right} id={SALIDA_VALOR} title="El dato de la respuesta: conéctalo a una regla o a un valor final" />
	</div>
</div>
