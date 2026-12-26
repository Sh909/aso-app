import { fetchApple } from "./gate.ts";
import { parseAppPage } from "./lookup.ts";

/** Lo que cualquiera puede ver de una ficha y conviene vigilar. */
export interface StoreState {
  title: string;
  subtitle: string;
  description: string;
  icon: string;
  screenshots: string[];
  price: string;
  version: string;
}

/** La misma imagen puede llegar desde otro servidor o con otro tamaño: solo identifica la ruta. */
const imageKey = (url: unknown): string => (typeof url === "string" ? url.replace(/^https?:\/\/[^/]+/, "").replace(/\/[^/]*$/, "") : "");

/** Null si la app no está a la venta en ese país. */
export function parseLookupState(body: string): Omit<StoreState, "title" | "subtitle"> | null {
  const json = JSON.parse(body) as { results?: unknown };
  if (!Array.isArray(json.results)) throw new Error("Formato inesperado en iTunes Lookup");
  const app = json.results[0] as Record<string, unknown> | undefined;
  if (!app) return null;
  if (typeof app.version !== "string" || typeof app.description !== "string") throw new Error("Faltan datos en la ficha de la app");
  const shots = [app.screenshotUrls, app.ipadScreenshotUrls].flatMap((list) => (Array.isArray(list) ? list : []));
  return {
    version: app.version, description: app.description, icon: imageKey(app.artworkUrl512), screenshots: shots.map(imageKey),
    price: typeof app.formattedPrice === "string" ? app.formattedPrice : "",
  };
}

export async function fetchStoreState(id: number, country: string): Promise<StoreState | null> {
  const details = parseLookupState(await fetchApple(`https://itunes.apple.com/lookup?${new URLSearchParams({ id: String(id), country, entity: "software" })}`));
  if (!details) return null;
  return { ...parseAppPage(await fetchApple(`https://apps.apple.com/${country}/app/id${id}`), id), ...details };
}
