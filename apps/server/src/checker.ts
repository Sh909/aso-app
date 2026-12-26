import { randomUUID } from "node:crypto";
import { type PublicReview, RateLimitedError, type SearchResult, type StoreState, searchAppStore, searchItunes } from "@aso/apple";
import type { Store } from "./store.ts";

type Search = (term: string, country: string) => Promise<SearchResult>;
type ReadState = (appId: number, country: string) => Promise<StoreState | null>;
type ReadReviews = (appId: number, country: string, known: (id: string) => boolean) => Promise<PublicReview[]>;
export interface Progress { running: boolean; total: number; done: number; failed: number; message: string | null }

export const LOCK = "check";
/** Mayor que lo que puede tardar una palabra (dos peticiones con su espera). */
export const LOCK_TTL_MS = 3 * 60_000;
export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export class Checker {
  progress: Progress = { running: false, total: 0, done: 0, failed: 0, message: null };
  readonly #store: Store;
  readonly #primary: Search;
  readonly #backup: Search;
  readonly #readState: ReadState | null;
  readonly #readReviews: ReadReviews | null;
  readonly #owner = randomUUID();

  /** Sin `readState` no se vigilan los cambios de ficha y sin `readReviews` no se consultan las reseñas. */
  constructor(store: Store, primary: Search = searchAppStore, backup: Search = searchItunes, readState: ReadState | null = null, readReviews: ReadReviews | null = null) {
    this.#store = store;
    this.#primary = primary;
    this.#backup = backup;
    this.#readState = readState;
    this.#readReviews = readReviews;
  }

  /**
   * Comprueba las palabras pendientes, incluidas las que se añadan mientras trabaja.
   * Con `force` repite además las ya comprobadas hoy. Devuelve false si ya hay otra comprobación en marcha.
   */
  async run(options: { appId?: number; force?: boolean } = {}): Promise<boolean> {
    if (this.progress.running || !this.#store.acquireLock(LOCK, this.#owner, LOCK_TTL_MS)) return false;
    const progress: Progress = { running: true, total: 0, done: 0, failed: 0, message: null };
    this.progress = progress;
    const attempted = new Set<number>();
    try {
      let batch = options.force ? this.#store.pending(options) : [];
      for (;;) {
        if (batch.length === 0) batch = this.#store.pending().filter((keyword) => !attempted.has(keyword.id));
        const keyword = batch.shift();
        if (!keyword) break;
        progress.total = progress.done + batch.length + 1;
        attempted.add(keyword.id);
        if (!this.#store.acquireLock(LOCK, this.#owner, LOCK_TTL_MS)) throw new Error("Otra comprobación ha tomado el relevo");
        try {
          this.#store.saveSearch(keyword, await this.#search(keyword.term, keyword.country));
        } catch (error) {
          progress.failed++;
          this.#store.saveError(keyword, messageOf(error));
          // Con todas las fuentes en pausa no tiene sentido seguir: se reintentará más tarde.
          if (error instanceof RateLimitedError) {
            progress.message = `Comprobación detenida: ${error.message}`;
            break;
          }
        }
        progress.done++;
      }
      if (!progress.message) await this.#watchListings(progress);
      if (!progress.message) await this.#watchReviews(progress);
      this.#store.raiseAlerts();
      if (!progress.message && progress.failed > 0 && progress.failed >= progress.done) this.#store.raiseFailure(progress.failed);
    } catch (error) {
      progress.message = messageOf(error);
    } finally {
      this.#store.releaseLock(LOCK, this.#owner);
      progress.running = false;
    }
    return true;
  }

  async #watchListings(progress: Progress): Promise<void> {
    const read = this.#readState;
    if (!read) return;
    await this.#watch(progress, this.#store.pendingStates(), "la ficha", async (appId, country) => {
      const state = await read(appId, country);
      if (state && this.#store.hasApp(appId)) this.#store.saveState(appId, country, state);
    });
  }

  async #watchReviews(progress: Progress): Promise<void> {
    const read = this.#readReviews;
    if (!read) return;
    await this.#watch(progress, this.#store.pendingReviews(), "las reseñas de", async (appId, country) => {
      const reviews = await read(appId, country, (id) => this.#store.hasReview(appId, id));
      if (this.#store.hasApp(appId)) this.#store.saveReviews(appId, country, reviews);
    });
  }

  async #watch(progress: Progress, targets: { appId: number; country: string }[], what: string, work: (appId: number, country: string) => Promise<void>): Promise<void> {
    progress.total += targets.length;
    for (const { appId, country } of targets) {
      if (!this.#store.acquireLock(LOCK, this.#owner, LOCK_TTL_MS)) throw new Error("Otra comprobación ha tomado el relevo");
      try {
        await work(appId, country);
      } catch (error) {
        progress.failed++;
        console.error(`No se pudo revisar ${what} ${appId} (${country}): ${messageOf(error)}`);
        if (error instanceof RateLimitedError) {
          progress.message = `Comprobación detenida: ${error.message}`;
          return;
        }
      }
      progress.done++;
    }
  }

  async #search(term: string, country: string): Promise<SearchResult> {
    let result: SearchResult | null = null;
    let reason: unknown = null;
    try {
      result = await this.#primary(term, country);
      if (result.ids.length > 0) return result;
    } catch (error) {
      reason = error;
    }
    let backup: SearchResult;
    try {
      backup = await this.#backup(term, country);
    } catch (error) {
      if (reason instanceof RateLimitedError && error instanceof RateLimitedError) throw error;
      throw new Error(`${reason ? messageOf(reason) : "La App Store devolvió una lista vacía"}; respaldo: ${messageOf(error)}`);
    }
    if (!result) return backup;
    // Una lista vacía es rara: solo se acepta si la otra fuente tampoco encuentra nada.
    if (backup.ids.length > 0) throw new Error("La App Store devolvió una lista vacía, pero la fuente de respaldo sí tiene resultados");
    return result;
  }
}
