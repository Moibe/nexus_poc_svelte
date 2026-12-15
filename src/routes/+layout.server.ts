/** El usuario de la sesión, para la barra superior y las pantallas del primer
 *  acceso. Lo pone `hooks.server.ts`; aquí solo se publica a las páginas. */

import { conectoresOcultos } from '$lib/server/ambiente';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals, depends }) => {
	// Para que `invalidateAll()` (tras entrar o cambiar la contraseña) vuelva a
	// correr esto y no se quede el usuario de antes.
	depends('app:sesion');
	// `conectoresOcultos`: el ambiente esconde las entradas a Conectores (`OCULTAR_CONECTORES=1`; ver `$lib/server/ambiente`).
	return { usuario: locals.usuario, conectoresOcultos: conectoresOcultos() };
};
