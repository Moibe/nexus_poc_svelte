<script lang="ts">
	/**
	 * El aviso de credenciales por vencer (NEX-679, 2026-12-24): una franja ámbar debajo de la barra, en cualquier pantalla, para quien administra la
	 * organización. Sale desde tres días antes de la fecha que se anotó en el conector, con la fecha, y sigue después de vencida, porque entonces los
	 * procesos que consultan esa API terminan en «Faltan datos». Se puede cerrar: vuelve al recargar, o antes si cambia algo de lo que avisa.
	 *
	 * El valor de la credencial no pasa por aquí: solo el nombre del conector y la fecha.
	 *
	 * La región está siempre montada (con `role="status"`), aunque no haya nada que decir: una que se monta junto con su texto no se anuncia.
	 */
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import X from '@lucide/svelte/icons/x';
	import { page } from '$app/state';

	import { distanciaEnDias, fechaLarga } from '$lib/conectores/conectores';
	import { cerrarAvisoDeCredenciales, credenciales, firmaDeAvisos, olvidarCredenciales, revisarCredenciales } from '$lib/state/credenciales.svelte';
	import type { Usuario } from '$lib/server/sesion';
	import { puedeAdministrar } from '$lib/usuarios/permisos';

	let { usuario }: { usuario: Usuario | null } = $props();

	const REVISAR_CADA_MS = 30 * 60_000;
	const A_LA_VISTA = 3;

	/** Texto y no objeto: `usuario` llega nuevo cada 20 s, y con el mismo valor el efecto de abajo no vuelve a correr. */
	const administra = $derived(puedeAdministrar(usuario) ? (usuario?.guid ?? '') : '');

	$effect(() => {
		if (!administra) {
			olvidarCredenciales();
			return;
		}
		void revisarCredenciales();
		const temporizador = setInterval(() => {
			if (document.visibilityState === 'visible') void revisarCredenciales();
		}, REVISAR_CADA_MS);
		return () => clearInterval(temporizador);
	});

	const avisos = $derived(credenciales.porVencer);
	const visible = $derived(administra !== '' && avisos.length > 0 && firmaDeAvisos(avisos) !== credenciales.cerrado);
	const hayVencidas = $derived(avisos.some((a) => a.estado === 'vencida'));
	const enConectores = $derived(page.url.pathname === '/conectores');
</script>

<div role="status" data-testid="aviso-credenciales" data-cuantos={visible ? avisos.length : 0}>
	{#if visible}
		<div class="border-b border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/70 dark:text-amber-100">
			<div class="mx-auto flex max-w-360 items-start gap-3 px-4 py-2.5 sm:px-6">
				<CalendarClock class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
				<div class="min-w-0 flex-1 text-sm leading-relaxed">
					{#if avisos.length === 1}
						{@const a = avisos[0]}
						<p>
							La credencial del conector <span class="font-medium">«{a.nombre}»</span>
							{a.estado === 'vencida' ? 'venció' : 'vence'} el {fechaLarga(a.fecha)} ({distanciaEnDias(a.dias)}).
						</p>
					{:else}
						<p class="font-medium">Credenciales de conectores que hay que renovar:</p>
						<ul class="mt-0.5">
							{#each avisos.slice(0, A_LA_VISTA) as a (a.id)}
								<li>«{a.nombre}» {a.estado === 'vencida' ? 'venció' : 'vence'} el {fechaLarga(a.fecha)} ({distanciaEnDias(a.dias)})</li>
							{/each}
							{#if avisos.length > A_LA_VISTA}<li>y {avisos.length - A_LA_VISTA} más</li>{/if}
						</ul>
					{/if}
					{#if hayVencidas}
						<p class="text-xs">Mientras no se renueve, los procesos que la consultan terminan en «Faltan datos».</p>
					{/if}
				</div>
				{#if !enConectores}
					<a
						href="/conectores"
						class="shrink-0 rounded-sm text-sm font-medium underline underline-offset-2 outline-none hover:no-underline focus-visible:ring-3 focus-visible:ring-ring/50"
						data-testid="ir-a-conectores">Ir a Conectores</a
					>
				{/if}
				<button
					type="button"
					class="shrink-0 rounded-sm p-0.5 outline-none hover:bg-amber-100 focus-visible:ring-3 focus-visible:ring-ring/50 dark:hover:bg-amber-900"
					aria-label="Cerrar el aviso"
					data-testid="cerrar-aviso-credenciales"
					onclick={cerrarAvisoDeCredenciales}
				>
					<X class="size-4" aria-hidden="true" />
				</button>
			</div>
		</div>
	{/if}
</div>
