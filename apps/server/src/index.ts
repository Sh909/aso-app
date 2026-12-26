import { join, relative } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { fetchReviews, fetchStoreState } from "@aso/apple";
import { say, systemLang } from "@aso/core";
import { Hono } from "hono";
import { createApi } from "./api.ts";
import { Checker } from "./checker.ts";
import { openDb } from "./db.ts";
import { Researcher } from "./researcher.ts";
import { Store } from "./store.ts";

const port = Number(process.env.PORT ?? 4600);
const store = new Store(openDb());
const app = new Hono();
if (process.env.ASO_DEMO) {
  // Las apps de la demo no existen: consultar a Apple mezclaría datos reales con inventados.
  app.use("/api/*", async (c, next) => {
    const consultsApple = c.req.path.endsWith("/public") || (c.req.method === "POST" && !/\/(dismiss|read)$/.test(c.req.path));
    if (consultsApple) return c.json({ error: "No disponible en la demo: usa datos inventados y no se conecta a Apple" }, 409);
    await next();
  });
}
app.route("/", createApi(store, new Checker(store, undefined, undefined, fetchStoreState, fetchReviews), new Researcher(store)));
app.use("/*", serveStatic({ root: relative(process.cwd(), join(import.meta.dirname, "../../web/dist")) }));

serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, () => console.log(`${say(systemLang())("ASO App lista en", "ASO App is ready at")} http://localhost:${port}`));
