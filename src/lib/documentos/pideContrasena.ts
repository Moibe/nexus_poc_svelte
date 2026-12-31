/**
 * ¿Un PDF cifrado pide contraseña para ABRIRSE? (NEX-699, 2026-12-30.)
 *
 * `validar.ts` señala todo PDF que declara `/Encrypt`. Pero un PDF también va cifrado cuando solo restringe permisos (no imprimir,
 * no copiar, no modificar): su contraseña de apertura está vacía y cualquier lector lo abre sin preguntar nada. Así salen muchos
 * estados de cuenta, y la bandeja los rechazaba como «Protegido con contraseña» sin que nadie les hubiera puesto una.
 *
 * Mirando los bytes no se distinguen: en los dos casos hay un diccionario `/Encrypt`, y saber si la contraseña vacía abre es hacer
 * la cuenta del cifrado. Eso ya lo hace pdf.js: se le pide abrirlo SIN contraseña y, si la necesita, falla (`PasswordException`).
 *
 * Ante la duda sigue «protegido», como antes de este cambio: si pdf.js no baja, o no lo abre por otra cosa (un cifrado que no es el
 * estándar, como el de certificado; un archivo cifrado y además dañado), no se puede afirmar que abre sin contraseña.
 *
 * pdfjs-dist se importa DINÁMICO y solo para un PDF con `/Encrypt`; mismas razones y misma versión fijada que en `sinContenido.ts`.
 */
export async function pdfPideContrasena(bytes: ArrayBuffer): Promise<boolean> {
	try {
		const pdfjsLib = await import('pdfjs-dist');
		pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href;
		// Una copia: pdf.js se queda con el ArrayBuffer que recibe (lo pasa al worker y lo deja vacío) y quien llama lo sigue necesitando.
		// Sin `onPassword`, un PDF que la pide rechaza la promesa en vez de quedarse esperando a que alguien la escriba.
		const documento = await pdfjsLib.getDocument({ data: new Uint8Array(bytes.slice(0)), isEvalSupported: false }).promise; // isEvalSupported: false (NEX-569), como en `sinContenido.ts`
		await documento.destroy();
		return false;
	} catch {
		return true;
	}
}
