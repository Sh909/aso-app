import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { RateLimitedError, type SearchResult, type Source } from "@aso/apple";
import { createApi } from "../src/api.ts";
import { Checker } from "../src/checker.ts";
import { openDb } from "../src/db.ts";
import { type AppleSources, Researcher } from "../src/researcher.ts";
import { Store } from "../src/store.ts";

const info = (id: number) => ({ id, name: `App ${id}`, seller: null, icon: null, rating: null, ratingCount: null, releasedAt: null, updatedAt: null });
const found = (ids: number[], source: Source = "appstore"): SearchResult => ({ source, ids, apps: [] });
const down = async (): Promise<SearchResult> => { throw new Error("sin red"); };

let now: Date;
let store: Store;
beforeEach(() => {
  now = new Date(2026, 11, 10, 9);
  store = new Store(openDb(":memory:"), () => now);
  store.addApp(info(1), "es");
  store.track(1, ["gastos"], ["es"]);
});
/** Autocompletado de mentira: sugiere una palabra cuando se han escrito al menos `letters` letras. */
const fakeApple = (known: Record<string, number> = { gastos: 3 }, over: Partial<AppleSources> = {}): AppleSources & { prefixes: string[] } => {
  const prefixes: string[] = [];
  return {
    prefixes,
    search: async () => found([5, 6, 1]),
    lookup: async (ids) => ids.map(info),
    hints: async (prefix) => {
      prefixes.push(prefix);
      return Object.keys(known).filter((term) => term.startsWith(prefix) && [...prefix].length >= known[term]!);
    },
    ...over,
  };
};
const nextDay = (days = 1) => void now.setDate(now.getDate() + days);
const row = () => store.keywordRows(1)[0]!;

describe("Checker", () => {
  it("guarda posiciones y calcula el cambio", async () => {
    await new Checker(store, async () => found([9, 8, 1])).run();
    nextDay();
    await new Checker(store, async () => found([1, 9])).run();
    expect(row().latest).toMatchObject({ position: 1, depth: 2, source: "appstore" });
    expect(row().change1).toEqual({ kind: "moved", places: 2 });
  });
  it("un fallo de red no aparece como caída", async () => {
    await new Checker(store, async () => found([1])).run();
    nextDay();
    const checker = new Checker(store, down, down);
    await checker.run();
    expect(checker.progress).toMatchObject({ done: 1, failed: 1, running: false });
    expect(row()).toMatchObject({ latest: { position: 1, day: "2026-12-10" }, error: "sin red; respaldo: sin red" });
    expect(row().history).toHaveLength(1);
  });
  it("una lista vacía sospechosa es un error; confirmada, es un dato", async () => {
    await new Checker(store, async () => found([]), async () => found([1], "itunes")).run();
    expect(row().latest).toBeNull();
    await new Checker(store, async () => found([]), async () => found([], "itunes")).run();
    expect(row().latest).toMatchObject({ position: null, depth: 0 });
  });
  it("el respaldo se muestra, pero no entra en la gráfica ni en los cambios", async () => {
    await new Checker(store, async () => found([1])).run();
    nextDay();
    await new Checker(store, down, async () => found([5, 6, 1], "itunes")).run();
    expect(row().latest).toMatchObject({ position: 3, source: "itunes" });
    expect(row().change1).toEqual({ kind: "none" });
    expect(row().history).toHaveLength(1);
    expect(store.pending()).toHaveLength(1);
  });
  it("no repite lo comprobado hoy salvo que se fuerce", async () => {
    let calls = 0;
    const checker = new Checker(store, async () => (calls++, found([1])));
    await checker.run();
    await checker.run();
    expect(calls).toBe(1);
    await checker.run({ force: true });
    expect(calls).toBe(2);
  });
  it("incluye palabras añadidas a mitad y no reintenta sin fin las que fallan", async () => {
    const seen: string[] = [];
    await new Checker(store, async (term) => {
      if (seen.length === 0) store.track(1, ["ahorro"], ["es"]);
      seen.push(term);
      throw new Error("x");
    }, down).run();
    expect(seen).toEqual(["gastos", "ahorro"]);
  });
  it("se detiene si todas las fuentes están en pausa", async () => {
    store.track(1, ["ahorro"], ["es"]);
    const paused = async () => { throw new RateLimitedError("apple", Date.now()); };
    const checker = new Checker(store, paused, paused);
    await checker.run();
    expect(checker.progress).toMatchObject({ failed: 1, running: false });
    expect(checker.progress.message).toContain("detenida");
  });
  it("dos procesos no consultan a la vez y un cerrojo caducado se recupera", async () => {
    expect(store.acquireLock("check", "otro", 1000)).toBe(true);
    const checker = new Checker(store, async () => found([1]));
    expect(await checker.run()).toBe(false);
    now = new Date(now.getTime() + 2000);
    expect(await checker.run()).toBe(true);
  });
});

