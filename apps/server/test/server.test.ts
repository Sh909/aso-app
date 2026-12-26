import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { RateLimitedError, type SearchResult, type Source } from "@aso/apple";
import { createApi } from "../src/api.ts";
import { Checker } from "../src/checker.ts";
import { openDb } from "../src/db.ts";
import { Store } from "../src/store.ts";

const info = (id: number) => ({ id, name: `App ${id}`, seller: null, icon: null, rating: null, ratingCount: null });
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
  const api = () => createApi(store, new Checker(store, async () => found([1, 2])), async (ids) => ids.filter((id) => id !== 404404).map(info));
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
  it("exporta CSV", async () => {
    await new Checker(store, async () => found([2, 1])).run();
    const text = await (await api().request("http://localhost/api/apps/1/export.csv")).text();
    expect(text).toContain("gastos,es,2026-12-10,2,2");
  });
});
