/** Idiomas de la interfaz. Cada texto se escribe junto a su traducción: `say(lang)("Hola", "Hello")`. */
export type Lang = "es" | "en";
export type Text = readonly [es: string, en: string];

export const say = (lang: Lang) => (es: string, en: string): string => (lang === "en" ? en : es);
export const langOf = (locale: string): Lang => (/^es\b/i.test(locale) ? "es" : "en");
/** Idioma del sistema, para lo que se escribe en el terminal. */
export const systemLang = (): Lang => langOf(Intl.DateTimeFormat().resolvedOptions().locale);

/**
 * Mensajes del servidor. Se generan y se guardan en español, y se traducen al mostrarlos:
 * así también se entienden los errores que ya estaban en la base de datos.
 */
const MESSAGES: Record<string, string> = {
  "Identificador no válido": "Invalid identifier",
  "Esa app no está en tu lista": "That app is not on your list",
  "Idioma no válido": "Invalid language",
  "Acceso permitido solo desde este equipo": "Access is only allowed from this computer",
  "Petición mal formada": "Malformed request",
  "Pega un enlace de apps.apple.com o el número de la app": "Paste an apps.apple.com link or the app's number",
  "País desconocido: {}": "Unknown country: {}",
  "No encuentro esa app en la tienda {}": "That app was not found in the {} store",
  "Escribe al menos una palabra clave": "Enter at least one keyword",
  "Cada palabra clave admite 100 caracteres como máximo": "Each keyword can have up to 100 characters",
  "Elige al menos un país válido": "Choose at least one valid country",
  "Máximo {} combinaciones de palabra y país por envío": "You can add up to {} keyword and country combinations at a time",
  "No sigues esa palabra": "You are not tracking that keyword",
  "Palabra no encontrada": "Keyword not found",
  "Ya hay una consulta a Apple en marcha": "Apple is already being queried",
  "Ya hay una consulta a Apple en marcha. Espera a que termine": "Apple is already being queried. Wait for it to finish",
  "Escribe una palabra o frase de hasta 100 caracteres": "Enter a word or phrase of up to 100 characters",
  "Elige un país válido": "Choose a valid country",
  "Espera a que termine para borrarla": "Wait for it to finish before deleting it",
  "Investigación no encontrada": "Research not found",
  "Tipo de ficha no válido": "Invalid listing type",
  "Faltan campos de la ficha": "Some listing fields are missing",
  "La ficha es demasiado larga": "The listing is too long",
  "Falta la recomendación": "The recommendation is missing",
  "Ruta no encontrada": "Route not found",
  "No disponible en la demo: usa datos inventados y no se conecta a Apple": "Not available in the demo: it uses made-up data and never contacts Apple",
  "Comprobación detenida: {}": "Check stopped: {}",
  "Puntuación detenida: {}": "Scoring stopped: {}",
  "Otra tarea ha tomado el relevo": "Another task has taken over",
  "Otra comprobación ha tomado el relevo": "Another check has taken over",
  "Apple no devolvió los datos de las primeras apps": "Apple did not return the details of the top apps",
  "La App Store devolvió una lista vacía, pero la fuente de respaldo sí tiene resultados": "The App Store returned an empty list, but the backup source does have results",
  "La App Store devolvió una lista vacía": "The App Store returned an empty list",
  "{}; respaldo: {}": "{}; backup: {}",
  "{} respondió HTTP {}": "{} returned HTTP {}",
  "{} está en pausa por límite de peticiones hasta las {}": "{} is paused by the request limit until {}",
  "Formato inesperado en el autocompletado de la App Store": "Unexpected format in App Store autocomplete",
  "Formato inesperado en iTunes Lookup": "Unexpected format in iTunes Lookup",
  "Formato inesperado en iTunes Search": "Unexpected format in iTunes Search",
  "Formato inesperado en la página de la App Store": "Unexpected format in the App Store page",
  "Formato inesperado en la búsqueda de la App Store": "Unexpected format in App Store search",
  "Identificadores inesperados en la búsqueda de la App Store": "Unexpected identifiers in App Store search",
  "Máximo 200 apps por consulta": "Up to 200 apps per request",
  "Formato inesperado en las reseñas de la App Store": "Unexpected format in App Store reviews",
  "Apple devolvió una lista de reseñas vacía": "Apple returned an empty list of reviews",
  "App Store Connect no está conectado": "App Store Connect is not connected",
  "La ficha no cumple los límites de Apple. Corrígela antes de enviarla": "The listing is outside Apple's limits. Fix it before sending it",
  "App Store Connect no acepta la clave. Revisa que siga activa y vuelve a conectarla": "App Store Connect rejected the key. Check that it is still active and connect it again",
  "App Store Connect respondió HTTP {}: sin detalles": "App Store Connect returned HTTP {}: no details",
  "App Store Connect respondió HTTP {}: {}": "App Store Connect returned HTTP {}: {}",
  "La ficha ha cambiado en App Store Connect desde que la comparaste. Vuelve a compararla": "The listing changed in App Store Connect since you compared it. Compare it again",
  "No hay nada que enviar: los campos editables ya son iguales": "Nothing to send: the editable fields already match",
  "Se guardaron el nombre y el subtítulo, pero no las keywords: {}": "The name and subtitle were saved, but the keywords were not: {}",
  "App Store Connect aceptó el envío, pero los textos no coinciden al volver a leerlos. Revísalos allí": "App Store Connect accepted the update, but the texts don't match when read back. Check them there",
  "Fuera de macOS usa las variables ASC_KEY_ID, ASC_ISSUER_ID y ASC_KEY_FILE": "Outside macOS, use the ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_FILE variables",
  "El Llavero no guardó la clave": "The Keychain did not save the key",
  "El archivo debe conservar el nombre con el que se descargó: AuthKey_XXXXXXXXXX.p8": "The file must keep its original download name: AuthKey_XXXXXXXXXX.p8",
  "Faltan datos en la ficha de la app": "Some data is missing from the app's listing",
};
const PATTERNS = Object.entries(MESSAGES).filter(([es]) => es.includes("{}")).map(([es, en]) => ({
  pattern: new RegExp(`^${es.split("{}").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("(.+?)")}$`, "s"),
  en,
}));

/** Traduce un mensaje del servidor; si no lo conoce, lo deja como está. */
export function translateMessage(text: string, lang: Lang): string {
  if (lang === "es") return text;
  if (Object.hasOwn(MESSAGES, text)) return MESSAGES[text]!;
  for (const { pattern, en } of PATTERNS) {
    const match = pattern.exec(text);
    if (!match) continue;
    let index = 1;
    return en.replace(/\{\}/g, () => translateMessage(match[index++]!, lang));
  }
  return text;
}
