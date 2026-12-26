import type { DatabaseSync } from "node:sqlite";
import type { AppInfo, SearchResult, Source } from "@aso/apple";
import { type Change, type DayCheck, type Factor, type Listing, type LiveListing, type Recommendation, addDays, changeSince, localDay, opportunity, recommend } from "@aso/core";

export interface Keyword { id: number; term: string; country: string }
export interface AppRow extends AppInfo { country: string; keywordCount: number }
export interface KeywordRow extends Keyword {
  /** Última comprobación válida, o null si nunca la hubo. */
  latest: (DayCheck & { source: Source; checkedAt: string }) | null;
  /** Error del último intento, si fue posterior a la última comprobación válida. */
  error: string | null;
  change1: Change; change7: Change; change30: Change;
  history: DayCheck[];
  evaluation: Evaluation | null;
  opportunity: number | null;
}
export interface LocaleListings { draft: Listing | null; live: LiveListing | null }
export type Origin = "seed" | "hint" | "title";
export interface Evaluation { popularity: number | null; popularitySource: "estimate" | "apple"; difficulty: number; factors: Factor[]; brand: boolean }
export interface Research { id: number; seed: string; country: string; createdAt: string }
export interface ResearchRow extends Keyword {
  origin: Origin; error: string | null; evaluation: Evaluation | null;
  opportunity: number | null; position: number | null; tracked: boolean;
}
export interface GapRow extends Keyword { mine: number | null; theirs: number; tracked: boolean; evaluation: Evaluation | null; opportunity: number | null }
interface EvaluationColumns { popularity: number | null; popularity_source: "estimate" | "apple"; difficulty: number | null; factors: string; brand: number }
interface SearchRow { keyword_id: number; day: string; checked_at: string; source: Source; result_ids: string }

export class Store {
  readonly db: DatabaseSync;
  readonly now: () => Date;
  constructor(db: DatabaseSync, now: () => Date = () => new Date()) {
    this.db = db;
    this.now = now;
  }

