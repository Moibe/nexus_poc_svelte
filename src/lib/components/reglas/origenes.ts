/**
 * De dónde viene lo que le llega a la entrada de un nodo del lienzo del motor de reglas (2026-11-03: se sacó de `NodoOperador` cuando los nodos
 * finales —«Valor final» y «Resultado»— también necesitaron mostrar su origen). Se llama UNA vez al montar el nodo, porque usa los ganchos de
 * la librería y el contexto del lienzo; devuelve la función que, dada una entrada, dice qué le llega.
 *
 * Lo que llega a una entrada es un campo de un documento, un valor fijo, la regla de la que viene o una consulta a una API («Consultar API»,
 * 2026-12-04: se presenta como una regla que entrega un valor); `null` si no hay nada conectado (o lo conectado ya no existe: el tipo se borró, el
 * operador ya no está en el catálogo).
 *
 * `usarOrigenesDinamicos` es lo mismo para un nodo cuyas entradas cambian mientras está montado (las de una consulta son los parámetros de la
 * operación que se elija): en vez de un gancho por entrada, mira todos los cables.
 */
import { useEdges, useNodeConnections, useNodes, type Node } from '@xyflow/svelte';
import { getContext } from 'svelte';

import {
	CLAVE_VEREDICTOS,
	NODO_CONSTANTE,
	NODO_CONSULTA,
	NODO_OPERADOR,
	NODO_TIPO,
	nombreDeConsulta,
	nombreDeRegla,
	numeroDeOperador,
	operadorDe,
	salidaDeCampo,
	type DatosNodoConstante,
	type DatosNodoOperador,
	type DatosNodoTipo,
	type EvaluadoDelLienzo,
	type OrigenDeEntrada
} from '$lib/reglas/reglas';
import { tiposDocumentales } from '$lib/state/configuracion.svelte';

/** Qué le llega a una entrada desde `nodo` por su punto `sourceHandle`. */
function origenDesde(nodo: Node | undefined, sourceHandle: string | null | undefined, evaluado: EvaluadoDelLienzo): OrigenDeEntrada | null {
	if (!nodo) return null;
	if (nodo.type === NODO_TIPO) {
		const salida = salidaDeCampo(tiposDocumentales, (nodo.data as DatosNodoTipo).tipoId, sourceHandle ?? '');
		return salida ? { clase: 'campo', salida } : null;
	}
	if (nodo.type === NODO_CONSTANTE) {
		return { clase: 'fijo', numero: numeroDeOperador(nodo.id), valor: String((nodo.data as DatosNodoConstante).valor ?? '') };
	}
	if (nodo.type === NODO_OPERADOR) {
		const otro = operadorDe(String((nodo.data as DatosNodoOperador).operador));
		return otro
			? {
					clase: 'regla',
					nombre: nombreDeRegla(nodo.id, nodo.data as DatosNodoOperador),
					estado: evaluado.todos[nodo.id] ?? 'sin_conexion',
					valor: evaluado.valores[nodo.id],
					entrega: otro.salida
				}
			: null;
	}
	if (nodo.type === NODO_CONSULTA) {
		const c = evaluado.consultas?.[nodo.id];
		return {
			clase: 'regla',
			nombre: nombreDeConsulta(nodo.id, nodo.data),
			estado: c?.estado ?? 'sin_conexion',
			valor: c?.estado === 'listo' ? c.valor : undefined,
			entrega: 'valor'
		};
	}
	return null;
}

/** `entradas` son los ids de los puntos de entrada del nodo (`a`, `b`…). */
export function usarOrigenes(entradas: readonly string[]): (entrada: string) => OrigenDeEntrada | null {
	const nodos = useNodes();
	const evaluado = getContext<EvaluadoDelLienzo>(CLAVE_VEREDICTOS);
	const conexiones = new Map(entradas.map((entrada) => [entrada, useNodeConnections({ handleType: 'target', handleId: entrada })]));

	return (entrada) => {
		const conexion = conexiones.get(entrada)?.current[0];
		const nodo = conexion && nodos.current.find((n) => n.id === conexion.source);
		return origenDesde(nodo, conexion?.sourceHandle, evaluado);
	};
}

/** Lo mismo, para las entradas de `nodoId` que cambian (`p:<nombre>` de una consulta). */
export function usarOrigenesDinamicos(nodoId: () => string): (entrada: string) => OrigenDeEntrada | null {
	const nodos = useNodes();
	const cables = useEdges();
	const evaluado = getContext<EvaluadoDelLienzo>(CLAVE_VEREDICTOS);

	return (entrada) => {
		const id = nodoId();
		const cable = cables.current.find((e) => e.target === id && e.targetHandle === entrada);
		const nodo = cable && nodos.current.find((n) => n.id === cable.source);
		return origenDesde(nodo, cable?.sourceHandle, evaluado);
	};
}
