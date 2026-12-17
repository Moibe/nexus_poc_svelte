<script lang="ts">
	/**
	 * Un OPERADOR en el lienzo del motor de reglas (2026-10-20): una regla. Todos se dibujan igual y cambian en su catálogo
	 * (`OPERADORES`):
	 *
	 *   · de COMPARACIÓN (igual, distinto, contiene, parecido, mayor, menor y sus «o igual», entre): sus entradas reciben VALORES: un campo de
	 *     un documento, un valor fijo, o el número que entrega `Cantidad`, `Suma`, `Días entre fechas` o una cuenta. Dan pasa / no pasa. «Entre»
	 *     tiene tres (Valor, Desde, Hasta). «Números con tolerancia» (NEX-648, 2026-12-10) pasa si el valor se aleja de la referencia, como máximo,
	 *     el porcentaje de «Tolerancia» que se escribe en el nodo (de ella: ±5 % de 100 es de 95 a 105).
	 *   · CUENTAS (NEX-647, 2026-12-10: Sumar, Restar, Multiplicar, Dividir y «Porcentaje de»): reciben dos números y entregan el que sale, para que
	 *     lo compare otra regla o entre a otra cuenta. Si no hay número (una entrada que no lo es, dividir entre cero) lo dicen.
	 *   · de FECHAS: «Antigüedad contra hoy» (2026-11-10) recibe una fecha; su máximo y su unidad («3 meses») se eligen en el nodo, y el «hoy» con
	 *     que se prueba también se escribe ahí (al ejecutar, es el día de la ejecución). «Días entre fechas» (NEX-645, 2026-12-10) recibe dos
	 *     («Desde» y «Hasta») y no da pasa / no pasa: entrega el número de días que hay de una a otra, para que otra regla lo compare. «Fechas con
	 *     tolerancia» (NEX-646, 2026-12-10) recibe dos y pasa si coinciden o se llevan, como máximo, los días de «Tolerancia» que se escriben en el nodo.
	 *   · de LISTAS (cantidad, suma, alguno, todos, unicos): reciben una LISTA (un campo «1 a N» o una columna de un grupo que se repite;
	 *     «Cantidad» también las filas de un grupo). `Cantidad` y `Suma` entregan un número; los demás, pasa / no pasa. «Alguna fila coincide»
	 *     (NEX-651, 2026-12-10) recibe el GRUPO entero y uno o dos valores; bajo cada valor se elige con qué columna se compara, y pasa si una misma
	 *     fila los trae. Sus filas de ejemplo se escriben una por renglón, con las columnas separadas por « | ».
	 *   · LÓGICOS (Y, O, No, Implica): sus entradas reciben el pasa / no pasa de OTRAS reglas. Así se encadenan. «Implica» tiene una
	 *     entrada «Si (condición)» y otra «Entonces (debe pasar)»; pasa también cuando la condición no se cumple, y el nodo lo dice
	 *     (si no, una regla que «pasa» cuando la regla de entrada no pasa parece un error).
	 *   · «Existe documento»: su entrada recibe el DOCUMENTO entero (el rombo de un tipo documental) y dice si el expediente lo trae.
	 *     Su ejemplo no es un texto sino una elección: el expediente de ejemplo SÍ o NO trae el documento.
	 *   · «CLABE válida» (NEX-649, 2026-12-10): recibe un texto y pasa si es una CLABE de 18 dígitos con su dígito verificador correcto; si no, dice
	 *     por qué (trae una letra, le faltan o le sobran dígitos, o qué verificador le tocaba).
	 *
	 * Como el lienzo todavía no corre sobre un expediente de verdad, cada entrada que viene de un CAMPO trae una cajita de VALOR DE
	 * EJEMPLO (si es una lista, un área con un elemento por renglón): se escribe lo que traería el campo y el nodo dice qué daría la
	 * regla. Los valores viven en el nodo, no en el campo. Lo que viene de un valor fijo o de otra regla no se escribe aquí: se ve.
	 *
	 * Lo que evaluó el lienzo para todo el grafo (`evaluar`) se lo ofrece a los nodos por contexto: una regla que depende de otra tiene
	 * que ver el estado y el valor actuales de ésa.
	 */
	import { Handle, Position, useNodes, useSvelteFlow, type Node, type NodeProps } from '@xyflow/svelte';
	import CircleDashed from '@lucide/svelte/icons/circle-dashed';
	import Equal from '@lucide/svelte/icons/equal';
	import X from '@lucide/svelte/icons/x';
	import { getContext } from 'svelte';

	import OrigenDeEntrada from '$lib/components/reglas/OrigenDeEntrada.svelte';
	import SelloDeVeredicto from '$lib/components/reglas/SelloDeVeredicto.svelte';
	import SimboloDeOperador from '$lib/components/reglas/SimboloDeOperador.svelte';
	import { usarOrigenes } from '$lib/components/reglas/origenes';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import {
		CLAVE_VEREDICTOS,
		MAX_NOMBRE_REGLA,
		SALIDA_RESULTADO,
		TEXTO_IGNORAR_ESCRITURA,
		TOPE_MAXIMO_ANTIGUEDAD,
		TOPE_TOLERANCIA_FECHAS,
		UNIDADES_DE_TIEMPO,
		SEPARADOR_DE_COLUMNAS,
		columnaDeFila,
		esNumero,
		filasDeEjemplo,
		ignoraEscritura,
		lineasDeEjemplo,
		maximoDeAntiguedad,
		minimoDeParecido,
		numeroDeOperador,
		operadorDe,
		reglasRepetidas,
		tipoDeRegla,
		textoDeAntiguedad,
		textoDeClabe,
		textoDeCuenta,
		textoDeDiasEntre,
		textoDeFilas,
		textoDeParecido,
		textoDeTolerancia,
		textoDeToleranciaNumerica,
		leerToleranciaDeNumeros,
		toleranciaDeFechas,
		toleranciaDeNumeros,
		unidadDeAntiguedad,
		type DatosNodoOperador,
		type EvaluadoDelLienzo,
		type Estado,
		type UnidadDeTiempo
	} from '$lib/reglas/reglas';

	let { id, data, selected }: NodeProps<Node<DatosNodoOperador>> = $props();

	const { deleteElements, updateNodeData } = useSvelteFlow();
	// NEX-613: el nombre propio de la regla. Dos reglas con el mismo nombre no se guardan: el nodo se marca en rojo.
	const nodosDelLienzo = useNodes();
	const nombreRepetido = $derived(reglasRepetidas(nodosDelLienzo.current).has(id));
	const evaluado = getContext<EvaluadoDelLienzo>(CLAVE_VEREDICTOS);
	/** Lo que llega a cada entrada (un campo, un valor fijo o una regla); lo comparte con los nodos finales. `c` solo existe en «Entre». */
	const origenDe = usarOrigenes(['a', 'b', 'c']);

	const def = $derived(operadorDe(data.operador));
	const estado = $derived<Estado>(evaluado.todos[id] ?? 'sin_conexion');
	const valorDeSalida = $derived(evaluado.valores[id]);
	const esLogico = $derived(def?.grupo === 'logico');
	// «Existe documento» recibe el documento entero. «Tiene valor» (NEX-643) es del mismo grupo de la paleta pero recibe un dato: no es «de documento».
	const esDocumento = $derived(def?.entradas.some((e) => e.acepta === 'documento') ?? false);
	const esTieneValor = $derived(def?.clave === 'tiene_valor');
	// «CLABE válida» (NEX-649): no tiene nada que configurar; lo que revisó (o por qué no pasa) llega por el contexto.
	const esClabe = $derived(def?.clave === 'clabe');
	const medidaDeClabe = $derived(evaluado.clabes?.[id]);
	const entregaValor = $derived(def?.salida === 'valor');

	// «Parecido a» (2026-11-10): el mínimo vive en el nodo; el porcentaje lo mide la IA y llega por el contexto del lienzo.
	const esParecido = $derived(def?.clave === 'parecido');
	const minimo = $derived(minimoDeParecido(data));
	const medida = $derived(evaluado.parecidos?.[id]);
	const llaveDelPar = $derived(evaluado.llavesDeParecido?.[id]);
	const midiendoElPar = $derived(llaveDelPar !== undefined && (evaluado.midiendo?.has(llaveDelPar) ?? false));
	const errorDelPar = $derived(llaveDelPar !== undefined ? evaluado.erroresDeParecido?.[llaveDelPar] : undefined);
	let minimoEscrito = $state('');
	$effect(() => {
		minimoEscrito = String(minimo);
	});
	/** Se guarda al salir de la caja (o con Enter): un entero de 1 a 100. Otra cosa vuelve al que tenía. */
	function fijarMinimo() {
		const n = Number(minimoEscrito.trim());
		if (Number.isInteger(n) && n >= 1 && n <= 100) updateNodeData(id, { minimo: n });
		else minimoEscrito = String(minimo);
	}

	// «Antigüedad contra hoy» (2026-11-10): el máximo y su unidad viven en el nodo y se guardan; el «hoy» es de ejemplo (no se guarda): mientras no se
	// escriba otro, el lienzo prueba con la fecha de hoy, y al ejecutar el proceso se usa la del día en que se ejecuta.
	const esAntiguedad = $derived(def?.clave === 'antiguedad');
	const maximo = $derived(maximoDeAntiguedad(data));
	const unidad = $derived(unidadDeAntiguedad(data));
	const hoyDeEjemplo = $derived(typeof data.hoy === 'string' ? data.hoy : evaluado.hoy);
	const medidaDeAntiguedad = $derived(evaluado.antiguedades?.[id]);
	let maximoEscrito = $state('');
	$effect(() => {
		maximoEscrito = String(maximo);
	});
	/** Igual que el mínimo de «Parecido a»: se guarda al salir de la caja (o con Enter) si es un entero de 1 a 9999; si no, vuelve al que tenía. */
	function fijarMaximo() {
		const n = Number(maximoEscrito.trim());
		if (Number.isInteger(n) && n >= 1 && n <= TOPE_MAXIMO_ANTIGUEDAD) updateNodeData(id, { maximo: n });
		else maximoEscrito = String(maximo);
	}

	// «Días entre fechas» (NEX-645): no tiene nada propio que configurar. Lo que contó (o cuál de sus dos fechas no se entiende) llega por el contexto.
	const esDiasEntre = $derived(def?.clave === 'dias_entre');
	const medidaDeDias = $derived(evaluado.diasEntre?.[id]);

	// «Fechas con tolerancia» (NEX-646): los días de tolerancia viven en el nodo y se guardan con la regla, como el máximo de la antigüedad.
	const esTolerancia = $derived(def?.clave === 'fechas_tolerancia');
	const tolerancia = $derived(toleranciaDeFechas(data));
	const medidaDeTolerancia = $derived(evaluado.tolerancias?.[id]);
	let toleranciaEscrita = $state('');
	$effect(() => {
		toleranciaEscrita = String(tolerancia);
	});
	/** Se guarda al salir de la caja (o con Enter) si son solo cifras, de 0 a 9999; vacía o con otra cosa vuelve a la que tenía (vacía NO es 0). */
	function fijarTolerancia() {
		const escrito = toleranciaEscrita.trim();
		const n = Number(escrito);
		if (/^\d{1,4}$/.test(escrito) && n <= TOPE_TOLERANCIA_FECHAS) {
			updateNodeData(id, { tolerancia: n });
			toleranciaEscrita = String(n);
		} else toleranciaEscrita = String(tolerancia);
	}

	// «Números con tolerancia» (NEX-648): el porcentaje de tolerancia vive en el nodo y se guarda con la regla, como los días de las fechas.
	const esToleranciaNumerica = $derived(def?.clave === 'numeros_tolerancia');
	const porcentajeDeTolerancia = $derived(toleranciaDeNumeros(data));
	const medidaDeToleranciaNumerica = $derived(evaluado.toleranciasNumericas?.[id]);
	let porcentajeEscrito = $state('');
	$effect(() => {
		porcentajeEscrito = String(porcentajeDeTolerancia);
	});
	/** Se guarda al salir de la caja (o con Enter) si es un porcentaje de 0 a 100 con dos decimales como mucho («2.5», «2,5», «5 %»); si no, vuelve al que tenía. */
	function fijarPorcentaje() {
		const n = leerToleranciaDeNumeros(porcentajeEscrito);
		if (n !== null) {
			updateNodeData(id, { tolerancia: n });
			porcentajeEscrito = String(n);
		} else porcentajeEscrito = String(porcentajeDeTolerancia);
	}

	// Las cuentas (NEX-647: Sumar, Restar, Multiplicar, Dividir, Porcentaje de): no tienen nada propio que configurar. Lo que dieron —o por qué no se
	// pudo calcular: una entrada que no es número, dividir entre cero— llega por el contexto.
	const esCuenta = $derived(def?.grupo === 'calculo');
	const medidaDeCuenta = $derived(evaluado.cuentas?.[id]);
	/** ¿Alguna entrada viene de otra regla que todavía no tiene su número? Entonces no hay nada que escribir aquí: falta lo de aquélla. */
	const esperaOtraRegla = $derived(
		(def?.entradas ?? []).some((e) => {
			const o = origenDe(e.id);
			return o?.clase === 'regla' && o.estado !== 'listo';
		})
	);

	// «Igual a» (NEX-579): la casilla «Ignorar mayúsculas, acentos, guiones y espacios» vive en el nodo y se guarda con la regla.
	const esIgual = $derived(def?.clave === 'igual');
	const ignorar = $derived(ignoraEscritura(data));

	// «Alguna fila coincide» (NEX-651): recibe el grupo entero en «Filas» y, bajo «Valor» e «Y también», se elige con qué columna se compara cada uno.
	// Las columnas salen del grupo conectado (las que se pueden comparar). Lleva la misma casilla que «Igual a». Lo que encontró llega por el contexto.
	const esFilas = $derived(def?.clave === 'fila_coincide');
	const medidaDeFilas = $derived(evaluado.filas?.[id]);
	const columnasDisponibles = $derived.by(() => {
		const o = origenDe('a');
		return o?.clase === 'campo' && o.salida.forma === 'filas' ? (o.salida.columnas ?? []).filter((c) => c.familia !== null) : [];
	});
	const llevaTambien = $derived(esFilas && origenDe('c') !== null);
	/** ¿La columna elegida para `entrada` es una del grupo conectado? Una que ya no está (se renombró en la biblioteca) es como no haber elegido. */
	const columnaValida = (entrada: 'b' | 'c') => columnasDisponibles.some((c) => c.nombre === columnaDeFila(data, entrada));
	/** ¿Lo conectado a «Valor» o «Y también» es UN valor? El lienzo no deja conectar otra cosa, pero el campo pudo cambiar en la biblioteca (NEX-663). */
	const llegaUnValor = (entrada: 'b' | 'c') => {
		const o = origenDe(entrada);
		return o?.clase === 'campo' ? o.salida.forma === 'valor' : o?.clase === 'regla' ? o.entrega === 'valor' : o !== null;
	};
	/** Lo que sugiere la caja de las filas de ejemplo: las columnas en el orden en que se escriben («Nombre completo | Parentesco»). */
	const ayudaDeFilas = $derived(
		`Una fila por renglón: ${columnaDeFila(data, 'b') || 'Valor'}${llevaTambien ? ` ${SEPARADOR_DE_COLUMNAS} ${columnaDeFila(data, 'c') || 'Y también'}` : ''}`
	);

	/** El renglón de una lista de ejemplo que no es número, cuando la regla suma: se avisa en vez de dejar un «sin valores» mudo. */
	function lineaQueNoEsNumero(): string | null {
		if (def?.clave !== 'suma') return null;
		const origen = origenDe('a');
		if (origen?.clase !== 'campo') return null;
		return lineasDeEjemplo(String(data.a ?? '')).find((l) => !esNumero(l)) ?? null;
	}

	const textoDelEstado = $derived.by(() => {
		if (!def) return '';
		switch (estado) {
			case 'pasa': {
				if (esParecido && medida) return textoDeParecido('pasa', medida);
				if (esAntiguedad && medidaDeAntiguedad) return textoDeAntiguedad('pasa', medidaDeAntiguedad);
				if (esTolerancia && medidaDeTolerancia) return textoDeTolerancia('pasa', medidaDeTolerancia);
				if (esToleranciaNumerica && medidaDeToleranciaNumerica) return textoDeToleranciaNumerica('pasa', medidaDeToleranciaNumerica);
				if (esClabe && medidaDeClabe) return textoDeClabe(medidaDeClabe);
				if (esFilas && medidaDeFilas) return textoDeFilas('pasa', medidaDeFilas);
				// «Implica» pasa de dos maneras: porque se cumple lo que exige, o porque la condición no se cumple y no hay nada que
				// exigir. Se dice cuál, porque lo segundo —pasar cuando la regla de entrada no pasa— parece un error.
				const condicion = def.textoPasaSinCondicion ? origenDe('a') : null;
				return condicion?.clase === 'regla' && condicion.estado === 'no_pasa' ? (def.textoPasaSinCondicion ?? def.textoPasa) : def.textoPasa;
			}
			case 'no_pasa':
				if (esAntiguedad && medidaDeAntiguedad) return textoDeAntiguedad('no_pasa', medidaDeAntiguedad);
				if (esTolerancia && medidaDeTolerancia) return textoDeTolerancia('no_pasa', medidaDeTolerancia);
				if (esToleranciaNumerica && medidaDeToleranciaNumerica) return textoDeToleranciaNumerica('no_pasa', medidaDeToleranciaNumerica);
				if (esClabe && medidaDeClabe) return textoDeClabe(medidaDeClabe);
				if (esFilas && medidaDeFilas) return textoDeFilas('no_pasa', medidaDeFilas);
				return esParecido && medida ? textoDeParecido('no_pasa', medida) : def.textoNoPasa;
			case 'listo':
				// «Días entre fechas» dice su número con la unidad y, si sale 0 o negativo, por qué («Hasta» es anterior a «Desde»).
				if (esDiasEntre && medidaDeDias) return textoDeDiasEntre(medidaDeDias);
				if (esCuenta && medidaDeCuenta) return textoDeCuenta(def.clave, medidaDeCuenta);
				return `Resultado: ${valorDeSalida ?? ''}`;
			case 'sin_valores': {
				if (esLogico) return 'Falta el veredicto de alguna regla';
				// Una cuenta sin número dice por qué: una entrada que no es número, dividir entre cero, o que lo de otra regla todavía no llega.
				if (esCuenta) {
					if (medidaDeCuenta?.motivo) return textoDeCuenta(def.clave, medidaDeCuenta);
					return esperaOtraRegla ? 'Todavía no llega el número de la regla conectada' : 'Escribe un número de ejemplo en cada entrada';
				}
				// Con las dos fechas puestas y sin número, es que una no se entiende (o no existe, como el 31 de abril): se dice cuál.
				if (esDiasEntre) return medidaDeDias?.motivo ? textoDeDiasEntre(medidaDeDias) : 'Escribe una fecha de ejemplo en cada entrada';
				if (esTolerancia) return 'Escribe una fecha de ejemplo en cada entrada';
				if (esToleranciaNumerica) return esperaOtraRegla ? 'Todavía no llega el número de la regla conectada' : 'Escribe un número de ejemplo en cada entrada';
				if (esDocumento) return 'Elige si el expediente de ejemplo trae el documento';
				// Vacío ya es «No pasa»: aquí solo se llega si el dato viene de una regla o una consulta que todavía no lo tiene.
				if (esTieneValor) return 'Todavía no llega el dato de lo conectado';
				if (esClabe) return esperaOtraRegla ? 'Todavía no llega el dato de lo conectado' : 'Escribe una CLABE de ejemplo';
				if (esFilas) {
					if (filasDeEjemplo(String(data.a ?? '')).length === 0) return 'Escribe las filas de ejemplo (una por renglón)';
					return esperaOtraRegla ? 'Todavía no llega el dato de lo conectado' : 'Escribe un valor de ejemplo';
				}
				if (esParecido && midiendoElPar) return 'Midiendo el parecido con IA…';
				if (esParecido && errorDelPar) return errorDelPar;
				if (esAntiguedad) return hoyDeEjemplo.trim() ? 'Escribe una fecha de ejemplo' : 'Escribe la fecha de hoy con la que quieres probar';
				const mala = lineaQueNoEsNumero();
				if (mala !== null) return `«${mala}» no es un número`;
				if (def.grupo === 'lista') return 'Escribe los valores de ejemplo (uno por renglón)';
				return def.entradas.length > 2 ? 'Escribe un valor de ejemplo en cada entrada' : 'Escribe un valor de ejemplo en cada lado';
			}
			default:
				if (esDocumento) return 'Conecta el documento de un tipo documental';
				if (esLogico) return def.entradas.length === 1 ? 'Conecta una regla' : 'Conecta una regla a cada entrada';
				if (esFilas) {
					if (!origenDe('a') || !origenDe('b')) return 'Conecta las filas de un grupo y un valor';
					if (columnasDisponibles.length === 0) return '«Filas» recibe un grupo que se repite: conecta otro';
					if (!llegaUnValor('b')) return '«Valor» recibe un solo valor: conecta otro dato';
					if (!columnaValida('b')) return 'Elige la columna de «Valor»';
					if (llevaTambien && !llegaUnValor('c')) return '«Y también» recibe un solo valor: conecta otro dato';
					if (llevaTambien && !columnaValida('c')) return 'Elige la columna de «Y también»';
					return 'Conecta las filas de un grupo y un valor';
				}
				if (def.grupo === 'lista') return def.entradas.length === 1 ? 'Conecta una lista' : 'Conecta una lista y un valor';
				if (esAntiguedad) return 'Conecta un campo de fecha o un valor fijo';
				if (esDiasEntre || esTolerancia) return 'Conecta un campo de fecha o un valor fijo a cada entrada';
				if (esCuenta) return 'Conecta un número a cada entrada: un campo, un valor fijo u otra cuenta';
				if (esTieneValor) return 'Conecta el campo que debe venir lleno';
				if (esClabe) return 'Conecta el campo de la CLABE o un valor fijo';
				return 'Conecta un campo o un valor fijo a cada entrada';
		}
	});
	const claseDelEstado = $derived(
		estado === 'pasa' ? 'text-green-700 dark:text-green-400' : estado === 'no_pasa' ? 'text-destructive' : estado === 'listo' ? 'text-foreground' : 'text-muted-foreground'
	);
