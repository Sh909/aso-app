import { type Context, Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { Connect, STOREFRONTS, fetchPublicListing, isStorefront, lookupApps, parseAppReference } from "@aso/apple";
import { LOCALES, type Listing, csvCell, lintListing, localDay, normalizeTerm, parseTerms, summarizeReviews } from "@aso/core";
import type { Checker } from "./checker.ts";
import { readKey } from "./credentials.ts";
import type { Researcher } from "./researcher.ts";
import type { Store } from "./store.ts";

const savedConnect = (): Connect | null => {
  const key = readKey();
  return key && new Connect(key);
};

const MAX_NEW = 500;
const fail = (status: 400 | 404 | 409, message: string): never => {
  throw new HTTPException(status, { message });
};
const wantsEnglish = (c: Context): boolean => c.req.query("lang") === "en";
const toId = (value: string): number => {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : fail(400, "Identificador no válido");
};

export function createApi(store: Store, checker: Checker, researcher: Researcher, lookup: typeof lookupApps = lookupApps, publicListing: typeof fetchPublicListing = fetchPublicListing, connect: () => Pick<Connect, "read" | "write"> | null = savedConnect): Hono {
  const api = new Hono();
  const startCheck = (options: { appId?: number; force?: boolean }) => void checker.run(options);
  const ownApp = (value: string): number => {
    const id = toId(value);
    return store.hasApp(id) ? id : fail(404, "Esa app no está en tu lista");
  };

  const knownLocale = (value: string): string => (Object.hasOwn(LOCALES, value) ? value : fail(400, "Idioma no válido"));

  // El servidor es solo local: rechaza otras webs que intenten usarlo desde el navegador.
  api.use(async (c, next) => {
    const local = (host: string) => ["localhost", "127.0.0.1", "[::1]"].includes(host);
    const origin = c.req.header("origin");
    if (!local(new URL(c.req.url).hostname) || (origin && !(URL.canParse(origin) && local(new URL(origin).hostname)))) {
      throw new HTTPException(403, { message: "Acceso permitido solo desde este equipo" });
    }
    await next();
  });
  api.onError((error, c) => {
    if (error instanceof HTTPException) return c.json({ error: error.message }, error.status);
    if (error instanceof SyntaxError) return c.json({ error: "Petición mal formada" }, 400);
    console.error(error);
    return c.json({ error: error.message }, 500);
  });

  api.get("/api/storefronts", (c) => c.json(STOREFRONTS));
  api.get("/api/apps", (c) => c.json(store.apps()));

  api.post("/api/apps", async (c) => {
    const body = (await c.req.json()) as { reference?: unknown; country?: unknown };
    const parsed = parseAppReference(String(body.reference ?? "")) ?? fail(400, "Pega un enlace de apps.apple.com o el número de la app");
    const country = parsed.country ?? String(body.country ?? "es");
    if (!isStorefront(country)) fail(400, `País desconocido: ${country}`);
    const [app] = await lookup([parsed.id], country);
    if (!app) return fail(404, `No encuentro esa app en la tienda ${country.toUpperCase()}`);
    store.addApp(app, country);
    return c.json(app, 201);
  });

  api.patch("/api/apps/:id", async (c) => {
    const { own } = (await c.req.json()) as { own?: unknown };
    if (typeof own !== "boolean") return fail(400, "Petición mal formada");
    store.setOwn(ownApp(c.req.param("id")), own);
    return c.body(null, 204);
  });

  api.get("/api/alerts", (c) => c.json(store.alerts()));
  api.post("/api/alerts/read", async (c) => {
    const { lastId } = (await c.req.json()) as { lastId?: unknown };
    store.readAlerts(toId(String(lastId)));
    return c.body(null, 204);
  });

  api.get("/api/apps/:id/reviews", (c) => {
    const all = store.reviews(ownApp(c.req.param("id")));
    const country = c.req.query("country");
    const reviews = country ? all.filter((review) => review.country === country) : all;
    return c.json({ countries: [...new Set(all.map((review) => review.country))].sort(), summary: summarizeReviews(reviews, localDay(store.now())), reviews });
  });

  api.get("/api/connect", (c) => c.json({ connected: connect() !== null }));
  const connected = () => connect() ?? fail(409, "App Store Connect no está conectado");
  api.get("/api/apps/:id/connect/:locale", async (c) => c.json(await connected().read(ownApp(c.req.param("id")), knownLocale(c.req.param("locale")))));
  // Solo escribe en la versión en preparación, y solo si sigue como se enseñó al confirmar.
  api.put("/api/apps/:id/connect/:locale", async (c) => {
    const { listing, expected } = (await c.req.json()) as { listing?: Partial<Listing>; expected?: Record<string, unknown> };
    const texts = expected && (["title", "subtitle", "keywords"] as const).every((field) => expected[field] === null || typeof expected[field] === "string");
    if (!texts || typeof listing?.title !== "string" || typeof listing.subtitle !== "string") return fail(400, "Faltan campos de la ficha");
    const before = expected as unknown as { title: string | null; subtitle: string | null; keywords: string | null };
    // Sin keywords en el editor no se sabe qué poner: se dejan las que haya.
    const next = { title: listing.title.trim(), subtitle: listing.subtitle.trim(), keywords: typeof listing.keywords === "string" ? listing.keywords.trim() : (before.keywords ?? "") };
    if (lintListing(next).some((issue) => issue.level === "error")) fail(400, "La ficha no cumple los límites de Apple. Corrígela antes de enviarla");
    return c.json(await connected().write(ownApp(c.req.param("id")), knownLocale(c.req.param("locale")), next, before));
  });

  api.delete("/api/apps/:id", (c) => {
    store.removeApp(ownApp(c.req.param("id")));
    return c.body(null, 204);
  });

  api.get("/api/apps/:id/keywords", (c) => c.json(store.keywordRows(ownApp(c.req.param("id")))));

  api.post("/api/apps/:id/keywords", async (c) => {
    const appId = ownApp(c.req.param("id"));
    const body = (await c.req.json()) as { terms?: unknown; countries?: unknown };
    const terms = parseTerms(String(body.terms ?? ""));
    const countries = Array.isArray(body.countries) ? [...new Set(body.countries.map(String))] : [];
    if (terms.length === 0) fail(400, "Escribe al menos una palabra clave");
    if (terms.some((term) => term.length > 100)) fail(400, "Cada palabra clave admite 100 caracteres como máximo");
    if (countries.length === 0 || !countries.every(isStorefront)) fail(400, "Elige al menos un país válido");
    if (terms.length * countries.length > MAX_NEW) fail(400, `Máximo ${MAX_NEW} combinaciones de palabra y país por envío`);
    const added = store.track(appId, terms, countries);
    startCheck({ appId });
    return c.json({ added }, 201);
  });

  api.delete("/api/apps/:id/keywords/:keyword", (c) => {
    if (!store.untrack(ownApp(c.req.param("id")), toId(c.req.param("keyword")))) fail(404, "No sigues esa palabra");
    return c.body(null, 204);
  });

  api.get("/api/keywords/:id/top", async (c) => {
    const keyword = store.keyword(toId(c.req.param("id"))) ?? fail(404, "Palabra no encontrada");
    const results = store.latestResults(keyword.id);
    if (!results) return c.json({ apps: [], source: null });
    const ids = results.ids.slice(0, 10);
    let info = store.appInfo(ids, keyword.country);
    const missing = ids.filter((id) => !info.has(id));
    if (missing.length > 0) {
      try {
        store.saveAppInfo(await lookup(missing, keyword.country), keyword.country);
        info = store.appInfo(ids, keyword.country);
      } catch (error) {
        console.error("No se pudieron completar los nombres:", error);
      }
    }
    return c.json({ source: results.source, checkedAt: results.checkedAt, apps: ids.map((id, i) => ({ position: i + 1, id, name: info.get(id)?.name ?? null, icon: info.get(id)?.icon ?? null, seller: info.get(id)?.seller ?? null, rating: info.get(id)?.rating ?? null, ratingCount: info.get(id)?.ratingCount ?? null })) });
  });

  api.get("/api/check", (c) => c.json(checker.progress));
  api.post("/api/check", async (c) => {
    const body = (await c.req.json()) as { appId?: unknown; force?: unknown };
    if (checker.progress.running || researcher.progress.running) fail(409, "Ya hay una consulta a Apple en marcha");
    startCheck({ ...(body.appId === undefined ? {} : { appId: ownApp(String(body.appId)) }), force: body.force === true });
    return c.json(checker.progress, 202);
  });

  api.get("/api/research", (c) => c.json({ items: store.researches(), progress: researcher.progress }));
  api.post("/api/research", async (c) => {
    const body = (await c.req.json()) as { seed?: unknown; country?: unknown };
    const seed = normalizeTerm(String(body.seed ?? ""));
    const country = String(body.country ?? "");
    if (!seed || seed.length > 100) fail(400, "Escribe una palabra o frase de hasta 100 caracteres");
    if (!isStorefront(country)) fail(400, "Elige un país válido");
    const started = researcher.start(seed, country) ?? fail(409, "Ya hay una consulta a Apple en marcha. Espera a que termine");
    // Las palabras que se hayan empezado a seguir mientras tanto se comprueban al acabar.
    void started.finished.then(() => checker.run());
    return c.json({ id: started.id }, 202);
  });
  api.get("/api/research/:id", (c) => c.json(store.researchRows(toId(c.req.param("id")), ownApp(c.req.query("app") ?? ""))));
  api.delete("/api/research/:id", (c) => {
    const id = toId(c.req.param("id"));
    if (researcher.progress.running && researcher.progress.researchId === id) fail(409, "Espera a que termine para borrarla");
    if (!store.removeResearch(id)) fail(404, "Investigación no encontrada");
    return c.body(null, 204);
  });
  api.get("/api/apps/:id/gaps", (c) => c.json(store.gaps(ownApp(c.req.param("id")), ownApp(c.req.query("competitor") ?? ""))));

  api.post("/api/apps/:id/evaluate", (c) => {
    const started = researcher.startTracked(ownApp(c.req.param("id"))) ?? fail(409, "Ya hay una consulta a Apple en marcha. Espera a que termine");
    void started.finished.then(() => checker.run());
    return c.json(researcher.progress, 202);
  });
  api.get("/api/apps/:id/listings", (c) => c.json(store.listings(ownApp(c.req.param("id")))));
  api.get("/api/apps/:id/listings/:locale/public", async (c) => {
    const locale = knownLocale(c.req.param("locale"));
    return c.json(await publicListing(ownApp(c.req.param("id")), LOCALES[locale]!, locale));
  });
  api.put("/api/apps/:id/listings/:locale", async (c) => {
    const appId = ownApp(c.req.param("id"));
    const locale = knownLocale(c.req.param("locale"));
    const body = (await c.req.json()) as Record<string, unknown>;
    const { kind, title, subtitle, keywords } = body;
    if (kind !== "draft" && kind !== "live") return fail(400, "Tipo de ficha no válido");
    if (typeof title !== "string" || typeof subtitle !== "string" || (keywords !== null && typeof keywords !== "string")) return fail(400, "Faltan campos de la ficha");
    if (title.length + subtitle.length + (keywords ?? "").length > 2000) fail(400, "La ficha es demasiado larga");
    store.saveListing(appId, locale, kind, { title: title.trim(), subtitle: subtitle.trim(), keywords: keywords?.trim() ?? null });
    return c.json(store.listings(appId)[locale]);
  });
  api.get("/api/apps/:id/changes", (c) => c.json(store.changes(ownApp(c.req.param("id")))));
  api.get("/api/apps/:id/recommendations", (c) => c.json(store.recommendations(ownApp(c.req.param("id")), wantsEnglish(c) ? "en" : "es")));
  api.post("/api/apps/:id/recommendations/dismiss", async (c) => {
    const { key } = (await c.req.json()) as { key?: unknown };
    if (typeof key !== "string" || !key || key.length > 500) return fail(400, "Falta la recomendación");
    store.dismiss(ownApp(c.req.param("id")), key);
    return c.body(null, 204);
  });

  api.get("/api/apps/:id/export.csv", (c) => {
    const appId = ownApp(c.req.param("id"));
    const lines = [(wantsEnglish(c) ? ["keyword", "country", "date", "rank", "results"] : ["palabra", "pais", "fecha", "posicion", "resultados"]).join(",")];
    for (const row of store.keywordRows(appId, 3650)) {
      for (const check of row.history) lines.push([row.term, row.country, check.day, check.position, check.depth].map(csvCell).join(","));
    }
    // El BOM hace que Excel lea bien los acentos.
    return c.body(`\uFEFF${lines.join("\r\n")}\r\n`, 200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="aso-${appId}.csv"`,
    });
  });

  api.all("/api/*", (c) => c.json({ error: "Ruta no encontrada" }, 404));
  return api;
}
