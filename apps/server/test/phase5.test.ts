import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { beforeEach, describe, expect, it } from "vitest";
import type { PublicReview, StoreState } from "@aso/apple";
import { createApi } from "../src/api.ts";
import { Checker } from "../src/checker.ts";
import { openDb } from "../src/db.ts";
import { Researcher } from "../src/researcher.ts";
import { Store } from "../src/store.ts";

const info = (id: number) => ({ id, name: `App ${id}`, seller: null, icon: null, rating: null, ratingCount: null, releasedAt: null, updatedAt: null });
const review = (id: string, rating: number, writtenAt = "2026-12-10T08:00:00Z"): PublicReview => ({ id, rating, title: "T", body: "C", version: "1.0", writtenAt });
const page: StoreState = { title: "Uno", subtitle: "", description: "", icon: "", screenshots: [], price: "", version: "1" };

let now: Date;
let store: Store;
beforeEach(() => {
  now = new Date(2026, 11, 10, 9);
  store = new Store(openDb(":memory:"), () => now);
  store.addApp(info(1), "es");
  store.addApp(info(2), "es");
  store.setOwn(2, false);
  store.track(1, ["gastos"], ["es"]);
});
const nextDay = () => void now.setDate(now.getDate() + 1);
const kinds = () => store.alerts().map((alert) => `${alert.appId}:${alert.data.kind}`);

describe("reseñas y avisos", () => {
  const run = (options: { position?: number; reviews?: PublicReview[]; title?: string } = {}) =>
    new Checker(store, async () => ({ source: "appstore" as const, ids: [...Array.from({ length: (options.position ?? 1) - 1 }, (_, i) => 100 + i), 1], apps: [] }), undefined,
      async () => ({ ...page, title: options.title ?? "Uno" }), async (id) => (id === 1 ? (options.reviews ?? []) : [])).run();

  it("no avisa de las reseñas antiguas de la primera consulta, sí de las malas nuevas", async () => {
    await run({ reviews: [review("a", 1)] });
    expect(store.reviews(1)).toHaveLength(1);
    expect(kinds()).toEqual([]);
    nextDay();
    await run({ reviews: [review("c", 5), review("b", 2), review("a", 1)] });
    expect(store.alerts()).toMatchObject([{ appId: 1, app: "App 1", read: false, data: { kind: "reviews", count: 1, lowest: 2 } }]);
  });
  it("una reseña editada se actualiza y no se duplica", async () => {
    await run({ reviews: [review("a", 1)] });
    nextDay();
    await run({ reviews: [review("a", 5)] });
    expect(store.reviews(1).map((item) => item.rating)).toEqual([5]);
  });
  it("una lista vacía sospechosa no borra nada y se reintenta", async () => {
    await run({ reviews: [review("a", 1)] });
    nextDay();
    await run();
    expect(store.reviews(1)).toHaveLength(1);
    expect(store.pendingReviews()).toEqual([{ appId: 1, country: "es" }]);
  });
  it("avisa una vez al entrar entre las diez primeras", async () => {
    for (const position of [15, 14, 9, 8, 7]) {
      await run({ position });
      nextDay();
    }
    expect(kinds()).toEqual(["1:top10-in"]);
  });
  it("avisa del cambio de ficha de un competidor, no del propio", async () => {
    await run();
    nextDay();
    await run({ title: "Dos" });
    await run({ title: "Dos" });
    expect(kinds()).toEqual(["2:listing"]);
  });
  it("avisa si Apple lleva dos días sin responder, no por un corte puntual", async () => {
    const fail = async () => { throw new Error("sin red"); };
    await run();
    nextDay();
    await new Checker(store, fail, fail).run();
    expect(kinds()).toEqual([]);
    nextDay();
    await new Checker(store, fail, fail).run();
    await new Checker(store, fail, fail).run();
    expect(kinds()).toEqual(["null:failing"]);
  });
  it("marca como leídos solo los que ya se habían visto", async () => {
    store.raiseFailure(1);
    const last = store.lastAlertId();
    nextDay();
    store.raiseFailure(1);
    store.readAlerts(last);
    expect(store.alerts().map((alert) => alert.read)).toEqual([false, true]);
    store.removeApp(1);
    expect(store.alerts()).toHaveLength(2);
  });
});

