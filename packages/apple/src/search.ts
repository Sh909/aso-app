import { fetchApple } from "./gate.ts";
import { storefrontHeader } from "./storefronts.ts";
import { type AppInfo, parseItunesApp } from "./lookup.ts";

export type Source = "appstore" | "itunes";

export interface SearchResult {
  source: Source;
  /** Identificadores en orden de aparición. */
  ids: number[];
  /** Datos de las apps que la respuesta trae completas (no son todas). */
  apps: AppInfo[];
}

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};

/** Búsqueda interna de la App Store. Lanza un error si el formato cambia, para no confundirlo con «sin resultados». */
export function parseAppStoreSearch(body: string): SearchResult {
  const json = record(JSON.parse(body));
  const bubbles = record(json.pageData).bubbles;
  if (!Array.isArray(bubbles)) throw new Error("Formato inesperado en la búsqueda de la App Store");
  const software = bubbles.map(record).find((bubble) => bubble.name === "software");
  if (bubbles.length > 0 && !Array.isArray(software?.results)) {
    throw new Error("Formato inesperado en la búsqueda de la App Store");
  }
  const results = (software?.results ?? []) as unknown[];
  const ids = results.map((item) => Number(record(item).id));
  if (ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) {
    throw new Error("Identificadores inesperados en la búsqueda de la App Store");
  }

  const lockups = record(record(record(json.storePlatformData)["native-search-lockup"]).results);
  const apps: AppInfo[] = [];
  for (const raw of Object.values(lockups)) {
    const app = record(raw);
    const id = Number(app.id);
    if (!Number.isSafeInteger(id) || typeof app.name !== "string") continue;
    const rating = record(app.userRating);
    const artwork = record(app.artwork).url;
    apps.push({
      id,
      name: app.name,
      seller: typeof app.artistName === "string" ? app.artistName : null,
      icon: typeof artwork === "string" ? artwork.replace("{w}x{h}{c}.{f}", "128x128bb.png").replace("{w}x{h}bb.{f}", "128x128bb.png") : null,
      rating: typeof rating.value === "number" ? rating.value : null,
      ratingCount: typeof rating.ratingCount === "number" ? rating.ratingCount : null,
    });
  }
  return { source: "appstore", ids: [...new Set(ids)], apps };
}

export async function searchAppStore(term: string, country: string): Promise<SearchResult> {
  const query = new URLSearchParams({ clientApplication: "Software", media: "software", term });
  return parseAppStoreSearch(
    await fetchApple(`https://search.itunes.apple.com/WebObjects/MZStore.woa/wa/search?${query}`, {
      "X-Apple-Store-Front": storefrontHeader(country),
    }),
  );
}

export function parseItunesSearch(body: string): SearchResult {
  const json = record(JSON.parse(body));
  if (!Array.isArray(json.results)) throw new Error("Formato inesperado en iTunes Search");
  const apps = json.results.map(parseItunesApp).filter((app) => app !== null);
  return { source: "itunes", ids: [...new Set(apps.map((app) => app.id))], apps };
}

/** API pública y documentada. El orden no coincide con el de la tienda: solo sirve de respaldo. */
export async function searchItunes(term: string, country: string): Promise<SearchResult> {
  const query = new URLSearchParams({ term, country, entity: "software", limit: "200" });
  return parseItunesSearch(await fetchApple(`https://itunes.apple.com/search?${query}`));
}

/** Primeros puestos de la web de la App Store. Solo se usa para validar las otras fuentes. */
export function parseWebSearch(html: string): number[] {
  // Solo enlaces /app/: los /story/ son artículos editoriales intercalados entre las apps.
  const matches = html.matchAll(/href="https:\/\/apps\.apple\.com\/[^"]*?\/app\/[^"]*?id(\d+)/g);
  return [...new Set([...matches].map((match) => Number(match[1])))];
}

export async function searchWeb(term: string, country: string): Promise<number[]> {
  return parseWebSearch(await fetchApple(`https://apps.apple.com/${country}/iphone/search?${new URLSearchParams({ term })}`));
}
