<script lang="ts">
	import { tick } from 'svelte';
	import { slide } from 'svelte/transition';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import CornerDownLeft from '@lucide/svelte/icons/corner-down-left';
	import Search from '@lucide/svelte/icons/search';
	import { MAX_PREGUNTA, limpiarPregunta } from '$lib/busqueda/busqueda';
	import logo from '$lib/assets/biblioratum-logo.png';
	import logoOscuro from '$lib/assets/biblioratum-logo-oscuro.png';
	import DashboardCircleIcon from '$lib/components/icons/DashboardCircleIcon.svelte';
	import UserStatusIcon from '$lib/components/icons/UserStatusIcon.svelte';
	import SearchIcon from '$lib/components/icons/SearchIcon.svelte';
	import NotificationBellIcon from '$lib/components/icons/NotificationBellIcon.svelte';
	import SettingGearIcon from '$lib/components/icons/SettingGearIcon.svelte';
	import MoreVerticalIcon from '$lib/components/icons/MoreVerticalIcon.svelte';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Network from '@lucide/svelte/icons/network';
	import UserCircle from '@lucide/svelte/icons/circle-user-round';
	import Moon from '@lucide/svelte/icons/moon';
	import Globe from '@lucide/svelte/icons/globe';
	import Check from '@lucide/svelte/icons/check';
	import { tema } from '$lib/tema.svelte';
	import { APP_NOMBRE, APP_VERSION } from '$lib/version';
	import PerfilSheet from '$lib/components/perfil/PerfilSheet.svelte';
	import type { Usuario } from '$lib/server/sesion';
	import { puedeVerOpcionDelEngrane, type OpcionDelEngrane } from '$lib/usuarios/permisos';

	let { usuario = null }: { usuario?: Usuario | null } = $props();

	/** El panel "Perfil" (HU12 y HU13), que abre el menú de la cuenta. */
	let perfilAbierto = $state(false);
	/** El submenú de idioma. Hoy solo hay español; se deja porque está en el
	 *  diseño y porque el día que haya otro, el lugar ya existe. */
	let idiomaAbierto = $state(false);

	/** Lo que va bajo el nombre. Los códigos son los de `servicios/roles.py`;
	 *  si llegara uno nuevo que aquí no esté, se muestra "Usuario" en vez de un
	 *  código en mayúsculas. */
	const NOMBRE_DE_ROL: Record<string, string> = {
		ADMIN: 'Administrador',
		SUPERVISOR: 'Supervisor',
		ANALISTA: 'Analista',
		OPERADOR: 'Operador',
		COMPLIANCE_OFFICER: 'Compliance Officer',
		AUDITOR: 'Auditor',
		VIEWER: 'Viewer'
	};
	const etiquetaDeRol = $derived(
		usuario?.esAdminPlataforma
			? 'Administrador de plataforma'
			: (usuario?.rol && NOMBRE_DE_ROL[usuario.rol]) || 'Usuario'
	);
	/** La empresa a la que pertenece, a un lado del rol («Administrador · Dorama»). El
	 *  administrador de plataforma no pertenece a ninguna, así que a él no se le pone. */
	const empresa = $derived(usuario?.esAdminPlataforma ? null : usuario?.organizacionNombre || null);

	/** Cerrar sesión: el BFF revoca en nexus_back y borra las cookies; luego al
	 *  login. `location` y no `goto`: así se vacía todo el estado en memoria
	 *  (bandejas, pipeline), que era del usuario que se fue. */
	async function cerrarSesion() {
		// Antes de avisar al servidor, para que quede hecho aunque la petición falle (NEX-564): lo que la persona dejó en el navegador se va con ella.
		limpiarDatosLocalesDeLaPersona();
		await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
		window.location.assign('/acceso/iniciar-sesion');
	}
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import ApiKeySheet from '$lib/components/config/ApiKeySheet.svelte';
	import WebhookSheet from '$lib/components/config/WebhookSheet.svelte';
	import { limpiarDatosLocalesDeLaPersona, pedidoDeConfiguracion } from '$lib/state/configuracion.svelte';
	import LayoutGrid from '@lucide/svelte/icons/layout-grid';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import Plug from '@lucide/svelte/icons/plug';
	import Puzzle from '@lucide/svelte/icons/puzzle';
	import Webhook from '@lucide/svelte/icons/webhook';

	/** El modal de "Configuración de API Key". */
	let apiKeyAbierto = $state(false);

	/** El modal de "Configuración de webhook", hermano del anterior. */
	let webhooksAbierto = $state(false);

	// Algo fuera del header puede pedir entrar directo a dar de alta un tipo
	// documental (hoy nadie lo usa; lo usaba "Configurar" en una fila del
	// Pipeline documental). Hasta el 2026-10-25 el módulo era un panel que se
	// abría desde aquí; ahora es una página, así que lo único que hace falta es
	// navegar: la bandera la lee y la apaga el propio módulo al montarse.
	$effect(() => {
		if (pedidoDeConfiguracion.nuevoTipo) goto('/configuracion/tipos-documentales');
	});

	// "Organizaciones" (HU02) solo para el administrador de plataforma: es quien
	// las crea. Un usuario de organización ni la ve ni puede entrar (la página
	// lo regresa al inicio).
	//
	// "Usuarios" (HU06) solo para quien puede administrarlos: el administrador
	// de una organización, y el de plataforma, que ahí encuentra la explicación
	// de por qué esa pantalla no es suya. A un Supervisor o a un Analista no se
	// les ofrece: el servidor les responde 403 igual, y enseñar una puerta
	// cerrada no sirve de nada (pedido de Moibe, 2026-10-09).
	//
	// El rol sale del JWT, que dura 15 minutos: a quien acaban de ascender a
	// administrador, la opción le aparece al renovarse la sesión. La pantalla
	// sí funciona desde el primer momento, porque ahí manda el servidor.
	const puedeAdministrarUsuarios = $derived(
		Boolean(usuario?.esAdminPlataforma) || usuario?.rol === 'ADMIN'
	);
	const navItems = $derived([
		{ href: '/', label: 'Inicio', icon: DashboardCircleIcon },
		...(usuario?.esAdminPlataforma
			? [{ href: '/organizaciones', label: 'Organizaciones', icon: Network }]
			: []),
		...(puedeAdministrarUsuarios
			? [{ href: '/usuarios', label: 'Usuarios', icon: UserStatusIcon }]
			: [])
	]);

	// Menú del engrane. Todavía SIN navegación: son solo las opciones visibles.
	//
	// Los íconos son de lucide, elegidos por cercanía semántica. No salieron de
	// Figma: este dropdown no está en la página del flujo de carga (la única de
	// la que tengo el volcado), así que no pude sacar los SVG reales como sí se
	// hizo con los del header. Si aparece el link de Figma de este menú, vale la
	// pena reemplazarlos por los exportados.
	//
	// Quién ve cada una lo decide `puedeVerOpcionDelEngrane` (permisos.ts): el engrane lo ve cualquiera que use el producto y cada opción
	// solo a quien le toca (2026-10-30). Aquí solo está la lista, en el orden en que se enseña:
	// los dos módulos hasta arriba (Moibe, 2026-10-30), y el de configuración primero, antes que el de uso (Moibe, 2026-11-03).
	// «Motor de reglas» ya no tiene opción propia (Moibe, 2026-11-03: «solo entraremos vía Módulo de Configuración»): se entra por la tarjeta
	// «Motor de Reglas» de `/configuracion` (se llamó «Procesos y reglas» hasta el 2026-11-06 y «Procesos» hasta el 2026-12-07). La ruta `/motor-de-reglas` sigue igual.
	const TODAS_LAS_OPCIONES: { id: OpcionDelEngrane; etiqueta: string; icono: typeof SlidersHorizontal; alSeleccionar: (() => void) | undefined }[] = [
		// Desde el 2026-10-25 lleva a una PÁGINA con un cuadro por sección (tipos documentales, tipos de expediente), en vez de
		// abrir de golpe la biblioteca de tipos documentales en un panel: en el módulo ya se configura más de una cosa.
		{
			id: 'modulo-de-configuracion',
			etiqueta: 'Módulo de configuración',
			icono: SlidersHorizontal,
			alSeleccionar: () => goto('/configuracion')
		},
		// Módulo de uso (2026-10-30): sustituyó a «Expediente». Una página con un cuadro por cosa que se USA a diario —el centro operativo
		// documental (las tres bandejas del inicio) y los expedientes—, como el módulo de configuración lo es de lo que se configura. Es
		// la única opción que ve TODO rol. Los TIPOS de expediente se configuran: viven en el módulo de configuración.
		{ id: 'modulo-de-uso', etiqueta: 'Módulo de uso', icono: LayoutGrid, alSeleccionar: () => goto('/uso') },
		// Conectores (2026-12-04): una página con las APIs de terceros de la organización, dadas de alta con su especificación OpenAPI.
		{ id: 'conectores', etiqueta: 'Conectores', icono: Plug, alSeleccionar: () => goto('/conectores') },
		// «Auditoría y trazabilidad» quitada del menú por ahora (Moibe, 2026-12-08: «ya que no está en uso»): no tenía pantalla. Para volverla, regresar
		// esta línea (y el import de `Waypoints`): { id: 'auditoria-y-trazabilidad', etiqueta: 'Auditoria y trazabilidad', icono: Waypoints, alSeleccionar: undefined },
		// Agregada el 2026-09-23. Va al final del menú, que es donde la pone la
		// captura del diseño, y con la pieza de rompecabezas que ahí se ve —no una
		// llave, aunque semánticamente pegaría más.
		{ id: 'api-key', etiqueta: 'API Key', icono: Puzzle, alSeleccionar: () => (apiKeyAbierto = true) },
		// Agregada el 2026-09-30, junto a API Key: las dos son cosas que se
		// configuran para que un tercero use Biblioratum. El ícono es de lucide, sin
		// captura del menú que lo confirme.
		{ id: 'webhooks', etiqueta: 'Webhooks', icono: Webhook, alSeleccionar: () => (webhooksAbierto = true) }
	];
	// «Conectores» además se esconde en el ambiente que lo pida (`OCULTAR_CONECTORES=1`, 2026-12-14; ver `$lib/server/ambiente`).
	const opcionesConfiguracion = $derived(
		TODAS_LAS_OPCIONES.filter((o) => puedeVerOpcionDelEngrane(usuario, o.id) && !(o.id === 'conectores' && page.data.conectoresOcultos))
	);

	/** La lupa se ve apretada en Búsqueda y en sus ejemplos. */
	const enBusqueda = $derived(page.url.pathname === '/busqueda' || page.url.pathname.startsWith('/busqueda/ejemplos'));

	/*
	 * El buscador de la barra (Moibe, 2026-11-30: «al picar la lupa, el field se extiende en la barra de arriba y desde ahí también se puede hacer la
	 * búsqueda, como lo pide el Figma»). Picar la lupa la abre en un campo como el del Figma: el botón azul con la lupa, «Búsqueda avanzada de
	 * documentos» y el ícono de Enter. Enter lleva a /busqueda con lo escrito (`?q=`), donde se lanza sola en las dos pestañas; vacío, solo lleva a la
	 * página. Escape lo cierra y devuelve el foco a la lupa; salir de él vacío también lo cierra.
	 */
	let buscadorAbierto = $state(false);
	let textoBuscador = $state('');
	let campoBuscador = $state<HTMLInputElement | null>(null);
	let botonLupa = $state<HTMLButtonElement | null>(null);
	const sinMovimiento = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

	async function abrirBuscador() {
		buscadorAbierto = true;
		await tick();
		campoBuscador?.focus();
	}

	async function cerrarBuscador(devolverFoco = false) {
		buscadorAbierto = false;
		textoBuscador = '';
		if (!devolverFoco) return;
		await tick();
		botonLupa?.focus();
	}

	function buscarDesdeLaBarra(e: SubmitEvent) {
		e.preventDefault();
		const t = limpiarPregunta(textoBuscador);
		void cerrarBuscador();
		void goto(t ? `/busqueda?q=${encodeURIComponent(t)}` : '/busqueda');
	}

	function alSalirDelBuscador(e: FocusEvent) {
		if ((e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) return;
		if (!textoBuscador.trim()) void cerrarBuscador();
	}

	function alTeclearBuscador(e: KeyboardEvent) {
		if (e.key !== 'Escape') return;
		e.preventDefault();
		void cerrarBuscador(true);
	}
</script>

<!-- En pantallas angostas (2026-11-26): hasta entonces la barra medía lo mismo en un teléfono que en el escritorio y se salía de la pantalla
     (a 390 px llegaba a 411 con un Viewer, 557 con quien administra la organización y 690 con el de plataforma), dejando fuera el menú ⋮, que es
     donde está «Cerrar sesión». Ahora, de lo más angosto a lo más ancho: bajo 640 px el logo enseña solo su ícono y no salen la lupa ni
     Notificaciones (entonces no hacían nada; desde el 2026-11-30 la lupa abre el buscador de la barra); bajo 768 el nombre y el rol se leen arriba del menú ⋮; bajo 1024 la navegación va solo con íconos
     (su nombre queda para el lector de pantalla y al pasar el cursor). Desde 1024 la barra es la de siempre. -->
<header class="sticky top-0 z-40 border-b border-border bg-card">
	<div class="mx-auto flex h-16 max-w-360 items-center justify-between gap-3 px-4 sm:gap-6 sm:px-6">
		<div class="flex shrink-0 items-center gap-3 sm:gap-6">
			<a href="/" class="flex shrink-0 items-center">
				<!-- Dos logos y el tema decide cuál se ve (2026-11-06): el oscuro trae el texto en blanco. Bajo 640 px el recuadro mide 38 px y
				     solo deja ver el ícono (en la imagen termina a los 34 px de 36 de alto y el texto empieza a los 44). -->
				<span class="block w-[38px] overflow-hidden sm:w-auto">
					<img src={logo} alt="Biblioratum by Grupo CSI" class="h-9 w-auto max-w-none dark:hidden" />
					<img src={logoOscuro} alt="Biblioratum by Grupo CSI" class="hidden h-9 w-auto max-w-none dark:block" />
				</span>
			</a>

			<nav class="flex items-center gap-1 sm:gap-2">
				{#each navItems as item (item.href)}
					{@const active = item.href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(item.href)}
					<a
						href={item.href}
						title={item.label}
						class={[
							'flex items-center gap-2 rounded-lg px-2.5 py-2.5 text-xs font-medium transition-colors lg:px-3',
							active
								? 'bg-primary text-primary-foreground'
								: 'text-foreground hover:bg-muted'
						]}
					>
						<item.icon />
						<span class="sr-only lg:not-sr-only">{item.label}</span>
					</a>
				{/each}
			</nav>
		</div>

		<!-- Con el buscador abierto, este lado ocupa todo el espacio libre de la barra para que el campo se estire (2026-11-30). -->
		<div class={['flex min-w-0 items-center gap-2 sm:gap-3', buscadorAbierto && 'flex-1 justify-end']}>
			<!-- La lupa (2026-11-30): picarla la abre en el buscador de la barra, como en el Figma; Enter busca en /busqueda (la misma página del
			     cuadro del Módulo de uso, de todos los roles). Sigue sin salir bajo 640 px para no volver a apretar la barra; ahí está el cuadro.
			     Abierto puede encogerse (min-w-0) antes que empujar fuera de la pantalla el menú ⋮. -->
			{#if buscadorAbierto}
				<form
					role="search"
					data-testid="buscador-barra"
					class="hidden h-8 min-w-0 flex-1 items-center rounded-lg border border-border bg-card transition-[color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 sm:flex"
					onsubmit={buscarDesdeLaBarra}
					onfocusout={alSalirDelBuscador}
					transition:slide={{ axis: 'x', duration: sinMovimiento() ? 0 : 180 }}
				>
					<button
						type="submit"
						aria-label="Buscar"
						data-testid="buscador-barra-buscar"
						class="-ml-px flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground transition-colors outline-none hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50"
					>
						<Search class="size-4" aria-hidden="true" />
					</button>
					<label for="buscador-barra-campo" class="sr-only">Búsqueda avanzada de documentos</label>
					<input
						id="buscador-barra-campo"
						data-testid="buscador-barra-campo"
						bind:this={campoBuscador}
						bind:value={textoBuscador}
						onkeydown={alTeclearBuscador}
						type="text"
						enterkeyhint="search"
						autocomplete="off"
						maxlength={MAX_PREGUNTA}
						placeholder="Búsqueda avanzada de documentos"
						class="h-full min-w-0 flex-1 bg-transparent px-2.5 text-xs text-foreground outline-none placeholder:text-muted-foreground"
					/>
					<CornerDownLeft class="mr-2.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
				</form>
			{:else}
				<button
					type="button"
					bind:this={botonLupa}
					aria-label="Búsqueda"
					title="Búsqueda"
					aria-expanded="false"
					data-testid="abrir-buscador-barra"
					onclick={abrirBuscador}
					class={[
						'hidden size-8 shrink-0 items-center justify-center rounded-lg border border-border transition-colors hover:bg-muted sm:flex',
						enBusqueda ? 'bg-muted' : 'bg-card'
					]}
				>
					<SearchIcon />
				</button>
			{/if}
			<button
				type="button"
				aria-label="Notificaciones"
				class="hidden size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card transition-colors hover:bg-muted sm:flex"
			>
				<NotificationBellIcon />
			</button>
			<!-- El engrane lo ve cualquiera que use el producto, pero cada opción solo a quien le toca (NEX-472, y desde el 2026-10-30 el
			     módulo de uso, que es de todos): el servidor le responde 403 a los roles sin permiso, y enseñar una puerta cerrada no sirve de
			     nada. Quién ve qué: `puedeVerOpcionDelEngrane` en permisos.ts, y la tabla «Roles» de Nexus Monitor. -->
			{#if opcionesConfiguracion.length > 0}
			<DropdownMenu.Root>
				<DropdownMenu.Trigger>
					{#snippet child({ props })}
						<button
							{...props}
							type="button"
							aria-label="Configuración"
							class="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card transition-colors hover:bg-muted data-[state=open]:bg-muted"
						>
							<SettingGearIcon />
						</button>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Content align="end" class="w-60">
					{#each opcionesConfiguracion as opcion (opcion.etiqueta)}
						<DropdownMenu.Item class="gap-3 py-2.5" onSelect={opcion.alSeleccionar}>
							<opcion.icono class="size-4 text-muted-foreground" />
							{opcion.etiqueta}
						</DropdownMenu.Item>
					{/each}
				</DropdownMenu.Content>
			</DropdownMenu.Root>
			{/if}
			<div class="hidden h-6 w-px shrink-0 bg-border md:block"></div>
			<!-- El usuario de la sesión (Sprint 1, HU03). Hasta el 2026-10-07 era un
			     nombre fijo. El rol todavía no existe en la sesión (llega con HU07),
			     así que dice "Administrador de plataforma" o "Usuario". -->
			<!-- Con el buscador de la barra abierto, este bloque no se encoge: el que cede espacio es el campo (medido 2026-11-30 con el
			     administrador de plataforma a 768 y 1024 px: si se encogían los dos, «Administrador de plataforma» se salía de la barra). -->
			<div class={['flex min-w-0 items-center gap-3', buscadorAbierto && 'shrink-0']}>
				<!-- Bajo 768 px no cabe: se lee arriba del menú ⋮. Si el espacio aprieta, el nombre se recorta en vez de empujar la barra fuera. -->
				<!-- Con el buscador abierto el nombre se oculta bajo 1280 px, para dejarle lugar al campo (con el administrador de plataforma a 768 px
				     quedaba en 70 px); al cerrarlo vuelve. -->
				<div class={['hidden min-w-0 max-w-60', buscadorAbierto ? 'xl:block' : 'md:block']}>
					<p class="truncate text-sm font-medium text-foreground" title={usuario?.nombre} data-testid="usuario-nombre">{usuario?.nombre ?? '—'}</p>
					<!-- El rol y, a su lado, la empresa. Van en dos elementos aparte para que quien busque
					     solo el rol (`usuario-rol`) siga encontrándolo sin la empresa. Un nombre largo se
					     recorta con puntos suspensivos y se lee completo al pasar el cursor. -->
					<p class="flex max-w-60 items-baseline gap-1 text-xs text-muted-foreground">
						<span class="shrink-0" data-testid="usuario-rol">{etiquetaDeRol}</span>
						{#if empresa}
							<span aria-hidden="true">·</span>
							<span class="truncate" title={empresa} data-testid="usuario-empresa">{empresa}</span>
						{/if}
					</p>
				</div>
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<button
								{...props}
								type="button"
								aria-label="Más opciones"
								data-testid="menu-usuario"
								class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted transition-colors hover:bg-border data-[state=open]:bg-border md:size-6"
							>
								<MoreVerticalIcon />
							</button>
						{/snippet}
					</DropdownMenu.Trigger>
					<!-- El menú del diseño (captura del 2026-10-09): perfil, línea
					     punteada, modo oscuro con interruptor e idioma, otra línea, y
					     al pie la versión. -->
					<DropdownMenu.Content align="end" class="w-60 p-2">
						<!-- Bajo 768 px la barra no enseña quién es la persona: lo dice aquí, con su línea punteada como las demás secciones. -->
						<div class="px-2 pt-1 pb-0.5 md:hidden" data-testid="menu-usuario-quien">
							<p class="truncate text-sm font-medium text-foreground">{usuario?.nombre ?? '—'}</p>
							<p class="truncate text-xs text-muted-foreground">{etiquetaDeRol}{empresa ? ` · ${empresa}` : ''}</p>
						</div>
						<div role="separator" class="my-1.5 border-t border-dashed border-border md:hidden"></div>
						<DropdownMenu.Item class="gap-3 py-2.5" data-testid="mi-perfil" onSelect={() => (perfilAbierto = true)}>
							<UserCircle class="size-4 text-muted-foreground" />
							Mi perfil
						</DropdownMenu.Item>

						<div role="separator" class="my-1.5 border-t border-dashed border-border"></div>

						<!-- No cierra el menú: se ve el cambio de tema al instante. -->
						<DropdownMenu.CheckboxItem
							class="gap-3 py-2.5 [&_[data-slot=dropdown-menu-checkbox-item-indicator]]:hidden"
							data-testid="modo-oscuro"
							closeOnSelect={false}
							checked={tema.oscuro}
							onCheckedChange={() => tema.alternar()}
						>
							<Moon class="size-4 text-muted-foreground" />
							<span class="flex-1">Modo oscuro</span>
							<span
								aria-hidden="true"
								class="inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors {tema.oscuro
									? 'bg-primary'
									: 'bg-muted-foreground/30'}"
							>
								<span
									class="size-4 rounded-full bg-card shadow transition-transform {tema.oscuro
										? 'translate-x-4.5'
										: 'translate-x-0.5'}"
								></span>
							</span>
						</DropdownMenu.CheckboxItem>

						<DropdownMenu.Sub bind:open={idiomaAbierto}>
							<DropdownMenu.SubTrigger class="gap-3 py-2.5" data-testid="idioma">
								<Globe class="size-4 text-muted-foreground" />
								<span class="flex-1">Idioma</span>
							</DropdownMenu.SubTrigger>
							<DropdownMenu.SubContent class="w-44 p-2">
								<!-- La app está solo en español: la opción se muestra elegida
								     y no hay otra. Cuando haya una segunda, va aquí. -->
								<DropdownMenu.Item class="gap-3 py-2.5" data-testid="idioma-es">
									<span class="flex-1">Español</span>
									<Check class="size-4 text-primary" />
								</DropdownMenu.Item>
							</DropdownMenu.SubContent>
						</DropdownMenu.Sub>

						<div role="separator" class="my-1.5 border-t border-dashed border-border"></div>

						<DropdownMenu.Item class="gap-3 py-2.5" data-testid="cerrar-sesion" onSelect={cerrarSesion}>
							<LogOut class="size-4 text-muted-foreground" />
							Cerrar sesión
						</DropdownMenu.Item>

						<p class="px-2 pt-2 text-xs text-muted-foreground" data-testid="version-app">
							v{APP_VERSION} · {APP_NOMBRE}
						</p>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			</div>
		</div>
	</div>
</header>

<PerfilSheet bind:open={perfilAbierto} rolVisible={etiquetaDeRol} />
<ApiKeySheet bind:open={apiKeyAbierto} />
<WebhookSheet bind:open={webhooksAbierto} />
