import { type DayCheck, addDays } from "./index.ts";
import type { TrackedField } from "./impact.ts";
import { type Lang, say } from "./lang.ts";
import { type KeywordFacts, sustainedDrop } from "./recommendations.ts";

/** Se guardan los datos, no el texto: así se leen en cualquier idioma. */
export type AlertData =
  | { kind: "drop"; term: string; country: string; from: number; to: number | null }
  | { kind: "top10-in" | "top10-out"; term: string; country: string; from: number | null; to: number | null }
  | { kind: "listing"; country: string; fields: TrackedField[] }
  | { kind: "reviews"; country: string; count: number; lowest: number }
  | { kind: "failing"; failed: number };
/** `key` identifica el asunto, para no avisar de lo mismo cada día. */
export interface NewAlert { key: string; data: AlertData }

const TOP = 10;
/** Salto mínimo desde el puesto habitual: sin él, oscilar entre el 9 y el 12 avisaría sin parar. */
const JUMP = 3;
const place = (check: DayCheck): number => check.position ?? Infinity;
const inTop = (check: DayCheck): boolean => check.position !== null && check.position <= TOP;

/** Avisos de posición. Solo con el dato de hoy y si el cambio se confirma en dos mediciones seguidas. */
export function rankingAlerts(keywords: readonly Pick<KeywordFacts, "term" | "country" | "history">[], today: string): NewAlert[] {
  const result: NewAlert[] = [];
  for (const { term, country, history } of keywords) {
    if (history.at(-1)?.day !== today) continue;
    const now = history.slice(-2);
    // El puesto habitual, no el de ayer: así cuenta también quien sube poco a poco.
    const before = history.slice(0, -2).filter((check) => check.day >= addDays(today, -14)).map(place).sort((a, b) => a - b);
    if (now.length === 2 && now[0]!.day >= addDays(today, -4) && before.length >= 2) {
      const usual = before[Math.floor((before.length - 1) / 2)]!;
      const entered = usual > TOP && now.every(inTop) && usual - Math.max(...now.map(place)) >= JUMP;
      const left = usual <= TOP && !now.some(inTop) && Math.min(...now.map(place)) - usual >= JUMP;
      if (entered || left) {
        const kind = entered ? "top10-in" : "top10-out";
        result.push({ key: `top10:${country}:${term}`, data: { kind, term, country, from: usual === Infinity ? null : usual, to: now[1]!.position } });
        continue;
      }
    }
    const drop = sustainedDrop(history, today);
    if (drop) result.push({ key: `drop:${country}:${term}`, data: { kind: "drop", term, country, ...drop } });
  }
  return result;
}

const FIELDS: Record<TrackedField, readonly [string, string]> = {
  title: ["nombre", "name"], subtitle: ["subtítulo", "subtitle"], keywords: ["keywords", "keywords"], description: ["descripción", "description"],
  icon: ["icono", "icon"], screenshots: ["capturas", "screenshots"], price: ["precio", "price"], version: ["versión", "version"],
};

export function alertText(data: AlertData, app: string | null, lang: Lang): string {
  const t = say(lang);
  const place = (value: number | null) => (value === null ? t("fuera de los resultados", "outside the results") : t(`puesto ${value}`, `rank ${value}`));
  const name = app ?? "App Store";
  switch (data.kind) {
    case "drop": return t(`${name} cae en «${data.term}» (${data.country.toUpperCase()}): de ${place(data.from)} a ${place(data.to)}.`, `${name} dropped for “${data.term}” (${data.country.toUpperCase()}): from ${place(data.from)} to ${place(data.to)}.`);
    case "top10-in": return t(`${name} entra entre las diez primeras en «${data.term}» (${data.country.toUpperCase()}): ${place(data.to)}.`, `${name} entered the top ten for “${data.term}” (${data.country.toUpperCase()}): ${place(data.to)}.`);
    case "top10-out": return t(`${name} sale de las diez primeras en «${data.term}» (${data.country.toUpperCase()}): ${place(data.to)}.`, `${name} left the top ten for “${data.term}” (${data.country.toUpperCase()}): ${place(data.to)}.`);
    case "listing": {
      const fields = data.fields.map((field) => t(...FIELDS[field])).join(", ");
      return t(`${name} ha cambiado su ficha (${data.country.toUpperCase()}): ${fields}.`, `${name} changed its listing (${data.country.toUpperCase()}): ${fields}.`);
    }
    case "reviews": return data.count === 1
      ? t(`${name} tiene una reseña nueva de ${data.lowest} ★ (${data.country.toUpperCase()}).`, `${name} has a new ${data.lowest} ★ review (${data.country.toUpperCase()}).`)
      : t(`${name} tiene ${data.count} reseñas nuevas de 1 o 2 ★ (${data.country.toUpperCase()}).`, `${name} has ${data.count} new 1 or 2 ★ reviews (${data.country.toUpperCase()}).`);
    case "failing": return t(`Apple lleva dos días sin dar datos: hoy han fallado ${data.failed} consultas. Puede que el servicio haya cambiado o que no haya conexión.`, `No data from Apple for two days: ${data.failed} requests failed today. The service may have changed, or there is no connection.`);
  }
}
