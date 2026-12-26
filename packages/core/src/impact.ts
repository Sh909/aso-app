import { type DayCheck, addDays } from "./index.ts";
import { coverageOf } from "./listing.ts";

export const TRACKED_FIELDS = ["title", "subtitle", "keywords", "description", "icon", "screenshots", "price", "version"] as const;
export type TrackedField = (typeof TRACKED_FIELDS)[number];
export interface FieldChange { field: TrackedField; before: string; after: string }
export interface ListingChange {
  country: string;
  /** Día en que se vio por primera vez. */
  day: string;
  /** Último día en que se vio la versión anterior: el cambio ocurrió entre ambos. */
  previousDay: string;
  fields: FieldChange[];
}

export interface ImpactKeyword {
  term: string;
  country: string;
  popularity: number | null;
  history: readonly DayCheck[];
}
export interface ImpactRow {
  term: string;
  before: number | null;
  after: number | null;
  /** El cambio añadió o quitó esta palabra del texto. */
  touched: boolean;
}
export interface Impact {
  days: number;
  /** Fecha a partir de la cual se puede calcular. */
  readyOn: string;
  /** Null si aún no toca o faltan mediciones. */
  result: { rows: ImpactRow[]; improved: number; worsened: number; same: number; visibilityBefore: number; visibilityAfter: number } | null;
}

export const IMPACT_DAYS = [7, 14, 28] as const;
/** Palabras sin popularidad: cuentan poco, pero cuentan. */
const UNKNOWN_POPULARITY = 20;
const ABSENT = Infinity;

/** Cuánto se ve un puesto: 1 el primero, 0,5 el tercero, 0,29 el décimo, 0 fuera de los 100 primeros. */
const seen = (position: number | null): number => (position === null || position > 100 ? 0 : 1 / Math.log2(position + 1));

/** De 0 a 100: qué parte de la visibilidad máxima se consigue, dando más peso a lo más popular. */
export function visibility(rows: readonly { position: number | null; popularity: number | null }[]): number {
  const weight = (row: { popularity: number | null }) => row.popularity ?? UNKNOWN_POPULARITY;
  const total = rows.reduce((sum, row) => sum + weight(row), 0);
  return total === 0 ? 0 : Math.round((1000 * rows.reduce((sum, row) => sum + weight(row) * seen(row.position), 0)) / total) / 10;
}

/** Mediana de los puestos de un periodo; undefined si no hay suficientes mediciones. */
function typical(history: readonly DayCheck[], from: string, to: string, minimum: number): number | null | undefined {
  const places = history.filter((check) => check.day >= from && check.day <= to).map((check) => check.position ?? ABSENT).sort((a, b) => a - b);
  if (places.length < minimum) return undefined;
  const middle = places[Math.floor((places.length - 1) / 2)]!;
  return middle === ABSENT ? null : middle;
}

/** Compara la semana anterior a un cambio con los tres días previos a cumplirse cada plazo. */
export function measureImpact(change: ListingChange, keywords: readonly ImpactKeyword[], today: string): Impact[] {
  const texts = change.fields.filter((field) => field.field === "title" || field.field === "subtitle" || field.field === "keywords");
  const covers = (term: string, side: "before" | "after") => texts.map((field) => coverageOf(term, { title: field[side], subtitle: "", keywords: null }).missing.length);
  const touched = (term: string) => {
    const after = covers(term, "after");
    return covers(term, "before").some((missing, i) => missing !== after[i]);
  };
  return IMPACT_DAYS.map((days) => {
    const readyOn = addDays(change.day, days);
    if (today < readyOn) return { days, readyOn, result: null };
    const rows: (ImpactRow & { popularity: number | null })[] = [];
    for (const { term, country, popularity, history } of keywords) {
      if (country !== change.country) continue;
      // «Antes» termina el último día en que se vio la versión anterior.
      const before = typical(history, addDays(change.previousDay, -6), change.previousDay, 2);
      const after = typical(history, addDays(readyOn, -2), readyOn, 1);
      if (before !== undefined && after !== undefined) rows.push({ term, before, after, touched: touched(term), popularity });
    }
    if (rows.length === 0) return { days, readyOn, result: null };
    const gain = (row: ImpactRow) => (row.before === row.after ? 0 : (row.before ?? ABSENT) - (row.after ?? ABSENT));
    const side = (key: "before" | "after") => visibility(rows.map((row) => ({ position: row[key], popularity: row.popularity })));
    return {
      days, readyOn,
      result: {
        rows: rows.toSorted((a, b) => Number(b.touched) - Number(a.touched) || gain(b) - gain(a) || a.term.localeCompare(b.term)).map(({ popularity: _, ...row }) => row),
        improved: rows.filter((row) => gain(row) > 0).length,
        worsened: rows.filter((row) => gain(row) < 0).length,
        same: rows.filter((row) => gain(row) === 0).length,
        visibilityBefore: side("before"), visibilityAfter: side("after"),
      },
    };
  });
}