describe("Researcher", () => {
  const research = async (apple: AppleSources, seed = "gastos") => {
    const researcher = new Researcher(store, apple);
    const started = researcher.start(seed, "es")!;
    await started.finished;
    return { researcher, rows: store.researchRows(started.id, 1) };
  };
  it("reúne candidatas, las puntúa y sitúa la app", async () => {
    const { researcher, rows } = await research(fakeApple({ gastos: 3, "gastos casa": 6, "nekoin: gastos": 2 }));
    expect(rows.map((r) => [r.term, r.origin])).toEqual([["gastos", "seed"], ["gastos casa", "hint"]]);
    expect(rows[0]).toMatchObject({ position: 3, tracked: true, error: null, evaluation: { popularitySource: "estimate" } });
    expect(rows[0]!.evaluation!.popularity).toBeGreaterThan(rows[1]!.evaluation!.popularity!);
    expect(researcher.progress).toMatchObject({ running: false, done: 2, total: 2, failed: 0 });
  });
  it("sin sugerencia no hay popularidad ni oportunidad inventadas", async () => {
    const { rows } = await research(fakeApple({}));
    expect(rows[0]).toMatchObject({ evaluation: { popularity: null }, opportunity: null });
  });
  it("reutiliza prefijos, búsquedas y evaluaciones recientes", async () => {
    await research(fakeApple());
    const again = fakeApple({}, { search: async () => { throw new Error("no debería buscar"); } });
    const { rows } = await research(again);
    expect(again.prefixes).toEqual([]);
    expect(rows[0]!.evaluation).not.toBeNull();
    expect(store.pending()).toHaveLength(0);
  });
  it("un fallo en una palabra no detiene las demás", async () => {
    const { researcher, rows } = await research(fakeApple({ gastos: 3, "gastos casa": 6 }, {
      search: async (term) => { if (term === "gastos casa") throw new Error("sin red"); return found([5, 1]); },
    }));
    expect(rows.map((r) => r.error)).toEqual([null, "sin red"]);
    expect(researcher.progress).toMatchObject({ failed: 1, done: 2, message: null });
  });
  it("se detiene ante un límite de peticiones y libera el cerrojo", async () => {
    const { researcher } = await research(fakeApple({}, { hints: async () => { throw new RateLimitedError("apple", Date.now()); } }));
    expect(researcher.progress.message).toContain("detenida");
    expect(store.acquireLock("check", "otro", 1000)).toBe(true);
    expect(researcher.start("x", "es")).toBeNull();
  });
  it("compara con un competidor usando lo ya consultado", async () => {
    await research(fakeApple());
    store.addApp(info(5), "es");
    expect(store.gaps(1, 5)).toMatchObject([{ term: "gastos", mine: 3, theirs: 1, tracked: true }]);
    expect(store.gaps(5, 1)).toEqual([]);
  });
});

