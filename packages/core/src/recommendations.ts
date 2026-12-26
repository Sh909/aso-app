import { type DayCheck, addDays } from "./index.ts";
import { type Listing, coverageOf, lintListing } from "./listing.ts";
import { localeOf } from "./locales.ts";

export interface KeywordFacts {
  term: string;
  country: string;
  /** Comprobaciones válidas de la fuente principal, en orden de fecha. */
  history: readonly DayCheck[];
  opportunity: number | null;
  brand: boolean;
}
export interface RivalFacts { name: string; id: number; history: (term: string, country: string) => readonly DayCheck[] }
export interface LiveListing { listing: Listing; since: string }
export interface Facts {
  today: string;
  keywords: readonly KeywordFacts[];
  rivals: readonly RivalFacts[];
  /** Ficha publicada por idioma. */
  live: Readonly<Record<string, LiveListing>>;
}
export type Rule = "promote" | "fix-listing" | "drop" | "overtaken" | "replace" | "localize";
export interface Recommendation {
  /** Estable entre días, para recordar las descartadas. */
  key: string;
  rule: Rule;
  /** 0-100, solo para ordenar. */
  impact: number;
  locale: string | null;
  title: string;
  detail: string;
}

const GOOD_OPPORTUNITY = 40;
const LOCALIZE_OPPORTUNITY = 50;
const REPLACE_AFTER_DAYS = 30;
const MIN_CHECKS_TO_REPLACE = 10;
/** Puesto con el que se compara una app que no aparece. */
const ABSENT = 251;

const place = (check: DayCheck): number => check.position ?? ABSENT;
const median = (values: number[]): number => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!;
const between = (history: readonly DayCheck[], from: string, to: string) => history.filter((check) => check.day >= from && check.day <= to);
const placeText = (value: number): string => (value >= ABSENT ? "fuera de los resultados" : `puesto ${value}`);

/** Reglas fijas: con los mismos datos, siempre las mismas recomendaciones. */
export function recommend(facts: Facts): Recommendation[] {
  const { today } = facts;
  const result: Recommendation[] = [];
  const recentFrom = addDays(today, -4);

  for (const { term, country, history, opportunity, brand } of facts.keywords) {
    const locale = localeOf(country);
    const live = locale ? facts.live[locale] : undefined;
    const id = `${country}:${term}`;
    const latest = history.at(-1);
    if (!latest || latest.day < recentFrom) continue;
    const position = latest.position;

    if (live && !brand && position !== null && position >= 11 && position <= 30 && (opportunity ?? 0) >= GOOD_OPPORTUNITY) {
      const { where } = coverageOf(term, { ...live.listing, keywords: null });
      if (where === "missing") {
        result.push({ key: `promote:${id}`, rule: "promote", impact: opportunity!, locale, title: `Lleva «${term}» al nombre o al subtítulo`, detail: `Estás en el puesto ${position} (${country.toUpperCase()}) con oportunidad ${opportunity}, y no aparece completa en ninguno de los dos.` });
      }
    }

    // Tres mediciones recientes, todas peores que lo habitual de la semana anterior: no es ruido de un día.
    const recent = between(history, recentFrom, today).slice(-3);
    const before = between(history, addDays(today, -14), addDays(today, -5));
    if (recent.length === 3 && before.length >= 3) {
      const usual = median(before.map(place));
      const now = median(recent.map(place));
      const fall = now - usual;
      if (usual <= 50 && fall >= Math.max(5, usual * 0.3) && recent.every((check) => place(check) > usual)) {
        result.push({ key: `drop:${id}:${before[0]!.day.slice(0, 7)}`, rule: "drop", impact: Math.min(100, 50 + fall), locale, title: `Has caído en «${term}»`, detail: `De ${placeText(usual)} a ${placeText(now)} (${country.toUpperCase()}), mantenido en las tres últimas mediciones. Revisa si cambiaste la ficha o si ha entrado un competidor.` });
      }
    }

    for (const rival of facts.rivals) {
      const theirs = rival.history(term, country);
      const theirNow = theirs.at(-1);
      const theirThen = between(theirs, addDays(today, -10), addDays(today, -7)).at(-1);
      const myThen = between(history, addDays(today, -10), addDays(today, -7)).at(-1);
      if (!theirNow || theirNow.day !== latest.day || theirNow.position === null || !theirThen || !myThen || myThen.position === null || myThen.position > 50) continue;
      if (place(theirThen) > myThen.position && theirNow.position < place(latest)) {
        result.push({ key: `overtaken:${id}:${rival.id}`, rule: "overtaken", impact: Math.max(30, opportunity ?? 30), locale, title: `${rival.name} te ha adelantado en «${term}»`, detail: `Está en el puesto ${theirNow.position} y tú, ${position === null ? "fuera de los resultados" : `en el ${position}`} (${country.toUpperCase()}). Hace una semana ibas por delante.` });
      }
    }

    if (live && live.since <= addDays(today, -REPLACE_AFTER_DAYS) && coverageOf(term, live.listing).where !== "missing") {
      const month = between(history, addDays(today, -REPLACE_AFTER_DAYS), today);
      if (month.length >= MIN_CHECKS_TO_REPLACE && month.every((check) => check.position === null)) {
        result.push({ key: `replace:${id}`, rule: "replace", impact: 35, locale, title: `Sustituye «${term}»`, detail: `Lleva más de ${REPLACE_AFTER_DAYS} días en tu ficha y no has aparecido ni una vez (${country.toUpperCase()}). Ese espacio puede servir para otra palabra.` });
      }
    }
  }

  const brands = facts.keywords.filter((keyword) => keyword.brand).map((keyword) => keyword.term);
  for (const [locale, { listing }] of Object.entries(facts.live)) {
    const issues = lintListing(listing, brands);
    if (issues.length === 0) continue;
    const serious = issues.some((issue) => issue.level === "error");
    result.push({ key: `fix-listing:${locale}:${issues.map((issue) => issue.code).sort().join("+")}`, rule: "fix-listing", impact: serious ? 90 : 45, locale, title: serious ? "Corrige tu ficha" : "Aprovecha mejor tu ficha", detail: issues.map((issue) => issue.text).join(" ") });
  }

  if (Object.keys(facts.live).length > 0) {
    const missing = Map.groupBy(
      facts.keywords.filter((keyword) => !keyword.brand && (keyword.opportunity ?? 0) >= LOCALIZE_OPPORTUNITY),
      (keyword) => localeOf(keyword.country),
    );
    for (const [locale, keywords] of missing) {
      if (!locale || facts.live[locale]) continue;
      result.push({ key: `localize:${locale}`, rule: "localize", impact: Math.max(...keywords.map((keyword) => keyword.opportunity!)), locale, title: "Crea la ficha de este idioma", detail: `Hay buenas oportunidades sin ficha registrada aquí: ${keywords.slice(0, 5).map((keyword) => `«${keyword.term}»`).join(", ")}.` });
    }
  }
  return result.sort((a, b) => b.impact - a.impact || a.key.localeCompare(b.key));
}
