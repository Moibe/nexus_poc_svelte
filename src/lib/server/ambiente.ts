/**
 * Lo que un AMBIENTE esconde sin quitarlo del código (Moibe, 2026-12-14: «para no quitar nada de conectores, solo me gustaría que en staging no se
 * vea el menú conectores»). Se decide con una variable del `.env` de ese ambiente, así el mismo código muestra una cosa en dev y otra en staging.
 *
 * `OCULTAR_CONECTORES=1` esconde las ENTRADAS a Conectores: la opción del engrane, el grupo «Conectores» de la paleta del Motor de reglas (de donde
 * sale «Consultar API») y la página `/conectores`, que manda al inicio. No apaga nada: `/api/conectores` sigue contestando y un proceso que ya
 * tenga una consulta a una API se abre y se ejecuta igual. Sin la variable (o con otro valor) todo se ve como siempre.
 *
 * `$env/dynamic/private`: se lee del `.env` con que arranca el proceso, no hace falta reconstruir; sí reiniciarlo.
 */

import { env } from '$env/dynamic/private';

export const conectoresOcultos = (): boolean => env.OCULTAR_CONECTORES === '1';
