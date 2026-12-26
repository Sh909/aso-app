import { join, relative } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { fetchStoreState } from "@aso/apple";
import { createApi } from "./api.ts";
import { Checker } from "./checker.ts";
import { openDb } from "./db.ts";
import { Researcher } from "./researcher.ts";
import { Store } from "./store.ts";

const port = Number(process.env.PORT ?? 4600);
const store = new Store(openDb());
const app = createApi(store, new Checker(store, undefined, undefined, fetchStoreState), new Researcher(store));
app.use("/*", serveStatic({ root: relative(process.cwd(), join(import.meta.dirname, "../../web/dist")) }));

serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, () => console.log(`ASO App lista en http://localhost:${port}`));
