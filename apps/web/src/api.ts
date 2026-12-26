import { type AlertData, type Change, type DayCheck, type Factor, type Impact, type Listing, type ListingChange, type LiveListing, translateMessage } from "@aso/core";
import { currentLang, dateLocale, t } from "./i18n.ts";

export interface App { id: number; name: string; seller: string | null; icon: string | null; country: string; rating: number | null; ratingCount: number | null; keywordCount: number; own: boolean }
export interface Alert { id: number; appId: number | null; app: string | null; day: string; read: boolean; data: AlertData }
export interface Keyword {
  id: number; term: string; country: string; error: string | null; history: DayCheck[];
  latest: (DayCheck & { source: "appstore" | "itunes"; checkedAt: string }) | null;
  change1: Change; change7: Change; change30: Change;
  evaluation: Evaluation | null; opportunity: number | null;
}
export interface Progress { running: boolean; total: number; done: number; failed: number; message: string | null }
export interface Top { source: string | null; checkedAt?: string; apps: { position: number; id: number; name: string | null; icon: string | null; seller: string | null; rating: number | null; ratingCount: number | null }[] }

export interface Evaluation { popularity: number | null; popularitySource: "estimate" | "apple"; difficulty: number; factors: Factor[]; brand: boolean }
export interface ResearchItem { id: number; seed: string; country: string; createdAt: string }
export interface ResearchProgress extends Progress { researchId: number | null }
export interface ResearchRow { id: number; term: string; country: string; origin: "seed" | "hint" | "title"; error: string | null; evaluation: Evaluation | null; opportunity: number | null; position: number | null; tracked: boolean }
export interface GapRow { id: number; term: string; country: string; mine: number | null; theirs: number; tracked: boolean; evaluation: Evaluation | null; opportunity: number | null }

export interface ChangeRow extends ListingChange { impact: Impact[]; others: string[] }
export type Listings = Record<string, { draft: Listing | null; live: LiveListing | null }>;

const both = (type: "language" | "region") => ({ es: new Intl.DisplayNames("es", { type }), en: new Intl.DisplayNames("en", { type }) });
const languages = both("language");
export const localeName = (code: string): string => languages[currentLang()].of(code) ?? code;

/** Mensaje del servidor en el idioma elegido. */
export const translated = (text: string): string => translateMessage(text, currentLang());

export const message = (error: unknown): string => translated(error instanceof Error ? error.message : String(error));

export async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }) });
  } catch {
    throw new Error(t("No hay conexión con el servidor local. ¿Sigue en marcha?", "Can't reach the local server. Is it still running?"));
  }
  if (response.status === 204) return undefined as T;
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error((json as { error?: string } | null)?.error ?? `Error ${response.status}`);
  return json as T;
}

const names = both("region");
export const countryName = (code: string): string => (code === "xk" ? "Kosovo" : (names[currentLang()].of(code.toUpperCase()) ?? code));
export const formatDay = (day: string): string => new Date(`${day}T12:00:00`).toLocaleDateString(dateLocale(), { day: "numeric", month: "short" });