  #transaction(work: () => void): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      work();
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  saveAppInfo(apps: AppInfo[], country: string): void {
    const insert = this.db.prepare(`
      INSERT INTO app_info (id, country, name, seller, icon, rating, rating_count, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id, country) DO UPDATE SET name = excluded.name, seller = excluded.seller, icon = excluded.icon,
        rating = excluded.rating, rating_count = excluded.rating_count, updated_at = excluded.updated_at`);
    const at = this.now().toISOString();
    this.#transaction(() => {
      for (const app of apps) insert.run(app.id, country, app.name, app.seller, app.icon, app.rating, app.ratingCount, at);
    });
  }

  appInfo(ids: number[], country: string): Map<number, AppInfo> {
    const rows = this.db.prepare(`
      SELECT id, name, seller, icon, rating, rating_count AS ratingCount FROM app_info
      WHERE country = ? AND id IN (SELECT value FROM json_each(?))`).all(country, JSON.stringify(ids)) as unknown as AppInfo[];
    return new Map(rows.map((row) => [row.id, { ...row }]));
  }

  addApp(app: AppInfo, country: string): void {
    this.saveAppInfo([app], country);
    this.db.prepare("INSERT INTO apps (id, country, added_at) VALUES (?, ?, ?) ON CONFLICT (id) DO NOTHING").run(app.id, country, this.now().toISOString());
  }

  removeApp(id: number): boolean {
    return this.db.prepare("DELETE FROM apps WHERE id = ?").run(id).changes > 0;
  }

  apps(): AppRow[] {
    return this.db.prepare(`
      SELECT apps.id, apps.country, name, seller, icon, rating, rating_count AS ratingCount,
        (SELECT count(*) FROM tracked WHERE app_id = apps.id) AS keywordCount
      FROM apps JOIN app_info ON app_info.id = apps.id AND app_info.country = apps.country
      ORDER BY apps.added_at`).all() as unknown as AppRow[];
  }

  hasApp(id: number): boolean {
    return this.db.prepare("SELECT 1 FROM apps WHERE id = ?").get(id) !== undefined;
  }

  track(appId: number, terms: string[], countries: string[]): number {
    let added = 0;
    const keyword = this.db.prepare("INSERT INTO keywords (term, country) VALUES (?, ?) ON CONFLICT DO NOTHING");
    const link = this.db.prepare(`
      INSERT INTO tracked (app_id, keyword_id, added_at) SELECT ?, id, ? FROM keywords WHERE term = ? AND country = ?
      ON CONFLICT DO NOTHING`);
    this.#transaction(() => {
      for (const term of terms) for (const country of countries) {
        keyword.run(term, country);
        added += Number(link.run(appId, this.now().toISOString(), term, country).changes);
      }
    });
    return added;
  }

  /** Deja de seguir la palabra. El historial se conserva por si se vuelve a añadir. */
  untrack(appId: number, keywordId: number): boolean {
    return this.db.prepare("DELETE FROM tracked WHERE app_id = ? AND keyword_id = ?").run(appId, keywordId).changes > 0;
  }

  /** Palabras por comprobar. Sin `force`, solo las que hoy aún no tienen un dato válido de la fuente principal. */
  pending(options: { appId?: number; force?: boolean } = {}): Keyword[] {
    return this.db.prepare(`
      SELECT DISTINCT keywords.id, term, country FROM keywords JOIN tracked ON keyword_id = keywords.id
      WHERE (:app IS NULL OR app_id = :app) AND (:force = 1 OR NOT EXISTS (
        SELECT 1 FROM searches WHERE searches.keyword_id = keywords.id AND day = :day AND status = 'ok' AND source = 'appstore'))
      ORDER BY keywords.id`)
      .all({ app: options.appId ?? null, force: options.force ? 1 : 0, day: localDay(this.now()) }) as unknown as Keyword[];
  }

  saveSearch(keyword: Keyword, result: SearchResult): void {
    this.saveAppInfo(result.apps, keyword.country);
    const at = this.now();
    this.db.prepare("INSERT INTO searches (keyword_id, day, checked_at, status, source, result_ids) VALUES (?, ?, ?, 'ok', ?, ?)")
      .run(keyword.id, localDay(at), at.toISOString(), result.source, JSON.stringify(result.ids));
  }

  saveError(keyword: Keyword, message: string): void {
    const at = this.now();
    this.db.prepare("INSERT INTO searches (keyword_id, day, checked_at, status, error) VALUES (?, ?, ?, 'error', ?)")
      .run(keyword.id, localDay(at), at.toISOString(), message);
  }

  /** Palabras que sigue `appId`, con los puestos de `subject` (la propia app u otra). */
  keywordRows(appId: number, days = 90, subject = appId): KeywordRow[] {
    const keywords = this.db.prepare(`
      SELECT keywords.id, term, country, popularity, popularity_source, difficulty, factors, brand
      FROM keywords JOIN tracked ON tracked.keyword_id = keywords.id LEFT JOIN evaluations ON evaluations.keyword_id = keywords.id
      WHERE app_id = ? ORDER BY country, term`).all(appId) as unknown as (Keyword & EvaluationColumns)[];
    const searches = this.db.prepare(`
      SELECT searches.keyword_id, day, checked_at, source, result_ids FROM searches
      JOIN tracked ON tracked.keyword_id = searches.keyword_id AND app_id = ?
      WHERE status = 'ok' AND day >= ? ORDER BY searches.id`)
      .all(appId, addDays(localDay(this.now()), -days)) as unknown as SearchRow[];
    const errors = new Map((this.db.prepare(`
      SELECT keyword_id, error FROM searches WHERE status = 'error' AND id IN (SELECT max(id) FROM searches GROUP BY keyword_id)`)
      .all() as unknown as { keyword_id: number; error: string }[]).map((row) => [row.keyword_id, row.error]));

    const byKeyword = Map.groupBy(searches, (row) => row.keyword_id);
    return keywords.map((keyword) => {
      const rows = byKeyword.get(keyword.id) ?? [];
      const toCheck = (row: SearchRow): DayCheck => {
        const ids = JSON.parse(row.result_ids) as number[];
        const index = ids.indexOf(subject);
        return { day: row.day, position: index === -1 ? null : index + 1, depth: ids.length };
      };
      // La gráfica y los cambios usan solo la fuente principal: la de respaldo ordena distinto.
      const perDay = new Map(rows.filter((row) => row.source === "appstore").map((row) => [row.day, row]));
      const history = [...perDay.values()].map(toCheck);
      // Un dato de respaldo solo se enseña si hoy no hay uno mejor.
      const last = rows.at(-1);
      const best = last && (perDay.get(last.day) ?? last);
      const comparable = best?.source === "appstore" ? history : [];
      const evaluation = this.#evaluation(keyword);
      return {
        id: keyword.id, term: keyword.term, country: keyword.country, evaluation,
        opportunity: evaluation && opportunity(evaluation.popularity, evaluation.difficulty, best ? toCheck(best).position : null),
        latest: best ? { ...toCheck(best), source: best.source, checkedAt: best.checked_at } : null,
        error: errors.get(keyword.id) ?? null,
        change1: changeSince(comparable, 1), change7: changeSince(comparable, 7), change30: changeSince(comparable, 30),
        history,
      };
    });
  }

  keyword(id: number): Keyword | null {
    return (this.db.prepare("SELECT id, term, country FROM keywords WHERE id = ?").get(id) as unknown as Keyword | undefined) ?? null;
  }

  latestResults(keywordId: number): { ids: number[]; source: Source; checkedAt: string } | null {
    const row = this.db.prepare(`
      SELECT source, checked_at, result_ids FROM searches WHERE keyword_id = ? AND status = 'ok'
      ORDER BY day DESC, source = 'appstore' DESC, id DESC LIMIT 1`).get(keywordId) as unknown as SearchRow | undefined;
    return row ? { ids: JSON.parse(row.result_ids) as number[], source: row.source, checkedAt: row.checked_at } : null;
  }

  addKeyword(term: string, country: string): Keyword {
    this.db.prepare("INSERT INTO keywords (term, country) VALUES (?, ?) ON CONFLICT DO NOTHING").run(term, country);
    return this.db.prepare("SELECT id, term, country FROM keywords WHERE term = ? AND country = ?").get(term, country) as unknown as Keyword;
  }

  /** Resultados de hoy de la fuente principal, si ya se han consultado. */
  todayResults(keywordId: number): number[] | null {
    const row = this.db.prepare(`
      SELECT result_ids FROM searches WHERE keyword_id = ? AND day = ? AND status = 'ok' AND source = 'appstore'
      ORDER BY id DESC LIMIT 1`).get(keywordId, localDay(this.now())) as { result_ids: string } | undefined;
    return row ? (JSON.parse(row.result_ids) as number[]) : null;
  }

  hints(prefix: string, country: string, maxAgeDays: number): string[] | null {
    const row = this.db.prepare("SELECT terms FROM hints WHERE country = ? AND prefix = ? AND day > ?")
      .get(country, prefix, addDays(localDay(this.now()), -maxAgeDays)) as { terms: string } | undefined;
    return row ? (JSON.parse(row.terms) as string[]) : null;
  }

  saveHints(prefix: string, country: string, terms: string[]): void {
    this.db.prepare(`INSERT INTO hints (country, prefix, day, terms) VALUES (?, ?, ?, ?)
      ON CONFLICT (country, prefix) DO UPDATE SET day = excluded.day, terms = excluded.terms`)
      .run(country, prefix, localDay(this.now()), JSON.stringify(terms));
  }

  hasFreshEvaluation(keywordId: number, maxAgeDays: number): boolean {
    return this.db.prepare("SELECT 1 FROM evaluations WHERE keyword_id = ? AND day > ?")
      .get(keywordId, addDays(localDay(this.now()), -maxAgeDays)) !== undefined;
  }

  saveEvaluation(keywordId: number, value: Evaluation): void {
    this.db.prepare(`
      INSERT INTO evaluations (keyword_id, day, popularity, popularity_source, difficulty, factors, brand) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (keyword_id) DO UPDATE SET day = excluded.day, popularity = excluded.popularity, popularity_source = excluded.popularity_source,
        difficulty = excluded.difficulty, factors = excluded.factors, brand = excluded.brand`)
      .run(keywordId, localDay(this.now()), value.popularity, value.popularitySource, value.difficulty, JSON.stringify(value.factors), value.brand ? 1 : 0);
  }

  createResearch(seed: string, country: string): number {
    return Number(this.db.prepare("INSERT INTO research (seed, country, created_at) VALUES (?, ?, ?)").run(seed, country, this.now().toISOString()).lastInsertRowid);
  }

  addResearchKeyword(researchId: number, keywordId: number, origin: Origin): void {
    this.db.prepare("INSERT INTO research_keywords (research_id, keyword_id, origin) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").run(researchId, keywordId, origin);
  }

  setResearchError(researchId: number, keywordId: number, error: string): void {
    this.db.prepare("UPDATE research_keywords SET error = ? WHERE research_id = ? AND keyword_id = ?").run(error, researchId, keywordId);
  }

  removeResearch(id: number): boolean {
    return this.db.prepare("DELETE FROM research WHERE id = ?").run(id).changes > 0;
  }

  researches(): Research[] {
    return this.db.prepare("SELECT id, seed, country, created_at AS createdAt FROM research ORDER BY id DESC").all() as unknown as Research[];
  }

  #evaluation(row: EvaluationColumns): Evaluation | null {
    if (row.difficulty === null) return null;
    return { popularity: row.popularity, popularitySource: row.popularity_source, difficulty: row.difficulty, factors: JSON.parse(row.factors) as Factor[], brand: row.brand === 1 };
  }

  researchRows(id: number, appId: number): ResearchRow[] {
    const rows = this.db.prepare(`
      SELECT keywords.id, term, country, origin, error, popularity, popularity_source, difficulty, factors, brand,
        EXISTS (SELECT 1 FROM tracked WHERE app_id = ? AND tracked.keyword_id = keywords.id) AS tracked
      FROM research_keywords JOIN keywords ON keywords.id = research_keywords.keyword_id
      LEFT JOIN evaluations ON evaluations.keyword_id = keywords.id
      WHERE research_id = ? ORDER BY research_keywords.rowid`).all(appId, id) as unknown as (Keyword & EvaluationColumns & { origin: Origin; error: string | null; tracked: number })[];
    return rows.map((row) => {
      const evaluation = this.#evaluation(row);
      const index = this.latestResults(row.id)?.ids.indexOf(appId) ?? -1;
      const position = index === -1 ? null : index + 1;
      return {
        id: row.id, term: row.term, country: row.country, origin: row.origin, error: row.error, tracked: row.tracked === 1, evaluation, position,
        opportunity: evaluation && opportunity(evaluation.popularity, evaluation.difficulty, position),
      };
    });
  }

  /** Palabras ya consultadas en las que el competidor está entre los 50 primeros y por delante. No gasta peticiones. */
  gaps(appId: number, competitorId: number, maxAgeDays = 30): GapRow[] {
    const rows = this.db.prepare(`
      SELECT keywords.id, term, country, result_ids, popularity, popularity_source, difficulty, factors, brand,
        EXISTS (SELECT 1 FROM tracked WHERE app_id = ? AND tracked.keyword_id = keywords.id) AS tracked
      FROM searches JOIN keywords ON keywords.id = searches.keyword_id
      LEFT JOIN evaluations ON evaluations.keyword_id = keywords.id
      WHERE searches.id IN (SELECT max(id) FROM searches WHERE status = 'ok' AND source = 'appstore' AND day > ? GROUP BY keyword_id)`)
      .all(appId, addDays(localDay(this.now()), -maxAgeDays)) as unknown as (Keyword & EvaluationColumns & { result_ids: string; tracked: number })[];
    return rows.flatMap((row) => {
      const ids = JSON.parse(row.result_ids) as number[];
      const theirs = ids.indexOf(competitorId) + 1;
      const mine = ids.indexOf(appId) + 1 || null;
      if (theirs === 0 || theirs > 50 || (mine !== null && mine < theirs)) return [];
      const evaluation = this.#evaluation(row);
      return [{ id: row.id, term: row.term, country: row.country, mine, theirs, tracked: row.tracked === 1, evaluation, opportunity: evaluation && opportunity(evaluation.popularity, evaluation.difficulty, mine) }];
    }).sort((a, b) => (b.opportunity ?? -1) - (a.opportunity ?? -1) || a.theirs - b.theirs);
  }

  listings(appId: number): Record<string, LocaleListings> {
    const rows = this.db.prepare("SELECT locale, kind, title, subtitle, keywords, day FROM listings WHERE app_id = ? ORDER BY id")
      .all(appId) as unknown as (Listing & { locale: string; kind: "draft" | "live"; day: string })[];
    const result: Record<string, LocaleListings> = {};
    for (const { locale, kind, day, title, subtitle, keywords } of rows) {
      const entry = (result[locale] ??= { draft: null, live: null });
      const listing = { title, subtitle, keywords };
      if (kind === "draft") entry.draft = listing;
      else entry.live = { listing, since: day };
    }
    return result;
  }

  saveListing(appId: number, locale: string, kind: "draft" | "live", { title, subtitle, keywords }: Listing): void {
    this.#transaction(() => {
      this.db.prepare("DELETE FROM listings WHERE app_id = ? AND locale = ? AND kind = 'draft'").run(appId, locale);
      const live = kind === "live" ? this.listings(appId)[locale]?.live?.listing : null;
      // Volver a guardar lo mismo no reinicia la fecha desde la que se mide.
      if (live && live.title === title && live.subtitle === subtitle && live.keywords === keywords) return;
      this.db.prepare("INSERT INTO listings (app_id, locale, kind, title, subtitle, keywords, day) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(appId, locale, kind, title, subtitle, keywords, localDay(this.now()));
    });
  }

  recommendations(appId: number): Recommendation[] {
    const live = Object.fromEntries(Object.entries(this.listings(appId)).flatMap(([locale, entry]) => (entry.live ? [[locale, entry.live]] : [])));
    const rivals = this.apps().filter((app) => app.id !== appId).map((app) => {
      const rows = new Map(this.keywordRows(appId, 14, app.id).map((row) => [`${row.country}:${row.term}`, row.history]));
      return { id: app.id, name: app.name, history: (term: string, country: string) => rows.get(`${country}:${term}`) ?? [] };
    });
    const dismissed = new Set((this.db.prepare("SELECT key FROM dismissed WHERE app_id = ?").all(appId) as { key: string }[]).map((row) => row.key));
    const keywords = this.keywordRows(appId, 35).map((row) => ({ term: row.term, country: row.country, history: row.history, opportunity: row.opportunity, brand: row.evaluation?.brand ?? false }));
    return recommend({ today: localDay(this.now()), keywords, rivals, live }).filter((item) => !dismissed.has(item.key));
  }

  dismiss(appId: number, key: string): void {
    this.db.prepare("INSERT INTO dismissed (app_id, key) VALUES (?, ?) ON CONFLICT DO NOTHING").run(appId, key);
  }

  /** Cerrojo entre procesos: el servidor y la tarea diaria no deben consultar a Apple a la vez. */
  acquireLock(name: string, owner: string, ttlMs: number): boolean {
    const now = this.now().getTime();
    return this.db.prepare(`
      INSERT INTO locks (name, owner, expires_at) VALUES (?, ?, ?)
      ON CONFLICT (name) DO UPDATE SET owner = excluded.owner, expires_at = excluded.expires_at
      WHERE locks.expires_at < ? OR locks.owner = excluded.owner`).run(name, owner, now + ttlMs, now).changes > 0;
  }

  releaseLock(name: string, owner: string): void {
    this.db.prepare("DELETE FROM locks WHERE name = ? AND owner = ?").run(name, owner);
  }
}