</script>

{#if def}
	<div
		data-testid="nodo-operador"
		data-operador={def.clave}
		class="w-72 rounded-xl border bg-card text-card-foreground shadow-sm {selected ? 'border-primary ring-2 ring-primary/30' : 'border-border'}"
	>
		<div class="flex items-start gap-2 rounded-t-xl border-b border-border bg-muted/50 px-3 py-2.5">
			<SimboloDeOperador operador={def} class="mt-0.5" />
			<div class="min-w-0 flex-1">
				<p class="text-sm font-semibold">
					<span data-testid="operador-nombre">{def.etiqueta}</span>
					<span class="font-normal text-muted-foreground" data-testid="operador-numero">#{numeroDeOperador(id)}</span>
				</p>
				<p class="text-xs text-muted-foreground" data-testid="operador-descripcion">{def.descripcionEnNodo ?? def.descripcion}</p>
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

		<!-- NEX-613 (2026-11-26): el nombre de negocio de la regla («Vigencia de la INE»). Opcional; sin él, la regla se llama «Igual a #2» en el
		     historial, en los avisos y en la búsqueda. -->
		<div class="border-b border-border px-3 py-2.5">
			<label for="nombre-regla-{id}" class="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Nombre de la regla (opcional)</label>
			<input
				id="nombre-regla-{id}"
				type="text"
				data-testid="regla-nombre"
				maxlength={MAX_NOMBRE_REGLA}
				placeholder={tipoDeRegla(id, data)}
				autocomplete="off"
				value={data.nombre ?? ''}
				aria-invalid={nombreRepetido || undefined}
				aria-describedby={nombreRepetido ? `nombre-regla-${id}-repetido` : undefined}
				class="nodrag nowheel mt-1.5 h-8 w-full rounded-md border bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-primary {nombreRepetido ? 'border-destructive' : 'border-border'}"
				oninput={(e) => updateNodeData(id, { nombre: e.currentTarget.value })}
				onkeydown={(e) => e.stopPropagation()}
			/>
			{#if nombreRepetido}
				<p id="nombre-regla-{id}-repetido" class="mt-1 text-[11px] text-destructive" data-testid="regla-nombre-repetido">Otra regla de este proceso se llama igual. Cambia uno de los dos nombres para guardar.</p>
			{/if}
		</div>

		{#each def.entradas as entrada (entrada.id)}
			<div class="relative border-b border-border px-3 py-2.5" data-testid="entrada-operador" data-entrada={entrada.id}>
				<Handle type="target" position={Position.Left} id={entrada.id} />
				<p class="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
					{entrada.etiqueta}{#if entrada.opcional}{' '}<span class="font-normal normal-case">(opcional)</span>{/if}
				</p>
				<OrigenDeEntrada
					{entrada}
					origen={origenDe(entrada.id)}
					ejemplo={String(data[entrada.id] ?? '')}
					alEscribir={(texto) => updateNodeData(id, { [entrada.id]: texto })}
					sinOrigen={esFilas && entrada.id === 'c' ? 'Opcional: otro valor que deba estar en la misma fila' : undefined}
					ayudaDeFilas={esFilas && entrada.id === 'a' ? ayudaDeFilas : undefined}
				/>
				{#if esFilas && (entrada.id === 'b' || (entrada.id === 'c' && llevaTambien))}
					<!-- NEX-651: con qué columna del grupo se compara este valor. Sin grupo conectado no hay columnas que ofrecer; una elegida que ya no está
					     en el grupo se sigue enseñando (así se ve por qué la regla quedó incompleta). -->
					{@const llave = entrada.id === 'b' ? 'columnaB' : 'columnaC'}
					{@const elegida = columnaDeFila(data, entrada.id)}
					<label class="mt-2 block text-[11px] text-muted-foreground" for="columna-{id}-{entrada.id}">En la columna</label>
					<select
						id="columna-{id}-{entrada.id}"
						data-testid="columna-de-fila"
						data-columna-de={entrada.id}
						value={elegida}
						disabled={columnasDisponibles.length === 0}
						class="nodrag nowheel mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
						onchange={(e) => updateNodeData(id, { [llave]: e.currentTarget.value })}
						onkeydown={(e) => e.stopPropagation()}
					>
						{#if columnasDisponibles.length === 0}
							<option value={elegida}>{elegida || 'Conecta primero las filas de un grupo'}</option>
						{:else}
							<option value="">Elige una columna…</option>
							{#each columnasDisponibles as c (c.nombre)}
								<option value={c.nombre}>{c.nombre}</option>
							{/each}
							{#if elegida && !columnaValida(entrada.id)}
								<option value={elegida}>{elegida} (ya no está en el grupo)</option>
							{/if}
						{/if}
					</select>
				{/if}
			</div>
		{/each}

		{#if esIgual || esFilas}
			<!-- NEX-579: apagada (lo de siempre), los textos se comparan sin mayúsculas ni espacios de más; activada, además sin acentos, guiones ni
			     ningún espacio: «ABC-123-D» = «abc123d». Números, fechas y sí/no ya se comparan por lo que valen y no cambian. -->
			<div class="border-b border-border px-3 py-2.5" data-testid="igual-ignorar-escritura" data-activa={ignorar}>
				<label class="nodrag flex cursor-pointer items-start gap-2 text-xs leading-snug">
					<Checkbox
						class="nodrag mt-px"
						checked={ignorar}
						onCheckedChange={(v) => updateNodeData(id, { ignorarEscritura: v === true })}
						onkeydown={(e: KeyboardEvent) => e.stopPropagation()}
						data-testid="igual-ignorar-escritura-casilla"
					/>
					<span>{TEXTO_IGNORAR_ESCRITURA}</span>
				</label>
				{#if ignorar}
					<p class="mt-1 pl-6 text-[11px] leading-snug text-muted-foreground" data-testid="igual-ignorar-escritura-ayuda">
						Compara solo lo que dice: «ABC-123-D» es igual a «abc123d».
					</p>
				{/if}
			</div>
		{/if}

		{#if esParecido}
			<div class="border-b border-border px-3 py-2.5" data-testid="parecido-minimo">
				<label class="text-[11px] font-medium tracking-wide text-muted-foreground uppercase" for="minimo-{id}">Parecido mínimo</label>
				<div class="mt-1 flex items-center gap-2">
					<input
						id="minimo-{id}"
						type="text"
						maxlength="3"
						inputmode="numeric"
						data-testid="parecido-minimo-valor"
						class="nodrag h-8 w-full rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
						bind:value={minimoEscrito}
						onblur={fijarMinimo}
						onkeydown={(e) => e.key === 'Enter' && fijarMinimo()}
					/>
					<span class="text-sm text-muted-foreground">%</span>
				</div>
			</div>
		{/if}

		{#if esAntiguedad}
			<!-- «Antigüedad contra hoy» (2026-11-10, con el diseño de Moibe): el máximo con su unidad, y el «hoy» con el que se prueba. Ninguno lleva punto
			     de entrada: el máximo es parte de la regla, y en una ejecución «hoy» es la fecha del día en que se ejecuta. -->
			<div class="border-b border-border px-3 py-2.5" data-testid="antiguedad-maximo">
				<label class="text-[11px] font-medium tracking-wide text-muted-foreground uppercase" for="maximo-{id}">Máximo</label>
				<div class="mt-1.5 flex items-center gap-2">
					<input
						id="maximo-{id}"
						type="text"
						maxlength="4"
						inputmode="numeric"
						autocomplete="off"
						data-testid="antiguedad-maximo-valor"
						class="nodrag nowheel h-8 w-20 rounded-md border border-border bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-primary"
						bind:value={maximoEscrito}
						onblur={fijarMaximo}
						onkeydown={(e) => {
							e.stopPropagation();
							if (e.key === 'Enter') fijarMaximo();
						}}
					/>
					<select
						aria-label="Unidad del máximo"
						data-testid="antiguedad-unidad"
						value={unidad}
						class="nodrag nowheel h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-primary"
						onchange={(e) => updateNodeData(id, { unidad: e.currentTarget.value as UnidadDeTiempo })}
						onkeydown={(e) => e.stopPropagation()}
					>
						{#each UNIDADES_DE_TIEMPO as u (u.valor)}
							<option value={u.valor}>{u.plural}</option>
						{/each}
					</select>
				</div>
			</div>
			<div class="border-b border-border px-3 py-2.5" data-testid="antiguedad-hoy">
				<label class="text-[11px] font-medium tracking-wide text-muted-foreground" for="hoy-{id}"
					><span class="uppercase">Hoy</span> (de la ejecución)</label
				>
				<input
					id="hoy-{id}"
					type="text"
					autocomplete="off"
					placeholder="aaaa-mm-dd"
					title="Para probar la regla aquí. Al ejecutar el proceso se usa la fecha del día en que se ejecuta."
					data-testid="antiguedad-hoy-valor"
					value={hoyDeEjemplo}
					class="nodrag nowheel mt-1.5 h-8 w-full rounded-md border border-border bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-primary"
					oninput={(e) => updateNodeData(id, { hoy: e.currentTarget.value })}
					onkeydown={(e) => e.stopPropagation()}
				/>
			</div>
		{/if}

		{#if esTolerancia}
			<!-- «Fechas con tolerancia» (NEX-646): los días que pueden llevarse las dos fechas. Son parte de la regla (no llevan punto de entrada) y se
			     guardan con ella. Con 0, solo pasa el mismo día. -->
			<div class="border-b border-border px-3 py-2.5" data-testid="tolerancia-fechas">
				<label class="text-[11px] font-medium tracking-wide text-muted-foreground uppercase" for="tolerancia-{id}">Tolerancia</label>
				<div class="mt-1.5 flex items-center gap-2">
					<input
						id="tolerancia-{id}"
						type="text"
						maxlength="4"
						inputmode="numeric"
						autocomplete="off"
						data-testid="tolerancia-fechas-valor"
						aria-describedby="tolerancia-{id}-unidad"
						class="nodrag nowheel h-8 w-20 rounded-md border border-border bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-primary"
						bind:value={toleranciaEscrita}
						onblur={fijarTolerancia}
						onkeydown={(e) => {
							e.stopPropagation();
							if (e.key === 'Enter') fijarTolerancia();
						}}
					/>
					<span id="tolerancia-{id}-unidad" class="text-xs text-muted-foreground" data-testid="tolerancia-fechas-unidad"
						>{tolerancia === 1 ? 'día' : 'días'}, antes o después</span
					>
				</div>
			</div>
		{/if}

		{#if esToleranciaNumerica}
			<!-- «Números con tolerancia» (NEX-648): cuánto puede alejarse el valor de la referencia, en porcentaje de ella. Es parte de la regla (no lleva
			     punto de entrada) y se guarda con ella. Con 0, solo pasa el mismo número. -->
			<div class="border-b border-border px-3 py-2.5" data-testid="tolerancia-numeros">
				<label class="text-[11px] font-medium tracking-wide text-muted-foreground uppercase" for="tolerancia-numeros-{id}">Tolerancia</label>
				<div class="mt-1.5 flex items-center gap-2">
					<span class="text-xs text-muted-foreground" aria-hidden="true">±</span>
					<input
						id="tolerancia-numeros-{id}"
						type="text"
						maxlength="8"
						inputmode="decimal"
						autocomplete="off"
						data-testid="tolerancia-numeros-valor"
						aria-describedby="tolerancia-numeros-{id}-unidad"
						class="nodrag nowheel h-8 w-20 rounded-md border border-border bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-primary"
						bind:value={porcentajeEscrito}
						onblur={fijarPorcentaje}
						onkeydown={(e) => {
							e.stopPropagation();
							if (e.key === 'Enter') fijarPorcentaje();
						}}
					/>
					<span id="tolerancia-numeros-{id}-unidad" class="text-xs text-muted-foreground" data-testid="tolerancia-numeros-unidad">% de la referencia</span>
				</div>
			</div>
		{/if}

		<!-- El veredicto de la regla (2026-11-04, Moibe: «el resultado final, ligeramente más grande, y la palomota más prominente»). El texto sube
		     de 12 a 14 px, y «pasa» y «no pasa» llevan su sello: círculo verde con paloma amarilla, círculo rojo con tache blanco. Todos los estados
		     comparten la misma caja de 24 px para el ícono, así el nodo no cambia de alto ni se mueve su punto de salida al cambiar el veredicto.
		     El sello es decorativo: lo que dice el estado es el texto de al lado. -->
		<div class="relative flex items-center gap-2.5 px-3 py-3 text-sm leading-snug font-medium {claseDelEstado}">
			<span class="flex size-6 shrink-0 items-center justify-center" data-testid="icono-veredicto" data-estado={estado} aria-hidden="true">
				{#if estado === 'pasa'}
					<SelloDeVeredicto tipo="pasa" />
				{:else if estado === 'no_pasa'}
					<SelloDeVeredicto tipo="no_pasa" />
				{:else if estado === 'listo'}
					<Equal class="size-4" />
				{:else}
					<CircleDashed class="size-4" />
				{/if}
			</span>
			<span class="min-w-0" data-testid="resultado-operador" data-estado={estado} data-valor={valorDeSalida ?? ''}>
				{textoDelEstado}
				{#if esParecido && medida?.razon && (estado === 'pasa' || estado === 'no_pasa')}
					<span class="mt-0.5 block text-xs font-normal text-muted-foreground" data-testid="parecido-razon">{medida.sinIA ? '' : 'IA: '}{medida.razon}</span>
				{/if}
				{#if esParecido && errorDelPar && llaveDelPar && !midiendoElPar}
					<button
						type="button"
						class="nodrag mt-0.5 block text-xs font-medium text-primary hover:underline"
						data-testid="parecido-reintentar"
						onclick={() => evaluado.reintentarParecido(llaveDelPar)}>Reintentar</button
					>
				{/if}
			</span>
			<Handle
				type="source"
				position={Position.Right}
				id={SALIDA_RESULTADO}
				title={entregaValor ? 'El número que calculó: conéctalo a una comparación o a una cuenta' : 'Resultado de la regla: conéctalo a un operador lógico (Y, O, No o Implica)'}
			/>
		</div>
	</div>
{/if}
