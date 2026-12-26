// Tarea diaria: comprueba lo que hoy aún no tiene dato válido. Repetirla el mismo día no cuesta peticiones.
import { fetchStoreState } from "@aso/apple";
import { Checker } from "./checker.ts";
import { openDb } from "./db.ts";
import { Store } from "./store.ts";

const checker = new Checker(new Store(openDb()), undefined, undefined, fetchStoreState);
const started = await checker.run();
const { done, failed, total, message } = checker.progress;
console.log(new Date().toISOString(), started ? `${done}/${total} comprobadas, ${failed} con error${message ? `. ${message}` : ""}` : "Ya había otra comprobación en marcha");
if (started && (failed > 0 || message)) process.exitCode = 1;
