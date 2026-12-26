/**
 * Puntuaciones de 0 a 100. Son estimaciones propias para ordenar prioridades, no predicen descargas.
 * Las fórmulas están explicadas en docs/puntuaciones.md.
 */
export interface RankedApp {
  name: string;
  seller: string | null;
  rating: number | null;
  ratingCount: number | null;
  /** Fecha ISO de publicación. */
  releasedAt: string | null;
  /** Fecha ISO de la versión actual. */
  updatedAt: string | null;
}

export interface Factor { key: "strength" | "pace" | "titles" | "quality" | "activity"; weight: number; value: number }
export interface Difficulty { score: number; factors: Factor[] }

const DAY = 86_400_000;
const clamp = (value: number, low = 0, high = 1): number => Math.min(high, Math.max(low, value));

/** Minúsculas, sin acentos ni signos. Solo para comparar textos, no para buscar. */
export const simplify = (text: string): string =>
  text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const wordsOf = (text: string): string[] => simplify(text).split(" ").filter(Boolean);

// En estos sistemas de escritura las palabras no se separan con espacios.
export const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/** 1 si el título contiene la frase, 0,9 si contiene todas sus palabras y la mitad de la proporción en otro caso. */
export function titleMatch(term: string, title: string): number {
  const phrase = simplify(term);
  if (!phrase) return 0;
  const text = simplify(title);
  if (UNSPACED.test(phrase)) return text.replaceAll(" ", "").includes(phrase.replaceAll(" ", "")) ? 1 : 0;
  if (` ${text} `.includes(` ${phrase} `)) return 1;
  const titleWords = new Set(text.split(" "));
  const words = phrase.split(" ");
  const share = words.filter((word) => titleWords.has(word)).length / words.length;
  return share === 1 ? 0.9 : share / 2;
}

/** Dificultad de entrar entre los primeros, según las diez primeras apps. */
export function difficulty(term: string, ranked: readonly RankedApp[], now: Date): Difficulty {
  const top = ranked.slice(0, 10);
  if (top.length === 0) return { score: 0, factors: [] };
  // El primer puesto pesa más que el décimo.
  const weights = top.map((_, i) => 1 / (i + 2));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const average = (value: (app: RankedApp) => number) => top.reduce((sum, app, i) => sum + value(app) * weights[i]!, 0) / total;
  const ageInDays = (date: string | null) => (date && !Number.isNaN(Date.parse(date)) ? Math.max(1, (now.getTime() - Date.parse(date)) / DAY) : null);

  const factors: Factor[] = [
    // Un millón de valoraciones = 1.
    { key: "strength", weight: 0.4, value: average((app) => clamp(Math.log10(1 + (app.ratingCount ?? 0)) / 6)) },
    // Unas 300 valoraciones al día = 1.
    { key: "pace", weight: 0.2, value: average((app) => clamp(Math.log10(1 + (app.ratingCount ?? 0) / (ageInDays(app.releasedAt) ?? 365)) / 2.5)) },
    { key: "titles", weight: 0.25, value: average((app) => titleMatch(term, app.name)) },
    // Con pocas valoraciones, la nota no dice casi nada.
    { key: "quality", weight: 0.1, value: average((app) => clamp(((app.rating ?? 0) - 3) / 2) * clamp((app.ratingCount ?? 0) / 50)) },
    { key: "activity", weight: 0.05, value: average((app) => ((ageInDays(app.updatedAt) ?? Infinity) <= 90 ? 1 : 0)) },
  ];
  const raw = factors.reduce((sum, factor) => sum + factor.weight * factor.value, 0);
  // Con menos de diez rivales quedan puestos libres.
  return { score: Math.round(100 * raw * (top.length / 10)), factors };
}

/**
 * Popularidad estimada por el autocompletado: cuantas menos letras hacen falta para que
 * la App Store sugiera la palabra, más se busca. `place` es su puesto en la lista (desde 1).
 */
export function estimatePopularity(letters: number, place: number): number {
  return Math.round(clamp(100 * 0.84 ** (letters - 1) * (1 - 0.02 * (place - 1)), 5, 100));
}

/** Mucha demanda y poca competencia. Vale menos si ya se está entre los tres primeros. */
export function opportunity(popularity: number | null, difficultyScore: number | null, position: number | null): number | null {
  if (popularity === null || difficultyScore === null) return null;
  const owned = position !== null && position <= 3 ? 0.4 : 1;
  return Math.round(Math.sqrt(popularity * (100 - difficultyScore)) * owned);
}

/**
 * ¿Parece el nombre de otra app? Sus palabras están en la marca o el vendedor de la primera
 * y casi ninguna otra app usa la primera de ellas, que suele ser la distintiva («google maps»).
 */
export function looksLikeBrand(term: string, ranked: readonly Pick<RankedApp, "name" | "seller">[]): boolean {
  const [leader, ...others] = ranked.slice(0, 10);
  const phrase = simplify(term);
  if (!leader || !phrase) return false;
  const brand = simplify(leader.name.split(/[:|·–—]| - /)[0] ?? "");
  const owner = new Set([...brand.split(" "), ...wordsOf(leader.seller ?? "")]);
  if (!phrase.split(" ").every((word) => owner.has(word))) return false;
  const first = phrase.split(" ")[0]!;
  return others.filter((app) => app.seller !== leader.seller && titleMatch(first, app.name) === 1).length < 2;
}

/** Partículas que no aportan significado a una búsqueda. */
export const EDGE_WORDS = new Set(
  ("a al con de del e el en la las lo los mi mis o para por sin su tu un una y tus app apps " +
    "an and by for from in my of on or the to with your free pro plus " +
    "au aux avec et le les pour sur und der die das fur mit von da do dos das e em o os para com um uma il gli di per su").split(" "),
);

/** Frases distintas de una a tres palabras que no empiezan ni acaban en una de `edges`. */
export function phrasesIn(text: string, edges: ReadonlySet<string> = EDGE_WORDS): Set<string> {
  const found = new Set<string>();
  // La puntuación separa frases: «Monefy: Control de gastos» no contiene «monefy control».
  for (const part of text.normalize("NFC").toLowerCase().split(/[^\p{L}\p{N}\p{M}\s'’]+/u)) {
    const words = part.split(/\s+/).filter(Boolean);
    const edge = words.map((word) => edges.has(simplify(word)) || edges.has(simplify(word.replace(/['’]/g, ""))));
    for (let size = 1; size <= 3; size++) {
      for (let i = 0; i + size <= words.length; i++) {
        if (edge[i] || edge[i + size - 1]) continue;
        const phrase = words.slice(i, i + size).join(" ");
        if (phrase.length >= 3 && !/^\d+$/.test(phrase)) found.add(phrase);
      }
    }
  }
  return found;
}

/** Frases que se repiten en los nombres de varias apps, de más a menos frecuentes. */
export function commonPhrases(names: readonly string[], minimum = 3): string[] {
  const counts = new Map<string, number>();
  for (const name of names) {
    for (const phrase of phrasesIn(name)) counts.set(phrase, (counts.get(phrase) ?? 0) + 1);
  }
  const kept = [...counts].filter(([, count]) => count >= minimum);
  return kept
    // Sobra «control» si siempre aparece dentro de «control de gastos».
    .filter(([phrase, count]) => !kept.some(([longer, times]) => longer !== phrase && times === count && ` ${longer} `.includes(` ${phrase} `)))
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length || a[0].localeCompare(b[0]))
    .map(([phrase]) => phrase);
}