describe("API", () => {
  const editable = { title: "Uno", subtitle: "", keywords: "uno,dos" };
  const sent: unknown[][] = [];
  const api = (connected = true) => createApi(store, new Checker(store), new Researcher(store), undefined, undefined, () => (connected ? {
    read: async () => ({ live: null, editable, version: "2.0" }), write: async (...args) => { sent.push(args); return { live: null, editable, version: "2.0" }; },
  } : null));
  const send = (server: ReturnType<typeof api>, method: string, path: string, body: unknown) => server.request(`http://localhost${path}`, { method, body: JSON.stringify(body) });

  it("envía a App Store Connect solo con lo que se confirmó y dentro de los límites", async () => {
    const put = (body: unknown, connected = true) => send(api(connected), "PUT", "/api/apps/1/connect/es-ES", body);
    expect((await put({ listing: { title: "Dos", subtitle: "", keywords: null } })).status).toBe(400);
    expect((await put({ listing: { title: "x".repeat(31), subtitle: "", keywords: null }, expected: editable })).status).toBe(400);
    expect((await put({ listing: { title: "Dos", subtitle: "", keywords: null }, expected: editable }, false)).status).toBe(409);
    expect(sent).toEqual([]);
    expect((await put({ listing: { title: "Dos ", subtitle: "", keywords: null }, expected: editable })).status).toBe(200);
    expect(sent).toEqual([[1, "es-ES", { title: "Dos", subtitle: "", keywords: "uno,dos" }, editable]]);
  });
  it("sirve reseñas y avisos y cambia de quién es la app", async () => {
    store.saveReviews(1, "es", [review("a", 1)]);
    expect(await (await api().request("http://localhost/api/apps/1/reviews?country=us")).json()).toMatchObject({ countries: ["es"], reviews: [], summary: { total: { count: 0 } } });
    expect((await send(api(), "PATCH", "/api/apps/1", { own: "no" })).status).toBe(400);
    expect((await send(api(), "PATCH", "/api/apps/1", { own: false })).status).toBe(204);
    expect(store.apps()[0]!.own).toBe(false);
    expect((await send(api(), "POST", "/api/alerts/read", { lastId: "x" })).status).toBe(400);
  });
});

describe("servidor MCP", () => {
  it("responde por la entrada estándar y no publica nada", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "aso-")), "mcp.sqlite");
    const real = new Store(openDb(path));
    real.addApp(info(1), "es");
    real.saveReviews(1, "es", [review("a", 1)]);
    const child = spawn(process.execPath, [join(import.meta.dirname, "../src/mcp.ts")], { env: { ...process.env, ASO_DB: path }, stdio: ["pipe", "pipe", "inherit"] });
    try {
      const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
      let id = 0;
      const ask = async (method: string, params: unknown) => {
        child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params })}\n`);
        // Cualquier línea que no sea JSON rompería el protocolo: JSON.parse la delata.
        return JSON.parse((await lines.next()).value as string) as { result?: any; error?: unknown };
      };
      const tool = async (name: string, args: object) => {
        const { result } = await ask("tools/call", { name, arguments: args });
        return result.isError ? { failed: result.content[0].text as string } : JSON.parse(result.content[0].text);
      };
      const hello = await ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
      expect(hello.result.serverInfo.name).toBe("aso-app");
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
      const { result } = await ask("tools/list", {});
      expect(result.tools.map((item: { name: string }) => item.name)).toHaveLength(11);

      expect(await tool("list_apps", {})).toMatchObject([{ id: 1, name: "App 1", own: true }]);
      expect(await tool("track_keywords", { app_id: 1, countries: ["ES"], keywords: ["Gastos", "gastos"] })).toEqual({ added: 1 });
      expect(await tool("get_rankings", { app_id: 1 })).toMatchObject([{ keyword: "gastos", country: "es", rank: null, measured_on: null }]);
      expect(await tool("get_reviews", { app_id: 1, max_rating: 2 })).toMatchObject({ summary: { total: { count: 1 } }, reviews: [{ id: "a" }] });
      expect(await tool("check_listing", { app_id: 1, locale: "es-ES", title: "Gastos", subtitle: "", keywords: "ñu" })).toMatchObject({ size: { keywords: "3/100 bytes" }, coverage: [{ term: "gastos", where: "title" }] });
      expect(real.listings(1)).toEqual({});
      expect(await tool("save_listing_draft", { app_id: 1, locale: "es-ES", title: "Gastos", subtitle: "", keywords: "ahorro" })).toMatchObject({ saved: true });
      expect(real.listings(1)["es-ES"]).toEqual({ draft: { title: "Gastos", subtitle: "", keywords: "ahorro" }, live: null });
      for (const [name, args] of [["get_recommendations", {}], ["get_changes", {}], ["get_competitor_gaps", { competitor_id: 1 }], ["get_alerts", {}], ["get_listing", { locale: "es-ES" }]] as const) expect(await tool(name, { app_id: 1, ...args })).not.toHaveProperty("failed");
      expect((await tool("get_rankings", { app_id: 9 })).failed).toContain("not in the list");
      expect((await tool("get_listing", { app_id: 1, locale: "zz" })).failed).toContain("Unknown locale");
    } finally {
      child.kill();
    }
  });
});
