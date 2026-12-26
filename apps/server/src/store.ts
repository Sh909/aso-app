import type { DatabaseSync } from "node:sqlite";
import type { AppInfo, SearchResult, Source } from "@aso/apple";
import { type Change, type DayCheck, addDays, changeSince, localDay } from "@aso/core";

export interface Keyword { id: number; term: string; country: string }
export interface AppRow extends AppInfo { country: string; keywordCount: number }
export interface KeywordRow extends Keyword {
  /** Última comprobación válida, o null si nunca la hubo. */
  latest: (DayCheck & { source: Source; checkedAt: string }) | null;
  /** Error del último intento, si fue posterior a la última comprobación válida. */
  error: string | null;
  change1: Change; change7: Change; change30: Change;
  history: DayCheck[];
}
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

  keywordRows(appId: number, days = 90): KeywordRow[] {
    const keywords = this.db.prepare(`
      SELECT keywords.id, term, country FROM keywords JOIN tracked ON keyword_id = keywords.id
      WHERE app_id = ? ORDER BY country, term`).all(appId) as unknown as Keyword[];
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
        const index = ids.indexOf(appId);
        return { day: row.day, position: index === -1 ? null : index + 1, depth: ids.length };
      };
      // La gráfica y los cambios usan solo la fuente principal: la de respaldo ordena distinto.
      const perDay = new Map(rows.filter((row) => row.source === "appstore").map((row) => [row.day, row]));
      const history = [...perDay.values()].map(toCheck);
      // Un dato de respaldo solo se enseña si hoy no hay uno mejor.
      const last = rows.at(-1);
      const best = last && (perDay.get(last.day) ?? last);
      const comparable = best?.source === "appstore" ? history : [];
      return {
        ...keyword,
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
