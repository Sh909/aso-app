// Servidor MCP por entrada y salida estándar. Lee la base local, no consulta a Apple ni toca App Store Connect.
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { systemLang } from "@aso/core";
import { openDb } from "./db.ts";
import { Store } from "./store.ts";
import { createMcp } from "./tools.ts";

const store = new Store(openDb());
serveStdio(() => createMcp(store, systemLang()));
