import { fetchApple } from "./gate.ts";

/** Reseña pública. No se guarda quién la escribió: no hace falta para analizarla. */
export interface PublicReview { id: string; rating: number; title: string; body: string; version: string; /** Fecha ISO. */ writtenAt: string }

const label = (value: unknown): string => {
  const text = (value as { label?: unknown } | undefined)?.label;
  return typeof text === "string" ? text : "";
};

export function parseReviews(body: string): PublicReview[] {
  const feed = (JSON.parse(body) as { feed?: { entry?: unknown } }).feed;
  if (!feed) throw new Error("Formato inesperado en las reseñas de la App Store");
  // Con una sola reseña, Apple envía un objeto en lugar de una lista.
  const entries = (feed.entry === undefined ? [] : [feed.entry].flat()) as Record<string, unknown>[];
  return entries.map((entry) => {
    const review = { id: label(entry.id), rating: Number(label(entry["im:rating"])), title: label(entry.title), body: label(entry.content), version: label(entry["im:version"]), writtenAt: label(entry.updated) };
    if (!review.id || !(review.rating >= 1 && review.rating <= 5) || Number.isNaN(Date.parse(review.writtenAt))) throw new Error("Formato inesperado en las reseñas de la App Store");
    return review;
  });
}

const PAGE = 50;
const MAX_PAGES = 4;

/** Reseñas más recientes de un país, hasta 200. Deja de pedir páginas al llegar a una ya conocida. */
export async function fetchReviews(id: number, country: string, known: (reviewId: string) => boolean = () => false): Promise<PublicReview[]> {
  const found: PublicReview[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const batch = parseReviews(await fetchApple(`https://itunes.apple.com/${country}/rss/customerreviews/page=${page}/id=${id}/sortby=mostrecent/json`));
    found.push(...batch);
    if (batch.length < PAGE || batch.some((review) => known(review.id))) break;
  }
  return found;
}