describe("fichas", () => {
  const one = { title: "Uno", subtitle: "", keywords: null };
  it("republicar lo mismo conserva la fecha; un cambio la renueva", () => {
    store.saveListing(1, "es-ES", "live", one);
    nextDay();
    store.saveListing(1, "es-ES", "draft", { ...one, title: "Dos" });
    expect(store.listings(1)["es-ES"]).toMatchObject({ draft: { title: "Dos" }, live: { since: "2026-12-10" } });
    store.saveListing(1, "es-ES", "live", one);
    expect(store.listings(1)["es-ES"]).toMatchObject({ draft: null, live: { since: "2026-12-10" } });
    store.saveListing(1, "es-ES", "live", { ...one, title: "Dos" });
    expect(store.listings(1)["es-ES"]!.live).toEqual({ listing: { ...one, title: "Dos" }, since: "2026-12-11" });
  });
  it("puntúa las palabras seguidas sin crear una investigación", async () => {
    const researcher = new Researcher(store, fakeApple());
    await researcher.startTracked(1)!.finished;
    expect(row().evaluation).not.toBeNull();
    expect(row().opportunity).not.toBeNull();
    expect(store.researches()).toEqual([]);
  });
});

describe("cambios de ficha", () => {
  const base = { title: "Uno", subtitle: "", description: "d", icon: "/i", screenshots: ["/a"], price: "Gratis", version: "1" };
  const check = (state: typeof base | null, position = 1) =>
    new Checker(store, async () => found([...Array(position - 1).keys()].map((i) => i + 100).concat(1)), undefined, async () => state).run();

  it("detecta el cambio, su intervalo y su efecto a los 7 días", async () => {
    for (let i = 0; i < 4; i++) { await check(base, 20); nextDay(); }
    nextDay(); // un día sin medir
    for (let i = 0; i < 9; i++) { await check({ ...base, title: "Uno: gastos", version: "2" }, 5); nextDay(); }
    const [change, ...rest] = store.changes(1);
    expect(rest).toEqual([]);
    expect(change).toMatchObject({ country: "es", previousDay: "2026-12-13", day: "2026-12-15", others: [], fields: [{ field: "title", before: "Uno", after: "Uno: gastos" }, { field: "version" }] });
    expect(change!.impact[0]!.result).toMatchObject({ improved: 1, rows: [{ term: "gastos", before: 20, after: 5, touched: true }] });
    expect(change!.impact[1]!.result).toBeNull();
  });
  it("revisa cada ficha una vez al día y tolera que no esté a la venta", async () => {
    store.track(1, ["money"], ["us"]);
    expect(store.pendingStates()).toEqual([{ appId: 1, country: "es" }, { appId: 1, country: "us" }]);
    await check(base);
    expect(store.pendingStates()).toEqual([]);
    nextDay();
    await check(null);
    expect(store.changes(1)).toEqual([]);
  });
  it("dos versiones el mismo día cuentan como un cambio", () => {
    store.saveState(1, "es", base);
    nextDay();
    store.saveState(1, "es", { ...base, title: "Dos" });
    store.saveState(1, "es", { ...base, title: "Tres" });
    expect(store.changes(1)).toMatchObject([{ fields: [{ before: "Uno", after: "Tres" }] }]);
  });
  it("un fallo al leer la ficha no estropea las posiciones", async () => {
    const checker = new Checker(store, async () => found([1]), undefined, async () => { throw new Error("formato"); });
    await checker.run();
    expect(checker.progress).toMatchObject({ failed: 1, done: 2, total: 2, message: null });
    expect(row().latest?.position).toBe(1);
  });
  it("registra los cambios del campo privado, no la primera vez que se apunta", () => {
    const save = (keywords: string | null) => { store.saveListing(1, "es-ES", "live", { title: "Uno", subtitle: "", keywords }); nextDay(); };
    save(null); save("uno"); 
    expect(store.changes(1)).toEqual([]);
    save("uno,dos");
    expect(store.changes(1)).toMatchObject([{ country: "es", fields: [{ field: "keywords", before: "uno", after: "uno,dos" }] }]);
  });
});

describe("Store", () => {
  it("un competidor añadido después aprovecha las búsquedas guardadas", async () => {
    await new Checker(store, async () => found([7, 1])).run();
    store.addApp(info(7), "es");
    store.track(7, ["gastos"], ["es"]);
    expect(store.keywordRows(7)[0]!.latest?.position).toBe(1);
  });
  it("quitar una app no borra el historial", async () => {
    await new Checker(store, async () => found([1])).run();
    store.removeApp(1);
    expect(store.pending()).toHaveLength(0);
    store.addApp(info(1), "es");
    store.track(1, ["gastos"], ["es"]);
    expect(row().history).toHaveLength(1);
  });
  it("los datos sobreviven a cerrar y abrir", () => {
    const path = join(mkdtempSync(join(tmpdir(), "aso-")), "t.sqlite");
    const first = openDb(path);
    new Store(first).addApp(info(3), "us");
    first.close();
    const second = openDb(path);
    expect(new Store(second).apps()).toHaveLength(1);
    second.close();
  });
});

