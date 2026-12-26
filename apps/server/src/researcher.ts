import { randomUUID } from "node:crypto";
import { type AppDetails, RateLimitedError, type SearchResult, lookupApps, searchAppStore, searchHints } from "@aso/apple";
import { type RankedApp, commonPhrases, difficulty, estimatePopularity, looksLikeBrand, normalizeTerm } from "@aso/core";
import { LOCK, LOCK_TTL_MS, type Progress, messageOf } from "./checker.ts";
import type { Keyword, Origin, Store } from "./store.ts";

const MAX_CANDIDATES = 20;
const HINTS_MAX_AGE_DAYS = 30;
const EVALUATION_MAX_AGE_DAYS = 7;

export interface AppleSources {
  search(term: string, country: string): Promise<SearchResult>;
  hints(prefix: string, country: string): Promise<string[]>;
  lookup(ids: number[], country: string): Promise<AppDetails[]>;
}
const APPLE: AppleSources = { search: searchAppStore, hints: searchHints, lookup: lookupApps };

/** A partir de una palabra, reúne candidatas y puntúa cada una. */
export class Researcher {
  progress: Progress & { researchId: number | null } = { running: false, researchId: null, total: 0, done: 0, failed: 0, message: null };
  readonly #store: Store;
  readonly #apple: AppleSources;
  readonly #owner = randomUUID();

  constructor(store: Store, apple: AppleSources = APPLE) {
    this.#store = store;
    this.#apple = apple;
  }

  /** Empieza la investigación y devuelve su número, o null si ya se está consultando a Apple. */
  start(seed: string, country: string): { id: number; finished: Promise<void> } | null {
    if (this.progress.running || !this.#store.acquireLock(LOCK, this.#owner, LOCK_TTL_MS)) return null;
    const id = this.#store.createResearch(seed, country);
    return { id, finished: this.#run(id, () => this.#candidates(id, seed, country)) };
  }

  /** Puntúa las palabras que sigue una app y aún no tienen una evaluación reciente. */
  startTracked(appId: number): { finished: Promise<void> } | null {
    if (this.progress.running || !this.#store.acquireLock(LOCK, this.#owner, LOCK_TTL_MS)) return null;
    return { finished: this.#run(null, async () => this.#store.keywordRows(appId, 1).filter((row) => !this.#store.hasFreshEvaluation(row.id, EVALUATION_MAX_AGE_DAYS))) };
  }

  async #run(id: number | null, collect: () => Promise<Keyword[]>): Promise<void> {
    const progress = { running: true, researchId: id, total: 0, done: 0, failed: 0, message: null as string | null };
    this.progress = progress;
    try {
      const candidates = await collect();
      progress.total = candidates.length;
      for (const keyword of candidates) {
        this.#keepLock();
        try {
          if (!this.#store.hasFreshEvaluation(keyword.id, EVALUATION_MAX_AGE_DAYS)) await this.#evaluate(keyword);
        } catch (error) {
          progress.failed++;
          if (id !== null) this.#store.setResearchError(id, keyword.id, messageOf(error));
          if (error instanceof RateLimitedError) throw error;
        }
        progress.done++;
      }
    } catch (error) {
      progress.message = `Puntuación detenida: ${messageOf(error)}`;
    } finally {
      this.#store.releaseLock(LOCK, this.#owner);
      progress.running = false;
    }
  }

  #keepLock(): void {
    if (!this.#store.acquireLock(LOCK, this.#owner, LOCK_TTL_MS)) throw new Error("Otra tarea ha tomado el relevo");
  }

  async #candidates(id: number, seed: string, country: string): Promise<Keyword[]> {
    const found = new Map<string, Keyword>();
    const add = (term: string, origin: Origin) => {
      const clean = normalizeTerm(term);
      // «Monefy: control de gastos» es el nombre de una app, no una búsqueda habitual.
      if (found.size >= MAX_CANDIDATES || !clean || clean.length > 100 || (origin === "hint" && /[:·|]/.test(clean)) || found.has(clean)) return;
      const keyword = this.#store.addKeyword(clean, country);
      found.set(clean, keyword);
      this.#store.addResearchKeyword(id, keyword.id, origin);
    };
    add(seed, "seed");
    const main = found.get(seed)!;
    const [hints, results] = await Promise.all([this.#hints(seed, country), this.#results(main)]);
    for (const term of hints) add(term, "hint");
    if (results.length > 0) {
      // Los nombres de las 50 primeras apps revelan cómo describe el sector lo mismo con otras palabras.
      const apps = await this.#apple.lookup(results.slice(0, 50), country);
      for (const phrase of commonPhrases(apps.map((app) => app.name))) add(phrase, "title");
    }
    return [...found.values()];
  }

  async #results(keyword: Keyword): Promise<number[]> {
    const saved = this.#store.todayResults(keyword.id);
    if (saved) return saved;
    const result = await this.#apple.search(keyword.term, keyword.country);
    // Vacío sin confirmar: no se guarda, para que no parezca una caída en el historial.
    if (result.ids.length > 0) this.#store.saveSearch(keyword, result);
    return result.ids;
  }

  async #hints(prefix: string, country: string): Promise<string[]> {
    const saved = this.#store.hints(prefix, country, HINTS_MAX_AGE_DAYS);
    if (saved) return saved;
    const terms = await this.#apple.hints(prefix, country);
    this.#store.saveHints(prefix, country, terms);
    return terms;
  }

  async #evaluate(keyword: Keyword): Promise<void> {
    const [ranked, popularity] = await Promise.all([this.#topApps(keyword), this.#popularity(keyword)]);
    const { score, factors } = difficulty(keyword.term, ranked, this.#store.now());
    this.#store.saveEvaluation(keyword.id, {
      popularity, popularitySource: "estimate", difficulty: score, factors, brand: looksLikeBrand(keyword.term, ranked),
    });
  }

  async #topApps(keyword: Keyword): Promise<RankedApp[]> {
    const ids = (await this.#results(keyword)).slice(0, 10);
    if (ids.length === 0) return [];
    const details = await this.#apple.lookup(ids, keyword.country);
    if (details.length === 0) throw new Error("Apple no devolvió los datos de las primeras apps");
    this.#store.saveAppInfo(details, keyword.country);
    const byId = new Map(details.map((app) => [app.id, app]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }

  /** Busca el prefijo más corto con el que la App Store sugiere la palabra. Null si nunca la sugiere: no hay señal. */
  async #popularity({ term, country }: Keyword): Promise<number | null> {
    const letters = [...term];
    const place = async (length: number) => {
      const terms = await this.#hints(letters.slice(0, length).join("").trimEnd(), country);
      return terms.findIndex((hint) => normalizeTerm(hint) === term) + 1;
    };
    let low = 1;
    let high = letters.length;
    let best = await place(high);
    if (best === 0) return null;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      const found = await place(middle);
      if (found > 0) [high, best] = [middle, found];
      else low = middle + 1;
    }
    return estimatePopularity(high, best);
  }
}
