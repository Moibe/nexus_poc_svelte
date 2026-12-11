<script lang="ts">
	/**
	 * El cuadrito con el símbolo de un operador, en la paleta y en el encabezado del nodo. Casi todos son un carácter (`=`, `≥`, `Σ`…); los de fechas
	 * llevan un ícono de lucide: el reloj de «Antigüedad contra hoy» (2026-11-10, del diseño) y el calendario con un tramo marcado de «Días entre
	 * fechas» (NEX-645, 2026-12-10) y el «±» de «Fechas con tolerancia» (NEX-646, 2026-12-10). «Números con tolerancia» (NEX-648, 2026-12-10) lleva
	 * dos caracteres, «±%», un poco más chicos para que quepan en el cuadrito. «CLABE válida» (NEX-649, 2026-12-10) lleva el edificio de banco de
	 * lucide (Landmark). «Alguna fila coincide» (NEX-651, 2026-12-10) lleva las tres filas de lucide (Rows3).
	 */
	import CalendarRange from '@lucide/svelte/icons/calendar-range';
	import Clock from '@lucide/svelte/icons/clock';
	import Diff from '@lucide/svelte/icons/diff';
	import Landmark from '@lucide/svelte/icons/landmark';
	import Rows3 from '@lucide/svelte/icons/rows-3';
	import type { DefOperador } from '$lib/reglas/reglas';

	let { operador, class: clase = '' }: { operador: DefOperador; class?: string } = $props();
</script>

<span class="flex size-5 shrink-0 items-center justify-center rounded bg-primary/10 text-xs font-bold text-primary {clase}" aria-hidden="true" data-testid="simbolo-operador">
	{#if operador.clave === 'antiguedad'}
		<Clock class="size-3.5" strokeWidth={2.25} />
	{:else if operador.clave === 'dias_entre'}
		<CalendarRange class="size-3.5" strokeWidth={2.25} />
	{:else if operador.clave === 'fechas_tolerancia'}
		<Diff class="size-3.5" strokeWidth={2.25} />
	{:else if operador.clave === 'clabe'}
		<Landmark class="size-3.5" strokeWidth={2.25} />
	{:else if operador.clave === 'fila_coincide'}
		<Rows3 class="size-3.5" strokeWidth={2.25} />
	{:else if operador.simbolo.length > 1}
		<span class="text-[10px] leading-none tracking-tighter">{operador.simbolo}</span>
	{:else}
		{operador.simbolo}
	{/if}
</span>
