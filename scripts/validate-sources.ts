// Fase 0: ¿qué fuente refleja el orden que enseña la web de la App Store?
// Tarda unos 5 minutos: respeta 20 peticiones por minuto en cada servidor.
import { writeFileSync } from "node:fs";
import { searchAppStore, searchItunes, searchWeb } from "@aso/apple";

const TERMS: Record<string, string[]> = {
  es: ["gastos", "recetas", "meditación", "calendario", "escáner pdf", "ayuno intermitente", "aprender inglés", "lista de la compra", "entrenamiento en casa", "control de sueño"],
  us: ["budget planner", "recipes", "meditation", "calendar", "pdf scanner", "intermittent fasting", "learn spanish", "grocery list", "home workout", "sleep tracker"],
  mx: ["finanzas personales", "recetas de cocina", "clima", "agenda", "editor de fotos", "contador de calorías", "notas", "juegos sin internet", "rutinas de gym", "transporte"],
};
const shared = ["habit tracker", "vpn", "podcast", "yoga", "chess", "piano", "qr", "widgets", "pomodoro", "journal", "bible", "golf", "tarot", "sudoku", "invoice", "plants", "weather radar", "karaoke", "drawing", "flashcards"];
const jobs = Object.entries(TERMS).flatMap(([country, terms]) => [...terms, ...shared].map((term) => ({ country, term })));

const sameStart = (a: number[], b: number[]) => a.slice(0, 10).every((id, i) => id === b[i]);
const common = (a: number[], b: number[]) => a.slice(0, 10).filter((id) => b.slice(0, 10).includes(id)).length;

const rows = await Promise.all(jobs.map(async ({ country, term }) => {
  const [web, store, itunes] = await Promise.allSettled([searchWeb(term, country), searchAppStore(term, country), searchItunes(term, country)]);
  if (web.status === "rejected" || store.status === "rejected" || itunes.status === "rejected" || web.value.length < 10) {
    const reason = [web, store, itunes].map((r) => (r.status === "rejected" ? String(r.reason) : "")).filter(Boolean).join("; ");
    return { country, term, error: reason || "la web devolvió menos de 10 apps" };
  }
  return {
    country, term,
    storeSame: sameStart(web.value, store.value.ids), storeCommon: common(web.value, store.value.ids), storeDepth: store.value.ids.length,
    itunesSame: sameStart(web.value, itunes.value.ids), itunesCommon: common(web.value, itunes.value.ids), itunesDepth: itunes.value.ids.length,
    differs: sameStart(web.value, store.value.ids) ? undefined : { web: web.value.slice(0, 10), store: store.value.ids.slice(0, 10) },
  };
}));

for (const country of Object.keys(TERMS)) {
  const all = rows.filter((row) => row.country === country);
  const ok = all.filter((row) => !("error" in row));
  const avg = (key: "storeCommon" | "itunesCommon" | "storeDepth" | "itunesDepth") => (ok.reduce((sum, row) => sum + (row[key] ?? 0), 0) / ok.length).toFixed(1);
  console.log(country, `válidas ${ok.length}/${all.length}`,
    `| App Store: orden idéntico ${ok.filter((r) => r.storeSame).length}, comunes ${avg("storeCommon")}/10, profundidad ${avg("storeDepth")}`,
    `| iTunes: orden idéntico ${ok.filter((r) => r.itunesSame).length}, comunes ${avg("itunesCommon")}/10, profundidad ${avg("itunesDepth")}`);
}
for (const row of rows) if ("error" in row) console.log("ERROR", row.country, row.term, row.error);
const out = process.argv[2];
if (out) writeFileSync(out, JSON.stringify(rows, null, 1));