describe("API", () => {
  const api = () => createApi(store, new Checker(store, async () => found([1, 2])), new Researcher(store, fakeApple()), async (ids) => ids.filter((id) => id !== 404404).map(info));
  const post = (path: string, body: unknown, headers = {}) =>
    api().request(`http://localhost${path}`, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json", ...headers } });

  it("añade una app desde su enlace", async () => {
    expect((await post("/api/apps", { reference: "https://apps.apple.com/us/app/x/id55555" })).status).toBe(201);
    expect(store.apps().map((app) => [app.id, app.country])).toContainEqual([55555, "us"]);
    expect((await post("/api/apps", { reference: "hola" })).status).toBe(400);
    expect((await post("/api/apps", { reference: "404404" })).status).toBe(404);
  });
  it("valida palabras y países", async () => {
    expect((await post("/api/apps/1/keywords", { terms: "a, b", countries: ["es", "us"] })).status).toBe(201);
    expect((await post("/api/apps/1/keywords", { terms: "", countries: ["es"] })).status).toBe(400);
    expect((await post("/api/apps/1/keywords", { terms: "a", countries: ["zz"] })).status).toBe(400);
    expect((await post("/api/apps/2/keywords", { terms: "a", countries: ["es"] })).status).toBe(404);
  });
  it("rechaza peticiones de otras webs", async () => {
    expect((await post("/api/check", {}, { Origin: "https://evil.com" })).status).toBe(403);
    expect((await api().request("http://evil.com/api/apps")).status).toBe(403);
    expect((await api().request("http://127.0.0.1:4600/api/apps", { headers: { Origin: "http://localhost:4600" } })).status).toBe(200);
  });
  it("investiga y valida la entrada", async () => {
    const server = api();
    const send = (body: unknown) => server.request("http://localhost/api/research", { method: "POST", body: JSON.stringify(body) });
    expect((await send({ seed: " ", country: "es" })).status).toBe(400);
    expect((await send({ seed: "a", country: "zz" })).status).toBe(400);
    expect((await send({ seed: "Gastos", country: "es" })).status).toBe(202);
    expect((await send({ seed: "otra", country: "es" })).status).toBe(409);
    expect((await server.request("http://localhost/api/research/1?app=1")).status).toBe(200);
    expect((await server.request("http://localhost/api/research/1")).status).toBe(400);
  });
  it("guarda fichas y recomienda, y recuerda lo descartado", async () => {
    const server = api();
    const put = (locale: string, body: unknown) => server.request(`http://localhost/api/apps/1/listings/${locale}`, { method: "PUT", body: JSON.stringify(body) });
    expect((await put("zz", { kind: "live", title: "a", subtitle: "", keywords: null })).status).toBe(400);
    expect((await put("es-ES", { kind: "live", title: 3, subtitle: "", keywords: null })).status).toBe(400);
    expect((await put("es-ES", { kind: "live", title: "Uno", subtitle: "", keywords: "tv" })).status).toBe(200);
    const list = async () => (await (await server.request("http://localhost/api/apps/1/recommendations")).json()) as { key: string; rule: string }[];
    const [first] = await list();
    expect(first!.rule).toBe("fix-listing");
    await server.request("http://localhost/api/apps/1/recommendations/dismiss", { method: "POST", body: JSON.stringify({ key: first!.key }) });
    expect(await list()).toEqual([]);
  });
  it("exporta CSV", async () => {
    await new Checker(store, async () => found([2, 1])).run();
    const text = await (await api().request("http://localhost/api/apps/1/export.csv")).text();
    expect(text).toContain("gastos,es,2026-12-10,2,2");
  });
});
