import { fetchApple } from "./gate.ts";

export interface AppInfo {
  id: number;
  name: string;
  seller: string | null;
  icon: string | null;
  rating: number | null;
  ratingCount: number | null;
}

/** La consulta por identificador añade fechas que la búsqueda interna no trae completas. */
export interface AppDetails extends AppInfo {
  releasedAt: string | null;
  updatedAt: string | null;
}

export function parseItunesApp(raw: unknown): AppDetails | null {
  if (raw === null || typeof raw !== "object") return null;
  const app = raw as Record<string, unknown>;
  if (typeof app.trackId !== "number" || typeof app.trackName !== "string") return null;
  return {
    id: app.trackId,
    name: app.trackName,
    seller: typeof app.artistName === "string" ? app.artistName : null,
    icon: typeof app.artworkUrl100 === "string" ? app.artworkUrl100 : null,
    rating: typeof app.averageUserRating === "number" ? app.averageUserRating : null,
    ratingCount: typeof app.userRatingCount === "number" ? app.userRatingCount : null,
    releasedAt: typeof app.releaseDate === "string" ? app.releaseDate : null,
    updatedAt: typeof app.currentVersionReleaseDate === "string" ? app.currentVersionReleaseDate : null,
  };
}

/** Ficha básica de hasta 200 apps en una sola petición. Las que no existen en ese país no aparecen. */
export async function lookupApps(ids: number[], country: string): Promise<AppDetails[]> {
  if (ids.length === 0) return [];
  if (ids.length > 200) throw new Error("Máximo 200 apps por consulta");
  const query = new URLSearchParams({ id: ids.join(","), country, entity: "software" });
  const json = JSON.parse(await fetchApple(`https://itunes.apple.com/lookup?${query}`)) as { results?: unknown };
  if (!Array.isArray(json.results)) throw new Error("Formato inesperado en iTunes Lookup");
  return json.results.map(parseItunesApp).filter((app) => app !== null);
}

/** Nombre y subtítulo públicos, tal como los enseña la web de la App Store. */
export function parseAppPage(html: string, id: number): { title: string; subtitle: string } {
  const json = /<script[^>]*id="serialized-server-data"[^>]*>(.*?)<\/script>/s.exec(html)?.[1];
  const page = json ? (JSON.parse(json) as { data?: { data?: { lockup?: { adamId?: unknown; title?: unknown; subtitle?: unknown } } }[] }) : null;
  const lockup = page?.data?.[0]?.data?.lockup;
  if (!lockup || Number(lockup.adamId) !== id || typeof lockup.title !== "string") throw new Error("Formato inesperado en la página de la App Store");
  return { title: lockup.title, subtitle: typeof lockup.subtitle === "string" ? lockup.subtitle : "" };
}

export async function fetchPublicListing(id: number, country: string, locale: string): Promise<{ title: string; subtitle: string }> {
  return parseAppPage(await fetchApple(`https://apps.apple.com/${country}/app/id${id}?${new URLSearchParams({ l: locale })}`), id);
}

/** Acepta un enlace de la App Store o el número de la app. */
export function parseAppReference(input: string): { id: number; country: string | null } | null {
  const text = input.trim();
  if (/^\d{5,12}$/.test(text)) return { id: Number(text), country: null };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.hostname !== "apps.apple.com" && url.hostname !== "itunes.apple.com") return null;
  const id = /\/id(\d{5,12})(?:\/|$)/.exec(url.pathname)?.[1];
  if (!id) return null;
  return { id: Number(id), country: /^\/([a-z]{2})\//i.exec(url.pathname)?.[1]?.toLowerCase() ?? null };
}
