// Abre la app con datos inventados, sin conectarse a Apple y sin tocar los datos reales.
import { rmSync } from "node:fs";
import { join } from "node:path";
import type { StoreState } from "@aso/apple";
import { difficulty, localDay, say, systemLang } from "@aso/core";

const file = join(import.meta.dirname, "../data/demo.sqlite");
for (const suffix of ["", "-wal", "-shm"]) rmSync(file + suffix, { force: true });
process.env.ASO_DB = file;
process.env.ASO_DEMO = "1";
process.env.PORT ??= "4601";

const { openDb } = await import("../apps/server/src/db.ts");
const { Store } = await import("../apps/server/src/store.ts");

const icon = (color: string, shape: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${color}"/><g fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">${shape}</g></svg>`)}`;
const NAMES: [name: string, seller: string, ratings: number, color: string, shape: string][] = [
  ["Pocketleaf: Budget Planner", "Pocketleaf Demo", 2140, "#0f8a6a", `<path d="M18 46C18 26 30 18 48 16c0 20-8 30-26 28M18 50l16-18"/>`],
  ["Coinharbor - Expense Tracker", "Coinharbor Demo", 48200, "#2b62d9", `<circle cx="32" cy="32" r="16"/><path d="M32 24v16"/>`],
  ["Budgetory: Money Manager", "Budgetory Demo", 15900, "#d9582b", `<path d="M18 46V30M32 46V18M46 46V36"/>`],
  ["Spendlight Budget App", "Spendlight Demo", 9300, "#8a3fd1", `<path d="M34 14 20 36h12l-2 14 14-22H32z"/>`],
  ["Tallybird: Bills & Budget", "Tallybird Demo", 6100, "#c23a6b", `<path d="M20 16h24v32l-6-4-6 4-6-4-6 4zM27 27h10"/>`],
  ["Envelopely - Budget Planner", "Envelopely Demo", 4400, "#b7860b", `<path d="M14 20h36v26H14zM14 22l18 14 18-14"/>`],
  ["Centwise Finance Tracker", "Centwise Demo", 3800, "#16808f", `<path d="M44 22a15 15 0 1 0 0 20"/>`],
  ["Homebudget Together", "Homebudget Demo", 2900, "#555e6e", `<path d="M14 32 32 16l18 16M20 30v18h24V30"/>`],
  ["Payday Planner", "Payday Demo", 1200, "#3f8f2f", `<path d="M16 20h32v28H16zM16 30h32M25 14v8M39 14v8"/>`],
  ["Savingsprout", "Savingsprout Demo", 860, "#e0752d", `<path d="M32 50V28M32 32c0-10 6-14 16-14 0 10-6 14-16 14M32 36c0-8-5-11-14-11 0 8 5 11 14 11"/>`],
  ["Monthly Budget Notes", "Notes Demo", 540, "#4a5bd0", `<path d="M20 14h24v36H20zM27 24h10M27 32h10"/>`],
];
const ids = NAMES.map((_, i) => 9_000_000_001 + i);
const [mine, rival] = ids as [number, number];

const today = new Date();
let now = today;
const daysAgo = (days: number) => { now = new Date(today); now.setDate(now.getDate() - days); };
const store = new Store(openDb(file), () => now);

daysAgo(60);
const info = NAMES.map(([name, seller, ratingCount, color, shape], i) => ({ id: ids[i]!, name, seller, ratingCount, rating: 4.3 + (i % 5) / 10, icon: icon(color, shape) }));
store.addApp(info[0]!, "us");
store.addApp(info[1]!, "us");
store.saveAppInfo(info, "us");

/** Puesto antes del cambio de nombre, puesto después, popularidad y puesto del competidor. */
const WORDS: Record<string, [number | null, number, number | null, number]> = {
  "budget planner": [38, 9, 71, 3],
  "expense tracker": [29, 24, 76, 1],
  "money manager": [44, 41, 62, 5],
  "monthly budget": [22, 12, 58, 8],
  "bill reminder": [67, 70, 49, 31],
  "household budget": [16, 6, 41, 14],
  "savings goals": [11, 11, null, 26],
  "weekly planner budget": [null, 18, 33, 40],
};
store.track(mine, Object.keys(WORDS), ["us"]);
store.track(rival, ["budget planner", "expense tracker"], ["us"]);
const research = store.createResearch("budget planner", "us");
const words = store.pending({ force: true });
for (const { id, term } of words) store.addResearchKeyword(research, id, term === "budget planner" ? "seed" : term.includes("budget") ? "hint" : "title");

const CHANGED = 20;
const state: StoreState = { title: "Pocketleaf", subtitle: "Simple money for every day", description: "Demo", icon: "/1", screenshots: ["/a", "/b"], price: "Free", version: "2.3" };
for (let day = 55; day >= 0; day--) {
  daysAgo(day);
  const live = day <= CHANGED;
  const next = live ? { ...state, title: "Pocketleaf: Budget Planner", version: "2.4" } : state;
  store.saveState(mine, "us", next);
  store.saveState(rival, "us", { ...state, title: "Coinharbor - Expense Tracker", version: "8.1" });
  if (day === 55 || day === CHANGED) store.saveListing(mine, "en-US", "live", { title: next.title, subtitle: next.subtitle, keywords: "expense,tracker,bills,savings,goals,family,spending" });
  for (const [index, word] of words.entries()) {
    if (day === 41) continue; // Un día sin medir, para enseñar el hueco.
    const [before, after, , theirs] = WORDS[word.term]!;
    // Tras el cambio las posiciones se acercan poco a poco a las nuevas, con algo de ruido fijo.
    const progress = live ? Math.min(1, (CHANGED - day + 1) / 9) : 0;
    const base = before === null ? (live ? after + (1 - progress) * 30 : null) : before + (after - before) * progress;
    const place = base === null ? null : Math.max(1, Math.round(base + 1.6 * Math.sin(day * 1.7 + index * 2)));
    const list = [...ids.slice(2), ...Array.from({ length: 180 }, (_, i) => 9_100_000_000 + i)];
    const insert = [[theirs, rival], ...(place === null ? [] : [[place, mine]])].sort((a, b) => a[0]! - b[0]!) as [number, number][];
    for (const [position, app] of insert) list.splice(position - 1, 0, app);
    store.saveSearch(word, { source: "appstore", ids: list, apps: [] });
  }
}
daysAgo(0);
for (const word of words) {
  const ranked = store.latestResults(word.id)!.ids.slice(0, 10).flatMap((id) => info.find((app) => app.id === id) ?? []);
  const { score, factors } = difficulty(word.term, ranked.map((app) => ({ ...app, releasedAt: "2021-03-01", updatedAt: localDay(now) })), now);
  store.saveEvaluation(word.id, { popularity: WORDS[word.term]![2], popularitySource: "estimate", difficulty: score, factors, brand: false });
}
store.db.close();
console.log(say(systemLang())("Demo con apps y datos inventados. No se conecta a Apple.", "Demo with made-up apps and data. It never contacts Apple."));
await import("../apps/server/src/index.ts");
