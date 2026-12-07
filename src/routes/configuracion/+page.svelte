<script lang="ts">
	/**
	 * Módulo de configuración · el mosaico de secciones (2026-10-25, pedido de Moibe).
	 *
	 * Hasta hoy el engrane abría directo la biblioteca de tipos documentales, en un panel lateral. Ahora en el módulo se configura
	 * más de una cosa, así que el engrane trae aquí: una página con un cuadro por sección, y cada cuadro lleva a su pantalla.
	 * Son dos —tipos documentales y procesos (desde el 2026-10-29; lleva a `/motor-de-reglas` y desde el 2026-11-03 es la ÚNICA entrada al
	 * motor: el engrane ya no tiene «Motor de reglas»)—; agregar la siguiente es agregar un renglón a `SECCIONES`. La tarjeta de procesos se
	 * llamó «Procesos y reglas» hasta el 2026-11-06 (Moibe: «que esto ya solo se llame Procesos, no Procesos y reglas»).
	 * Eran cuatro: «Tipos de expediente virtual» se quitó el 2026-11-05 con los expedientes virtuales (decisión de Moibe), y con ella su
	 * pantalla `/configuracion/tipos-expediente`; y «Grupos» (el nivel de arriba de los expedientes, del 2026-11-03) se quitó el 2026-11-06
	 * («en aras de la simplicidad»), con su pantalla `/configuracion/grupos`.
	 *
	 * Los expedientes NO viven aquí: se trabajan en el módulo de uso (`/uso`, la opción «Módulo de uso» del engrane, que sustituyó a
	 * «Expediente» el 2026-10-30). Aquí se configura de qué están hechos; allá se trabaja con ellos.
	 *
	 * Quien no administra no ve el engrane (`TopBar.svelte`), pero la dirección se puede escribir a mano: en ese caso se dice que
	 * esta parte es de quien administra, en vez de enseñar cuadros que llevan a pantallas que no va a poder usar.
	 */
	import type { Component } from 'svelte';
	import BadgeCheck from '@lucide/svelte/icons/badge-check';
	import Cog from '@lucide/svelte/icons/cog';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Lock from '@lucide/svelte/icons/lock';

	import SetupIcon from '$lib/components/icons/SetupIcon.svelte';

	let { data } = $props();

	type Seccion = { id: string; nombre: string; href: string; icono: Component<{ class?: string }>; descripcion: string; accion?: string; pendientes?: number };

	const FIJAS: Seccion[] = [
		{
			id: 'tipos-documentales',
			nombre: 'Tipos documentales',
			href: '/configuracion/tipos-documentales',
			icono: SetupIcon,
			descripcion:
				'La biblioteca de tu organización: qué documentos reconoce Biblioratum y qué campos extrae de cada uno.'
		},
		{
			id: 'procesos',
			// «Motor de Reglas» desde el 2026-12-07 (Moibe: «cambia la palabra Procesos por Motor de Reglas»); antes «Procesos».
			nombre: 'Motor de Reglas',
			href: '/motor-de-reglas',
			// El ícono que tuvo «Motor de reglas» en el menú del engrane, de donde se quitó el 2026-11-03: ahora se entra por aquí.
			icono: Cog,
			descripcion:
				'Los procesos de tu organización: las reglas que comparan los datos de los documentos de un expediente y el resultado que dan.'
		}
	];

	// «Ejemplos de búsqueda» (Moibe, 2026-11-30: en /busqueda «distrae un poco que eso esté ahí»): aprobar las respuestas útiles como ejemplo es
	// configurar cómo responde la búsqueda de la organización. Su tarjeta dice cuántas esperan revisión.
	const SECCIONES = $derived<Seccion[]>(
		data.conEjemplos
			? [
					...FIJAS,
					{
						id: 'ejemplos-de-busqueda',
						nombre: 'Ejemplos de búsqueda',
						href: '/busqueda/ejemplos',
						icono: BadgeCheck,
						descripcion: 'Las respuestas de la búsqueda que a tu equipo le sirvieron: apruébalas como ejemplo para que la búsqueda de tu organización responda mejor.',
						accion: 'Revisar',
						pendientes: data.porRevisar
					}
				]
			: FIJAS
	);
</script>

<svelte:head><title>Biblioratum — Módulo de configuración</title></svelte:head>

<p class="text-xs text-muted-foreground">Configuración</p>
<div class="mt-2">
	<h1 class="text-2xl font-semibold text-foreground">Módulo de configuración</h1>
	<p class="mt-1.5 max-w-3xl text-sm text-muted-foreground">
		Configura la forma en que Biblioratum comprende tus documentos y cómo se organizan tus expedientes. Elige la sección que quieres
		trabajar.
	</p>
</div>

{#if data.puedeAdministrar}
	<div class="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="mosaico-configuracion">
		{#each SECCIONES as seccion (seccion.id)}
			<a
				href={seccion.href}
				data-testid="seccion-configuracion"
				data-seccion={seccion.id}
				class="group flex min-h-50 flex-col rounded-2xl border-2 border-border bg-card p-6 transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
			>
				<span class="flex size-10 shrink-0 items-center justify-center rounded-full border border-border bg-card text-primary">
					<seccion.icono class="size-4" />
				</span>
				<span class="mt-4 flex flex-wrap items-center gap-2 text-lg font-medium text-foreground">
					{seccion.nombre}
					{#if seccion.pendientes}
						<span class="rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground tabular-nums" data-testid="cuantas-por-revisar">
							{seccion.pendientes} por revisar
						</span>
					{/if}
				</span>
				<span class="mt-1.5 block flex-1 text-sm text-muted-foreground">{seccion.descripcion}</span>
				<span class="mt-4 flex items-center gap-1.5 text-sm text-primary">
					{seccion.accion ?? 'Configurar'}
					<ArrowRight class="size-4 transition-transform group-hover:translate-x-0.5" />
				</span>
			</a>
		{/each}
	</div>
{:else}
	<div
		class="mt-8 flex flex-col items-center gap-6 rounded-2xl border-2 border-border bg-card py-24 text-center"
		data-testid="configuracion-sin-permiso"
	>
		<Lock class="size-10 text-muted-foreground" />
		<div>
			<p class="text-lg font-medium text-foreground">Esta parte la configura quien administra</p>
			<p class="mt-1 max-w-lg text-sm text-muted-foreground">
				Los tipos documentales y los procesos los define quien administra tu organización. Si necesitas un cambio aquí, pídeselo.
			</p>
		</div>
	</div>
{/if}
