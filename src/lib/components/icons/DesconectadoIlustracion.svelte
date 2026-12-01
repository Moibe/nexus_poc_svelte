<script lang="ts">
	/**
	 * El enchufe desconectado de los estados vacíos del Figma (pantalla «Búsqueda semántica», `HU001 | 137`): una toma con su cable a la
	 * izquierda y la clavija suelta a la derecha, con sombras suaves. Dibujado a mano con el mismo aire (grises azulados claros), no exportado:
	 * el Figma solo manda el look and feel. Los colores salen de clases para que también se vea en modo oscuro. Es decorativo.
	 */
	let { class: className = '' }: { class?: string } = $props();
</script>

<svg class={className} width="240" height="128" viewBox="0 0 240 128" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
	<!-- sombras -->
	<ellipse cx="104" cy="83" rx="52" ry="4.5" class="fill-slate-100 dark:fill-slate-800" />
	<ellipse cx="176" cy="111" rx="40" ry="4" class="fill-slate-100 dark:fill-slate-800" />
	<!-- cable de la toma -->
	<path d="M8 50 C 26 44, 38 58, 58 54 C 70 52, 78 52, 90 53" stroke-width="2.5" stroke-linecap="round" class="stroke-slate-300 dark:stroke-slate-600" />
	<!-- la toma -->
	<rect x="88" y="26" width="52" height="52" rx="18" class="fill-slate-200 dark:fill-slate-700" />
	<rect x="122" y="30" width="18" height="44" rx="9" class="fill-slate-100 dark:fill-slate-600" />
	<circle cx="111" cy="47" r="3.6" class="fill-slate-500 dark:fill-slate-300" />
	<circle cx="123" cy="47" r="3.6" class="fill-slate-500 dark:fill-slate-300" />
	<!-- la clavija suelta -->
	<rect x="136" y="84" width="20" height="4.5" rx="2.2" class="fill-slate-300 dark:fill-slate-500" />
	<rect x="136" y="96" width="20" height="4.5" rx="2.2" class="fill-slate-300 dark:fill-slate-500" />
	<rect x="152" y="78" width="40" height="29" rx="8" class="fill-slate-200 dark:fill-slate-700" />
	<rect x="190" y="85" width="10" height="15" rx="4" class="fill-slate-200 dark:fill-slate-700" />
	<!-- cable de la clavija -->
	<path d="M200 92 C 216 92, 224 100, 216 110 C 210 118, 218 124, 234 120" stroke-width="2.5" stroke-linecap="round" class="stroke-slate-300 dark:stroke-slate-600" />
</svg>
